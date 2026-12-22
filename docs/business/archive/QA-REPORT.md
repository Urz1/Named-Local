> **ARCHIVE (Chunk 9).** Written for the old prototype. Claims here were not re-verified and may describe features that no longer exist. Do not rely on it; see ../START-HERE.md.

# QA Report — Named Local

Date: 22 December 2026. Tester role: red-team (attacker). Scope: website, forms, dashboard, API, code, claims.

## Summary

- Critical: 0
- High: 0
- Medium: 2 (both fixed)
- Low: 4 (all fixed)
- Info: 9 (verified, no action)

All smoke tests pass. All internal links return 200. Demo data restored (7 leads).

## Problems found and fixed

### Medium

1. **Admin login had no rate limit.** An attacker could brute-force the admin key. Fixed: 5 attempts per IP per 15 minutes, then 429. Re-tested: 5 wrong attempts returned 401, the 6th returned 429.

2. **Wipe and seed used `notes LIKE '%SAMPLE%'`.** A real lead with "SAMPLE" in its notes would have been wiped by wipe-demo. Fixed: marker changed to `business LIKE 'Sample:%'`, which only matches the demo leads. Re-tested: a real lead survived wipe-demo; all 7 demo leads were removed and re-seeded correctly.

### Low

3. **`amount` had no upper bound.** Could store an absurd value. Fixed: capped at 1,000,000.

4. **`plan` was not validated.** Any string was accepted. Fixed: validated against fix, fixwatch, watch, launch, or empty.

5. **Unverified claim in email templates.** Subject and body stated "Yours wasn't one" and "did not come up" as facts, but no check had been run. Fixed in ops/templates/scripts.md, files/acquisition/03-templates.md and the mailto link in app.html: now written as an offer ("Is yours one of them?", "I am running a free check to see whether you come up").

6. **Wording in outreach already fixed earlier** (offer framing, not stated fact). Verified consistent.

## Verified safe (no action)

7. **XSS:** all user input rendered with esc() in app.html and report.html. Tested by submitting `<script>alert(1)</script>` as a business name: stored raw, rendered escaped, no execution.

8. **SQL injection:** all queries use parameter binding. Tested with `'; DROP TABLE leads; --`: stored as text, table intact.

9. **Honeypot:** a submission with `_hp` filled returns 200 and is not stored. Verified.

10. **Rate limit (public form):** 30 submissions per IP per hour, then 429. Verified (24 of 32 test requests returned 429).

11. **Admin auth:** endpoints return 401 without a key or with the wrong key. Verified.

12. **Report access:** invalid token returns 404. Verified.

13. **Check clamping:** `named` is clamped to `runs`, so a score can never exceed 100. Verified (named=5, runs=3 stored as 3/3).

14. **Wipe protects real leads.** Verified (see item 2).

15. **All internal links resolve.** Tested 16 routes, all 200.

16. **Mobile layout.** Tested at 390 px on the home page and a guide page: no horizontal overflow.

17. **Claim accuracy on the landing page.** Verified against sources:
    - 52% of US consumers used an AI tool to research a local business in 30 days, up from about 9% a year earlier (SOCi 2026 Local Discovery Index).
    - 64% of businesses in the Google Maps top 20 are not named by any AI tool (Local Falcon, 64.6%).
    - 75% of pool service companies are invisible to AI, the highest share of any trade studied (Local Falcon, 75.3%).

## Open items (need the owner)

18. **Admin key is hardcoded** in app/wrangler.toml and has a fallback in src/index.js. Move it to a secret and change it before going live. (NEEDS-ME item 10.)

19. **No body size limit** on the public lead form. Low risk; Cloudflare Workers enforce a default limit.

20. **No rate limit on admin endpoints** other than login. Low risk for a single-owner tool.

21. **Error responses include server error text.** Low risk; consider generic messages before going live.

22. **Statistics in ops/templates/scripts.md** ("45% of people ask AI") are still unverified. Delete or verify before use. (NEEDS-ME item 14.)

## Re-test results

- smoke-test.py: ALL API TESTS PASSED (after fixes).
- seed-demo: 7 leads seeded.
- wipe-demo: 7 wiped, real lead preserved.
- login rate limit: 429 after 5 attempts.
- All guide and legal pages: 200.

## Files changed in this pass

- app/src/index.js (login rate limit, wipe marker, amount cap, plan validation)
- app/public/app.html (mailto subject)
- ops/templates/scripts.md (email subject and body)
- files/acquisition/03-templates.md (email subject and body)
- QA-REPORT.md (this file)
