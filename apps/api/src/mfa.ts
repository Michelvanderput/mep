import { type Database, sessions, users } from "@mep/db";
import { and, eq, isNull, lt, or } from "drizzle-orm";
import { hashToken } from "./auth";
import type { Config } from "./config";
import {
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  generateSecret,
  hashRecovery,
  normalizeRecovery,
  otpauthUri,
  verifyTotp,
} from "./totp";
import type { User } from "./types";

export const MAX_MFA_ATTEMPTS = 5;

/** Begint de koppeling: bewaart een nieuw (nog niet actief) geheim. Alleen als 2FA nog niet aan staat. */
export async function startSetup(db: Database, config: Config, user: User) {
  if (user.totpEnabledAt) return null;
  const secret = generateSecret();
  await db
    .update(users)
    .set({ totpSecret: encryptSecret(secret, config.mfaKey), totpLastStep: null })
    .where(eq(users.id, user.id));
  return { secret, uri: otpauthUri(secret, user.email) };
}

/** Zet 2FA aan na een geldige eerste code. Geeft de herstelcodes (één keer te zien) terug. */
export async function enable(db: Database, config: Config, user: User, code: string) {
  if (user.totpEnabledAt || !user.totpSecret) return null;
  const step = verifyTotp(decryptSecret(user.totpSecret, config.mfaKey), code);
  if (step === null) return null;
  const recovery = generateRecoveryCodes();
  await db
    .update(users)
    .set({
      totpEnabledAt: new Date(),
      totpLastStep: step,
      recoveryCodes: recovery.map(hashRecovery),
    })
    .where(eq(users.id, user.id));
  return recovery;
}

/** Controleert een TOTP-code of herstelcode; een gebruikte code/herstelcode werkt daarna niet meer. */
export async function consumeCode(db: Database, config: Config, user: User, input: string) {
  if (!user.totpEnabledAt || !user.totpSecret) return false;
  const step = verifyTotp(
    decryptSecret(user.totpSecret, config.mfaKey),
    input,
    Date.now(),
    user.totpLastStep,
  );
  if (step !== null) {
    // Voorwaardelijke update: twee gelijktijdige verzoeken met dezelfde code winnen er niet allebei.
    const rows = await db
      .update(users)
      .set({ totpLastStep: step })
      .where(
        and(eq(users.id, user.id), or(isNull(users.totpLastStep), lt(users.totpLastStep, step))),
      )
      .returning({ id: users.id });
    return rows.length > 0;
  }
  const hash = hashRecovery(input);
  if (normalizeRecovery(input).length === 9 && user.recoveryCodes?.includes(hash)) {
    const rest = user.recoveryCodes.filter((h) => h !== hash);
    await db.update(users).set({ recoveryCodes: rest }).where(eq(users.id, user.id));
    return true;
  }
  return false;
}

/**
 * Tweede stap bij het inloggen. Na te veel foute pogingen wordt de halve sessie verwijderd,
 * zodat er opnieuw een inloglink nodig is.
 */
export async function completeChallenge(
  db: Database,
  config: Config,
  sessionToken: string,
  user: User,
  code: string,
): Promise<"ok" | "wrong" | "locked"> {
  const id = hashToken(sessionToken);
  const [s] = await db.select().from(sessions).where(eq(sessions.id, id)).limit(1);
  if (!s || s.userId !== user.id) return "locked";
  if (s.mfaAttempts >= MAX_MFA_ATTEMPTS) {
    await db.delete(sessions).where(eq(sessions.id, id));
    return "locked";
  }
  if (await consumeCode(db, config, user, code)) {
    await db.update(sessions).set({ mfaPending: false }).where(eq(sessions.id, id));
    return "ok";
  }
  const attempts = s.mfaAttempts + 1;
  if (attempts >= MAX_MFA_ATTEMPTS) {
    await db.delete(sessions).where(eq(sessions.id, id));
    return "locked";
  }
  await db.update(sessions).set({ mfaAttempts: attempts }).where(eq(sessions.id, id));
  return "wrong";
}

/** Zet 2FA uit; vraagt een geldige code. Nieuwe herstelcodes bestaan dan niet meer. */
export async function disable(db: Database, config: Config, user: User, code: string) {
  if (!(await consumeCode(db, config, user, code))) return false;
  await db
    .update(users)
    .set({ totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: null })
    .where(eq(users.id, user.id));
  return true;
}

/** Nieuwe herstelcodes (de oude vervallen); vraagt een geldige code. */
export async function regenerateRecovery(db: Database, config: Config, user: User, code: string) {
  if (!(await consumeCode(db, config, user, code))) return null;
  const recovery = generateRecoveryCodes();
  await db
    .update(users)
    .set({ recoveryCodes: recovery.map(hashRecovery) })
    .where(eq(users.id, user.id));
  return recovery;
}

export const needsMfaSetup = (config: Config, user: User) =>
  config.require2faSuperadmin && user.isSuperadmin && !user.totpEnabledAt;
