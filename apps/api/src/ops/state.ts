import { drizzle, orm, schema } from "@named-local/db";

/** Key/value state for scheduled jobs, through Drizzle like every other table. */
export async function getOpsState(d1: D1Database, key: string): Promise<string | null> {
  const db = drizzle(d1, { schema });
  const [row] = await db
    .select({ value: schema.opsState.value })
    .from(schema.opsState)
    .where(orm.eq(schema.opsState.key, key));
  return row?.value ?? null;
}

export async function setOpsState(
  d1: D1Database,
  key: string,
  value: string,
  now: number,
): Promise<void> {
  const db = drizzle(d1, { schema });
  await db
    .insert(schema.opsState)
    .values({ key, value, updatedAt: now })
    .onConflictDoUpdate({ target: schema.opsState.key, set: { value, updatedAt: now } });
}
