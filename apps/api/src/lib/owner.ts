import { hashPassword } from "better-auth/crypto";
import { z } from "zod";

const SAFE_EMAIL = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,}$/;
const SAFE_NAME = /^[\p{L}\p{N} .'-]{1,80}$/u;

export const ownerInputSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).regex(SAFE_EMAIL, "Enter a plain email address"),
  name: z.string().trim().regex(SAFE_NAME, "Letters, numbers, space . ' - only (max 80)"),
  password: z.string().min(12, "At least 12 characters").max(128),
});
export type OwnerInput = z.infer<typeof ownerInputSchema>;

const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

/**
 * SQL that creates the single owner (user + credential account) if and only if no user exists.
 *
 * This is the ONE place SQL is built as text: `wrangler d1 execute --file` cannot bind
 * parameters. Every interpolated value is generated here (uuid, scrypt hash, timestamp) or has
 * passed a strict allow-list regex above, and is quote-escaped on top of that. The statements are
 * idempotent in the safe direction: a second run inserts nothing.
 */
export async function ownerStatements(raw: OwnerInput, now = Date.now()): Promise<string[]> {
  const input = ownerInputSchema.parse(raw);
  const userId = crypto.randomUUID();
  const accountId = crypto.randomUUID();
  const hash = await hashPassword(input.password);
  return [
    `INSERT INTO user (id, name, email, email_verified, two_factor_enabled, created_at, updated_at) SELECT ${lit(userId)}, ${lit(input.name)}, ${lit(input.email)}, 1, 0, ${now}, ${now} WHERE NOT EXISTS (SELECT 1 FROM user);`,
    `INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at) SELECT ${lit(accountId)}, ${lit(userId)}, 'credential', ${lit(userId)}, ${lit(hash)}, ${now}, ${now} WHERE EXISTS (SELECT 1 FROM user WHERE id = ${lit(userId)});`,
    `INSERT INTO audit_log (at, actor, action, entity, entity_id, meta) SELECT ${now}, 'cli', 'owner.create', 'user', ${lit(userId)}, NULL WHERE EXISTS (SELECT 1 FROM user WHERE id = ${lit(userId)});`,
  ];
}
