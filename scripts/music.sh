#!/usr/bin/env bash
# Builds public/music/ from one long audio file.
#   scripts/music.sh path/to/music.mp3
#
# - Bakes a 4 s crossfade from the end into the start, so the loop has no seam.
# - Encodes ONE continuous AAC-LC stream (64 kb/s) and cuts it into 10 s fMP4
#   fragments. Because the fragments come from one encode, appending them back
#   to back in Media Source Extensions plays with no gaps.
# - index.m3u8 lets Safari without MSE play the same files natively (HLS).
# - manifest.json tells the player how many segments exist and how long they are.
set -euo pipefail
SRC="$1"; OUT="$(dirname "$0")/../public/music"; X=4
rm -rf "$OUT"; mkdir -p "$OUT"
D=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$SRC")
E=$(python3 -c "print(round($D-$X,3))")
ffmpeg -v error -y -i "$SRC" -ss "$E" -i "$SRC" -vn -filter_complex "\
[0:a]asplit=2[s1][s2];\
[s1]atrim=0:$X,asetpts=PTS-STARTPTS,afade=t=in:d=$X[a];\
[s2]atrim=$X:$E,asetpts=PTS-STARTPTS[b];\
[1:a]atrim=0:$X,asetpts=PTS-STARTPTS,afade=t=out:d=$X[c];\
[a][c]amix=inputs=2:normalize=0[x];[x][b]concat=n=2:v=0:a=1,aresample=44100[o]" \
  -map "[o]" -c:a aac -b:a 64k -ac 2 \
  -f hls -hls_time 10 -hls_playlist_type vod -hls_segment_type fmp4 \
  -hls_fmp4_init_filename init.mp4 -hls_segment_filename "$OUT/%03d.m4s" "$OUT/index.m3u8"
python3 - "$OUT" <<'PY'
import json, os, re, sys
out = sys.argv[1]
m3u = open(os.path.join(out, "index.m3u8")).read()
durs = [float(x) for x in re.findall(r"#EXTINF:([0-9.]+)", m3u)]
json.dump({"codec": 'audio/mp4; codecs="mp4a.40.2"', "init": "init.mp4",
           "count": len(durs), "durations": [round(d, 3) for d in durs],
           "total": round(sum(durs), 3)}, open(os.path.join(out, "manifest.json"), "w"))
print(len(durs), "segments,", round(sum(durs) / 60, 1), "min")
PY
du -sh "$OUT"
