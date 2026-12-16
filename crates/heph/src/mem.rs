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
