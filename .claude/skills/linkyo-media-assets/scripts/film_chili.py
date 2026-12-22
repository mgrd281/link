"""
film_chili.py - the film that opens "Massagen & Preise" on Chili Massage's preview: a 14.6 s silent 4:5 loop
(mastered at 1080 x 1350, shipped at 720 x 900, 24 fps) cut from four Mixkit clips (Mixkit Stock Video Free
License, each clip page's badge read):
  candles (41741) -> hands knead an oiled shoulder (4744) -> one hand glides up the back (4744)
  -> rolled towels in a wooden rack (43230) -> one flame in a glass votive (41731) -> back to the candles
The page showed it as an image block with a moving picture (frame 0 is the still), labelled "Symbolvideo", until
22 Dec 2026, when three short clips took its place (clips_chili.py, which imports this file's LOOK); the film left the
page and the repository then, and this recipe stays as the worked example of a film.

Sources: <srcroot>/<id>/<file>, the files Mixkit serves at https://assets.mixkit.co/videos/<id>/<file>
(SOURCES below lists each clip's page and file; film_chili.sh fetches them). Every value that shapes the film
lives in SHOTS / ORDER / LOOK. Needs ffmpeg/ffprobe 6 and python3 with numpy (and Pillow for look/faces/check).

usage (run with python3 -I; film_chili.sh runs the steps in order):
  python3 -I film_chili.py prep   <srcroot> <workdir> [shot ...]   decode, crop 4:5, push in -> <workdir>/<shot>.npy
  python3 -I film_chili.py look   <workdir> <outdir> [shot ...]    raw-over-graded review tiles of prepared shots
  python3 -I film_chili.py faces  <workdir> <outdir> <shot> <step> every <step>-th frame of a shot, for a content check
  python3 -I film_chili.py master <workdir> <master.mkv>           grade, dissolve ring, grain -> lossless yuv420p master
  python3 -I film_chili.py check  <film.mp4> <outdir>              edge luma, seam SSIM, keyframes, sheet, frames
  python3 -I film_chili.py still  <master.mkv> <still.jpg>         the page's still: the master's frame 0, JPEG q85
"""
import sys, os, json, subprocess, math
import numpy as np

W, H, FPS = 1080, 1350, 24  # the master; the page gets the film scaled to 720 x 900 (film_chili.sh, step 3)
D = 24                      # cross-dissolve length in frames (1.0 s)
TOWEL_LEN = 72              # v2: towels trimmed from 86 to 72 frames so the flame arrives sooner

# Source regions are in source pixels: (x, y, w, h) with w:h = 4:5.  'pan' moves x per output frame.
# 'push' is the total push-in over the shot (0.03 = 3 %), 'anchor' the point (fractions of the region)
# that stays fixed while pushing in.  'start' is a source frame number, 'length' output frames; every
# source frame becomes one output frame at 24 fps (4744 is 29.97 fps, so it plays at 0.8x: real slow motion,
# no interpolation).
SHOTS = {
    # 1 atmosphere: a forest of pillar candles on a dark floor, slow drift
    'candles': dict(src='41741/41741-1080.mp4', start=30, length=120, region=(0, 170, 1080, 1350),
                    push=0.035, anchor=(0.5, 0.45),
                    # v2: a neutral-preserving mix lends red to green, so the terracotta wax reads cream-amber
                    bal=dict(black=0.08, gain=6.6, mix=((1, 0, 0), (0.07, 0.93, 0), (0, 0, 1)),
                             wb=(0.50, 1.0, 0.95), sat=0.66)),
    # 2 the treatment: both hands knead the oiled shoulder blade (hands and forearms only)
    'hands':   dict(src='4744/4744-2160.mp4', start=0, length=99, region=(180, 540, 1296, 1620),
                    push=0.03, anchor=(0.45, 0.55),
                    bal=dict(gain=1.10, wb=(0.95, 1.0, 1.04), sat=0.90, calm=0.6)),
    # 3 one hand glides slowly up the oiled back (client face down: back of the head only)
    # v2: window moved 160 px left (more hand and oil, less head) and its bottom raised to source y 1740, so the
    # client's fingertips and the table gap (y >= ~1785) never enter; its top at y 400 keeps the white sleeve
    # (y <= ~390 at x < 1960, frames 245-262) out.
    'glide':   dict(src='4744/4744-2160.mp4', start=180, length=92, region=(1840, 400, 1072, 1340),
                    push=0.03, anchor=(0.45, 0.6),
                    bal=dict(gain=1.10, wb=(0.95, 1.0, 1.04), sat=0.90, calm=0.6)),
    # 4 detail: rolled towels in a dark wooden rack, the crop follows the rack's slide
    'towels':  dict(src='43230/43230-2160.mp4', start=108, length=TOWEL_LEN, region=(2398, 150, 1040, 1300),
                    pan=-10.4, push=0.03, anchor=(0.5, 0.5),
                    # v2: regraded from grey-olive to cream-amber terry on umber wood, deeper blacks, softer pile
                    bal=dict(black=0.05, gain=0.47, wb=(1.75, 1.0, 0.48), sat=1.10, soft=0.45)),
    # 5 back to the atmosphere: one flame in a glass votive, macro, then the ring closes on shot 1
    'flame':   dict(src='41731/41731-1080.mp4', start=60, length=88, region=(60, 0, 864, 1080),
                    push=0.03, anchor=(0.45, 0.5),
                    # v2: the deep red wax band pulled to amber with the same mix as the candles
                    bal=dict(black=0.11, gain=0.85, mix=((1, 0, 0), (0.07, 0.93, 0), (0, 0, 1)),
                             wb=(0.76, 1.0, 1.0), sat=0.66)),
    # tested and left out: amber dropper bottles on light pine (Mixkit 2798) read as a daylight soap workshop
}
ORDER = ['candles', 'hands', 'glide', 'towels', 'flame']

# Where each clip comes from: its page (read the licence badge there) and the file film_chili.sh fetches into
# <srcroot>/<id>/. Mixkit serves a clip at https://assets.mixkit.co/videos/<id>/<file>.
SOURCES = {
    '41741': ('https://mixkit.co/free-stock-video/very-large-and-very-small-candles-lit-in-the-dark-41741/', '41741-1080.mp4'),
    '4744': ('https://mixkit.co/free-stock-video/masseur-giving-a-massage-in-a-spa-4744/', '4744-2160.mp4'),
    '43230': ('https://mixkit.co/free-stock-video/barber-towel-rack-43230/', '43230-2160.mp4'),
    '41731': ('https://mixkit.co/free-stock-video/a-persons-hand-accommodating-small-candles-41731/', '41731-1080.mp4'),
}

LOOK = dict(
    # gentle filmic S: (in, out) control points of a monotone curve, applied per channel in gamma space
    curve=[(0.0, 0.024), (0.05, 0.050), (0.16, 0.145), (0.42, 0.435), (0.72, 0.760), (0.90, 0.905), (1.0, 0.960)],
    shadow_tint=(0.010, 0.002, -0.008),     # warm umber in the shadows
    high_tint=(0.020, 0.003, -0.022),       # cream-amber highlights
    sat=0.96,
    glow=0.30, glow_from=0.40, glow_width=9,   # halation around flames and lit skin (width in 1/5-res px)
    vignette=0.20,
    grain=1.0 / 255.0,                      # luma grain sigma (mid-tones), also dithers the 8-bit output
)

FFMPEG = 'ffmpeg'


# ---------------------------------------------------------------- resampling
def cubic(x, a=-0.5):
    x = np.abs(x)
    return np.where(x < 1, (a + 2) * x**3 - (a + 3) * x**2 + 1,
                    np.where(x < 2, a * x**3 - 5 * a * x**2 + 8 * a * x - 4 * a, 0.0))


def weights(n_out, n_src, x0, w):
    """dense (n_out, n_src) matrix that samples source span [x0, x0+w) into n_out pixels (Catmull-Rom,
    antialiased when shrinking)."""
    k = w / n_out
    sup = max(k, 1.0)
    centers = x0 + (np.arange(n_out) + 0.5) * k - 0.5
    r = 2 * sup
    taps = int(math.ceil(2 * r)) + 2
    j0 = np.floor(centers - r).astype(np.int64)
    js = j0[:, None] + np.arange(taps)[None, :]
    wt = cubic((js - centers[:, None]) / sup)
    js = np.clip(js, 0, n_src - 1)
    M = np.zeros((n_out, n_src), np.float64)
    rows = np.repeat(np.arange(n_out), taps)
    np.add.at(M, (rows, js.ravel()), wt.ravel())
    M /= M.sum(1, keepdims=True)
    return M.astype(np.float32)


def shot_regions(s):
    x, y, w, h = s['region']
    L = s['length']
    pan = s.get('pan', 0.0)
    ax, ay = s.get('anchor', (0.5, 0.5))
    out = []
    for i in range(L):
        z = 1.0 + s['push'] * i / (L - 1)
        bx = x + pan * i
        nw, nh = w / z, h / z
        nx = bx + ax * (w - nw)
        ny = y + ay * (h - nh)
        out.append((nx, ny, nw, nh))
    return out


def prep(srcroot, workdir, names):
    os.makedirs(workdir, exist_ok=True)
    for name in names:
        s = SHOTS[name]
        regs = shot_regions(s)
        bx0 = int(math.floor(min(r[0] for r in regs))) - 4
        by0 = int(math.floor(min(r[1] for r in regs))) - 4
        bx1 = int(math.ceil(max(r[0] + r[2] for r in regs))) + 4
        by1 = int(math.ceil(max(r[1] + r[3] for r in regs))) + 4
        src = os.path.join(srcroot, s['src'])
        sw, sh = probe_size(src)
        bx0, by0 = max(0, bx0) & ~1, max(0, by0) & ~1
        bx1, by1 = min(sw, bx1), min(sh, by1)
        bw, bh = (bx1 - bx0) & ~1, (by1 - by0) & ~1
        L = s['length']
        vf = (f"select='between(n,{s['start']},{s['start'] + L - 1})',crop={bw}:{bh}:{bx0}:{by0},"
              "scale=in_color_matrix=bt709:in_range=tv:out_range=pc:flags=spline+accurate_rnd+full_chroma_int+full_chroma_inp,"
              "format=rgb48le")
        cmd = [FFMPEG, '-v', 'error', '-i', src, '-vf', vf, '-fps_mode', 'passthrough', '-frames:v', str(L),
               '-f', 'rawvideo', '-']
        p = subprocess.Popen(cmd, stdout=subprocess.PIPE)
        fb = bw * bh * 3 * 2
        out = np.lib.format.open_memmap(os.path.join(workdir, name + '.npy'), mode='w+', dtype=np.float16,
                                        shape=(L, H, W, 3))
        for i in range(L):
            buf = p.stdout.read(fb)
            if len(buf) < fb:
                raise SystemExit(f'{name}: only {i} frames decoded')
            img = np.frombuffer(buf, '<u2').reshape(bh, bw, 3).astype(np.float32) / 65535.0
            rx, ry, rw, rh = regs[i]
            Wy = weights(H, bh, ry - by0, rh)
            Wx = weights(W, bw, rx - bx0, rw)
            t = Wy @ img.reshape(bh, bw * 3)
            t = t.reshape(H, bw, 3).transpose(0, 2, 1).reshape(H * 3, bw) @ Wx.T
            out[i] = np.clip(t.reshape(H, 3, W).transpose(0, 2, 1), 0, 1).astype(np.float16)
        p.stdout.close(); p.wait()
        out.flush(); del out
        print(json.dumps(dict(shot=name, frames=L, box=[bx0, by0, bw, bh], first=regs[0], last=regs[-1])))


def probe_size(src):
    o = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height',
                        '-of', 'csv=p=0', src], capture_output=True, text=True).stdout.strip().split(',')
    return int(o[0]), int(o[1])


# ---------------------------------------------------------------- grade
def pchip_lut(points, n=4096):
    xs = np.array([p[0] for p in points]); ys = np.array([p[1] for p in points])
    h = np.diff(xs); d = np.diff(ys) / h
    m = np.zeros_like(ys)
    for k in range(1, len(xs) - 1):
        if d[k - 1] * d[k] > 0:
            w1, w2 = 2 * h[k] + h[k - 1], h[k] + 2 * h[k - 1]
            m[k] = (w1 + w2) / (w1 / d[k - 1] + w2 / d[k])
    m[0], m[-1] = d[0], d[-1]
    x = np.linspace(0, 1, n)
    k = np.clip(np.searchsorted(xs, x) - 1, 0, len(xs) - 2)
    t = (x - xs[k]) / h[k]
    h00 = 2 * t**3 - 3 * t**2 + 1; h10 = t**3 - 2 * t**2 + t; h01 = -2 * t**3 + 3 * t**2; h11 = t**3 - t**2
    return (h00 * ys[k] + h10 * h[k] * m[k] + h01 * ys[k + 1] + h11 * h[k] * m[k + 1]).astype(np.float32)


LUT = None
VIG = None


def luma(img):
    return img[..., 0] * 0.2126 + img[..., 1] * 0.7152 + img[..., 2] * 0.0722


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


UP = None


def box3(a, w, axis):
    """three passes of a box blur of odd width w along an axis (close to a gaussian), edges replicated"""
    r = w // 2
    for _ in range(3):
        pad = [(0, 0)] * a.ndim
        pad[axis] = (r + 1, r)
        c = np.cumsum(np.pad(a, pad, mode='edge'), axis=axis, dtype=np.float64)
        hi = np.take(c, np.arange(w, w + a.shape[axis]), axis=axis)
        lo = np.take(c, np.arange(0, a.shape[axis]), axis=axis)
        a = ((hi - lo) / w).astype(np.float32)
    return a


def glow(x):
    """halation: the brighter parts, blurred wide and screened back over the picture"""
    global UP
    f = 5
    h, w = H // f, W // f
    if UP is None:
        UP = (weights(H, h, 0, h), weights(W, w, 0, w))
    y = luma(x)[..., None]
    src = x * smooth(LOOK['glow_from'], 1.0, y)
    small = src.reshape(h, f, w, f, 3).mean((1, 3))
    small = box3(box3(small, LOOK['glow_width'], 0), LOOK['glow_width'], 1)
    t = UP[0] @ small.reshape(h, w * 3)
    g = (t.reshape(H, w, 3).transpose(0, 2, 1).reshape(H * 3, w) @ UP[1].T).reshape(H, 3, W).transpose(0, 2, 1)
    g = np.clip(g, 0, 1) * LOOK['glow']
    return x + g - x * g


def calm(x, k):
    """softens fine dark brown marks on lit skin (the scrub streaks): where a pixel is darker than its
    ~15 px neighbourhood and sits in the mid-tone warm skin range, pull it part of the way back up and take
    some of its saturation.  Larger shapes (the hands, the shadow between arm and back) are wider than the
    blur and barely change."""
    f = 5
    h, w = H // f, W // f
    global UP
    if UP is None:
        UP = (weights(H, h, 0, h), weights(W, w, 0, w))
    small = x.reshape(h, f, w, f, 3).mean((1, 3))
    small = box3(box3(small, 3, 0), 3, 1)
    t = UP[0] @ small.reshape(h, w * 3)
    b = (t.reshape(H, w, 3).transpose(0, 2, 1).reshape(H * 3, w) @ UP[1].T).reshape(H, 3, W).transpose(0, 2, 1)
    yb = luma(b)
    y = luma(x)
    dark = np.clip((yb - y) / np.maximum(yb, 1e-3), 0, 1)          # how much darker than the surround
    skin = smooth(0.05, 0.12, yb) * (1 - smooth(0.60, 0.85, yb))
    warm = np.clip((b[..., 0] - b[..., 2]) / np.maximum(b[..., 0], 1e-3) * 2.5, 0, 1)
    m = (k * skin * warm * smooth(0.0, 0.15, dark))[..., None]
    return x + m * (b - x)


def grade(img, bal):
    global LUT, VIG
    if LUT is None:
        LUT = pchip_lut(LOOK['curve'])
        yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
        r = np.sqrt(((xx - W / 2) / (W / 2)) ** 2 + ((yy - H * 0.47) / (H / 2)) ** 2) / math.sqrt(2)
        VIG = (1.0 - LOOK['vignette'] * smooth(0.30, 1.0, r) ** 1.4).astype(np.float32)
    x = img.astype(np.float32)
    # source black point (milky blacks in some clips), then exposure + white balance in linear light
    b = bal.get('black', 0.0)
    if b:
        x = np.clip((x - b) / (1 - b), 0, 1)
    lin = np.power(x, 2.2)
    if 'mix' in bal:                     # neutral-preserving channel mix (rows sum to 1): moves hues, keeps greys
        lin = lin @ np.array(bal['mix'], np.float32).T
        lin = np.clip(lin, 0, None)
    lin = lin * (np.array(bal['wb'], np.float32) * bal['gain'])
    x = np.power(np.clip(lin, 0, None), 1 / 2.2)
    y = luma(x)[..., None]
    x = y + (x - y) * bal['sat']
    if bal.get('calm'):
        x = calm(x, bal['calm'])
    if bal.get('soft'):                  # a light full-resolution blur mixed in: calms fine fraying in terry pile
        k = bal['soft']
        x = x * (1 - k) + box3(box3(x, 3, 0), 3, 1) * k
    # soft highlight roll-off before the curve so flames keep their colour gradient
    x = np.where(x > 0.85, 0.85 + 0.15 * np.tanh((x - 0.85) / 0.15), x)
    x = np.clip(x, 0, 1)
    # look: curve, split tone, saturation, vignette
    x = LUT[(x * 4095).astype(np.int32)]
    y = luma(x)
    sh = (1 - smooth(0.02, 0.45, y))[..., None]
    hi = smooth(0.45, 0.95, y)[..., None]
    x = x + sh * np.array(LOOK['shadow_tint'], np.float32) + hi * np.array(LOOK['high_tint'], np.float32)
    y = luma(x)[..., None]
    x = y + (x - y) * LOOK['sat']
    if LOOK.get('glow'):
        x = glow(np.clip(x, 0, 1))
    x = x * VIG[..., None]
    return np.clip(x, 0, 1)


# ---------------------------------------------------------------- assembly
def ring(order):
    lens = [SHOTS[n]['length'] for n in order]
    starts, t = [], 0
    for L in lens:
        starts.append(t); t += L - D
    return lens, starts, t            # t = period = film length in frames


def ease(u):
    return u * u * (3 - 2 * u)


def frame_mix(f, order, lens, starts, P):
    t = (f + D) % P
    parts = []
    for k, name in enumerate(order):
        for tt in (t, t + P):
            i = tt - starts[k]
            if 0 <= i < lens[k]:
                w = 1.0
                if i < D:
                    w *= ease((i + 0.5) / D)
                if i >= lens[k] - D:
                    w *= 1 - ease((i - (lens[k] - D) + 0.5) / D)
                parts.append((name, i, w))
    return parts


def to_yuv420(rgb, rng):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    cb = (b - y) / 1.8556
    cr = (r - y) / 1.5748
    Y = 16 + 219 * y
    Cb = 128 + 224 * cb
    Cr = 128 + 224 * cr
    Cb = Cb.reshape(H // 2, 2, W // 2, 2).mean((1, 3))
    Cr = Cr.reshape(H // 2, 2, W // 2, 2).mean((1, 3))
    q = lambda a, lo, hi: np.clip(np.floor(a + rng.random(a.shape, np.float32)), lo, hi).astype(np.uint8)
    return q(Y, 16, 235), q(Cb, 16, 240), q(Cr, 16, 240)


def master(workdir, out, order=None):
    order = order or ORDER
    lens, starts, P = ring(order)
    arrs = {n: np.load(os.path.join(workdir, n + '.npy'), mmap_mode='r') for n in order}
    rng = np.random.default_rng(20261219)
    cmd = [FFMPEG, '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', f'{W}x{H}', '-r', str(FPS),
           '-i', '-', '-c:v', 'ffv1', '-level', '3', '-color_primaries', 'bt709', '-color_trc', 'bt709',
           '-colorspace', 'bt709', '-color_range', 'tv', out]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    plan = []
    for f in range(P):
        parts = frame_mix(f, order, lens, starts, P)
        acc = np.zeros((H, W, 3), np.float32)
        for name, i, w in parts:
            acc += w * grade(arrs[name][i], SHOTS[name]['bal'])
        tot = sum(w for _, _, w in parts)
        acc /= tot
        # grain: soft, luma-only, strongest in the mid-tones
        g = rng.standard_normal((H // 2 + 1, W // 2 + 1), np.float32)
        g = (g[:-1, :-1] + g[1:, :-1] + g[:-1, 1:] + g[1:, 1:]) * 0.5
        g = np.repeat(np.repeat(g, 2, 0), 2, 1)[:H, :W]
        yv = luma(acc)
        amp = LOOK['grain'] * (0.35 + 2.6 * yv * (1 - yv))
        acc = np.clip(acc + (g * amp)[..., None], 0, 1)
        Y, U, V = to_yuv420(acc, rng)
        p.stdin.write(Y.tobytes()); p.stdin.write(U.tobytes()); p.stdin.write(V.tobytes())
        plan.append([(n, int(i), round(float(w), 4)) for n, i, w in parts])
    p.stdin.close(); p.wait()
    with open(out + '.plan.json', 'w') as fh:
        json.dump(dict(order=order, lens=lens, starts=starts, period=P, dissolve=D, frames=plan), fh)
    print(json.dumps(dict(master=out, frames=P, seconds=P / FPS, order=order, lens=lens)))


# ---------------------------------------------------------------- review
def look(workdir, outdir, names):
    from PIL import Image
    os.makedirs(outdir, exist_ok=True)
    for name in names:
        a = np.load(os.path.join(workdir, name + '.npy'), mmap_mode='r')
        L = a.shape[0]
        idx = [0, L // 3, 2 * L // 3, L - 1]
        tiles = []
        for i in idx:
            raw = np.clip(a[i].astype(np.float32), 0, 1)
            gr = grade(a[i], SHOTS[name]['bal'])
            tiles.append(np.concatenate([raw, gr], 0))
        im = np.concatenate(tiles, 1)
        Image.fromarray((im * 255 + 0.5).astype(np.uint8)).resize((im.shape[1] // 3, im.shape[0] // 3),
                                                                  Image.LANCZOS).save(
            os.path.join(outdir, f'look_{name}.jpg'), quality=90)


def faces(workdir, outdir, name, step):
    """every <step>-th prepared frame of a shot, tiled small, for a frame-by-frame content check"""
    from PIL import Image, ImageDraw
    os.makedirs(outdir, exist_ok=True)
    a = np.load(os.path.join(workdir, name + '.npy'), mmap_mode='r')
    L = a.shape[0]
    idx = list(range(0, L, step)) + ([L - 1] if (L - 1) % step else [])
    tw, th = 216, 270
    cols = 8
    rows = (len(idx) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * tw, rows * th))
    d = ImageDraw.Draw(sheet)
    for k, i in enumerate(idx):
        im = Image.fromarray((np.clip(a[i].astype(np.float32), 0, 1) * 255).astype(np.uint8)).resize((tw, th),
                                                                                                    Image.LANCZOS)
        x, y = (k % cols) * tw, (k // cols) * th
        sheet.paste(im, (x, y)); d.rectangle([x, y, x + 34, y + 14], fill=(0, 0, 0)); d.text((x + 2, y + 1), str(i),
                                                                                             fill=(255, 255, 0))
    sheet.save(os.path.join(outdir, f'every{step}_{name}.jpg'), quality=88)


def yuv_rgb(b, w, h):
    """one limited-range BT.709 yuv420p frame -> an RGB picture"""
    from PIL import Image
    Y = b[:w * h].reshape(h, w).astype(np.float32)
    U = b[w * h:w * h + w * h // 4].reshape(h // 2, w // 2).astype(np.float32)
    V = b[w * h + w * h // 4:].reshape(h // 2, w // 2).astype(np.float32)
    U = np.repeat(np.repeat(U, 2, 0), 2, 1) - 128; V = np.repeat(np.repeat(V, 2, 0), 2, 1) - 128
    Y = (Y - 16) * 255 / 219
    U *= 255 / 224; V *= 255 / 224
    R = Y + 1.5748 * V; G = Y - 0.1873 * U - 0.4681 * V; B = Y + 1.8556 * U
    return Image.fromarray(np.clip(np.stack([R, G, B], -1) + 0.5, 0, 255).astype(np.uint8))


def still(master_file, out):
    """the page's still at the master's full size: its frame 0 (the film's frame 0 before scaling), JPEG q85"""
    raw = subprocess.run([FFMPEG, '-v', 'error', '-i', master_file, '-frames:v', '1', '-f', 'rawvideo',
                          '-pix_fmt', 'yuv420p', '-'], capture_output=True, check=True).stdout
    yuv_rgb(np.frombuffer(raw, np.uint8, W * H * 3 // 2), W, H).save(out, quality=85, optimize=True)


def check(film, outdir):
    """measures the encoded film: edge luma per frame, loop seam SSIM, contact sheet, key frames"""
    from PIL import Image, ImageDraw, ImageFont
    os.makedirs(outdir, exist_ok=True)
    info = json.loads(subprocess.run(['ffprobe', '-v', 'error', '-print_format', 'json', '-show_format', '-show_streams',
                                      film], capture_output=True, text=True).stdout)
    v = [x for x in info['streams'] if x['codec_type'] == 'video'][0]
    has_audio = any(x['codec_type'] == 'audio' for x in info['streams'])
    raw = subprocess.run([FFMPEG, '-v', 'error', '-i', film, '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-'],
                         capture_output=True).stdout
    W, H = v['width'], v['height']      # the film's own size (720 x 900 as shipped), not the master's
    fs = W * H * 3 // 2
    n = len(raw) // fs
    edge = []
    frames = []
    for i in range(n):
        y = np.frombuffer(raw, np.uint8, W * H, i * fs).reshape(H, W).astype(np.float32)
        c = int(round(W * 0.02))
        l, r = y[:, :c].mean(), y[:, -c:].mean()
        edge.append((l, r))
        frames.append(i)
    edge = np.array(edge)
    full = (edge - 16) * 255 / 219            # the same edge luma on a 0-255 full-range scale

    def rgb(i):
        return yuv_rgb(np.frombuffer(raw, np.uint8, fs, i * fs), W, H)

    rgb(0).save(os.path.join(outdir, 'still.jpg'), quality=93)
    fd = os.path.join(outdir, 'per_second')
    os.makedirs(fd, exist_ok=True)
    for sec in range(0, int(n / FPS) + 1):                                     # full-size, one per second
        rgb(min(n - 1, sec * FPS)).save(os.path.join(fd, f't{sec:02d}.jpg'), quality=90)
    rgb(0).save(os.path.join(outdir, 'first.png')); rgb(n - 1).save(os.path.join(outdir, 'last.png'))
    rgb(1).save(os.path.join(outdir, 'second.png'))

    def ssim(a, b):
        o = subprocess.run([FFMPEG, '-v', 'info', '-i', a, '-i', b, '-lavfi', 'ssim', '-f', 'null', '-'],
                           capture_output=True, text=True).stderr
        line = [l for l in o.splitlines() if 'SSIM' in l][-1]
        return float(line.split('All:')[1].split()[0])
    seam = ssim(os.path.join(outdir, 'last.png'), os.path.join(outdir, 'first.png'))
    step = ssim(os.path.join(outdir, 'first.png'), os.path.join(outdir, 'second.png'))
    # consecutive-frame SSIM over the whole film for reference (Y plane)
    o = subprocess.run([FFMPEG, '-v', 'info', '-i', film, '-i', film, '-lavfi',
                        '[1:v]trim=start_frame=1,setpts=PTS-STARTPTS[b];[0:v][b]ssim=stats_file=-', '-f', 'null', '-'],
                       capture_output=True, text=True)
    allv = [float(l.split('All:')[1].split()[0]) for l in o.stdout.splitlines() if 'All:' in l]
    # contact sheet: one frame per second (t = 0, 1, 2, ...)
    secs = list(range(0, int(n / FPS) + 1))
    tw, th = 216, 270
    cols = 8
    rows = (len(secs) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * tw, rows * th), (0, 0, 0))
    d = ImageDraw.Draw(sheet)
    try:
        font = ImageFont.truetype('DejaVuSans-Bold.ttf', 14)
    except OSError:
        font = ImageFont.load_default()
    for k, sec in enumerate(secs):
        i = min(n - 1, sec * FPS)
        im = rgb(i).resize((tw, th), Image.LANCZOS)
        x, y0 = (k % cols) * tw, (k // cols) * th
        sheet.paste(im, (x, y0)); d.rectangle([x, y0, x + 40, y0 + 18], fill=(0, 0, 0))
        d.text((x + 3, y0 + 1), f'{sec}s', fill=(255, 220, 120), font=font)
    sheet.save(os.path.join(outdir, 'sheet.jpg'), quality=90)
    # key frames: the middle of every shot (from the master's plan)
    shots = []
    lens, starts, P = ring(ORDER)
    for k, name in enumerate(ORDER):
        mid = (starts[k] + lens[k] // 2 - D) % P
        pth = os.path.join(outdir, f'frame_{k + 1}_{name}.jpg')
        rgb(mid).save(pth, quality=93); shots.append(pth)
    res = dict(film=film, width=v['width'], height=v['height'], fps=v['r_frame_rate'], frames=n,
               seconds=float(info['format']['duration']), bytes=os.path.getsize(film), audio=has_audio,
               pix_fmt=v['pix_fmt'], profile=v.get('profile'),
               edge_min_tv=round(float(edge.min()), 2), edge_min_full=round(float(full.min()), 2),
               edge_min_frame=int(np.unravel_index(edge.argmin(), edge.shape)[0]),
               seam_ssim_last_first=round(seam, 5), ssim_first_second=round(step, 5),
               consecutive_ssim_min=round(min(allv), 5), consecutive_ssim_median=round(float(np.median(allv)), 5),
               shot_frames=shots)
    # keyframe spacing
    o = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'frame=key_frame,pts_time',
                        '-of', 'csv=p=0', film], capture_output=True, text=True).stdout
    kts = [float(l.split(',')[1]) for l in o.splitlines() if l.startswith('1,')]
    res['keyframe_times'] = kts
    res['max_keyframe_gap'] = round(float(max(np.diff(kts + [res['seconds']]))), 3)
    res['faststart'] = top_boxes(film).index('moov') < top_boxes(film).index('mdat')
    # The gates a film for a page must pass (the media-assets skill, "A licensed real-footage film for one page"):
    # no near-black band at a side (the page shows it to its edges), a seam no harsher than any step inside the film,
    # 720 x 900 and at most 1.2 MB, a keyframe at least every 2 s, faststart, no sound.
    res['gates'] = {name: bool(ok) for name, ok in dict(
        edge_luma_above_8=res['edge_min_full'] > 8,
        seam_no_harsher_than_any_step=res['seam_ssim_last_first'] >= res['consecutive_ssim_min'],
        size_720_x_900=(W, H) == (720, 900),
        at_most_1_2_mb=res['bytes'] <= 1_200_000,
        keyframe_every_2_s=res['max_keyframe_gap'] <= 2.0,
        faststart=res['faststart'],
        silent=not has_audio,
    ).items()}
    with open(os.path.join(outdir, 'check.json'), 'w') as fh:
        json.dump(res, fh, indent=1)
    print(json.dumps(res, indent=1))
    failed = [name for name, ok in res['gates'].items() if not ok]
    if failed:
        raise SystemExit('check failed: ' + ', '.join(failed))


def top_boxes(path):
    """the MP4's top-level box types in file order (faststart: 'moov' before 'mdat')"""
    out = []
    with open(path, 'rb') as fh:
        while True:
            head = fh.read(8)
            if len(head) < 8:
                return out
            size, kind = int.from_bytes(head[:4], 'big'), head[4:].decode('latin1')
            if size == 1:
                size = int.from_bytes(fh.read(8), 'big') - 8
            elif size == 0:
                out.append(kind)
                return out
            out.append(kind)
            fh.seek(size - 8, 1)


if __name__ == '__main__':
    cmd = sys.argv[1]
    if cmd == 'sources':                 # <id> <page> <file>, one clip a line, for film_chili.sh
        for cid, (page, name) in SOURCES.items():
            print(cid, page, name)
    elif cmd == 'prep':
        prep(sys.argv[2], sys.argv[3], sys.argv[4:] or ORDER)
    elif cmd == 'look':
        look(sys.argv[2], sys.argv[3], sys.argv[4:] or ORDER)
    elif cmd == 'faces':
        faces(sys.argv[2], sys.argv[3], sys.argv[4], int(sys.argv[5]))
    elif cmd == 'check':
        check(sys.argv[2], sys.argv[3])
    elif cmd == 'still':
        still(sys.argv[2], sys.argv[3])
    elif cmd == 'master':
        master(sys.argv[2], sys.argv[3], sys.argv[4:] or None)
    else:
        raise SystemExit('unknown command ' + cmd)
