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

describe("misbruik: toegestane websites en limiet per bezoeker", () => {
  const mk = () =>
    createApp({
      db,
      mailer: memoryMailer(),
      config: loadConfig({ IP_HASH_SALT: "test-zout" }),
      storage: memoryStorage(),
    });
  const send = (
    app: ReturnType<typeof createApp>,
    i: number,
    headers: Record<string, string> = {},
  ) =>
    app.request("/public/haven/forms", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ name: `Gast ${i}`, email: `g${i}@example.nl`, message: "hoi" }),
    });

  test("met toegestane websites: alleen die (en subdomeinen), niet zonder Origin; zonder lijst open", async () => {
    const app = mk();
    await db.update(tenants).set({ domains: ["haven.nl"] });
    expect((await send(app, 1, { origin: "https://haven.nl" })).status).toBe(201);
    expect((await send(app, 2, { origin: "https://www.haven.nl" })).status).toBe(201);
    const evil = await send(app, 3, { origin: "https://evil.nl" });
    expect(evil.status).toBe(403);
    expect((await evil.json()).error).toContain("alleen vanaf de website");
    expect((await send(app, 4)).status).toBe(403); // geen Origin
    await db.update(tenants).set({ domains: [] });
    expect((await send(app, 5)).status).toBe(201); // lijst leeg = elke website
  });

  test("per bezoeker max. 5 per uur per zaak; andere bezoeker mag wel; adres wordt gehasht opgeslagen", async () => {
    const app = mk();
    const ip = { "x-forwarded-for": "203.0.113.7, 10.0.0.1" };
    for (let i = 0; i < 5; i++) expect((await send(app, i, ip)).status).toBe(201);
    const blocked = await send(app, 6, ip);
    expect(blocked.status).toBe(429);
    expect((await send(app, 7, { "x-forwarded-for": "198.51.100.9" })).status).toBe(201);

    const rows = await db.select().from(submissions);
    const hashes = rows.map((r) => r.ipHash);
    expect(hashes.every((h) => h && /^[0-9a-f]{32}$/.test(h))).toBe(true);
    expect(JSON.stringify(rows)).not.toContain("203.0.113.7");
    // zelfde bezoeker, ander zout => ander pseudoniem (zout wordt gebruikt)
    const other = createApp({
      db,
      mailer: memoryMailer(),
      config: loadConfig({ IP_HASH_SALT: "ander-zout" }),
      storage: memoryStorage(),
    });
    await send(other, 99, { "x-forwarded-for": "198.51.100.9" });
    const last = (await db.select().from(submissions)).find((r) => r.name === "Gast 99");
    expect(last?.ipHash).not.toBe(rows.find((r) => r.name === "Gast 7")?.ipHash);
  });
});
