"""One long-lived Python for all jobs of the mage, so that the slow imports and compiled code are paid for once.

Job files are work/tmp/jobs/<number>_<name>.py; each is run once, its output goes to the same name with .out,
and an empty file with .done says that it is finished. A file called stop ends the worker.
"""
import os, sys, time, io, glob, importlib, traceback, contextlib
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
sys.path.insert(0, r"D:\snowball-mage\blender")
JOBS = r"D:\snowball-mage\shots\mage\work\tmp\jobs"
ORDER = ["mage_fast", "mage_lib", "mage_skel", "mage_model", "mage_pose", "mage_anim", "mage_glb", "mage_look", "mage_paint", "mage_check"]
seen = {}


def fresh():
    """Load the modules whose files changed, and everything after them."""
    dirty = False
    for n in ORDER:
        p = os.path.join(r"D:\snowball-mage\blender", n + ".py")
        if not os.path.exists(p):
            continue
        m = os.path.getmtime(p)
        if n in sys.modules:
            if dirty or seen.get(n) != m:
                importlib.reload(sys.modules[n])
                dirty = True
        else:
            importlib.import_module(n)
        seen[n] = m


class Tee(io.TextIOBase):
    def __init__(s, f):
        s.f = f

    def write(s, t):
        s.f.write(t)
        s.f.flush()
        return len(t)


def waiting():
    return sorted(j for j in glob.glob(JOBS + r"\*.py") if not os.path.exists(j[:-3] + ".done"))


if __name__ == "__main__":
    os.makedirs(JOBS, exist_ok=True)
    keep = {}
    last = time.time()
    while time.time() - last < 3 * 3600 and not os.path.exists(JOBS + r"\stop"):
        js = waiting()
        if not js:
            time.sleep(0.15)
            continue
        j = js[0]
        b = j[:-3]
        with open(b + ".out", "w", encoding="utf-8") as f, contextlib.redirect_stdout(Tee(f)), contextlib.redirect_stderr(Tee(f)):
            t = time.time()
            try:
                for k in range(40):                       # a fresh file may be held by a scanner for a moment
                    try:
                        src = open(j, encoding="utf-8").read()
                        break
                    except PermissionError:
                        time.sleep(0.1)
                fresh()
                exec(compile(src, j, "exec"), {"__name__": "job", "keep": keep})
            except BaseException:
                traceback.print_exc()
            print(f"[{time.time() - t:.1f} s]")
        open(b + ".done", "w").close()
        last = time.time()
