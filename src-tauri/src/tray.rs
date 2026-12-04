use tauri::{
    menu::{CheckMenuItem, IsMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::TrayIconBuilder,
    AppHandle, Emitter, Manager, Wry,
};

use crate::OVERLAY;

/// Menu items whose text/state changes at runtime.
pub struct TrayItems {
    pub pomodoro: MenuItem<Wry>,
    pub hide: CheckMenuItem<Wry>,
}

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let feed = MenuItem::with_id(app, "feed", "Feed pets", true, None::<&str>)?;
    let play = MenuItem::with_id(app, "play", "Play with pets", true, None::<&str>)?;
    let add = MenuItem::with_id(app, "add-pet", "Add a pet", true, None::<&str>)?;
    let pomodoro = MenuItem::with_id(app, "pomodoro", "Start Pomodoro", true, None::<&str>)?;
    let hide = CheckMenuItem::with_id(app, "hide", "Hide pets", true, false, None::<&str>)?;
    let monitor = MenuItem::with_id(app, "next-monitor", "Move to next display", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "Settings…", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Desktop Pet", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;

    let items: [&dyn IsMenuItem<Wry>; 10] = [
        &feed, &play, &add, &sep1, &pomodoro, &hide, &monitor, &sep2, &settings, &quit,
    ];
    let menu = Menu::with_items(app, &items)?;

    let builder = TrayIconBuilder::with_id("main")
        .tooltip("Desktop Pet")
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| on_menu(app, event.id().as_ref()));
    builder
        .icon(tauri::include_image!("./icons/64x64.png"))
        .build(app)?;

    app.manage(TrayItems { pomodoro, hide });
    Ok(())
}

fn on_menu(app: &AppHandle, id: &str) {
    match id {
        "settings" => {
            if let Err(e) = crate::open_settings_window(app) {
                eprintln!("could not open settings: {e}");
            }
        }
        "quit" => crate::quit(app),
        "hide" => {
            let hidden = app
                .try_state::<TrayItems>()
                .and_then(|items| items.hide.is_checked().ok())
                .unwrap_or(false);
            if let Some(w) = app.get_webview_window(OVERLAY) {
                let _ = if hidden { w.hide() } else { w.show() };
            }
        }
        other => {
            let _ = app.emit_to(OVERLAY, "tray-action", other);
        }
    }
}
