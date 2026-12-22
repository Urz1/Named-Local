// Confirms the rate limits really bite, with no extra tooling (Node >= 22).
//
//   node loadtest/rate-limit-check.mjs http://localhost:8791            # local `wrangler dev`
//   node loadtest/rate-limit-check.mjs https://api-preview.example.com --tolerance 2
//
// Lead form: every request carries a FILLED honeypot (`_hp`), which the API answers with a normal
// 201 while storing nothing and calling no vendor, so this never creates leads or sends email.
// Report page: random well-formed tokens, so every allowed request is a plain 404.
// Limits (wrangler.jsonc): leads 5/min, report 30/min, per client IP. Cloudflare's limiter is
// per-location and eventually consistent, so against a deployed Worker pass --tolerance.
import { randomBytes } from "node:crypto";

const base = process.argv[2];
if (!base?.startsWith("http")) {
  console.error("usage: rate-limit-check.mjs <base-url> [--tolerance N]");
  process.exit(2);
}
const ti = process.argv.indexOf("--tolerance");
const tol = ti > 0 ? Number(process.argv[ti + 1]) : 0;
let failed = false;
const check = (name, ok, detail) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}  ${detail}`);
  if (!ok) failed = true;
};

async function burst(n, make) {
  const codes = [];
  let retryAfter = null;
  for (let i = 0; i < n; i++) {
    const res = await make();
    codes.push(res.status);
    if (res.status === 429) retryAfter ??= res.headers.get("retry-after");
    await res.arrayBuffer();
  }
  return { codes, retryAfter };
}
const tally = (codes) => {
  const t = {};
  for (const c of codes) t[c] = (t[c] ?? 0) + 1;
  return t;
};

const lead = () =>
  fetch(`${base}/api/leads`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      business: "Load Test Pools",
      email: "loadtest@example.invalid",
      _hp: "bot",
    }),
  });
const report = () => fetch(`${base}/api/report/${randomBytes(16).toString("hex")}`);

const L = await burst(12, lead);
const okL = L.codes.filter((c) => c === 201).length;
check(
  "lead form: first requests accepted",
  okL >= 5 && okL <= 5 + tol,
  `201 x${okL} (limit 5, tolerance ${tol}) ${JSON.stringify(tally(L.codes))}`,
);
check(
  "lead form: excess is 429 with Retry-After",
  L.codes.includes(429) && L.retryAfter === "60",
  `retry-after=${L.retryAfter}`,
);
check(
  "lead form: nothing but 201/429",
  L.codes.every((c) => c === 201 || c === 429),
  "",
);

const R = await burst(45, report);
const okR = R.codes.filter((c) => c === 404).length;
check(
  "report page: first requests reach the lookup",
  okR >= 30 && okR <= 30 + tol,
  `404 x${okR} (limit 30, tolerance ${tol}) ${JSON.stringify(tally(R.codes))}`,
);
check(
  "report page: excess is 429 with Retry-After",
  R.codes.includes(429) && R.retryAfter === "60",
  `retry-after=${R.retryAfter}`,
);

const h = await fetch(`${base}/api/health`);
check(
  "health stays 200 while limits are tripped (own bucket, not limited)",
  h.status === 200,
  `status ${h.status}`,
);

process.exit(failed ? 1 : 0);
