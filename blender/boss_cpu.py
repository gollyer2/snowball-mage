"""Import this before numpy in every script of mine that runs outside Blender. Two things, for this process only:
- numpy's BLAS stays single-threaded (it reserves 0.8 GB per process otherwise);
- Windows files background programs under "eco" and squeezes them all onto the small cores: opt out and use the big ones,
  at a priority below that of the person's own programs."""
import os
import sys

os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("NUMBA_NUM_THREADS", "12")
try:
    if "blender" in os.path.basename(sys.executable or "").lower() or "bpy" in sys.modules:
        raise RuntimeError("inside Blender: leave it alone")
    import ctypes
    from ctypes import wintypes

    class _Throttle(ctypes.Structure):
        _fields_ = [("Version", wintypes.ULONG), ("ControlMask", wintypes.ULONG), ("StateMask", wintypes.ULONG)]

    _k = ctypes.WinDLL("kernel32", use_last_error=True)
    _k.GetCurrentProcess.restype = wintypes.HANDLE
    _k.SetProcessInformation.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
    _k.SetProcessAffinityMask.argtypes = [wintypes.HANDLE, ctypes.c_size_t]
    _k.SetPriorityClass.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    _h = _k.GetCurrentProcess()
    _s = _Throttle(1, 1, 0)
    eco_off = bool(_k.SetProcessInformation(_h, 4, ctypes.byref(_s), ctypes.sizeof(_s)))
    if os.cpu_count() == 24:
        _k.SetProcessAffinityMask(_h, 0xFFFF)          # the eight big cores, two threads each
    _k.SetPriorityClass(_h, 0x4000)                    # below normal
except Exception:                                      # another system: nothing to do
    eco_off = False
