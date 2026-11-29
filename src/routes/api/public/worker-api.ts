import { createFileRoute } from "@tanstack/react-router";

// Public endpoint for the owner's local engine. Every request is authenticated by a worker token in the handler.
export const Route = createFileRoute("/api/public/worker-api")({
  server: {
    handlers: {
      OPTIONS: async () => (await import("@/lib/atmos/worker-api.server")).workerApiOptions(),
      GET: async () => (await import("@/lib/atmos/worker-api.server")).workerApiNotAllowed(),
      POST: async ({ request }) => (await import("@/lib/atmos/worker-api.server")).workerApi(request),
    },
  },
});
