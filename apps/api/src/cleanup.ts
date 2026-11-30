import { type Database, loginTokens, sessions, submissions } from "@mep/db";
import { and, eq, lt, ne, or } from "drizzle-orm";

const DAY = 86_400_000;
const JOB_RETENTION_DAYS = 28;

/**
 * Ruimt verlopen gegevens op. Wordt dagelijks aangeroepen via een cron (zie /cron/cleanup).
 * - verlopen of gebruikte inlogtokens en verlopen sessies;
 * - afgehandelde formulierberichten ouder dan de bewaartermijn (AVG: bewaar niet langer dan nodig):
 *   12 maanden, voor sollicitaties 28 dagen.
 */
export async function runCleanup(
  db: Database,
  now = new Date(),
  opts: { submissionRetentionDays?: number } = {},
) {
  const retention = opts.submissionRetentionDays ?? 365;
  const tokens = await db
    .delete(loginTokens)
    .where(lt(loginTokens.expiresAt, new Date(now.getTime() - DAY)))
    .returning({ id: loginTokens.id });
  const expiredSessions = await db
    .delete(sessions)
    .where(lt(sessions.expiresAt, now))
    .returning({ id: sessions.id });
  // Afgehandelde berichten: gewone berichten na de bewaartermijn (standaard 12 maanden),
  // sollicitaties al na 4 weken (gegevens van kandidaten bewaar je niet langer dan nodig).
  const oldSubmissions = await db
    .delete(submissions)
    .where(
      and(
        eq(submissions.status, "done"),
        or(
          and(
            ne(submissions.type, "job"),
            lt(submissions.updatedAt, new Date(now.getTime() - retention * DAY)),
          ),
          and(
            eq(submissions.type, "job"),
            lt(submissions.updatedAt, new Date(now.getTime() - JOB_RETENTION_DAYS * DAY)),
          ),
        ),
      ),
    )
    .returning({ id: submissions.id });
  return {
    loginTokens: tokens.length,
    sessions: expiredSessions.length,
    submissions: oldSubmissions.length,
  };
}
