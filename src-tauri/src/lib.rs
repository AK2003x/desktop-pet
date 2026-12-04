mod geometry;
mod platform;
mod storage;
mod tray;

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use tauri::window::Monitor;
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};

use geometry::{Geometry, WinRect};

/// One transparent overlay per display: `overlay-0` (primary), `overlay-1`, …
pub const OVERLAY_PREFIX: &str = "overlay-";
pub const SETTINGS: &str = "settings";

#[derive(Default)]
pub struct AppState {
    /// Cached overlay position/scale so the cursor thread never has to ask the UI thread.
    geometry: Mutex<HashMap<String, Geometry>>,
    hidden: AtomicBool,
}

#[derive(Clone, Copy, Serialize)]
struct CursorPayload {
    x: f64,
    y: f64,
}

#[derive(Clone, Serialize)]
struct DisplayInfo {
    index: usize,
    label: String,
    name: String,
    primary: bool,
    /// Work area in physical virtual-desktop pixels.
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    scale: f64,
}

fn overlay_label(index: usize) -> String {
    format!("{OVERLAY_PREFIX}{index}")
}

pub fn is_overlay(label: &str) -> bool {
    label.starts_with(OVERLAY_PREFIX)
}

pub fn overlays(app: &AppHandle) -> Vec<WebviewWindow> {
    let mut list: Vec<WebviewWindow> = app
        .webview_windows()
        .into_iter()
        .filter(|(label, _)| is_overlay(label))
        .map(|(_, w)| w)
        .collect();
    list.sort_by_key(|w| w.label().to_string());
    list
}

pub fn emit_overlays<S: Serialize + Clone>(app: &AppHandle, event: &str, payload: S) {
    for w in overlays(app) {
        let _ = app.emit_to(w.label(), event, payload.clone());
    }
}

pub fn set_overlays_hidden(app: &AppHandle, hidden: bool) {
    app.state::<AppState>().hidden.store(hidden, Ordering::Relaxed);
    for w in overlays(app) {
        let _ = if hidden { w.hide() } else { w.show() };
    }
}

/// Monitors with the primary display first, so index 0 is always a sensible default.
fn ordered_monitors(app: &AppHandle) -> Vec<Monitor> {
    let mut list = app.available_monitors().unwrap_or_default();
    if let Ok(Some(primary)) = app.primary_monitor() {
        if let Some(pos) = list
            .iter()
            .position(|m| m.position() == primary.position() && m.size() == primary.size())
        {
            let p = list.remove(pos);
            list.insert(0, p);
        }
    }
    list
}

/// The work area (screen minus taskbar / dock / menu bar). Its bottom edge is the pets' floor.
fn work_area(m: &Monitor) -> (i32, i32, u32, u32) {
    let area = m.work_area();
    let mut height = area.size.height;
    // Windows treats a topmost window that exactly covers a monitor as fullscreen and hides the taskbar.
    if area.size == *m.size() && height > 1 {
        height -= 1;
    }
    (area.position.x, area.position.y, area.size.width, height)
}

fn refresh_geometry(app: &AppHandle, win: &WebviewWindow) {
    if let (Ok(p), Ok(scale)) = (win.outer_position(), win.scale_factor()) {
        if let Ok(mut map) = app.state::<AppState>().geometry.lock() {
            map.insert(
                win.label().to_string(),
                Geometry {
                    x: p.x as f64,
                    y: p.y as f64,
                    scale,
                },
            );
        }
    }
}

fn geometry_of(app: &AppHandle, label: &str) -> Option<Geometry> {
    app.state::<AppState>()
        .geometry
        .lock()
        .ok()
        .and_then(|m| m.get(label).copied())
}

fn create_overlays(app: &AppHandle) -> tauri::Result<()> {
    for (i, monitor) in ordered_monitors(app).iter().enumerate() {
        let label = overlay_label(i);
        let (x, y, width, height) = work_area(monitor);
        let win = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("index.html".into()))
            .title("Desktop Pet")
            .transparent(true)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .maximizable(false)
            .minimizable(false)
            .closable(false)
            .shadow(false)
            .focused(false)
            .visible(false)
            .visible_on_all_workspaces(true)
            .build()?;
        win.set_position(PhysicalPosition::new(x, y))?;
        win.set_size(PhysicalSize::new(width, height))?;
        win.set_ignore_cursor_events(true)?;
        refresh_geometry(app, &win);

        let handle = app.clone();
        win.on_window_event(move |event| {
            if matches!(
                event,
                WindowEvent::Moved(_)
                    | WindowEvent::Resized(_)
                    | WindowEvent::ScaleFactorChanged { .. }
            ) {
                if let Some(w) = handle.get_webview_window(&label) {
                    refresh_geometry(&handle, &w);
                }
            }
        });
        win.show()?;
    }
    Ok(())
}

pub fn open_settings_window(app: &AppHandle) -> tauri::Result<()> {
    if let Some(w) = app.get_webview_window(SETTINGS) {
        let _ = w.unminimize();
        w.show()?;
        w.set_focus()?;
        return Ok(());
    }
    WebviewWindowBuilder::new(app, SETTINGS, WebviewUrl::App("settings.html".into()))
        .title("Desktop Pet – Settings")
        .inner_size(540.0, 780.0)
        .min_inner_size(420.0, 400.0)
        .center()
        .build()?;
    Ok(())
}

/// Give the overlays a moment to persist pet state before exiting.
pub fn quit(app: &AppHandle) {
    emit_overlays(app, "app-quitting", ());
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(400));
        handle.exit(0);
    });
}

/// Streams the cursor position (in each overlay's CSS pixels) so the frontend can hit-test pets
/// while the windows are click-through. Polls at 60 Hz while the mouse moves, 20 Hz when still,
/// and pauses entirely while pets are hidden.
fn spawn_cursor_poller(app: AppHandle) {
    std::thread::spawn(move || {
        let mut last: HashMap<String, (f64, f64)> = HashMap::new();
        let mut last_cursor = (f64::NAN, f64::NAN);
        let mut still_ticks = 0u32;
        loop {
            let state = app.state::<AppState>();
            if state.hidden.load(Ordering::Relaxed) {
                std::thread::sleep(Duration::from_millis(250));
                continue;
            }
            std::thread::sleep(Duration::from_millis(if still_ticks > 30 { 50 } else { 16 }));
            let Ok(cursor) = app.cursor_position() else {
                continue;
            };
            if (cursor.x, cursor.y) == last_cursor {
                still_ticks = still_ticks.saturating_add(1);
            } else {
                still_ticks = 0;
                last_cursor = (cursor.x, cursor.y);
            }
            let geos: Vec<(String, Geometry)> = match state.geometry.lock() {
                Ok(map) => map.iter().map(|(k, v)| (k.clone(), *v)).collect(),
                Err(_) => continue,
            };
            for (label, g) in geos {
                let p = geometry::physical_to_local(&g, cursor.x, cursor.y);
                if last.get(&label) != Some(&p) {
                    last.insert(label.clone(), p);
                    let _ = app.emit_to(label.as_str(), "cursor", CursorPayload { x: p.0, y: p.1 });
                }
            }
        }
    });
}

#[tauri::command]
fn set_click_through(window: WebviewWindow, ignore: bool) -> Result<(), String> {
    window
        .set_ignore_cursor_events(ignore)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_displays(app: AppHandle) -> Vec<DisplayInfo> {
    ordered_monitors(&app)
        .iter()
        .enumerate()
        .map(|(i, m)| {
            let (x, y, width, height) = work_area(m);
            DisplayInfo {
                index: i,
                label: overlay_label(i),
                name: m
                    .name()
                    .cloned()
                    .unwrap_or_else(|| format!("Display {}", i + 1)),
                primary: i == 0,
                x,
                y,
                width,
                height,
                scale: m.scale_factor(),
            }
        })
        .collect()
}

/// Runs on Tauri's async thread pool, keeping window enumeration off the UI thread.
#[tauri::command]
async fn get_window_rects(window: WebviewWindow) -> Vec<WinRect> {
    let Some(g) = geometry_of(window.app_handle(), window.label()) else {
        return Vec::new();
    };
    platform::list_windows()
        .iter()
        .map(|r| geometry::rect_to_local(&g, r, platform::UNITS))
        .collect()
}

#[tauri::command]
async fn get_idle_seconds() -> f64 {
    platform::idle_seconds()
}

// Async so window creation doesn't deadlock the main thread on Windows.
#[tauri::command]
async fn open_settings(app: AppHandle) -> Result<(), String> {
    open_settings_window(&app).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_pomodoro_label(app: AppHandle, running: bool) -> Result<(), String> {
    match app.try_state::<tray::TrayItems>() {
        Some(items) => items
            .pomodoro
            .set_text(if running { "Stop Pomodoro" } else { "Start Pomodoro" })
            .map_err(|e| e.to_string()),
        None => Ok(()),
    }
}

/// Shows e.g. "Focus 12:34" in the tray tooltip (and next to the macOS menu bar icon).
#[tauri::command]
fn set_tray_status(app: AppHandle, text: Option<String>) -> Result<(), String> {
    let Some(tray) = app.tray_by_id(tray::TRAY_ID) else {
        return Ok(());
    };
    let tooltip = match &text {
        Some(t) => format!("Desktop Pet – {t}"),
        None => "Desktop Pet".to_string(),
    };
    tray.set_tooltip(Some(tooltip)).map_err(|e| e.to_string())?;
    #[cfg(target_os = "macos")]
    tray.set_title(text).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            let _ = open_settings_window(app);
        }))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            set_click_through,
            list_displays,
            get_window_rects,
            get_idle_seconds,
            open_settings,
            set_pomodoro_label,
            set_tray_status,
            quit_app,
            storage::read_json,
            storage::write_json,
            storage::merge_pets,
            storage::list_custom_skins,
            storage::read_custom_skin_file,
            storage::open_skins_folder,
        ])
        .setup(|app| {
            // Menu-bar app on macOS: no Dock icon, no app switcher entry.
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            let handle = app.handle().clone();
            if let Err(e) = tray::create(&handle) {
                eprintln!("tray icon unavailable: {e}");
            }
            create_overlays(&handle)?;
            spawn_cursor_poller(handle);
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Desktop Pet");
}
