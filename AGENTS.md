<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules (Stem to Atmos)
- The app is UI + job queue only; never process audio on the server. Why: all audio work runs in the owner's local Python engine.
- The engine talks to the app only via `POST /api/public/worker-api` (TanStack server route, not a Supabase Edge Function — this stack does not use Edge Functions). Logic in `src/lib/atmos/worker-api.server.ts`; it authenticates by SHA-256 of the bearer worker token and never trusts a user id from the body.
- Pure logic (layout JSON, interpolation, counters, templates, room ops, report checks) lives in `src/lib/atmos/*.ts` with tests in `src/test/atmos.test.ts`. Why: these are the contract with the engine and must stay tested.
- Layout JSON `atmos-layout/2` shape (elements carry `inserts`, song carries `master_inserts`; v1 files import with empty chains) and the room coordinate ranges are fixed; change neither without updating the engine.
- Song editing state (elements, keyframes, spaces, space keyframes, sends, sections, moves) goes through `EditorProvider` (`src/components/atmos/editor.tsx`) so every change is undoable and saved as a diff; it never re-seeds from a refetch while saves are pending.
- No sign-in, by the owner's explicit decision: one fixed owner `OWNER_ID` (`src/lib/atmos/owner.ts`) is every user_id default, and RLS allows anon+authenticated full access. Why: single-owner private tool. Only the worker API authenticates (worker token).
- The UI is one full-viewport studio at `/` (`src/components/studio/*`); other screens are slide-over panels, never routes. Why: must behave like a DAW.
- The only speaker table is the 9.1.6 `SPEAKERS` in `src/lib/atmos/speakers.ts`; footprint maths, zone faders, point estimate, moves and placement chips are pure modules with tests in `src/test/redesign.test.ts`.
- Moves own their keyframes (tagged `move_id`); edit a move with `applyMove`, which deletes and regenerates them. A DB trigger deletes moves when their element/space is deleted (target_id is polymorphic).
- Worker `update_job` only allows queued→running and running→running/done/failed (`src/lib/atmos/jobs.ts`); finished jobs return 409.
- Job claiming uses the `claim_job` SQL function (service role only) for atomicity.
- `engine/` is the Python engine that runs on the owner's Mac (it renders the masters and hosts the plug-ins). It is not part of the web app: never edit, move, rename, format or delete anything under `engine/`, and never import from it. Why: it is written and tested outside this editor; the only link between the two is the layout JSON and the worker API.
