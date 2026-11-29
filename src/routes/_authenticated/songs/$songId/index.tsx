import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/songs/$songId/")({
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/songs/$songId/room", params });
  },
});
