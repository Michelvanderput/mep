import { zValidator as baseValidator } from "@hono/zod-validator";
import type { ValidationTargets } from "hono";
import type { ZodType } from "zod";

// Standaardmeldingen van zod zijn Engels; onze eigen meldingen (in de schema's) zijn Nederlands.
const ZOD_DEFAULT = /^(invalid|too (small|big)|expected|unrecognized|required|input )/i;

/**
 * Zoals `zValidator`, maar met een leesbare fout: `{ error: "<eerste melding>", issues: [{ path, message }] }`.
 * (De standaard geeft `error` als object zonder `issues`, waardoor de UI alleen een algemene melding kon tonen.)
 */
export function zValidator<T extends ZodType, Target extends keyof ValidationTargets>(
  target: Target,
  schema: T,
) {
  return baseValidator(target, schema, (result, c) => {
    if (result.success) return;
    const issues = result.error.issues.map((i) => ({
      path: i.path.join("."),
      message: i.message,
    }));
    const first = issues[0];
    const error =
      first && !ZOD_DEFAULT.test(first.message)
        ? first.message
        : `Controleer de ingevulde velden${first?.path ? ` (${first.path})` : ""}`;
    return c.json({ error, issues }, 400);
  });
}
