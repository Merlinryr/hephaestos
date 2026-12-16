//! Hephaestos job library: raw C ABI exports, no wasm-bindgen (architecture D1).
pub mod bvh;
pub mod layout;
pub mod math;
pub mod mem;
pub mod procgen;
pub mod scene;

/// Wasm ABI version, bumped on any breaking export change.
pub const VERSION: u32 = 1;

#[unsafe(no_mangle)]
pub extern "C" fn heph_version() -> u32 {
    VERSION
}

/// Writes a fixed `Transform` so TS can check the shared layout (M01 V3).
///
/// # Safety
/// `out` must point to writable memory sized and aligned for `Transform`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn heph_debug_transform(out: *mut layout::Transform) {
    unsafe { out.write(DEBUG_TRANSFORM) }
}

pub const DEBUG_TRANSFORM: layout::Transform = layout::Transform {
    pos: [1.5, -2.25, 3.0],
    scale: 0.5,
    rot: [0.0, 0.0, core::f32::consts::FRAC_1_SQRT_2, core::f32::consts::FRAC_1_SQRT_2],
};
