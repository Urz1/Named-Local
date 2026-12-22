import { openLocalDb } from "../src/local-d1";
import { audit, wipeDemo } from "../src/repo";

const { db, close } = await openLocalDb();
try {
  const r = await wipeDemo(db);
  await audit(db, {
    at: Date.now(),
    actor: "cli",
    action: "wipe-demo",
    entity: "leads",
    meta: { leads: r.leads },
  });
  console.log(`Removed ${r.leads} demo leads (matched on is_demo, not on name).`);
  if (r.r2Keys.length) console.log(`R2 objects to delete:\n${r.r2Keys.join("\n")}`);
} finally {
  await close();
}
