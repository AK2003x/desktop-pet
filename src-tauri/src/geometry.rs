//! Pure coordinate conversions between native screen units and overlay-local CSS pixels.

use serde::Serialize;

/// An overlay window's outer position (physical pixels) and DPI scale factor.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Geometry {
    pub x: f64,
    pub y: f64,
    pub scale: f64,
}

/// Units a platform reports window bounds in. Each OS only uses one variant.
#[allow(dead_code)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Units {
    /// Physical pixels in virtual-desktop coordinates (Windows, per-monitor DPI aware).
    Physical,
    /// Points (logical pixels) with a top-left origin on the main display (macOS CoreGraphics).
    Points,
}

/// A native window rectangle in the platform's own units.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RawRect {
    pub id: u64,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// A window rectangle in overlay-local CSS pixels, as consumed by the frontend.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct WinRect {
    pub id: u64,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// Convert a physical screen point (e.g. the cursor) into overlay-local CSS pixels.
pub fn physical_to_local(g: &Geometry, x: f64, y: f64) -> (f64, f64) {
    ((x - g.x) / g.scale, (y - g.y) / g.scale)
}

pub fn rect_to_local(g: &Geometry, r: &RawRect, units: Units) -> WinRect {
    match units {
        Units::Physical => {
            let (x, y) = physical_to_local(g, r.x, r.y);
            WinRect {
                id: r.id,
                x,
                y,
                width: r.width / g.scale,
                height: r.height / g.scale,
            }
        }
        Units::Points => WinRect {
            id: r.id,
            x: r.x - g.x / g.scale,
            y: r.y - g.y / g.scale,
            width: r.width,
            height: r.height,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RECT: RawRect = RawRect {
        id: 7,
        x: 2200.0,
        y: 300.0,
        width: 800.0,
        height: 600.0,
    };

    #[test]
    fn cursor_on_a_scaled_secondary_monitor() {
        let g = Geometry {
            x: 1920.0,
            y: 0.0,
            scale: 2.0,
        };
        assert_eq!(physical_to_local(&g, 2120.0, 400.0), (100.0, 200.0));
        assert_eq!(physical_to_local(&g, 1820.0, 0.0), (-50.0, 0.0));
    }

    #[test]
    fn physical_rects_are_scaled_and_offset() {
        let g = Geometry {
            x: 1920.0,
            y: 100.0,
            scale: 2.0,
        };
        let r = rect_to_local(&g, &RECT, Units::Physical);
        assert_eq!(
            r,
            WinRect {
                id: 7,
                x: 140.0,
                y: 100.0,
                width: 400.0,
                height: 300.0
            }
        );
    }

    #[test]
    fn point_rects_are_only_offset() {
        // A Retina overlay at points (1440, 25) has physical origin (2880, 50).
        let g = Geometry {
            x: 2880.0,
            y: 50.0,
            scale: 2.0,
        };
        let r = rect_to_local(&g, &RECT, Units::Points);
        assert_eq!(
            r,
            WinRect {
                id: 7,
                x: 760.0,
                y: 275.0,
                width: 800.0,
                height: 600.0
            }
        );
    }

    #[test]
    fn unscaled_identity() {
        let g = Geometry {
            x: 0.0,
            y: 0.0,
            scale: 1.0,
        };
        let r = rect_to_local(&g, &RECT, Units::Physical);
        assert_eq!((r.x, r.y, r.width, r.height), (2200.0, 300.0, 800.0, 600.0));
    }
}
