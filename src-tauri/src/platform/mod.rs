//! Lists other applications' windows so pets can stand on top of them.

use serde::Serialize;

/// A native window in overlay-relative logical pixels (topmost first).
#[derive(Debug, Clone, Serialize)]
pub struct WinRect {
    pub id: u64,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[cfg(target_os = "windows")]
mod win;
#[cfg(target_os = "windows")]
pub use win::list_windows;

#[cfg(target_os = "macos")]
mod mac;
#[cfg(target_os = "macos")]
pub use mac::list_windows;

/// `origin_x/origin_y` are the overlay's physical position; `scale` its DPI scale factor.
#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub fn list_windows(_origin_x: f64, _origin_y: f64, _scale: f64) -> Vec<WinRect> {
    Vec::new()
}
