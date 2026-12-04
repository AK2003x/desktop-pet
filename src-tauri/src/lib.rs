mod platform;
mod storage;
mod tray;

use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use tauri::window::Monitor;
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

pub const OVERLAY: &str = "overlay";
pub const SETTINGS: &str = "settings";

#[derive(Default)]
struct OverlayState {
    monitor: Mutex<usize>,
}

#[derive(Clone, Copy, Serialize, PartialEq)]
struct CursorPayload {
    x: f64,
    y: f64,
}

#[derive(Serialize)]
struct MonitorInfo {
    index: usize,
    name: String,
    primary: bool,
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

/// Stretch the transparent overlay over the work area (screen minus taskbar / dock / menu bar)
/// so the bottom edge of the window is the "floor" the pets walk on.
fn position_overlay(app: &AppHandle, index: usize) -> Result<usize, String> {
    let win = app
        .get_webview_window(OVERLAY)
        .ok_or("overlay window missing")?;
    let monitors = ordered_monitors(app);
    if monitors.is_empty() {
        return Err("no displays found".into());
    }
    let idx = if index < monitors.len() { index } else { 0 };
    let monitor = &monitors[idx];
    let area = monitor.work_area();
    let mut height = area.size.height;
    // Windows treats a topmost window that exactly covers a monitor as fullscreen and hides the taskbar.
    if area.size == *monitor.size() && height > 1 {
        height -= 1;
    }
    win.set_position(PhysicalPosition::new(area.position.x, area.position.y))
        .map_err(|e| e.to_string())?;
    win.set_size(PhysicalSize::new(area.size.width, height))
        .map_err(|e| e.to_string())?;
    if let Ok(mut current) = app.state::<OverlayState>().monitor.lock() {
        *current = idx;
    }
    Ok(idx)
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

/// Give the overlay a moment to persist pet state before exiting.
pub fn quit(app: &AppHandle) {
    let _ = app.emit_to(OVERLAY, "app-quitting", ());
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(400));
        handle.exit(0);
    });
}

/// Streams the global cursor position (relative to the overlay, in CSS pixels) so the
/// frontend can hit-test pets while the window is click-through and can't see the mouse.
fn spawn_cursor_poller(app: AppHandle) {
    std::thread::spawn(move || {
        let mut last: Option<CursorPayload> = None;
        loop {
            std::thread::sleep(Duration::from_millis(33));
            let Some(win) = app.get_webview_window(OVERLAY) else {
                continue;
            };
            let (Ok(cursor), Ok(origin), Ok(scale)) =
                (app.cursor_position(), win.outer_position(), win.scale_factor())
            else {
                continue;
            };
            let p = CursorPayload {
                x: (cursor.x - origin.x as f64) / scale,
                y: (cursor.y - origin.y as f64) / scale,
            };
            if last != Some(p) {
                last = Some(p);
                let _ = app.emit_to(OVERLAY, "cursor", p);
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
fn list_monitors(app: AppHandle) -> Vec<MonitorInfo> {
    ordered_monitors(&app)
        .iter()
        .enumerate()
        .map(|(i, m)| MonitorInfo {
            index: i,
            name: m
                .name()
                .cloned()
                .unwrap_or_else(|| format!("Display {}", i + 1)),
            primary: i == 0,
        })
        .collect()
}

#[tauri::command]
fn set_overlay_monitor(app: AppHandle, index: usize) -> Result<usize, String> {
    position_overlay(&app, index)
}

#[tauri::command]
fn get_window_rects(app: AppHandle) -> Vec<platform::WinRect> {
    let Some(win) = app.get_webview_window(OVERLAY) else {
        return Vec::new();
    };
    match (win.outer_position(), win.scale_factor()) {
        (Ok(origin), Ok(scale)) => platform::list_windows(origin.x as f64, origin.y as f64, scale),
        _ => Vec::new(),
    }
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
        .manage(OverlayState::default())
        .invoke_handler(tauri::generate_handler![
            set_click_through,
            list_monitors,
            set_overlay_monitor,
            get_window_rects,
            open_settings,
            set_pomodoro_label,
            quit_app,
            storage::read_json,
            storage::write_json,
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
            if let Some(win) = app.get_webview_window(OVERLAY) {
                if let Err(e) = position_overlay(&handle, 0) {
                    eprintln!("could not position overlay: {e}");
                }
                let _ = win.set_ignore_cursor_events(true);
                let _ = win.show();
            }
            spawn_cursor_poller(handle);
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Desktop Pet");
}
