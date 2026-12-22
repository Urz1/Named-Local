import { audit, type Db, orm, schema } from "@named-local/db";
import { sha256Hex } from "./crypto";

/**
 * Escalating lockout for failed sign-ins, keyed by sha256(email) so nonexistent emails behave
 * exactly like real ones (no account enumeration) and no address is stored.
 *
 *   failures 1-4  → no delay
 *   failure  5    → 30 s,   6 → 60 s,  7 → 120 s ... capped at 15 min
 *   a success, or 1 hour without failures, resets the counter
 */
export const FREE_ATTEMPTS = 4;
export const BASE_LOCK_MS = 30_000;
export const MAX_LOCK_MS = 15 * 60_000;
export const RESET_AFTER_MS = 60 * 60_000;

export function lockDurationMs(failures: number): number {
  if (failures <= FREE_ATTEMPTS) return 0;
  return Math.min(MAX_LOCK_MS, BASE_LOCK_MS * 2 ** (failures - FREE_ATTEMPTS - 1));
}

/**
 * Sign-in lock key: the account AND the caller's address. Keying on the account alone would let a
 * stranger who knows the owner's email lock the owner out forever with five bad guesses every 15
 * minutes. Guessing from many addresses is bounded by the per-IP rate limiter and a 12+ character
 * password, which is the better trade for a one-owner service.
 */
export const throttleKey = (email: string, ip: string) =>
  sha256Hex(`signin|${email.trim().toLowerCase()}|${ip}`);

/**
 * Second-factor lock key: one fixed key. The second factor is only reachable after the PASSWORD was
 * accepted, so a stranger cannot trigger this lock, and an attacker who has the password cannot dodge
 * it by changing address (which is what makes 6-digit codes brute-forceable otherwise).
 */
export const totpThrottleKey = () => sha256Hex("totp|owner");

const t = schema.loginThrottle;

/** Seconds the caller must still wait, or 0. */
export async function lockedForSeconds(db: Db, key: string, now: number): Promise<number> {
  const [row] = await db.select().from(t).where(orm.eq(t.key, key));
  if (!row || row.lockedUntil <= now) return 0;
  return Math.ceil((row.lockedUntil - now) / 1000);
}

export async function recordFailure(db: Db, key: string, now: number): Promise<number> {
  // One atomic upsert: increments (or restarts the count after a quiet hour) and returns the count.
  const [row] = await db
    .insert(t)
    .values({ key, failures: 1, lockedUntil: 0, lastFailureAt: now })
    .onConflictDoUpdate({
      target: t.key,
      set: {
        failures: orm.sql`case when ${now} - ${t.lastFailureAt} > ${RESET_AFTER_MS} then 1 else ${t.failures} + 1 end`,
        lastFailureAt: now,
      },
    })
    .returning({ failures: t.failures });
  const failures = row?.failures ?? 1;
  const lock = lockDurationMs(failures);
  if (lock > 0) {
    await db
      .update(t)
      .set({ lockedUntil: now + lock })
      .where(orm.eq(t.key, key));
    await audit(db, {
      at: now,
      actor: "anonymous",
      action: "auth.locked",
      entity: "session",
      meta: { keyPrefix: key.slice(0, 8), failures, seconds: Math.round(lock / 1000) },
    });
  }
  return failures;
}

export async function recordSuccess(db: Db, key: string): Promise<void> {
  await db.delete(t).where(orm.eq(t.key, key));
}
