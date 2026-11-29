# Orbiting Stems Spatial Studio

Build "Stem to Atmos" (working title): a single-owner web app where a music mixer places exported stems in an immersive 3D room and queues renders of an immersive master file. This app is the INTERFACE and the job queue only. All audio processing is done by a separate local engine (a Python worker on the owner's Mac) that talks to this app through one edge function. Do not attempt any audio file processing in edge functions.

Use Lovable Cloud (auth, database, storage, edge functions). Email + password login. Every table has user_id with owner-only RLS. Dark, studio-style UI (near-black background, one accent colour, large touch targets). It must work well on a phone as well as a desktop: the owner often edits from an iPhone.

== COORDINATES (use everywhere, never change) ==
Room is a unit box around the listener. x: -1 = left wall, +1 = right wall. y: -1 = back wall, +1 = front wall. z: 0 = ear level, 1 = ceiling. size: 0..1. gain_db: -60..+12. Times are seconds (float) from song start.

== DATA MODEL ==
songs: id, user_id, title, artist, stems_folder (text: an absolute path on the owner's Mac, typed by hand), output_folder (text), sample_rate (48000 default, or 96000), bed_format ('7.1.2' default; also '2.0','5.1','7.1','5.1.2'), stereo_reference_path (text, optional), duration_s, status, created_at, updated_at.
stems: id, song_id, user_id, file_name, file_path, channels (1 or 2), sample_rate, bit_depth, duration_s, peak_dbfs, lufs_i, waveform_peaks (jsonb array of ~2000 values), proxy_path (storage path of a small preview audio file), sort_order.
elements: id, song_id, user_id, stem_id, stem_channel ('mono','L','R'), name, kind ('object' or 'bed'), bed_channel (one of L,R,C,LFE,Lss,Rss,Lrs,Rrs,Lts,Rts; only when kind='bed'), x, y, z, size, gain_db, mute (bool), solo (bool), binaural_mode ('off','near','mid','far'; default 'mid'), linked_element_id (the other side of a stereo pair, nullable), colour, sort_order.
keyframes: id, element_id, user_id, time_s, x, y, z, size, gain_db, interp ('linear' or 'jump').
templates: id, user_id, name, rules (jsonb array of {match: text pattern on stem file name, kind, bed_channel, x, y, z, size, gain_db, binaural_mode, stereo_width}).
jobs: id, user_id, song_id, type ('scan_stems','render_master','render_preview'), status ('queued','running','done','failed','cancelled'), progress (0..1), message, params (jsonb), layout_snapshot (jsonb, the full layout JSON at queue time), report (jsonb), claimed_by (text), created_at, started_at, finished_at.
job_outputs: id, job_id, user_id, kind ('adm_bwf','binaural_wav','stereo_wav','surround_51_wav','report_json','preview_audio'), local_path (text), storage_path (text, nullable), bytes, created_at.
job_logs: id, job_id, user_id, at, level, line.
workers: id, user_id, name, version, last_seen_at, capabilities (jsonb).
worker_tokens: id, user_id, name, token_hash (sha-256 hex), created_at, last_used_at, revoked_at.
Storage: one private bucket 'previews' (proxy audio per stem and rendered preview audio), files under {user_id}/...

== LAYOUT JSON (the contract with the engine; implement export and import exactly) ==
{ "schema": "atmos-layout/1", "song": {id,title,artist,sample_rate,bed_format,stems_folder,output_folder,stereo_reference_path}, "elements": [ {id,name,kind,bed_channel,stem_file,stem_channel,x,y,z,size,gain_db,mute,binaural_mode,linked_element_id, "keyframes":[{time_s,x,y,z,size,gain_db,interp}] } ] }
"Export layout" downloads this file; "Import layout" loads one into a song. Queuing a render stores this JSON in jobs.layout_snapshot.

== EDGE FUNCTION: worker-api (one function, POST, JSON body {action, ...}) ==
Auth: header "Authorization: Bearer <worker token>". Hash the token with SHA-256, look it up in worker_tokens (not revoked), act as that user_id with the service role inside the function, update last_used_at. Never accept a user id from the body. Actions:
- heartbeat {name, version, capabilities} -> upsert workers row.
- claim_job {types: [...]} -> atomically take the oldest 'queued' job of those types for this user (set running, claimed_by, started_at) and return it with layout_snapshot, or null.
- update_job {job_id, status?, progress?, message?, report?} ; append_log {job_id, lines:[{level,line}]}.
- upsert_stems {song_id, stems:[...]} -> insert/update stems rows by file_name, set song duration_s.
- add_output {job_id, kind, local_path, bytes, storage_path?}.
- create_upload_url {path, content_type} -> signed upload URL into 'previews' under the user's folder.
- get_layout {song_id} -> current layout JSON.
Return clear JSON errors with HTTP status codes. Enable CORS.

== SCREENS ==
1. Songs: list with status and last render result (loudness pass/fail badge); New song (title, artist, stems folder path, output folder path).
2. Song > Stems: button "Scan stems folder" queues a scan_stems job; table of stems with channels, length, peak, loudness, small waveform. Per stem choose how it enters the mix: mono object, stereo object pair (creates two linked elements, L at x=-width, R at x=+width), or bed (stereo stem to L/R by default; mono to C or LFE etc.). Show counters: objects used / 118, total tracks / 128, and block going over.
3. Song > Room (the main screen): two synchronized 2D SVG views, no 3D library. Top view (x across, y up = front) and rear elevation view (x across, z up). Draw the speaker positions of a 7.1.4 layout as small labelled squares and the listener in the centre. Every object is a coloured draggable dot with its name; drag in top view changes x/y, drag in elevation view changes z. Linked stereo pairs mirror across x=0 when one side is dragged (toggle to unlink). Bed elements are shown pinned at their speaker and cannot be dragged. Side panel for the selected element: name, x, y, z, size, gain sliders with numeric entry, binaural mode, mute, solo, "snap to nearest speaker", "reset". Element list with search, multi-select, and group move. Undo/redo.
4. Song > Timeline: horizontal timeline with the song's combined waveform; per selected element, keyframe lanes for position, size and gain; add/move/delete keyframes; choosing a keyframe shows the room at that time; scrubbing the playhead animates the dots with linear interpolation ('jump' holds then snaps).
5. Preview (transport bar visible on Room and Timeline): Web Audio API approximation. For a chosen preview region (default 30 s, max 60 s, draggable on the timeline) fetch each stem's proxy file from storage (signed URL), decode ONE AT A TIME, keep only the region slice, and play all slices in sync through one PannerNode per object (panningModel 'HRTF', position updated live from x,y,z, with z mapped to height) into the destination; bed channels play through fixed PannerNodes at their speaker positions; LFE goes straight to both ears through a 120 Hz low-pass. Play/stop/loop, master level meter, per-element mute/solo. Show a permanent small note: "Approximate headphone preview. Judge the final file in the Dolby Atmos Renderer." If a stem has no proxy yet, show it as silent with a hint to scan stems.
6. Song > Render: "Render master" queues a render_master job with options (outputs: ADM BWF always; binaural WAV, stereo re-render, 5.1 re-render as checkboxes; target preset "Apple Music: max -18 LKFS integrated, max -1 dBTP"). Live job list (realtime subscription) with progress bar, message, expandable log, outputs with their local paths (copy-path button) and an audio player for any output that has a storage_path. Report panel from jobs.report: integrated loudness, true peak, loudness range, LFE check, duration vs the stereo reference, object and bed counts, each with pass/fail against the preset. Cancel button sets status 'cancelled' on queued/running jobs.
7. Templates: save the current song's placements as a template (rules keyed by stem name patterns such as "LEAD", "ADLIB", "808", "KICK"); apply a template to a song (matches stems by name, creates elements, reports unmatched stems).
8. Settings: Worker status (name, version, last seen, green if seen in the last 60 s); "Create worker token" generates a random 40+ character token in the browser, stores only its SHA-256 hash, and shows the token ONCE with a copy button plus the worker-api URL; list and revoke tokens.

== BUILD ORDER ==
Schema + RLS + auth, then worker-api, then Songs/Stems, then Room, then Render + jobs, then Settings, then Timeline, Preview and Templates. Add a "Load demo song" button that creates a song with 8 fake stems (with generated waveform peaks, no audio) so every screen can be tried before the engine is connected. Keep pure logic (layout JSON build/parse, interpolation, counters) in small tested modules under src/lib.

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/c11f58cd-c6fc-4834-84d3-9743918d5886).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
