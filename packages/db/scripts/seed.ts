import { openLocalDb } from "../src/local-d1";
import { audit } from "../src/repo";
import { seedDemo } from "../src/seed";

const { db, close } = await openLocalDb({ persist: process.env.PERSIST_V3_DIR }); // PERSIST_V3_DIR: e.g. the restore drill
try {
  const at = Date.now();
  const r = await seedDemo(db, at);
  await audit(db, { at, actor: "cli", action: "seed-demo", entity: "leads", meta: r });
  console.log(`Seeded ${r.leads} demo leads and ${r.checks} checks (is_demo = 1).`);
} finally {
  await close();
}
