use crate::layout::{Brick, Opening, WallIn, WallPoint};
use crate::math::Pcg32;
use crate::mem::{job_input, job_items, job_output};

/// Per call, so a bad input cannot ask for gigabytes.
pub const MAX_BRICKS: usize = 1 << 20;
/// `Brick.variant`: a full brick, or a half brick (half the length) that closes odd rows.
pub const FULL: u32 = 0;
pub const HALF: u32 = 1;

/// One single-skin wall along a polyline (x, z at y = 0) in running bond, one instance per brick.
/// - `brick` is the pitch, mortar included. A segment only stretches it, so whole bricks fit and never overlap at jitter 0.
/// - Odd rows start and end with half bricks.
/// - Corners: a segment runs half a thickness past its end and the next starts half a thickness in. Exact at right angles;
///   sharper or wider angles overlap on the inside.
/// - A brick is left out when its box overlaps an opening: along-wall distance from the first point, and height.
///
/// `None` on invalid input (including a segment shorter than one pitch after the corner rule) or above `MAX_BRICKS`.
pub fn wall(input: &WallIn, points: &[WallPoint], openings: &[Opening]) -> Option<Vec<Brick>> {
    let [bx, by, bz] = input.brick;
    let positive = |v: f32| v.is_finite() && v > 0.0;
    let valid = positive(bx) && positive(by) && positive(bz) && input.height.is_finite() && input.height >= 0.0 && (0.0..=1.0).contains(&input.jitter);
    if !valid || points.len() < 2 || points.iter().any(|p| !p.x.is_finite() || !p.z.is_finite()) {
        return None;
    }
    let rows = (input.height / by) as usize;
    let last = points.len() - 2;
    let segments: Vec<_> = points
        .windows(2)
        .enumerate()
        .map(|(i, w)| {
            let (dx, dz) = (w[1].x - w[0].x, w[1].z - w[0].z);
            let len = (dx * dx + dz * dz).sqrt();
            let lo = if i > 0 { bz * 0.5 } else { 0.0 };
            let hi = len + if i < last { bz * 0.5 } else { 0.0 };
            (w[0], dx, dz, len, lo, hi)
        })
        .collect();
    if segments.iter().any(|s| !(s.5 - s.4 >= bx) || !s.3.is_finite()) {
        return None;
    }
    // Checked: in wasm usize is 32 bits and a huge span saturates.
    let upper = segments.iter().try_fold(0usize, |t, s| t.checked_add(rows.checked_mul((((s.5 - s.4) / bx) as usize).checked_add(1)?)?))?;
    if upper > MAX_BRICKS {
        return None;
    }

    let mut rng = Pcg32::new(input.seed as u64, 0);
    let j = input.jitter;
    let mut out = Vec::with_capacity(upper);
    let mut start = 0.0;
    for &(a, dx, dz, len, lo, hi) in &segments {
        let (ux, uz) = (dx / len, dz / len);
        // Turns local +x onto the segment direction (rotation about +y).
        let yaw = (-uz).atan2(ux);
        let n = ((hi - lo) / bx) as usize;
        let p = (hi - lo) / n as f32;
        for r in 0..rows {
            let y = (r as f32 + 0.5) * by;
            // (center along the segment, length, variant)
            let row: Vec<(f32, f32, u32)> = if r % 2 == 1 {
                let mut v = vec![(lo + p * 0.25, p * 0.5, HALF)];
                v.extend((0..n - 1).map(|k| (lo + p * (k as f32 + 1.0), p, FULL)));
                v.push((hi - p * 0.25, p * 0.5, HALF));
                v
            } else {
                (0..n).map(|k| (lo + p * (k as f32 + 0.5), p, FULL)).collect()
            };
            for (s, w, variant) in row {
                let (lo, hi) = (start + s - w * 0.5, start + s + w * 0.5);
                if openings.iter().any(|o| lo < o.end && hi > o.start && y - by * 0.5 < o.top && y + by * 0.5 > o.bottom) {
                    continue;
                }
                let along = s + rng.range(-0.02, 0.02) * p * j;
                let out_of_plane = rng.range(-0.05, 0.05) * bz * j;
                out.push(Brick {
                    pos: [a.x + ux * along - uz * out_of_plane, y, a.z + uz * along + ux * out_of_plane],
                    yaw: yaw + rng.range(-0.04, 0.04) * j,
                    // Only shrinks: a brick never grows past its slot.
                    scale: 1.0 - rng.f32() * 0.04 * j,
                    variant,
                    material: rng.next_u32() % input.materials.max(1),
                    pad: 0,
                });
            }
        }
        start += len;
    }
    Some(out)
}

/// Input: `WallIn`, then `pointCount` `WallPoint`s, then `openingCount` `Opening`s. Output: `Brick`s.
///
/// # Safety
/// `in_ptr` must be readable for `in_len` bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn job_procgen_bricks(in_ptr: *const u8, in_len: usize) -> *mut u8 {
    let bricks = unsafe {
        job_input::<WallIn>(in_ptr, in_len).and_then(|input| {
            let at = size_of::<WallIn>();
            let points = job_items::<WallPoint>(in_ptr, in_len, at, input.point_count as usize)?;
            let at = at + size_of_val(points.as_slice());
            let openings = job_items::<Opening>(in_ptr, in_len, at, input.opening_count as usize)?;
            wall(&input, &points, &openings)
        })
    };
    bricks.map_or(core::ptr::null_mut(), |b| job_output(&b))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mem::{JOB_HEADER, heph_free};

    const BRICK: [f32; 3] = [0.25, 0.125, 0.12];

    fn input(points: u32, openings: u32) -> WallIn {
        WallIn { brick: BRICK, seed: 7, height: 1.0, jitter: 1.0, materials: 6, point_count: points, opening_count: openings }
    }

    fn pt(x: f32, z: f32) -> WallPoint {
        WallPoint { x, z }
    }

    #[test]
    fn straight_wall_running_bond() {
        // 2 m at 0.25 pitch: 8 full bricks on even rows, 7 full + 2 half on odd rows, 8 rows.
        let b = wall(&input(2, 0), &[pt(0.0, 0.0), pt(2.0, 0.0)], &[]).unwrap();
        assert_eq!(b.len(), 4 * 8 + 4 * 9);
        assert_eq!(b.iter().filter(|b| b.variant == HALF).count(), 8);
        assert!(b.iter().all(|b| b.pos[0] > 0.0 && b.pos[0] < 2.0 && b.pos[2].abs() <= 0.05 * BRICK[2] && b.material < 6));
        assert!(b.iter().all(|b| b.scale <= 1.0 && b.scale >= 0.96));
    }

    #[test]
    fn openings_leave_out_every_overlapping_brick() {
        let o = Opening { start: 0.6, end: 1.4, bottom: 0.0, top: 0.6 };
        let b = wall(&input(2, 1), &[pt(0.0, 0.0), pt(2.0, 0.0)], &[o]).unwrap();
        assert!(b.len() < 68);
        // Jitter moves a center by at most 2 % of the pitch, so no center is inside.
        assert!(b.iter().all(|b| !(b.pos[0] > o.start && b.pos[0] < o.end && b.pos[1] < o.top)));
    }

    #[test]
    fn cottage_front_wall_keeps_door_and_windows_clear() {
        // apps/playground/src/showcase.ts: 4.5 m × 2.75 m front, two windows and a door that reaches the ground.
        let win = |start, end| Opening { start, end, bottom: 1.0, top: 2.0 };
        let door = Opening { start: 1.75, end: 2.75, bottom: 0.0, top: 2.25 };
        let o = [win(0.5, 1.5), door, win(3.0, 4.0)];
        let b = wall(&WallIn { height: 2.75, ..input(2, 3) }, &[pt(-2.25, 2.0), pt(2.25, 2.0)], &o).unwrap();
        let along = |b: &Brick| b.pos[0] + 2.25;
        assert!(b.iter().all(|b| o.iter().all(|o| !(along(b) > o.start && along(b) < o.end && b.pos[1] > o.bottom && b.pos[1] < o.top))));
        let over_door = |b: &&Brick| along(b) > door.start && along(b) < door.end;
        // Lintel courses above the door, sill courses under each window, none in the doorway.
        assert_eq!(b.iter().filter(over_door).map(|b| b.pos[1]).fold(f32::MAX, f32::min), 2.25 + 0.0625);
        assert!(b.iter().any(|b| along(b) > 0.5 && along(b) < 1.5 && b.pos[1] < 1.0));
        assert_eq!(b.iter().map(|b| b.pos[1]).fold(0.0, f32::max), 21.5 * BRICK[1]);
    }

    #[test]
    fn polyline_bricks_stay_on_their_segment() {
        let pts = [pt(0.0, 0.0), pt(3.0, 0.0), pt(3.0, 4.0)];
        let b = wall(&input(3, 0), &pts, &[]).unwrap();
        let near = |b: &Brick, a: WallPoint, c: WallPoint| {
            let (dx, dz) = (c.x - a.x, c.z - a.z);
            let len = (dx * dx + dz * dz).sqrt();
            let (px, pz) = (b.pos[0] - a.x, b.pos[2] - a.z);
            let along = (px * dx + pz * dz) / len;
            let off = (px * dz - pz * dx).abs() / len;
            along > 0.0 && along < len && off <= 0.05 * BRICK[2] + 1e-5 && ((-dz / len).atan2(dx / len) - b.yaw).abs() <= 0.04 + 1e-5
        };
        assert!(b.iter().all(|b| near(b, pts[0], pts[1]) || near(b, pts[1], pts[2])));
        // 4 m less half a thickness: 15 bricks at a stretched pitch.
        assert_eq!(b.iter().filter(|b| near(b, pts[1], pts[2])).count(), 4 * 15 + 4 * 16);
    }

    #[test]
    fn no_overlap_at_zero_jitter_corners_included() {
        // A right-angle corner and a 1.15 m leg, where rounding would squeeze the pitch below a brick.
        let b = wall(&WallIn { jitter: 0.0, ..input(3, 0) }, &[pt(0.0, 0.0), pt(2.0, 0.0), pt(2.0, 1.15)], &[]).unwrap();
        // Footprints at full pitch length (no mortar): the worst case of the meshes TS builds.
        let rect = |b: &Brick| {
            let half = if b.variant == HALF { BRICK[0] * 0.25 } else { BRICK[0] * 0.5 };
            let (c, s) = (b.yaw.cos().abs(), b.yaw.sin().abs());
            let (ex, ez) = (c * half + s * BRICK[2] * 0.5, s * half + c * BRICK[2] * 0.5);
            [b.pos[0] - ex, b.pos[0] + ex, b.pos[2] - ez, b.pos[2] + ez]
        };
        for (i, x) in b.iter().enumerate() {
            for y in &b[i + 1..] {
                let (r, q) = (rect(x), rect(y));
                let overlap = (r[1].min(q[1]) - r[0].max(q[0])).min(r[3].min(q[3]) - r[2].max(q[2]));
                assert!(x.pos[1] != y.pos[1] || overlap < 1e-4, "{x:?} overlaps {y:?}");
            }
        }
        assert!(wall(&input(3, 0), &[pt(0.0, 0.0), pt(2.0, 0.0), pt(2.0, 0.3)], &[]).is_none());
    }

    #[test]
    fn same_seed_same_bytes_and_bad_input_is_null() {
        let mut bytes = Vec::new();
        let head = input(2, 0);
        bytes.extend_from_slice(unsafe { core::slice::from_raw_parts((&raw const head).cast::<u8>(), size_of::<WallIn>()) });
        for p in [pt(0.0, 0.0), pt(2.0, 0.0)] {
            bytes.extend_from_slice(&p.x.to_le_bytes());
            bytes.extend_from_slice(&p.z.to_le_bytes());
        }
        let run = |bytes: &[u8]| unsafe {
            let out = job_procgen_bricks(bytes.as_ptr(), bytes.len());
            if out.is_null() {
                return None;
            }
            let len = out.cast::<u32>().read() as usize;
            let b = core::slice::from_raw_parts(out.add(JOB_HEADER), len).to_vec();
            heph_free(out, JOB_HEADER + len, 16);
            Some(b)
        };
        let a = run(&bytes).unwrap();
        assert_eq!(a.len(), 68 * size_of::<Brick>());
        assert_eq!(Some(a), run(&bytes));
        assert!(run(&bytes[..bytes.len() - 1]).is_none());
        assert!(unsafe { job_procgen_bricks(core::ptr::null(), 0) }.is_null());
        let p = [pt(0.0, 0.0), pt(1e6, 0.0)];
        assert!(wall(&input(2, 0), &p, &[]).is_none());
        assert!(wall(&WallIn { jitter: 2.0, ..input(2, 0) }, &p[..1], &[]).is_none());
        assert_ne!(wall(&WallIn { seed: 8, ..input(2, 0) }, &[pt(0.0, 0.0), pt(2.0, 0.0)], &[]), wall(&input(2, 0), &[pt(0.0, 0.0), pt(2.0, 0.0)], &[]));
    }
}
