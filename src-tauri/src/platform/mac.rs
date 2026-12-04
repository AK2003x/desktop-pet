use core_foundation::base::{CFType, TCFType};
use core_foundation::dictionary::{CFDictionary, CFDictionaryRef};
use core_foundation::number::CFNumber;
use core_foundation::string::{CFString, CFStringRef};
use core_graphics::window::{
    copy_window_info, kCGNullWindowID, kCGWindowAlpha, kCGWindowBounds, kCGWindowLayer,
    kCGWindowListExcludeDesktopElements, kCGWindowListOptionOnScreenOnly, kCGWindowNumber,
    kCGWindowOwnerPID,
};

use super::WinRect;

type Dict = CFDictionary<CFString, CFType>;

fn number(dict: &Dict, key: CFStringRef) -> Option<f64> {
    let key = unsafe { CFString::wrap_under_get_rule(key) };
    dict.find(&key)?.downcast::<CFNumber>()?.to_f64()
}

fn bounds(dict: &Dict) -> Option<(f64, f64, f64, f64)> {
    let key = unsafe { CFString::wrap_under_get_rule(kCGWindowBounds) };
    let value = dict.find(&key)?;
    let b: Dict =
        unsafe { CFDictionary::wrap_under_get_rule(value.as_CFTypeRef() as CFDictionaryRef) };
    let get = |k: &'static str| {
        b.find(&CFString::from_static_string(k))
            .and_then(|v| v.downcast::<CFNumber>())
            .and_then(|n| n.to_f64())
    };
    Some((get("X")?, get("Y")?, get("Width")?, get("Height")?))
}

/// On-screen normal windows (layer 0) in front-to-back order, excluding our own.
/// CoreGraphics reports bounds in points with a top-left origin on the main display.
pub fn list_windows(origin_x: f64, origin_y: f64, scale: f64) -> Vec<WinRect> {
    let mut out = Vec::new();
    let Some(list) = copy_window_info(
        kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements,
        kCGNullWindowID,
    ) else {
        return out;
    };
    let own_pid = std::process::id() as f64;
    let (lx, ly) = (origin_x / scale, origin_y / scale);

    for item in list.iter() {
        let dict: Dict = unsafe { CFDictionary::wrap_under_get_rule(*item as CFDictionaryRef) };
        if number(&dict, unsafe { kCGWindowLayer }) != Some(0.0) {
            continue;
        }
        if number(&dict, unsafe { kCGWindowOwnerPID }) == Some(own_pid) {
            continue;
        }
        if number(&dict, unsafe { kCGWindowAlpha }).unwrap_or(1.0) < 0.1 {
            continue;
        }
        let Some((x, y, w, h)) = bounds(&dict) else {
            continue;
        };
        if w < 80.0 || h < 40.0 {
            continue;
        }
        let id = number(&dict, unsafe { kCGWindowNumber }).unwrap_or(0.0) as u64;
        out.push(WinRect {
            id,
            x: x - lx,
            y: y - ly,
            width: w,
            height: h,
        });
    }
    out
}
