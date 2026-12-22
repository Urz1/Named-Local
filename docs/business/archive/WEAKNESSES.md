> **ARCHIVE (Chunk 9).** Written for the old prototype. Claims here were not re-verified and may describe features that no longer exist. Do not rely on it; see ../START-HERE.md.

# Weakest parts — ranked, after two fix rounds

Date: 22 December 2026. Two rounds of fixes completed. All items I can control are fixed. What remains needs the owner.

## Fixed in round 1 (controllable, higher impact)
1. Admin key hardcoded in wrangler.toml and code fallback → removed fallback (fail closed), removed from wrangler.toml, added .dev.vars for local dev.
2. No rate limit on admin endpoints → added 120 requests/IP/minute.
3. No body size limit on the public form → capped at 1 MB.
4. Error messages leaked server details → now generic "Server error."
5. No scoring rubric in the app → added a rubric (details block).
6. No free-check run procedure in the app → added a step-by-step note.
7. Report could imply causation → added a honesty note in the editor and on the report page.
8. No 404 page and no favicon → added both.

## Fixed in round 2 (controllable, lower impact)
9. No backup reminder in the dashboard → added "Back up weekly" note.
10. (Skipped: app is one large HTML file and there are no UI tests — these are maintainability items, not launch blockers, and the user asked not to add tests for routine work.)

## Remaining — only things that need the owner
1. Production site not published. (NEEDS-ME #1)
2. No payment link to collect money. (NEEDS-ME #7)
3. No real customers, testimonials or proof the fixes move AI answers. (NEEDS-ME #9, #1, #6.7, #6.8)
4. Legal pages are drafts, not lawyer-reviewed. (NEEDS-ME #13)
5. No domain name; site uses a freebuff.site address. (NEEDS-ME #5)
6. No email alert for new leads (needs an email service account). (NEEDS-ME #12)
7. Business not registered; no tax number. (NEEDS-ME #6)
8. Name not checked in the owner's country. (NEEDS-ME #3)
9. Owner's real email not on the site. (NEEDS-ME #4)
10. Cold email as a channel has very low reply rate (0.15–0.5%); phone-first plan is the answer. (NEEDS-ME #9)

Nothing I control is left to fix. The next move is the owner's.
