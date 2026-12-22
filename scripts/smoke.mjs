// Post-deploy / uptime probe.
//   node scripts/smoke.mjs <api-base-url> [expected-build-sha]
// Passes only if GET /api/health answers 200 with ok=true (D1 and R2 both reachable) and, when a sha
// is given, reports exactly that build. Retries for up to 60 s because a fresh deploy takes a moment
// to propagate. No secrets, no data written.
const [base, sha] = process.argv.slice(2);
if (!base?.startsWith("http")) {
  console.error("usage: smoke.mjs <api-base-url> [expected-build-sha]");
  process.exit(2);
}
const url = `${base.replace(/\/$/, "")}/api/health`;
let last = "no response";
for (let attempt = 1; attempt <= 12; attempt++) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const body = await res.json().catch(() => null);
    if (res.status === 200 && body?.ok === true && (!sha || body.build === sha)) {
      console.log(
        `OK ${url} build=${body.build} db=${body.checks?.db?.ms}ms storage=${body.checks?.storage?.ms}ms`,
      );
      process.exit(0);
    }
    last = `status ${res.status}, ok=${body?.ok}, build=${body?.build}${sha ? ` (wanted ${sha})` : ""}`;
  } catch (e) {
    last = String(e).slice(0, 200);
  }
  console.log(`attempt ${attempt}: ${last}`);
  await new Promise((r) => setTimeout(r, 5000));
}
console.error(`FAILED ${url}: ${last}`);
process.exit(1);
