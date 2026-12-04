use std::ffi::c_void;
use std::mem::{size_of, zeroed};

use windows_sys::Win32::Foundation::{BOOL, HWND, LPARAM, RECT, TRUE};
use windows_sys::Win32::Graphics::Dwm::{
    DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS,
};
use windows_sys::Win32::System::SystemInformation::GetTickCount;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetClassNameW, GetWindowLongW, GetWindowRect, GetWindowTextLengthW,
    GetWindowThreadProcessId, IsIconic, IsWindowVisible, GWL_EXSTYLE, WS_EX_NOACTIVATE,
    WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT,
};

use crate::geometry::RawRect;

struct Ctx {
    pid: u32,
    out: Vec<RawRect>,
}

const IGNORED_CLASSES: &[&str] = &[
    "Progman",
    "WorkerW",
    "Shell_TrayWnd",
    "Shell_SecondaryTrayWnd",
    "Windows.UI.Core.CoreWindow",
];

unsafe extern "system" fn enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
    let ctx = &mut *(lparam as *mut Ctx);

    if IsWindowVisible(hwnd) == 0 || IsIconic(hwnd) != 0 {
        return TRUE;
    }
    let mut pid = 0u32;
    GetWindowThreadProcessId(hwnd, &mut pid);
    if pid == ctx.pid {
        return TRUE;
    }
    // Tool windows, non-activating popups and click-through overlays aren't real "furniture".
    let ex_style = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
    if ex_style & (WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_TRANSPARENT) != 0 {
        return TRUE;
    }
    if GetWindowTextLengthW(hwnd) == 0 {
        return TRUE;
    }
    // UWP apps and windows on other virtual desktops are "cloaked": visible but not shown.
    let mut cloaked: u32 = 0;
    if DwmGetWindowAttribute(
        hwnd,
        DWMWA_CLOAKED as _,
        &mut cloaked as *mut u32 as *mut c_void,
        size_of::<u32>() as u32,
    ) == 0
        && cloaked != 0
    {
        return TRUE;
    }
    let mut class = [0u16; 128];
    let len = GetClassNameW(hwnd, class.as_mut_ptr(), class.len() as i32);
    if len > 0 {
        let name = String::from_utf16_lossy(&class[..len as usize]);
        if IGNORED_CLASSES.contains(&name.as_str()) {
            return TRUE;
        }
    }

    // Extended frame bounds exclude the invisible resize border around Win10/11 windows.
    let mut r: RECT = zeroed();
    let have_frame = DwmGetWindowAttribute(
        hwnd,
        DWMWA_EXTENDED_FRAME_BOUNDS as _,
        &mut r as *mut RECT as *mut c_void,
        size_of::<RECT>() as u32,
    ) == 0;
    if !have_frame && GetWindowRect(hwnd, &mut r) == 0 {
        return TRUE;
    }
    let (w, h) = (r.right - r.left, r.bottom - r.top);
    if w < 80 || h < 40 {
        return TRUE;
    }

    ctx.out.push(RawRect {
        id: hwnd as usize as u64,
        x: r.left as f64,
        y: r.top as f64,
        width: w as f64,
        height: h as f64,
    });
    TRUE
}

/// Visible top-level windows in z-order (topmost first), in physical pixels, excluding our own.
pub fn list_windows() -> Vec<RawRect> {
    let mut ctx = Ctx {
        pid: std::process::id(),
        out: Vec::new(),
    };
    unsafe {
        EnumWindows(Some(enum_proc), &mut ctx as *mut Ctx as LPARAM);
    }
    ctx.out
}

pub fn idle_seconds() -> f64 {
    let mut info = LASTINPUTINFO {
        cbSize: size_of::<LASTINPUTINFO>() as u32,
        dwTime: 0,
    };
    unsafe {
        if GetLastInputInfo(&mut info) == 0 {
            return 0.0;
        }
        f64::from(GetTickCount().wrapping_sub(info.dwTime)) / 1000.0
    }
}
