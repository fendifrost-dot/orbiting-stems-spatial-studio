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
- Song editing state (elements + keyframes) goes through `EditorProvider` (`src/components/atmos/editor.tsx`) so every change is undoable and saved as a diff.
- App CRUD uses the browser client with owner-only RLS (`auth.uid() = user_id` on every table); job claiming uses the `claim_job` SQL function (service role only) for atomicity.
