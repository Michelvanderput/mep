import { createHash } from "node:crypto";

/**
 * Pseudoniem van het IP-adres van de bezoeker, alleen om misbruik te beperken. We bewaren nooit het adres zelf.
 * Op Vercel zet het platform `x-forwarded-for`; het eerste adres is de bezoeker. Zonder adres (bv. lokaal) null.
 */
export function clientIpHash(
  headers: { get(name: string): string | null | undefined },
  salt: string,
): string | null {
  const raw =
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip")?.trim();
  if (!raw) return null;
  return createHash("sha256").update(`${salt}:${raw}`).digest("hex").slice(0, 32);
}
