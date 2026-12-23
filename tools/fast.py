# Runs one program on part of the fast cores: python tools/fast.py node tools/bot.mjs boss 300
# Windows puts everything without a window in front onto the slow cores, where it may wait for ages. Only the program
# started here (and what it starts) is moved, onto 8 of the threads; the rest stays free for whoever sits at the computer.
import ctypes, ctypes.wintypes as w, subprocess, sys
k = ctypes.WinDLL('kernel32', use_last_error=True)
k.GetCurrentProcess.restype = w.HANDLE; k.SetProcessAffinityMask.argtypes = [w.HANDLE, ctypes.c_size_t]
k.SetProcessAffinityMask(k.GetCurrentProcess(), 0xFF00)
sys.exit(subprocess.call(sys.argv[1:], shell=sys.argv[1] in ('npx', 'npm')))
