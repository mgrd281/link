# python3 pages-diff.py <before> <after> [<folder for marked pictures>]: which pages differ, where, and by how much.
# Two heights: rows are matched first, so a page that is 8 px shorter from one place on shows that place, not everything under it.
import os, sys
from PIL import Image, ImageChops
import numpy as np, difflib
a, b = sys.argv[1:3]; marked = sys.argv[3] if len(sys.argv) > 3 else None
same = diff = 0
names = sorted(set(os.listdir(a)) | set(os.listdir(b)))
for n in names:
    if not n.endswith(".png"): continue
    if not (os.path.exists(f"{a}/{n}") and os.path.exists(f"{b}/{n}")): print("ONLY ONE SIDE", n); diff += 1; continue
    x, y = (np.asarray(Image.open(f"{p}/{n}").convert("RGB")).astype(int) for p in (a, b))
    if x.shape == y.shape:
        d = np.abs(x - y).max(axis=2) > 8
        if d.sum() <= 20: same += 1; continue
        ys = np.where(d.any(axis=1))[0]
        blocks = []; start = prev = ys[0]
        for v in ys[1:]:
            if v - prev > 24: blocks.append((start, prev)); start = v
            prev = v
        blocks.append((start, prev))
        text = f"{int(d.sum())} px at y " + ", ".join(f"{s}-{e}" for s, e in blocks[:8])
    elif x.shape[1] != y.shape[1]: text = f"width {x.shape[1]} -> {y.shape[1]}"; blocks = []
    else:
        rows = lambda im: [hash(r.tobytes()) for r in im]
        ops = [o for o in difflib.SequenceMatcher(None, rows(x), rows(y), autojunk=False).get_opcodes() if o[0] != "equal"]
        blocks = [(o[3], max(o[4], o[3] + 2)) for o in ops]
        text = f"height {x.shape[0]} -> {y.shape[0]}; rows " + ", ".join(f"{o[1]}-{o[2]} became {o[3]}-{o[4]}" for o in ops[:6]) + (f" and {len(ops) - 6} more" if len(ops) > 6 else "")
    diff += 1; print(f"{n[:-4]}: {text}")
    if marked:
        os.makedirs(marked, exist_ok=True); im = Image.open(f"{b}/{n}").convert("RGB")
        from PIL import ImageDraw
        for s, e in blocks: ImageDraw.Draw(im).rectangle([0, max(0, s - 2), im.width - 1, min(im.height - 1, e + 2)], outline=(200, 0, 0), width=2)
        im.save(f"{marked}/{n}")
print(f"{same} the same, {diff} different")
sys.exit(1 if diff else 0)
