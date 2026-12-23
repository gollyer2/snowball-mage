# Puts approved draft tiles into the game: python kit_adopt.py wood hay ...
import os
import sys

ROOT = r"D:\snowball-mage"


def overwrite(path, data):
    """Straight into the old file: the game's server keeps it open and allows that, but not a rename."""
    if os.path.exists(path):
        with open(path, "r+b") as f:
            f.write(data)
            f.truncate()
    else:
        with open(path, "wb") as f:
            f.write(data)


if __name__ == "__main__":
    for name in sys.argv[1:]:
        for suf in "nc":
            b = os.path.join(ROOT, "public", "tex", "%s_%s.jpg" % (name, suf))
            overwrite(b, open(os.path.join(ROOT, "shots", "kit", "tex", "%s_%s.jpg" % (name, suf)), "rb").read())
            print(b, os.path.getsize(b))
