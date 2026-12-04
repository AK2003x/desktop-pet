use core_foundation::base::{CFType, TCFType};
use core_foundation::dictionary::{CFDictionary, CFDictionaryRef};
use core_foundation::number::CFNumber;
use core_foundation::string::{CFString, CFStringRef};
use core_graphics::window::{
    copy_window_info, kCGNullWindowID, kCGWindowAlpha, kCGWindowBounds, kCGWindowLayer,
    kCGWindowListExcludeDesktopElements, kCGWindowListOptionOnScreenOnly, kCGWindowNumber,
    kCGWindowOwnerPID,
};

use crate::geometry::RawRect;

type Dict = CFDictionary<CFString, CFType>;

// kCGEventSourceStateCombinedSessionState / kCGAnyInputEventType
const COMBINED_SESSION_STATE: i32 = 0;
const ANY_INPUT_EVENT: u32 = u32::MAX;

#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGEventSourceSecondsSinceLastEventType(source_state: i32, event_type: u32) -> f64;
}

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
        b.find(CFString::from_static_string(k))
            .and_then(|v| v.downcast::<CFNumber>())
            .and_then(|n| n.to_f64())
    };
    Some((get("X")?, get("Y")?, get("Width")?, get("Height")?))
}

/// On-screen normal windows (layer 0) in front-to-back order, in points, excluding our own.
/// CoreGraphics reports bounds with a top-left origin on the main display.
pub fn list_windows() -> Vec<RawRect> {
    let mut out = Vec::new();
    let Some(list) = copy_window_info(
        kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements,
        kCGNullWindowID,
    ) else {
        return out;
    };
    let own_pid = std::process::id() as f64;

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
        let Some((x, y, width, height)) = bounds(&dict) else {
            continue;
        };
        if width < 80.0 || height < 40.0 {
            continue;
        }
        let id = number(&dict, unsafe { kCGWindowNumber }).unwrap_or(0.0) as u64;
        out.push(RawRect {
            id,
            x,
            y,
            width,
            height,
        });
    }
    out
}

pub fn idle_seconds() -> f64 {
    unsafe { CGEventSourceSecondsSinceLastEventType(COMBINED_SESSION_STATE, ANY_INPUT_EVENT) }
}
