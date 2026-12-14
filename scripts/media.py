#!/usr/bin/env python3
"""SHOYO media processor.

Turns one uploaded wallpaper (image or video) into the small, web-ready files
the site serves, plus a meta.json describing them.

    python3 scripts/media.py SRC OUT_DIR --id ID [--fx 0.5] [--fy 0.5] [--title T]

Outputs in OUT_DIR:
  video:  d.mp4 (desktop 1920w H.264), m.mp4 (mobile 960x1280 portrait crop),
          d.webp / m.webp posters
  image:  d.webp (max 2560w), m.webp (1200x1600 portrait crop)
  meta.json  { id, kind, title, fx, fy, w, h, dur, lqip, palette, bytes }

Used locally for the starter themes and by .github/workflows/media.yml for
uploads, so both produce identical results. Needs ffmpeg + Pillow.
"""
import argparse, base64, colorsys, io, json, os, re, subprocess, sys, tempfile

from PIL import Image

VIDEO_EXT = {".mp4", ".mov", ".webm", ".m4v", ".mkv"}
AUDIO_EXT = {".mp3", ".m4a", ".aac", ".wav", ".ogg", ".oga", ".opus", ".flac"}
AUDIO_CODEC = 'audio/mp4; codecs="mp4a.40.2"'


def process_audio(src, out, xfade=4.0):
    """Music track -> gapless 10 s fMP4/AAC pieces + manifest.json.

    One continuous encode, so pieces append back to back with no gaps. The last
    few seconds are crossfaded into the start, so looping a track has no seam.
    All tracks share one format, so the player can chain tracks gaplessly too."""
    import glob
    for f in glob.glob(os.path.join(out, "*")):
        os.remove(f)
    dur = float(json.loads(run("ffprobe", "-v", "error", "-show_entries", "format=duration",
                               "-of", "json", src).stdout)["format"]["duration"])
    if dur < 20:
        raise SystemExit("track too short (needs 20 s or more)")
    x = min(xfade, dur / 10)
    e = round(dur - x, 3)
    fc = (f"[0:a]aformat=sample_rates=44100:channel_layouts=stereo,asplit=2[s1][s2];"
          f"[s1]atrim=0:{x},asetpts=PTS-STARTPTS,afade=t=in:d={x}[a];"
          f"[s2]atrim={x}:{e},asetpts=PTS-STARTPTS[b];"
          f"[1:a]aformat=sample_rates=44100:channel_layouts=stereo,atrim=0:{x},asetpts=PTS-STARTPTS,afade=t=out:d={x}[c];"
          f"[a][c]amix=inputs=2:normalize=0[m];[m][b]concat=n=2:v=0:a=1[o]")
    run("ffmpeg", "-v", "error", "-y", "-i", src, "-ss", str(e), "-i", src, "-vn", "-filter_complex", fc,
        "-map", "[o]", "-c:a", "aac", "-b:a", "64k", "-ar", "44100", "-ac", "2",
        "-f", "hls", "-hls_time", "10", "-hls_playlist_type", "vod", "-hls_segment_type", "fmp4",
        "-hls_fmp4_init_filename", "init.mp4", "-hls_segment_filename", os.path.join(out, "%03d.m4s"),
        os.path.join(out, "index.m3u8"))
    m3u = open(os.path.join(out, "index.m3u8")).read()
    durs = [round(float(d), 3) for d in re.findall(r"#EXTINF:([0-9.]+)", m3u)]
    man = {"codec": AUDIO_CODEC, "init": "init.mp4", "count": len(durs), "durations": durs, "total": round(sum(durs), 3)}
    with open(os.path.join(out, "manifest.json"), "w") as fh:
        json.dump(man, fh)
    return man


def run(*args):
    return subprocess.run(args, check=True, capture_output=True, text=True)


def probe(src):
    out = run("ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
              "stream=width,height:format=duration", "-of", "json", src).stdout
    j = json.loads(out)
    s = j["streams"][0]
    return int(s["width"]), int(s["height"]), float(j["format"].get("duration") or 0)


def frame(src, t, path, extra=None):
    vf = ["-vf", extra] if extra else []
    run("ffmpeg", "-v", "error", "-y", "-ss", str(max(t, 0)), "-i", src, *vf, "-frames:v", "1", path)


def seam_ssim(src, dur, tmp):
    a, b = os.path.join(tmp, "a.png"), os.path.join(tmp, "b.png")
    frame(src, 0, a, "scale=480:-2")
    frame(src, max(dur - 0.08, 0), b, "scale=480:-2")
    r = subprocess.run(["ffmpeg", "-i", a, "-i", b, "-lavfi", "ssim", "-f", "null", "-"],
                       capture_output=True, text=True)
    m = re.search(r"All:([0-9.]+)", r.stderr)
    return float(m.group(1)) if m else 1.0


def loop_fixed(src, dur, tmp):
    """Return a source whose end flows into its start (crossfade baked in).

    The tail is read through a second, pre-seeked input so ffmpeg never has to
    buffer the whole clip in memory."""
    f = round(min(1.0, dur / 6), 2)
    out = os.path.join(tmp, "loop.mp4")
    sc = "scale=2560:-2:flags=lanczos,fps=30"
    fc = (f"[0:v]{sc},split=2[s1][s2];"
          f"[s1]trim=0:{f},setpts=PTS-STARTPTS[a];"
          f"[s2]trim={f}:{dur - f},setpts=PTS-STARTPTS[b];"
          f"[1:v]{sc},trim=0:{f},setpts=PTS-STARTPTS[c];"
          f"[c][a]xfade=transition=fade:duration={f}:offset=0[x];"
          f"[x][b]concat=n=2:v=1:a=0[v]")
    run("ffmpeg", "-v", "error", "-y", "-i", src, "-ss", str(dur - f), "-i", src,
        "-filter_complex", fc, "-map", "[v]",
        "-c:v", "libx264", "-preset", "fast", "-crf", "14", "-pix_fmt", "yuv420p", out)
    return out


def crop_box(w, h, aspect, fx):
    """Crop of the given aspect (w/h) at full height, centred on fx."""
    cw = min(w, int(h * aspect) // 2 * 2)
    x = int(round((w - cw) * min(max(fx, 0), 1))) // 2 * 2
    return cw, h, x


def palette(img):
    """Pick theme colours from an image: accent (vivid), ink (dark), and mode."""
    small = img.convert("RGB").resize((96, 54))
    px = list(small.get_flattened_data() if hasattr(small, 'get_flattened_data') else small.getdata())
    lum = sum(0.2126 * r + 0.7152 * g + 0.0722 * b for r, g, b in px) / len(px) / 255
    q = small.quantize(colors=10, method=Image.Quantize.MEDIANCUT)
    pal = q.getpalette()[:30]
    counts = sorted(q.getcolors(), reverse=True)
    cols = []
    for n, i in counts:
        r, g, b = pal[i * 3:i * 3 + 3]
        h, l, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
        cols.append((n, (r, g, b), h, l, s))
    # accent: most saturated mid-light colour weighted by presence
    vivid = max(cols, key=lambda c: (c[4] ** 1.5) * (1 - abs(c[3] - 0.5)) * (c[0] ** 0.6))
    h, l, s = vivid[2], vivid[3], vivid[4]
    if s < 0.18:  # monochrome artwork: keep a cool silver accent
        accent = "#e8ecf2"
    else:
        r, g, b = colorsys.hls_to_rgb(h, min(max(l, 0.62), 0.72), min(max(s, 0.65), 0.95))
        accent = "#%02x%02x%02x" % (int(r * 255), int(g * 255), int(b * 255))
    darkest = min(cols, key=lambda c: c[3])[1]
    ink = "#%02x%02x%02x" % tuple(int(v * 0.5) for v in darkest)
    return {"accent": accent, "ink": ink, "mode": "light" if lum > 0.62 else "dark",
            "lum": round(lum, 3)}


def lqip(img):
    t = img.convert("RGB").copy()
    t.thumbnail((32, 32))
    buf = io.BytesIO()
    t.save(buf, "WEBP", quality=40)
    return "data:image/webp;base64," + base64.b64encode(buf.getvalue()).decode()


def process_video(src, out, fx, tmp):
    w, h, dur = probe(src)
    if dur > 2 and seam_ssim(src, dur, tmp) < 0.92:
        src = loop_fixed(src, dur, tmp)
        w, h, dur = probe(src)
    x264 = ["-c:v", "libx264", "-preset", "slow", "-pix_fmt", "yuv420p", "-profile:v", "high",
            "-movflags", "+faststart", "-an", "-r", "30"]
    dw = min(1920, w) // 2 * 2
    run("ffmpeg", "-v", "error", "-y", "-i", src, "-vf", f"scale={dw}:-2:flags=lanczos",
        "-crf", "26", "-maxrate", "1800k", "-bufsize", "3600k", *x264, os.path.join(out, "d.mp4"))
    cw, ch, cx = crop_box(w, h, 3 / 4, fx)
    run("ffmpeg", "-v", "error", "-y", "-i", src,
        "-vf", f"crop={cw}:{ch}:{cx}:0,scale=960:1280:flags=lanczos",
        "-crf", "27", "-maxrate", "1200k", "-bufsize", "2400k", *x264, os.path.join(out, "m.mp4"))
    still = os.path.join(tmp, "still.png")
    frame(src, 0, still)
    img = Image.open(still)
    save_posters(img, out, fx, desktop_max=1920, q=74)
    return img, w, h, round(dur, 2)


def save_posters(img, out, fx, desktop_max, q):
    img = img.convert("RGB")
    d = img.copy()
    d.thumbnail((desktop_max, desktop_max))
    d.save(os.path.join(out, "d.webp"), "WEBP", quality=q, method=6)
    w, h = img.size
    cw, ch, cx = crop_box(w, h, 3 / 4, fx)
    m = img.crop((cx, 0, cx + cw, ch)).resize((960, 1280) if ch >= 1280 else (cw, ch), Image.LANCZOS)
    m.save(os.path.join(out, "m.webp"), "WEBP", quality=q, method=6)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src")
    ap.add_argument("out")
    ap.add_argument("--id", required=True)
    ap.add_argument("--fx", type=float, default=0.5)
    ap.add_argument("--fy", type=float, default=0.5)
    ap.add_argument("--title", default="")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    ext = os.path.splitext(a.src)[1].lower()
    if ext in AUDIO_EXT:
        man = process_audio(a.src, a.out)
        size = sum(os.path.getsize(os.path.join(a.out, f)) for f in os.listdir(a.out))
        meta = {"id": a.id, "kind": "audio", "title": a.title or a.id, "dur": man["total"],
                "count": man["count"], "bytes": size}
        with open(os.path.join(a.out, "meta.json"), "w") as fh:
            json.dump(meta, fh)
        print(json.dumps(meta))
        return
    with tempfile.TemporaryDirectory() as tmp:
        if ext in VIDEO_EXT:
            kind = "video"
            img, w, h, dur = process_video(a.src, a.out, a.fx, tmp)
        else:
            kind, dur = "image", 0
            img = Image.open(a.src)
            img.load()
            if img.mode not in ("RGB", "RGBA"):
                img = img.convert("RGB")
            w, h = img.size
            save_posters(img, a.out, a.fx, desktop_max=2560, q=80)
        files = sorted(f for f in os.listdir(a.out) if f != "meta.json")
        meta = {
            "id": a.id, "kind": kind, "title": a.title or a.id, "fx": a.fx, "fy": a.fy,
            "w": w, "h": h, "dur": dur, "lqip": lqip(img), "palette": palette(img),
            "files": files, "bytes": {f: os.path.getsize(os.path.join(a.out, f)) for f in files},
        }
    with open(os.path.join(a.out, "meta.json"), "w") as fh:
        json.dump(meta, fh, indent=1)
    print(json.dumps({k: meta[k] for k in ("id", "kind", "palette", "bytes")}))


if __name__ == "__main__":
    sys.exit(main())
