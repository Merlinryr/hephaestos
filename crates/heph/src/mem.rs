use std::alloc::{Layout, alloc, dealloc};
use std::ptr::null_mut;

/// Returns null on a zero size or an invalid alignment.
#[unsafe(no_mangle)]
pub extern "C" fn heph_alloc(size: usize, align: usize) -> *mut u8 {
    match Layout::from_size_align(size, align) {
        Ok(l) if l.size() > 0 => unsafe { alloc(l) },
        _ => null_mut(),
    }
}

/// # Safety
/// `ptr` must come from `heph_alloc` with the same `size` and `align`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn heph_free(ptr: *mut u8, size: usize, align: usize) {
    if let Ok(l) = Layout::from_size_align(size, align)
        && !ptr.is_null()
        && l.size() > 0
    {
        unsafe { dealloc(ptr, l) }
    }
}

/// Job output header: the payload byte length as `u32`, padded to 16 so the payload keeps schema alignment.
pub const JOB_HEADER: usize = 16;

/// Reads a schema struct from job input. `None` when the input is too short.
///
/// # Safety
/// `ptr` must be readable for `len` bytes.
pub unsafe fn job_input<T: Copy>(ptr: *const u8, len: usize) -> Option<T> {
    (!ptr.is_null() && len >= size_of::<T>()).then(|| unsafe { ptr.cast::<T>().read_unaligned() })
}

/// Copies `items` behind a `JOB_HEADER` and returns the header pointer (null on allocation failure).
/// The caller frees it with `heph_free(ptr, JOB_HEADER + len, 16)`.
pub fn job_output<T: Copy>(items: &[T]) -> *mut u8 {
    let len = size_of_val(items);
    let p = heph_alloc(JOB_HEADER + len, 16);
    if !p.is_null() {
        unsafe {
            p.cast::<u32>().write(len as u32);
            core::ptr::copy_nonoverlapping(items.as_ptr().cast::<u8>(), p.add(JOB_HEADER), len);
        }
    }
    p
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::layout::Transform;

    #[test]
    fn alloc_roundtrip() {
        assert!(heph_alloc(0, 4).is_null());
        assert!(heph_alloc(8, 3).is_null());
        let size = size_of::<Transform>();
        let p = heph_alloc(size, align_of::<Transform>());
        assert!(!p.is_null() && p as usize % 16 == 0);
        unsafe {
            crate::heph_debug_transform(p.cast());
            assert_eq!(*p.cast::<Transform>(), crate::DEBUG_TRANSFORM);
            heph_free(p, size, 16);
        }
    }
}
