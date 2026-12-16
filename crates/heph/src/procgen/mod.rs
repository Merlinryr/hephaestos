use crate::layout::{Brick, BricksIn};
use crate::math::Pcg32;
use crate::mem::{job_input, job_output};

const MAX_BRICKS: u32 = 1 << 20;
const PER_ROW: u32 = 16;

/// Stub: one straight wall of `count` bricks with seeded jitter. M06 R10 replaces it with polyline walls.
pub fn bricks(input: BricksIn) -> Vec<Brick> {
    let mut rng = Pcg32::new(input.seed as u64, 0);
    (0..input.count.min(MAX_BRICKS))
        .map(|i| {
            let (row, col) = ((i / PER_ROW) as f32, (i % PER_ROW) as f32);
            Brick {
                pos: [col * 0.25 + (row % 2.0) * 0.125 + rng.range(-0.005, 0.005), row * 0.12, rng.range(-0.01, 0.01)],
                yaw: rng.range(-0.03, 0.03),
                size: [0.24, 0.11, 0.12],
                material: rng.next_u32() % 6,
            }
        })
        .collect()
}

/// # Safety
/// `in_ptr` must be readable for `in_len` bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn job_procgen_bricks(in_ptr: *const u8, in_len: usize) -> *mut u8 {
    match unsafe { job_input::<BricksIn>(in_ptr, in_len) } {
        Some(input) => job_output(&bricks(input)),
        None => core::ptr::null_mut(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mem::{JOB_HEADER, heph_free};

    #[test]
    fn same_seed_same_bytes() {
        let input = BricksIn { seed: 7, count: 100 };
        let run = || unsafe {
            let out = job_procgen_bricks((&raw const input).cast(), size_of::<BricksIn>());
            let len = out.cast::<u32>().read() as usize;
            let bytes = core::slice::from_raw_parts(out.add(JOB_HEADER), len).to_vec();
            heph_free(out, JOB_HEADER + len, 16);
            bytes
        };
        let a = run();
        assert_eq!(a.len(), 100 * size_of::<Brick>());
        assert_eq!(a, run());
        assert_ne!(bricks(BricksIn { seed: 8, count: 100 }), bricks(input));
        assert!(unsafe { job_procgen_bricks(core::ptr::null(), 0) }.is_null());
    }
}
