import { z } from "zod";

/** Maakt van "https://www.Bistro.nl/contact" of "bistro.nl" een schone hostnaam, of null als het geen domein is. */
export function normalizeDomain(input: string): string | null {
  let s = input.trim().toLowerCase();
  if (!s) return null;
  if (/^https?:\/\//.test(s)) {
    try {
      s = new URL(s).hostname;
    } catch {
      return null;
    }
  }
  s = s
    .replace(/\/.*$/, "")
    .replace(/:\d+$/, "")
    .replace(/^\.+|\.+$/g, "");
  return /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(s) ? s : null;
}

/** Lijst toegestane websites voor het formulier: gecontroleerd, opgeschoond en ontdubbeld. */
export const domainListSchema = z
  .array(z.string().max(300))
  .max(10, "Maximaal 10 websites")
  .transform((list, ctx) => {
    const out: string[] = [];
    for (const raw of list) {
      if (!raw.trim()) continue;
      const d = normalizeDomain(raw);
      if (!d) {
        ctx.addIssue({
          code: "custom",
          message: `"${raw.trim()}" is geen geldig domein, bijvoorbeeld bistrodehaven.nl`,
        });
        return z.NEVER;
      }
      if (!out.includes(d)) out.push(d);
    }
    return out;
  });

/** Mag een verzoek met deze Origin het formulier gebruiken? Een lege lijst betekent: elke website. */
export function originAllowed(domains: string[], origin: string | undefined | null): boolean {
  if (domains.length === 0) return true;
  if (!origin) return false;
  let host: string;
  try {
    host = new URL(origin).hostname.toLowerCase();
  } catch {
    return false;
  }
  return domains.some((d) => host === d || host.endsWith(`.${d}`));
}
