# Night ocean audio

Original WAVs and matching continuation files were generated with Sound for this project.
The 20-second take is gentle ocean shore ambience without speech or music.
The 15-second take supplies the quiet nonmusical UI textures and transients.

Game MP3s live in `web/public/audio`. `scripts/export_audio.py` trims the actual
events, adjusts their peaks to -10 dBFS and fades the cue edges. Playback adds
lower gain for repeated clicks and limits concurrent sounds.

The ocean loop rotates its last two seconds to the front, crossfading them into
the first two seconds, leaving the original 18-second boundary as its loop seam.
Original recordings remain unchanged. Browser decoding and playback controls
are verified automatically; a final human listening pass is still needed.
