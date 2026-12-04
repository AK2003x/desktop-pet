//! Native window enumeration and idle time, per platform.

use crate::geometry::Units;

#[cfg(target_os = "windows")]
mod win;
#[cfg(target_os = "windows")]
pub use win::{idle_seconds, list_windows};
#[cfg(target_os = "windows")]
pub const UNITS: Units = Units::Physical;

#[cfg(target_os = "macos")]
mod mac;
#[cfg(target_os = "macos")]
pub use mac::{idle_seconds, list_windows};
#[cfg(target_os = "macos")]
pub const UNITS: Units = Units::Points;

/// Other apps' visible windows, topmost first, excluding our own.
#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub fn list_windows() -> Vec<crate::geometry::RawRect> {
    Vec::new()
}

/// Seconds since the last keyboard/mouse input anywhere on the system.
#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub fn idle_seconds() -> f64 {
    0.0
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub const UNITS: Units = Units::Physical;
