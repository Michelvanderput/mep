import { type Database, memberships, submissions, tenants, users } from "@mep/db";
import { createTestDb } from "@mep/db/testing";
import { beforeEach, describe, expect, test } from "vitest";
import { createApp } from "../src/app";
import { loadConfig } from "../src/config";
import { type Mailer, memoryMailer } from "../src/mailer";
import { memoryStorage } from "../src/storage";

let db: Database;
let tenantId: string;

const post = (app: ReturnType<typeof createApp>, body: object) =>
  app.request("/public/haven/forms", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

async function team() {
  const add = async (email: string, role: "owner" | "manager" | "kitchen" | "staff") => {
    const [u] = await db.insert(users).values({ email }).returning();
    await db.insert(memberships).values({ tenantId, userId: u?.id as string, role });
  };
  await add("sanne@example.nl", "owner");
  await add("mo@example.nl", "manager");
  await add("lotte@example.nl", "kitchen");
  await add("sam@example.nl", "staff");
}

beforeEach(async () => {
  db = await createTestDb();
  const [t] = await db.insert(tenants).values({ slug: "haven", name: "De Haven" }).returning();
  tenantId = t?.id as string;
  await team();
});

describe("melding bij een nieuw bericht", () => {
  test("eigenaar en manager krijgen een mail met reply-to naar de gast; keuken en medewerker niet", async () => {
    const mailer = memoryMailer();
    const app = createApp({
      db,
      mailer,
      config: loadConfig({ ADMIN_URL: "https://beheer.example.nl" }),
      storage: memoryStorage(),
    });
    const res = await post(app, {
      type: "group",
      name: "Jan de Vries",
      email: "Jan@Example.nl",
      phone: "06 12345678",
      message: "14 personen op 12 mei",
      data: { guests: 14, date: "2026-05-12" },
    });
    expect(res.status).toBe(201);

    expect(mailer.sent.map((m) => m.to).sort()).toEqual(["mo@example.nl", "sanne@example.nl"]);
    const mail = mailer.sent[0];
    expect(mail?.replyTo).toBe("jan@example.nl");
    expect(mail?.subject).toBe("Nieuwe groepsaanvraag van Jan de Vries · De Haven");
    expect(mail?.text).toContain("Aantal personen: 14");
    expect(mail?.text).toContain("14 personen op 12 mei");
    expect(mail?.text).toContain("https://beheer.example.nl/t/haven/inbox");
  });

  test("een mislukte mail breekt het formulier niet en het bericht staat in de inbox", async () => {
    const broken: Mailer = {
      async send() {
        throw new Error("mailserver weg");
      },
    };
    const app = createApp({ db, mailer: broken, config: loadConfig({}), storage: memoryStorage() });
    expect((await post(app, { name: "Gast", email: "g@example.nl", message: "hoi" })).status).toBe(
      201,
    );
    expect(await db.select().from(submissions)).toHaveLength(1);
  });

  test("gasttekst kan de onderwerpregel niet verknoeien en lange berichten worden ingekort", async () => {
    const mailer = memoryMailer();
    const app = createApp({ db, mailer, config: loadConfig({}), storage: memoryStorage() });
    await post(app, {
      name: "Gast\r\nBcc: boos@evil.nl",
      email: "g@example.nl",
      message: "x".repeat(1500),
    });
    const mail = mailer.sent[0];
    expect(mail?.subject).not.toMatch(/[\r\n]/);
    expect(mail?.subject).toContain("Gast Bcc: boos@evil.nl");
    expect(mail?.text.length).toBeLessThan(1500);
  });

  test("hoogstens 10 mails per uur per zaak; berichten blijven wel binnenkomen", async () => {
    const mailer = memoryMailer();
    const app = createApp({ db, mailer, config: loadConfig({}), storage: memoryStorage() });
    for (let i = 0; i < 12; i++) {
      expect(
        (await post(app, { name: `Gast ${i}`, email: `g${i}@example.nl`, message: "hoi" })).status,
      ).toBe(201);
    }
    expect(await db.select().from(submissions)).toHaveLength(12);
    expect(mailer.sent).toHaveLength(10 * 2); // 10 berichten x (eigenaar + manager)
  });

  test("een zaak zonder eigenaar of manager mailt niemand", async () => {
    await db.delete(memberships);
    const mailer = memoryMailer();
    const app = createApp({ db, mailer, config: loadConfig({}), storage: memoryStorage() });
    expect((await post(app, { name: "Gast", email: "g@example.nl", message: "hoi" })).status).toBe(
      201,
    );
    expect(mailer.sent).toHaveLength(0);
  });
});
