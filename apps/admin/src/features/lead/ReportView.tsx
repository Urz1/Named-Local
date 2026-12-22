import {
  type CheckKind,
  type PublicReport,
  REPORT_FOOTER_NOTE,
  REPORT_HONESTY_NOTE,
} from "@named-local/core";
import { formatCalendarDate } from "@/lib/format";

const KIND: Record<CheckKind, string> = {
  baseline: "Baseline",
  day14: "Day 14 re-check",
  day30: "Day 30 re-check",
  extra: "Extra check",
};

const share = (c: { share: number | null } | null) => (c && c.share !== null ? `${c.share}%` : "—");

/**
 * The client page, rendered from the same `PublicReport` the public endpoint returns. The honesty
 * note and footer are fixed text from @named-local/core: there is no field for them to be edited.
 * Nothing here can show contact details, notes, money or evidence: `PublicReport` has none.
 */
export function ReportView({ report: r }: { report: PublicReport }) {
  const cur = r.current;
  const base = r.baseline;
  const compare = r.checks.length > 1 && base !== null;
  const was = (v: number | undefined) => (compare && v !== undefined ? `was ${v}` : "");
  return (
    <article
      aria-label="Client report preview"
      className="flex flex-col gap-4 rounded-lg border border-border bg-card p-5 text-card-foreground"
    >
      <header>
        <h2 className="text-2xl font-semibold">AI Visibility Report</h2>
        <p className="text-sm text-muted-foreground">
          {r.business}
          {r.city ? ` · ${r.city}` : ""}
          {r.date ? ` · ${formatCalendarDate(r.date)}` : ""}
        </p>
      </header>
      <div className="grid grid-cols-3 gap-3 text-center">
        <div className="rounded-md bg-accent p-3">
          <p className="text-2xl font-bold tabular-nums">{cur ? `${cur.total}/100` : "—"}</p>
          <p className="text-xs text-muted-foreground">AI Visibility Score</p>
        </div>
        <div className="rounded-md bg-muted p-3">
          <p className="text-2xl font-bold tabular-nums">{share(cur)}</p>
          <p className="text-xs text-muted-foreground">of checks named {r.business}</p>
        </div>
        <div className="rounded-md bg-muted p-3">
          <p className="text-2xl font-bold tabular-nums">
            {cur ? `${cur.named} / ${cur.runs}` : "—"}
          </p>
          <p className="text-xs text-muted-foreground">runs that named you</p>
        </div>
      </div>
      <section>
        <h3 className="font-semibold">The short answer</h3>
        <p className="whitespace-pre-wrap text-sm">{r.summary}</p>
      </section>
      {r.gaps.length > 0 ? (
        <section>
          <h3 className="font-semibold">Top gaps and fixes{compare ? " (done)" : ""}</h3>
          <ol className="list-decimal pl-5 text-sm">
            {r.gaps.map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ol>
        </section>
      ) : null}
      {r.competitors.length > 0 ? (
        <section>
          <h3 className="font-semibold">Who AI names instead of you</h3>
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                <th className="py-1 font-medium">Business</th>
                <th className="py-1 font-medium">Times named in answers</th>
              </tr>
            </thead>
            <tbody>
              {r.competitors.map((c) => (
                <tr key={c.name} className="border-t border-border">
                  <td className="py-1">{c.name}</td>
                  <td className="py-1 tabular-nums">{c.n}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
      {cur ? (
        <section>
          <h3 className="font-semibold">Your score</h3>
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                <th className="py-1 font-medium">Area</th>
                <th className="py-1 font-medium">Points</th>
                <th className="py-1 font-medium">Detail</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-t border-border">
                <td className="py-1">Named in AI answers</td>
                <td className="py-1 tabular-nums">{cur.ai} / 40</td>
                <td className="py-1">
                  {share(cur)} of runs{compare && base !== cur ? ` (was ${share(base)})` : ""}
                </td>
              </tr>
              <tr className="border-t border-border">
                <td className="py-1">Google Business Profile</td>
                <td className="py-1 tabular-nums">{cur.gbp} / 20</td>
                <td className="py-1">{was(base?.gbp)}</td>
              </tr>
              <tr className="border-t border-border">
                <td className="py-1">Reviews</td>
                <td className="py-1 tabular-nums">{cur.revs} / 15</td>
                <td className="py-1">{was(base?.revs)}</td>
              </tr>
              <tr className="border-t border-border">
                <td className="py-1">Consistent listings</td>
                <td className="py-1 tabular-nums">{cur.listings} / 10</td>
                <td className="py-1">{was(base?.listings)}</td>
              </tr>
              <tr className="border-t border-border">
                <td className="py-1">Website</td>
                <td className="py-1 tabular-nums">{cur.website} / 15</td>
                <td className="py-1">{was(base?.website)}</td>
              </tr>
            </tbody>
          </table>
        </section>
      ) : null}
      {compare ? (
        <section>
          <h3 className="font-semibold">Before and after</h3>
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                {["Check", "Date", "Named", "Share", "Score"].map((h) => (
                  <th key={h} className="py-1 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {r.checks.map((c) => (
                <tr key={`${c.kind}-${c.date}`} className="border-t border-border">
                  <td className="py-1">{KIND[c.kind]}</td>
                  <td className="py-1">{formatCalendarDate(c.date)}</td>
                  <td className="py-1 tabular-nums">
                    {c.named} of {c.runs}
                  </td>
                  <td className="py-1 tabular-nums">{share(c)}</td>
                  <td className="py-1 tabular-nums">
                    <strong>{c.total}</strong> / 100
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
      {r.done.length > 0 ? (
        <section>
          <h3 className="font-semibold">What was done</h3>
          <ul className="list-disc pl-5 text-sm">
            {r.done.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        </section>
      ) : null}
      {r.next ? (
        <section>
          <h3 className="font-semibold">What happens next</h3>
          <p className="whitespace-pre-wrap text-sm">{r.next}</p>
        </section>
      ) : null}
      <p className="rounded-md bg-muted p-3 text-sm" data-testid="honesty-note">
        <strong>About this report:</strong> {REPORT_HONESTY_NOTE}
      </p>
      <footer className="text-xs text-muted-foreground">
        Prepared by Named Local · {REPORT_FOOTER_NOTE}
      </footer>
    </article>
  );
}
