"""Export game cues from the saved Sound originals; requires ffmpeg on PATH."""
from pathlib import Path
import re
import subprocess

root = Path(__file__).resolve().parents[1]
source = root / "assets/audio-source/music-15s-5fa6b649d64c.wav"
out = root / "web/public/audio"
# The generated clip's actual transients differ from the requested timed cues.
# Cut around measured events rather than exporting its silent intervals.
cues = [
    ("click", 3.05, .18), ("purchase", 2.7, 1.5),
    ("firework", 14.0, .65), ("ritual", 11.0, 2.8),
    ("solidarity", 13.7, 1.15), ("equip", 3.15, .6),
    ("sunrise", 10.5, 4.2),
]
for name, start, duration in cues:
    args = ["ffmpeg", "-hide_banner", "-ss", str(start), "-i", str(source), "-t", str(duration)]
    probe = subprocess.run(args + ["-af", "volumedetect", "-f", "null", "-"], capture_output=True, text=True, check=True)
    peak = float(re.search(r"max_volume: ([-\d.]+)", probe.stderr)[1])
    assert peak > -60, f"Silent cue: {name}"
    fade = min(.12, duration / 4)
    filters = f"volume={-10-peak}dB,afade=t=in:d=0.01,afade=t=out:st={duration-fade}:d={fade}"
    subprocess.run(args + ["-y", "-af", filters, "-codec:a", "libmp3lame", "-q:a", "3", str(out / f"{name}.mp3")], capture_output=True, check=True)
    print(f"PASS {name}: {duration}s, source peak {peak}dB")
