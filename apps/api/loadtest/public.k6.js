// k6 load/abuse test for the PUBLIC surface of a deployed preview/staging Worker.
//
//   k6 run -e BASE_URL=https://api-preview.example.com loadtest/public.k6.js
//
// NEVER point this at production. Lead posts carry a filled honeypot so nothing is stored and no
// email is sent. Expectations come from wrangler.jsonc: leads 5/min/IP, report 30/min/IP.
// One IP means the limiter MUST trip: 429s are the success condition here, 5xx are the failure.

import { check } from "k6";
import http from "k6/http";
import { Counter } from "k6/metrics";

const BASE = __ENV.BASE_URL;
if (!BASE) throw new Error("set -e BASE_URL=https://...");

const limited = new Counter("rate_limited");

export const options = {
  scenarios: {
    form_abuse: {
      executor: "constant-arrival-rate",
      rate: 5,
      timeUnit: "1s",
      duration: "60s",
      preAllocatedVUs: 10,
      exec: "form",
    },
    report_scrape: {
      executor: "constant-arrival-rate",
      rate: 10,
      timeUnit: "1s",
      duration: "60s",
      preAllocatedVUs: 10,
      exec: "report",
    },
    // a real visitor shares the Worker with the abusers: health must stay fast
    health: {
      executor: "constant-arrival-rate",
      rate: 1,
      timeUnit: "1s",
      duration: "60s",
      preAllocatedVUs: 2,
      exec: "health",
    },
  },
  thresholds: {
    "http_req_failed{scenario:health}": ["rate==0"],
    "http_req_duration{scenario:health}": ["p(95)<500"],
    // under abuse the only statuses allowed are the designed ones
    "checks{kind:designed_status}": ["rate==1"],
    // the limiter must have tripped, otherwise it is not protecting anything
    rate_limited: ["count>100"],
  },
};

const hex = () =>
  Array.from({ length: 32 }, () => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("");

export function form() {
  const res = http.post(
    `${BASE}/api/leads`,
    JSON.stringify({ business: "Load Test Pools", email: "loadtest@example.invalid", _hp: "bot" }),
    { headers: { "content-type": "application/json" } },
  );
  if (res.status === 429) limited.add(1);
  check(
    res,
    {
      "201 or 429": (r) => r.status === 201 || r.status === 429,
      "429 has retry-after": (r) => r.status !== 429 || r.headers["Retry-After"] === "60",
    },
    { kind: "designed_status" },
  );
}
export function report() {
  const res = http.get(`${BASE}/api/report/${hex()}`);
  if (res.status === 429) limited.add(1);
  check(
    res,
    { "404 or 429": (r) => r.status === 404 || r.status === 429 },
    { kind: "designed_status" },
  );
}
export function health() {
  const res = http.get(`${BASE}/api/health`);
  check(res, { "health 200": (r) => r.status === 200 });
}
