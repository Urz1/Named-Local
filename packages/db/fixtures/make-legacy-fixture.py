#!/usr/bin/env python3
"""Writes legacy-demo-export.json in the exact shape of the old GET /api/admin/export (version 1).
Content mirrors legacy/app/smoke-test.py and seed-demo.py (invented data, .test domains)."""
import json, pathlib

TOOLS = ["chatgpt", "google", "gemini", "perplexity"]
TASKS = ["intake","baseline","score","report","gbp","listings","site_text","schema","chatgpt_hub","reviews","day14","day30","handoff"]

def grid(fn, who_named, who_other, start_id):
    out, i = [], start_id
    for q in range(1, 11):
        for t in TOOLS:
            n = fn(q, t)
            out.append({"id": i, "check_id": 0, "q": q, "tool": t, "named": n, "runs": 3,
                        "who": who_named if n else who_other, "sources": ""})
            i += 1
    return out

base = lambda q, t: 1 if (t == "chatgpt" and q in (1, 2, 4, 6, 7)) else 3 if (t == "gemini" and q == 1) else 2 if ((t == "google" and q == 2) or (t == "perplexity" and q == 3)) else 0
d14 = lambda q, t: 2 if t == "chatgpt" else 1 if t in ("google", "gemini") else 0

def check(i, lead, kind, date, fn, gbp, revs, listings, website, ai, total, notes):
    rs = grid(fn, "Blue Wave Pools", "Clearwater Co", i * 100)
    for r in rs: r["check_id"] = i
    named = sum(r["named"] for r in rs)
    return {"id": i, "lead_id": lead, "kind": kind, "date": date, "gbp": gbp, "revs": revs, "listings": listings,
            "website": website, "notes": notes, "ai": ai, "total": total, "created_at": date + "T09:00:00.000Z",
            "results": rs, "named": named, "runs": 120}

def tasks(done):
    return [{"key": k, "label": k, "done": 1 if k in done else 0} for k in TASKS]

lead1 = {"id": 1, "business": "Blue Wave Pools", "contact": "Dana", "email": "dana@bluewave.test", "phone": "555-0101",
         "website": "bluewavepools.example", "city": "Tampa", "rating": None, "reviews": None, "source": "web", "status": "won",
         "notes": "", "plan": "fix", "amount": 349, "paid": 1, "mgmt": 149, "pay_date": "2026-12-21",
         "report": {"summary": "In December AI named Blue Wave in 12 of 120 checks. After the fixes: 40 of 120. The score rose from 38 to 65.",
                    "gaps": ["List every service one by one on your Google profile", "Add FAQ answers to the website"],
                    "next": "Day 30 re-check on 18 January."},
         "token": "a1b2c3d4e5f60718293a4b5c", "report_at": "2027-01-04T10:00:00.000Z",
         "created_at": "2026-12-20T08:00:00.000Z", "updated_at": "2027-01-04T10:00:00.000Z"}
entry1 = {"lead": lead1, "checks": [
    check(1, 1, "baseline", "2026-12-21", base, 12, 9, 6, 7, 4, 38, "test"),
    check(2, 1, "day14", "2027-01-04", d14, 18, 12, 10, 12, 13, 65, ""),
], "tasks": tasks({"intake", "baseline", "gbp", "site_text"})}

lead2 = {"id": 2, "business": "X Pools", "contact": "", "email": "", "phone": "555-0101", "website": "", "city": "",
         "rating": None, "reviews": None, "source": "web", "status": "new", "notes": "", "plan": "", "amount": 0, "paid": 0,
         "mgmt": 0, "pay_date": None, "report": None, "token": None, "report_at": None,
         "created_at": "2026-12-21T12:00:00.000Z", "updated_at": "2026-12-21T12:00:00.000Z"}
entry2 = {"lead": lead2, "checks": [], "tasks": tasks(set())}

out = {"exported_at": "2027-01-05T00:00:00.000Z", "app": "Named Local", "version": 1, "leads": [entry1, entry2]}
path = pathlib.Path(__file__).with_name("legacy-demo-export.json")
path.write_text(json.dumps(out, indent=2) + "\n")
print("wrote", path)
