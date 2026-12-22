import { openLocalDb } from "../src/local-d1";
import { audit, purgeDeletedLeads } from "../src/repo";

const days = Number(process.argv[2] ?? 30);
if (!Number.isFinite(days) || days < 0)
  throw new Error("usage: db:purge [days-since-soft-delete=30]");

const { db, close } = await openLocalDb();
try {
  const now = Date.now();
  const r = await purgeDeletedLeads(db, { now, olderThanMs: days * 86_400_000 });
  await audit(db, {
    at: now,
    actor: "cli",
    action: "purge-deleted-leads",
    entity: "leads",
    meta: { leads: r.leads, days },
  });
  console.log(`Purged ${r.leads} leads soft-deleted more than ${days} days ago.`);
  if (r.r2Keys.length) console.log(`R2 objects to delete:\n${r.r2Keys.join("\n")}`);
} finally {
  await close();
}
