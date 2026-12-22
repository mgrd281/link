"""
clips_chili.py - the three short clips that take the film's place on Chili Massage's preview: three silent 9:16 loops
(mastered at 720 x 1280, shipped at 360 x 640, 24 fps), each cut from one Pexels clip (Pexels License, each clip page
read on 2026-12-22; no attribution required, credited in apps/web/src/assets/examples/CREDITS.md all the same):
  chili-clip-stones  hands press two smooth black stones onto an oiled back   (Pexels 6629947, kaboompics)
  chili-clip-oil     warm oil poured from a massage candle into an open palm  (Pexels 6629846, kaboompics)
  chili-clip-calm    a still life: red flower, small bowl, wooden plate, aroma lamp (Pexels 6187882, Tima Miroshnichenko)
They are made for a row of the page's own clips ("shorts" block, poster + motion, as Elijah Buchan's shop clips), each
labelled "Symbolvideo" (the hands are not Chili's). None of them is cut from the old film's Mixkit clips (41741,
4744, 43230, 41731).

Each clip is one shot: a 9:16 crop of the full-resolution source whose centre follows the subject (keyframes, joined
by a monotone cubic so the camera never jolts), a slow push-in (3 %), the shared grade of film_chili.py (its LOOK:
filmic curve, warm split tone, halation, vignette, soft luma grain) after a per-clip balance, and a closed ring: the
shot's last second dissolves (eased) into its first, so the loop has no seam. Frame 0 of the loop is a clean source
frame (no dissolve), and it is the still.

Sources: <srcroot>/<id>/<file>, the files Pexels serves (SOURCES lists each clip's page and file; clips_chili.sh
fetches them with FETCH=1). Every value that shapes a clip lives in CLIPS. Needs ffmpeg/ffprobe 6, python3 with numpy
and Pillow; imports film_chili.py from this folder for the shared look. Disk: prep writes 1.0 to 1.2 GB of float16
frames a clip into the work folder (about 3.4 GB for the three, kept for re-runs of master), master 50 to 60 MB a clip.

usage (run with python3 -I; clips_chili.sh runs the steps in order):
  python3 -I clips_chili.py sources                                  <id> <page> <file> <url>, one clip a line
  python3 -I clips_chili.py preview <srcroot> <outdir> [clip ...]    quick crop sheets (every 0.5 s) before prep
  python3 -I clips_chili.py prep    <srcroot> <workdir> [clip ...]   decode, crop 9:16, push in -> <workdir>/<clip>.npy
  python3 -I clips_chili.py look    <workdir> <outdir> [clip ...]    raw-over-graded review tiles
  python3 -I clips_chili.py master  <workdir> <clip>                 grade, ring dissolve, grain -> <workdir>/<clip>.mkv
  python3 -I clips_chili.py check   <clip.mp4> <outdir>              size, fps, keyframes, seam, faststart, frame sheet
  python3 -I clips_chili.py still   <clip.mp4> <still.jpg>           the mp4's own frame 0, JPEG, and a decoded diff
  python3 -I clips_chili.py key     <clip>  |  period <workdir> <clip>   file key; loop length in frames
"""
import sys, os, json, subprocess, math
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True     # no __pycache__ left in the skill folder
import film_chili as fc  # noqa: E402  (the shared look: grade, halation, grain, dithered yuv420)

W, H, FPS = 720, 1280, 24  # the master; the page gets each clip scaled to 360 x 640 (clips_chili.sh, step 3)
D = 24                     # ring dissolve, frames (1.0 s)
fc.W, fc.H = W, H          # film_chili's grade, glow and yuv functions read the frame size from these

# 'start' is a source frame, 'length' the number of source frames used; every source frame becomes one output frame
# (25 fps sources play at 24 fps: 0.96x, no interpolation). The loop is length - D frames long.
# 'path' keyframes: (clip frame, centre x, centre y) in source pixels; 'width' the crop's width at frame 0 in source
# pixels (height = width * 16 / 9); 'push' the total push-in (0.03 = 3 %) about 'anchor' (fractions of the crop).
CLIPS = {
    # hot stones: two hands press two black basalt stones onto the oiled upper back, sliding slowly down the back;
    # the crop follows the stones (their dark centroid, tracked, as a guide) and its left edge never comes below
    # x 1236, so the client's hair (top left, x < 1200) and the fern tattoo on her upper arm (bottom left, x < 1000)
    # stay out of shot; her head itself only comes into the source after 24 s, past this window
    'stones': dict(src='6629947/6629947-uhd_4096_2160_25fps.mp4', start=50, length=216, width=1080,
                   path=[(0, 1776, 960), (48, 1860, 990), (120, 2373, 1110), (168, 2556, 1170), (215, 2786, 1200)],
                   push=0.03, anchor=(0.5, 0.5),
                   bal=dict(black=0.03, gain=0.64, wb=(1.14, 1.0, 0.76), sat=0.92)),
    # warm oil: a massage candle tips a thin line of warm oil into an open palm; tealights out of focus behind
    'oil':    dict(src='6629846/6629846-uhd_4096_2160_25fps.mp4', start=60, length=216, width=1215,
                   path=[(0, 2590, 1080), (48, 2730, 1080), (108, 2790, 1080), (156, 2720, 1080), (215, 2860, 1080)],
                   push=0.03, anchor=(0.5, 0.45),
                   bal=dict(black=0.02, gain=0.56, wb=(1.08, 1.0, 0.80), sat=0.95)),
    # calm detail: a red flower, a small lacquered bowl and a wooden stick on a wooden plate, the aroma lamp above,
    # dried grass swaying out of focus in front
    'calm':   dict(src='6187882/6187882-uhd_3840_2160_25fps.mp4', start=0, length=184, width=1215,
                   path=[(0, 1740, 1080), (183, 1740, 1080)],
                   push=0.03, anchor=(0.5, 0.5),
                   bal=dict(black=0.03, gain=0.72, mix=((1, 0, 0), (0.07, 0.93, 0), (0, 0, 1)),
                            wb=(1.08, 1.0, 0.84), sat=0.84)),
}
ORDER = ['stones', 'oil', 'calm']
KEYS = {'stones': 'chili-clip-stones', 'oil': 'chili-clip-oil', 'calm': 'chili-clip-calm'}

# Where each clip comes from: its page (read the licence and creator there) and the file clips_chili.sh fetches into
# <srcroot>/<id>/. https://www.pexels.com/download/video/<id>/ redirects to the largest file, the url below.
SOURCES = {
    '6629947': ('https://www.pexels.com/video/using-stones-to-massage-the-back-6629947/',
                '6629947-uhd_4096_2160_25fps.mp4',
                'https://videos.pexels.com/video-files/6629947/6629947-uhd_4096_2160_25fps.mp4'),
    '6629846': ('https://www.pexels.com/video/pouring-massage-into-the-palm-6629846/',
                '6629846-uhd_4096_2160_25fps.mp4',
                'https://videos.pexels.com/video-files/6629846/6629846-uhd_4096_2160_25fps.mp4'),
    '6187882': ('https://www.pexels.com/video/a-wooden-plate-on-the-table-6187882/',
                '6187882-uhd_3840_2160_25fps.mp4',
                'https://videos.pexels.com/video-files/6187882/6187882-uhd_3840_2160_25fps.mp4'),
}

FFMPEG = 'ffmpeg'


# ---------------------------------------------------------------- the crop path
def pchip(xs, ys, x):
    """monotone cubic (Fritsch-Carlson) through (xs, ys), evaluated at x: no overshoot, continuous speed"""
    xs = np.asarray(xs, np.float64); ys = np.asarray(ys, np.float64); x = np.asarray(x, np.float64)
    if len(xs) == 1:
        return np.full_like(x, ys[0])
    h = np.diff(xs); d = np.diff(ys) / h
    m = np.zeros_like(ys)
    for k in range(1, len(xs) - 1):
        if d[k - 1] * d[k] > 0:
            w1, w2 = 2 * h[k] + h[k - 1], h[k] + 2 * h[k - 1]
            m[k] = (w1 + w2) / (w1 / d[k - 1] + w2 / d[k])
    m[0], m[-1] = d[0], d[-1]
    if len(xs) > 2:   # one-sided ends that keep the curve monotone
        m[0] = ((2 * h[0] + h[1]) * d[0] - h[0] * d[1]) / (h[0] + h[1])
        if m[0] * d[0] <= 0: m[0] = 0
        m[-1] = ((2 * h[-1] + h[-2]) * d[-1] - h[-1] * d[-2]) / (h[-1] + h[-2])
        if m[-1] * d[-1] <= 0: m[-1] = 0
    k = np.clip(np.searchsorted(xs, x) - 1, 0, len(xs) - 2)
    t = (x - xs[k]) / h[k]
    h00 = 2 * t**3 - 3 * t**2 + 1; h10 = t**3 - 2 * t**2 + t; h01 = -2 * t**3 + 3 * t**2; h11 = t**3 - t**2
    return h00 * ys[k] + h10 * h[k] * m[k] + h01 * ys[k + 1] + h11 * h[k] * m[k + 1]


def regions(c, sw, sh):
    """the crop (x, y, w, h) in source pixels for every frame of a clip"""
    L = c['length']
    i = np.arange(L)
    fr = [p[0] for p in c['path']]
    cx = pchip(fr, [p[1] for p in c['path']], i)
    cy = pchip(fr, [p[2] for p in c['path']], i)
    w0 = c['width']; h0 = w0 * 16 / 9
    ax, ay = c.get('anchor', (0.5, 0.5))
    out = []
    for k in range(L):
        z = 1.0 + c['push'] * k / (L - 1)
        w, h = w0 / z, h0 / z
        x = cx[k] - w0 / 2 + ax * (w0 - w)
        y = cy[k] - h0 / 2 + ay * (h0 - h)
        x = min(max(x, 0.0), sw - w)
        y = min(max(y, 0.0), sh - h)
        out.append((x, y, w, h))
    return out


def probe_size(src):
    return fc.probe_size(src)


# ---------------------------------------------------------------- quick look at a crop path
def preview(srcroot, outdir, names):
    """every 12th frame of each clip's crop (decoded at a quarter of the source size), tiled small, plus its first
    and last frames side by side: enough to judge the framing before the slow, exact prep"""
    from PIL import Image, ImageDraw
    os.makedirs(outdir, exist_ok=True)
    for name in names:
        c = CLIPS[name]
        src = os.path.join(srcroot, c['src'])
        sw, sh = probe_size(src)
        q = 4
        qw, qh = sw // q, sh // q
        regs = regions(c, sw, sh)
        L = c['length']
        idx = list(range(0, L, 12)) + ([L - 1] if (L - 1) % 12 else [])
        sel = '+'.join(f'eq(n\\,{c["start"] + i})' for i in idx)
        raw = subprocess.run([FFMPEG, '-v', 'error', '-i', src, '-vf', f"select='{sel}',scale={qw}:{qh}",
                              '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
                             capture_output=True, check=True).stdout
        fs = qw * qh * 3
        tw, th = 180, 320
        cols = 10
        rows = (len(idx) + cols - 1) // cols
        sheet = Image.new('RGB', (cols * tw, rows * th))
        d = ImageDraw.Draw(sheet)
        for k, i in enumerate(idx):
            im = Image.frombuffer('RGB', (qw, qh), raw[k * fs:(k + 1) * fs])
            x, y, w, h = regs[i]
            crop = im.crop((x / q, y / q, (x + w) / q, (y + h) / q)).resize((tw, th), Image.LANCZOS)
            px, py = (k % cols) * tw, (k // cols) * th
            sheet.paste(crop, (px, py))
            d.rectangle([px, py, px + 52, py + 14], fill=(0, 0, 0))
            d.text((px + 2, py + 1), f'{i / FPS:.1f}s', fill=(255, 255, 0))
        sheet.save(os.path.join(outdir, f'preview_{name}.jpg'), quality=88)
        print(json.dumps(dict(clip=name, frames=L, loop_s=round((L - D) / FPS, 3), first=[round(v) for v in regs[0]],
                              last=[round(v) for v in regs[-1]])))


# ---------------------------------------------------------------- exact crop
def prep(srcroot, workdir, names):
    os.makedirs(workdir, exist_ok=True)
    for name in names:
        c = CLIPS[name]
        src = os.path.join(srcroot, c['src'])
        sw, sh = probe_size(src)
        regs = regions(c, sw, sh)
        bx0 = int(math.floor(min(r[0] for r in regs))) - 4
        by0 = int(math.floor(min(r[1] for r in regs))) - 4
        bx1 = int(math.ceil(max(r[0] + r[2] for r in regs))) + 4
        by1 = int(math.ceil(max(r[1] + r[3] for r in regs))) + 4
        bx0, by0 = max(0, bx0) & ~1, max(0, by0) & ~1
        bx1, by1 = min(sw, bx1), min(sh, by1)
        bw, bh = (bx1 - bx0) & ~1, (by1 - by0) & ~1
        L = c['length']
        vf = (f"select='between(n,{c['start']},{c['start'] + L - 1})',crop={bw}:{bh}:{bx0}:{by0},"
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
            Wy = fc.weights(H, bh, ry - by0, rh)
            Wx = fc.weights(W, bw, rx - bx0, rw)
            t = Wy @ img.reshape(bh, bw * 3)
            t = t.reshape(H, bw, 3).transpose(0, 2, 1).reshape(H * 3, bw) @ Wx.T
            out[i] = np.clip(t.reshape(H, 3, W).transpose(0, 2, 1), 0, 1).astype(np.float16)
        p.stdout.close(); p.wait()
        out.flush(); del out
        print(json.dumps(dict(clip=name, frames=L, box=[bx0, by0, bw, bh], first=[round(v, 1) for v in regs[0]],
                              last=[round(v, 1) for v in regs[-1]])))


# ---------------------------------------------------------------- review
def look(workdir, outdir, names):
    from PIL import Image
    os.makedirs(outdir, exist_ok=True)
    for name in names:
        a = np.load(os.path.join(workdir, name + '.npy'), mmap_mode='r')
        L = a.shape[0]
        idx = [0, D, L // 2, L - D - 1]
        tiles = []
        for i in idx:
            raw = np.clip(a[i].astype(np.float32), 0, 1)
            gr = fc.grade(a[i], CLIPS[name]['bal'])
            tiles.append(np.concatenate([raw, gr], 0))
        im = np.concatenate(tiles, 1)
        Image.fromarray((im * 255 + 0.5).astype(np.uint8)).resize((im.shape[1] // 2, im.shape[0] // 2),
                                                                  Image.LANCZOS).save(
            os.path.join(outdir, f'look_{name}.jpg'), quality=90)


# ---------------------------------------------------------------- the loop
def ring_parts(f, L):
    """output frame f of a one-shot ring: which shot frames, with which weights. Frame 0 is shot frame D alone;
    the last D output frames dissolve the shot's last second (fading out) into its first (fading in)."""
    P = L - D
    t = (f + D) % P
    parts = []
    for i in (t, t + P):
        if 0 <= i < L:
            w = 1.0
            if i < D:
                w *= fc.ease((i + 0.5) / D)
            if i >= L - D:
                w *= 1 - fc.ease((i - (L - D) + 0.5) / D)
            parts.append((i, w))
    return parts


def master(workdir, name):
    c = CLIPS[name]
    a = np.load(os.path.join(workdir, name + '.npy'), mmap_mode='r')
    L = a.shape[0]
    P = L - D
    out = os.path.join(workdir, name + '.mkv')
    rng = np.random.default_rng(20261222 + ORDER.index(name))
    cmd = [FFMPEG, '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', f'{W}x{H}', '-r', str(FPS),
           '-i', '-', '-c:v', 'ffv1', '-level', '3', '-color_primaries', 'bt709', '-color_trc', 'bt709',
           '-colorspace', 'bt709', '-color_range', 'tv', out]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    plan = []
    for f in range(P):
        parts = ring_parts(f, L)
        acc = np.zeros((H, W, 3), np.float32)
        for i, w in parts:
            acc += w * fc.grade(a[i], c['bal'])
        acc /= sum(w for _, w in parts)
        # grain: soft, luma-only, strongest in the mid-tones (film_chili's)
        g = rng.standard_normal((H // 2 + 1, W // 2 + 1), np.float32)
        g = (g[:-1, :-1] + g[1:, :-1] + g[:-1, 1:] + g[1:, 1:]) * 0.5
        g = np.repeat(np.repeat(g, 2, 0), 2, 1)[:H, :W]
        yv = fc.luma(acc)
        amp = fc.LOOK['grain'] * (0.35 + 2.6 * yv * (1 - yv))
        acc = np.clip(acc + (g * amp)[..., None], 0, 1)
        Y, U, V = fc.to_yuv420(acc, rng)
        p.stdin.write(Y.tobytes()); p.stdin.write(U.tobytes()); p.stdin.write(V.tobytes())
        plan.append([(int(i), round(float(w), 4)) for i, w in parts])
    p.stdin.close(); p.wait()
    with open(out + '.plan.json', 'w') as fh:
        json.dump(dict(clip=name, length=L, period=P, dissolve=D, frames=plan), fh)
    print(json.dumps(dict(master=out, frames=P, seconds=round(P / FPS, 3))))


# ---------------------------------------------------------------- checks and still
def decode(path):
    info = json.loads(subprocess.run(['ffprobe', '-v', 'error', '-print_format', 'json', '-show_format',
                                      '-show_streams', path], capture_output=True, text=True).stdout)
    v = [x for x in info['streams'] if x['codec_type'] == 'video'][0]
    raw = subprocess.run([FFMPEG, '-v', 'error', '-i', path, '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-'],
                         capture_output=True, check=True).stdout
    return info, v, raw


def ssim_y(a, b):
    """SSIM of two luma planes (8x8 windows, the usual constants): enough to compare a seam with the clip's steps"""
    a = a.astype(np.float64); b = b.astype(np.float64)
    h, w = (a.shape[0] // 8) * 8, (a.shape[1] // 8) * 8
    A = a[:h, :w].reshape(h // 8, 8, w // 8, 8); B = b[:h, :w].reshape(h // 8, 8, w // 8, 8)
    ma, mb = A.mean((1, 3)), B.mean((1, 3))
    va, vb = A.var((1, 3)), B.var((1, 3))
    cov = ((A - ma[:, None, :, None]) * (B - mb[:, None, :, None])).mean((1, 3))
    c1, c2 = (0.01 * 255) ** 2, (0.03 * 255) ** 2
    s = ((2 * ma * mb + c1) * (2 * cov + c2)) / ((ma**2 + mb**2 + c1) * (va + vb + c2))
    return float(s.mean())


def check(clip, outdir):
    """measures a shipped clip: size, fps, frames, keyframes, faststart, sound, loop seam against the clip's own
    frame-to-frame steps, edge luma; writes a frame sheet (every 0.5 s), the last and first frames side by side,
    and check.json. Stops on a failed gate."""
    from PIL import Image, ImageDraw
    os.makedirs(outdir, exist_ok=True)
    info, v, raw = decode(clip)
    w, h = v['width'], v['height']
    fs = w * h * 3 // 2
    n = len(raw) // fs
    Y = lambda i: np.frombuffer(raw, np.uint8, w * h, i * fs).reshape(h, w)
    steps = [ssim_y(Y(i), Y(i + 1)) for i in range(n - 1)]
    seam = ssim_y(Y(n - 1), Y(0))
    mad = [float(np.abs(Y(i).astype(np.int16) - Y(i + 1)).mean()) for i in range(n - 1)]
    seam_mad = float(np.abs(Y(n - 1).astype(np.int16) - Y(0)).mean())
    c = max(1, int(round(w * 0.02)))
    edge = min(min(Y(i)[:, :c].mean(), Y(i)[:, -c:].mean()) for i in range(n))
    rgb = lambda i: fc.yuv_rgb(np.frombuffer(raw, np.uint8, fs, i * fs), w, h)
    step = int(FPS // 2)
    idx = list(range(0, n, step))
    tw, th = 180, 320
    cols = 10
    rows = (len(idx) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * tw, rows * th))
    d = ImageDraw.Draw(sheet)
    for k, i in enumerate(idx):
        px, py = (k % cols) * tw, (k // cols) * th
        sheet.paste(rgb(i).resize((tw, th), Image.LANCZOS), (px, py))
        d.rectangle([px, py, px + 40, py + 14], fill=(0, 0, 0)); d.text((px + 2, py + 1), f'{i / FPS:.1f}s', fill=(255, 220, 120))
    base = os.path.splitext(os.path.basename(clip))[0]
    sheet.save(os.path.join(outdir, f'{base}-sheet.jpg'), quality=90)
    pair = Image.new('RGB', (w * 2, h))
    pair.paste(rgb(n - 1), (0, 0)); pair.paste(rgb(0), (w, 0))
    pair.save(os.path.join(outdir, f'{base}-seam-last-first.png'))
    o = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'frame=key_frame',
                        '-of', 'csv=p=0', clip], capture_output=True, text=True).stdout.split()
    keys = [i for i, k in enumerate(o) if k.strip(',') == '1']
    boxes = fc.top_boxes(clip)
    res = dict(clip=clip, width=w, height=h, fps=v['r_frame_rate'], frames=n, seconds=float(info['format']['duration']),
               bytes=os.path.getsize(clip), codec=v['codec_name'], profile=v.get('profile'), pix_fmt=v['pix_fmt'],
               audio=any(x['codec_type'] == 'audio' for x in info['streams']), keyframes=keys,
               faststart=boxes.index('moov') < boxes.index('mdat'),
               seam_ssim=round(seam, 4), step_ssim_min=round(min(steps), 4), step_ssim_median=round(float(np.median(steps)), 4),
               seam_mad=round(seam_mad, 2), step_mad_max=round(max(mad), 2), step_mad_median=round(float(np.median(mad)), 2),
               edge_luma_min_tv=round(float(edge), 1))
    res['gates'] = {k: bool(ok) for k, ok in dict(
        size_360_x_640=(w, h) == (360, 640),
        fps_24=v['r_frame_rate'] == '24/1',
        loop_6_to_10_s=6.0 <= n / FPS <= 10.0,
        at_most_250_kb=res['bytes'] <= 250_000,
        one_keyframe=keys == [0],
        faststart=res['faststart'],
        silent=not res['audio'],
        h264_yuv420p=(v['codec_name'], v['pix_fmt']) == ('h264', 'yuv420p'),
        seam_no_harsher_than_any_step=res['seam_ssim'] >= res['step_ssim_min'] and res['seam_mad'] <= res['step_mad_max'],
    ).items()}
    with open(os.path.join(outdir, f'{base}-check.json'), 'w') as fh:
        json.dump(res, fh, indent=1)
    print(json.dumps(res))
    failed = [k for k, ok in res['gates'].items() if not ok]
    if failed:
        raise SystemExit(f'{base}: check failed: ' + ', '.join(failed))


def still(clip, out, quality=88, cap=50_000):
    """the page's still: the shipped mp4's own frame 0 (so the poster and the first played frame are the same picture),
    as a JPEG (quality 88, lowered in steps of 2 only while the file is over 50 KB, as Elijah's ex-clip-buchan-*.jpg),
    then decoded again and compared with that frame"""
    from PIL import Image
    info, v, raw = decode(clip)
    w, h = v['width'], v['height']
    f0 = fc.yuv_rgb(np.frombuffer(raw, np.uint8, w * h * 3 // 2, 0), w, h)
    while True:
        f0.save(out, quality=quality, optimize=True, progressive=True)
        if os.path.getsize(out) <= cap or quality <= 70:
            break
        quality -= 2
    back = np.asarray(Image.open(out).convert('RGB'), np.float64)
    ref = np.asarray(f0, np.float64)
    mse = float(((back - ref) ** 2).mean())
    res = dict(still=out, size=[w, h], bytes=os.path.getsize(out), quality=quality,
               mean_abs_diff=round(float(np.abs(back - ref).mean()), 3), max_abs_diff=int(np.abs(back - ref).max()),
               psnr_db=round(10 * math.log10(255 ** 2 / mse), 2) if mse else None)
    print(json.dumps(res))
    if res['mean_abs_diff'] > 2.0:
        raise SystemExit(f'{out}: the still differs from the clip\'s frame 0 by {res["mean_abs_diff"]} on average')
    return res


def period(workdir, name):
    with open(os.path.join(workdir, name + '.mkv.plan.json')) as fh:
        return json.load(fh)['period']


if __name__ == '__main__':
    cmd = sys.argv[1]
    if cmd == 'sources':
        for cid, (page, name, url) in SOURCES.items():
            print(cid, page, name, url)
    elif cmd == 'preview':
        preview(sys.argv[2], sys.argv[3], sys.argv[4:] or ORDER)
    elif cmd == 'prep':
        prep(sys.argv[2], sys.argv[3], sys.argv[4:] or ORDER)
    elif cmd == 'look':
        look(sys.argv[2], sys.argv[3], sys.argv[4:] or ORDER)
    elif cmd == 'master':
        master(sys.argv[2], sys.argv[3])
    elif cmd == 'check':
        check(sys.argv[2], sys.argv[3])
    elif cmd == 'still':
        still(sys.argv[2], sys.argv[3])
    elif cmd == 'key':                   # the file key of a clip: chili-clip-<name>
        print(KEYS[sys.argv[2]])
    elif cmd == 'period':                # a mastered clip's loop length in frames (its encode's -g)
        print(period(sys.argv[2], sys.argv[3]))
    else:
        raise SystemExit('unknown command ' + cmd)
