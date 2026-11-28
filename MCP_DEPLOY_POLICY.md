# MCP Deploy Policy

This repository uses MCP as the default deployment path.

## Team Rule

- Always prefer deployment via the connected MCP server.
- Always run deployment at the end of each completed change/task when deployment is relevant (without waiting for an extra reminder).
- Do not fall back to manual CLI deploy unless MCP is unavailable or explicitly requested.

## Required Behavior

1. Verify MCP connection is healthy.
2. Use MCP deploy flow for the target service/function.
3. Report deploy result (success/failure + short reason).
4. If MCP auth/session is invalid, reconnect MCP and retry.
5. If the user asks to "always deploy", treat it as a standing instruction for this repository.

## Supabase (Current Project)

- **podtask2 shares the production Supabase project (`jxlrpewoqikpswxmtdma`)
  with the original Podtask.** Do not deploy edge functions or apply
  migrations from podtask2 unless the user explicitly asks for that change.
- Default path when approved: Supabase MCP tools.

## Vercel (Web App)

- The podtask2 Vercel project is connected to eliavbenhamo1409-sys/podtask2;
  pushing to `main` of `origin` deploys it. It is not on the podtask.org domain.
- Use `scripts/deploy.sh` (refuses unless origin is podtask2 → typecheck →
  push → wait for the Vercel status on GitHub → print the URL).
- The local Vercel CLI token is expired; the git push path needs no Vercel auth.

## Notes

- This file is the canonical deploy preference reference.
- Keep it updated if deployment tooling changes.
