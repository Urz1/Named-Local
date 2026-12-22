# WhenAIAsks

AI-visibility service for pool companies. v2 rebuild in progress (see `REBUILD-PROMPT.md`).

```bash
pnpm install
pnpm dev          # api :8787, admin :5173, web :4321
pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

- `apps/api`, Hono on Cloudflare Workers
- `apps/admin`, React admin (Vite)
- `apps/web`, Astro public site
- `packages/core|db|ui`, shared logic, database, components
- `docs/`, decisions, architecture, business docs; [docs/ASSIST.md](docs/ASSIST.md) explains exactly what the optional assisted check automates
- The old prototype was removed from the repo (importer verified by `packages/db/test/import-legacy.test.ts`). A backup copy sits one folder above the repo as `named-local-legacy-prototype-backup.tgz`; it contains the retired admin key, so treat that key as compromised and keep the archive private.
- Marketing, ads and retention: `docs/MARKETING.md`
- Start with `docs/business/START-HERE.md`; operate with `docs/HANDOVER.md`; local rehearsal log in `docs/REHEARSAL.md`
