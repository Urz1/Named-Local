# Assisted-check fixtures

These are the response bodies the provider clients are tested against. CI replays them; **no test
calls a live API** (`test/setup.ts` makes any real provider request throw).

**Honesty note:** they were written by hand from each provider's public API documentation, not
captured from live traffic (no keys were available when they were made). They pin the shapes our
parsers rely on. Before the first paid run, record one real response per provider with
`pnpm --filter @named-local/api assist:record` (see docs/ASSIST.md), diff it against these, and
replace them. All businesses, phone numbers and sites are invented (`*.test`).
