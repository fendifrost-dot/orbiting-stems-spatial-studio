# Atmos engine (runs on the Mac)

Turns the layout made in the studio interface into a Dolby Atmos master, on this Mac, without Pro Tools
and without the Apollo. The interface is only pictures and a job list; every sample of audio is handled here.

## What it does today (29 Nov 2026)

| Piece | File | State |
|---|---|---|
| Reads the interface's layout, versions 1 and 2 | `layout.py`, `mix.py` | tested on a synthetic song |
| Point sounds as objects, with moves | `motion.py` | tested |
| Speaker footprints, Diffuse | `mix.py` | tested by measurement, not judged by ear |
| Sub knob (120 Hz low-pass into LFE), "Keep in main speakers" | `mix.py` | tested by measurement |
| Plug-in racks: any VST3 on this Mac that loads | `mix.py`, `plugins.py` | 108 effects load and pass audio; licence state is not proven by that |
| Tone (EQ, compressor) | `mix.py` | runs; not judged by ear |
| Spaces: any stereo reverb run once per zone, returned to chosen speakers | `mix.py`, `spaces.py` | measured on Valhalla VintageVerb, not judged by ear |
| Master file set (`.atmos`, `.atmos.metadata`, `.atmos.audio`) | `damf.py` | written; **not yet opened in the Dolby Atmos Renderer** |
| ADM BWF | `adm.py` | written, structure checked; **not yet opened in the Renderer** |
| Worker: reports in, scans stems, renders jobs | `worker.py` | tested against a stand-in for the interface; not yet against the published app |

Not built yet: loudness and true-peak measurement of the Atmos mix, binaural / stereo / 5.1 re-renders,
preview audio for the browser, live monitoring, master-bus plug-ins (an Atmos master has no single mix bus),
Audio Unit plug-ins, UAD plug-ins that need the Apollo.

## Run it

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python -m atmos_engine.cli test-song2 test_song        # a 20 s song with known sounds in known places
.venv/bin/python -m atmos_engine.cli render test_song/layout2.json
.venv/bin/python -m atmos_engine.plugins scan                     # which plug-ins on this Mac can be hosted
.venv/bin/python -m atmos_engine.worker                           # connect to the interface (needs ~/.atmos-engine.json)
```

`~/.atmos-engine.json` holds the app's address, a worker token made in the app's Settings, and `roots`:
the only folders the engine reads stems from or writes masters to. The app has no login, so `roots` is what
stops a job from someone else touching the rest of the Mac.

## How a sound becomes master tracks

- **Point** sound: its own object track; position, size and moves are metadata.
- **Speakers** sound: mixed into shared speaker feeds. L R C Lss Rss Lrs Rrs are bed channels; Lw Rw Ltf Rtf
  Ltm Rtm Ltr Rtr are one pinned object each. The footprint sets the balance between speakers; the overall
  level stays the sound's own.
- **Sub**: a copy low-passed at 120 Hz into the LFE channel.
- **Space**: the sends go through the reverb once per zone (front, wide, side, rear, above front / middle /
  rear), each zone fed a slightly different copy so the returns surround instead of collapsing.

Room coordinates everywhere: x -1 left .. +1 right, y -1 back .. +1 front, z 0 ear level .. 1 ceiling.
Keyframes: before the first one the sound holds it, after the last one it holds that; `jump` snaps, `linear` glides.
