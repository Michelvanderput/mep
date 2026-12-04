import { type Database, memberships, users } from "@mep/db";
import { and, eq, inArray } from "drizzle-orm";
import type { Config } from "./config";
import type { Mailer } from "./mailer";

// "nieuw" of "nieuwe" hangt af van het woord (het contactbericht, de groepsaanvraag).
const TYPE_LABEL: Record<string, { adj: string; noun: string }> = {
  contact: { adj: "nieuw", noun: "contactbericht" },
  group: { adj: "nieuwe", noun: "groepsaanvraag" },
  job: { adj: "nieuwe", noun: "sollicitatie" },
};
const FIELD_LABEL: Record<string, string> = {
  guests: "Aantal personen",
  date: "Datum",
  occasion: "Gelegenheid",
  budget: "Budget",
};

/** Haalt regeleinden en stuurtekens weg, zodat gasttekst nooit een mailkop kan verknoeien. */
const oneLine = (s: string, max = 80) =>
  Array.from(s, (ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? " " : ch))
    .join("")
    .replace(/ {2,}/g, " ")
    .trim()
    .slice(0, max);

export interface SubmissionForMail {
  type: string;
  name: string;
  email: string;
  phone: string | null;
  message: string;
  data: Record<string, string | number | boolean> | null;
}

/**
 * Mailt de eigenaren en managers van een zaak dat er een nieuw bericht is, zodat een
 * groepsaanvraag niet dagen blijft liggen. Antwoorden gaan rechtstreeks naar de gast (reply-to).
 * Een mislukte mail mag het versturen van het formulier nooit kapotmaken.
 */
export async function notifyNewSubmission(
  deps: { db: Database; mailer: Mailer; config: Config },
  tenant: { id: string; name: string; slug: string },
  sub: SubmissionForMail,
) {
  try {
    const recipients = await deps.db
      .select({ email: users.email })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(
        and(eq(memberships.tenantId, tenant.id), inArray(memberships.role, ["owner", "manager"])),
      );
    if (recipients.length === 0) return;

    const kind = TYPE_LABEL[sub.type] ?? { adj: "nieuw", noun: "bericht" };
    const subject = `${kind.adj[0]?.toUpperCase()}${kind.adj.slice(1)} ${kind.noun} van ${oneLine(sub.name, 60)} · ${oneLine(tenant.name, 40)}`;
    const details = Object.entries(sub.data ?? {})
      .map(([k, v]) => `${FIELD_LABEL[k] ?? oneLine(k, 30)}: ${oneLine(String(v), 120)}`)
      .join("\n");
    const message = sub.message.length > 600 ? `${sub.message.slice(0, 600)}…` : sub.message;
    const text = [
      `Er is een ${kind.adj} ${kind.noun} binnengekomen via je website.`,
      "",
      `Van: ${oneLine(sub.name, 100)} <${sub.email}>${sub.phone ? `\nTelefoon: ${oneLine(sub.phone, 30)}` : ""}`,
      ...(details ? ["", details] : []),
      "",
      message,
      "",
      `Bekijk en beantwoord het in je inbox: ${deps.config.adminUrl}/t/${tenant.slug}/inbox`,
      "Je kunt ook rechtstreeks op deze mail antwoorden: het antwoord gaat naar de gast.",
    ].join("\n");

    await Promise.all(
      recipients.map(async (r) => {
        try {
          await deps.mailer.send({ to: r.email, subject, text, replyTo: sub.email });
        } catch (err) {
          console.error("Notificatiemail mislukt:", err instanceof Error ? err.message : err);
        }
      }),
    );
  } catch (err) {
    console.error("Notificatie mislukt:", err instanceof Error ? err.message : err);
  }
}
