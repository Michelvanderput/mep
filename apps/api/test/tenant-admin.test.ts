import {
  auditLog,
  type Database,
  memberships,
  menuItems,
  submissions,
  tenants,
  users,
} from "@mep/db";
import { createTestDb } from "@mep/db/testing";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { beforeEach, describe, expect, test } from "vitest";
import { createApp } from "../src/app";
import { loadConfig } from "../src/config";
import { memoryMailer } from "../src/mailer";
import { memoryStorage } from "../src/storage";

let db: Database;
let mailer: ReturnType<typeof memoryMailer>;
let storage: ReturnType<typeof memoryStorage>;
let app: ReturnType<typeof createApp>;

const send = (method: string, path: string, body?: unknown, cookie?: string) =>
  app.request(path, {
    method,
    headers: { "content-type": "application/json", ...(cookie && { cookie }) },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });

async function loginAs(email: string) {
  await send("POST", "/auth/request", { email });
  const token = /token=([\w-]+)/.exec(mailer.sent.at(-1)?.text ?? "")?.[1];
  return ((await send("POST", "/auth/verify", { token })).headers.get("set-cookie") ?? "").split(
    ";",
  )[0] as string;
}
async function tenantWithOwner(slug: string, email: string) {
  const [t] = await db.insert(tenants).values({ slug, name: slug }).returning();
  const [u] = await db.insert(users).values({ email }).onConflictDoNothing().returning();
  const user = u ?? (await db.select().from(users).where(eq(users.email, email)))[0];
  await db
    .insert(memberships)
    .values({ tenantId: t?.id as string, userId: user?.id as string, role: "owner" });
  return { tenantId: t?.id as string, userId: user?.id as string };
}

beforeEach(async () => {
  db = await createTestDb();
  mailer = memoryMailer();
  storage = memoryStorage();
  app = createApp({ db, mailer, config: loadConfig({}), storage });
});

describe("zaak schorsen", () => {
  test("geschorst: eigenaar krijgt 403, site en formulier zijn uit, superadmin komt er nog in; activeren herstelt", async () => {
    await tenantWithOwner("haven", "sanne@example.nl");
    await db.insert(users).values({ email: "dev@mep.nl", isSuperadmin: true });
    const owner = await loginAs("sanne@example.nl");
    const admin = await loginAs("dev@mep.nl");
    expect((await send("GET", "/t/haven/today", undefined, owner)).status).toBe(200);

    expect(
      (await send("POST", "/admin/tenants/haven/status", { status: "suspended" }, owner)).status,
    ).toBe(403); // eigenaar mag niet
    expect(
      (await send("POST", "/admin/tenants/haven/status", { status: "kapot" }, admin)).status,
    ).toBe(400);
    expect(
      (await send("POST", "/admin/tenants/haven/status", { status: "suspended" }, admin)).status,
    ).toBe(200);

    const blocked = await send("GET", "/t/haven/today", undefined, owner);
    expect(blocked.status).toBe(403);
    expect((await blocked.json()).error).toContain("geschorst");
    expect((await send("GET", "/t/haven/today", undefined, admin)).status).toBe(200); // superadmin wel
    expect((await app.request("/public/haven/info")).status).toBe(404);
    expect(
      (
        await send("POST", "/public/haven/forms", {
          name: "A",
          email: "a@example.nl",
          message: "hoi",
        })
      ).status,
    ).toBe(404);
    // een buitenstaander leest er niets over: nog steeds 404
    await db.insert(users).values({ email: "vreemd@example.nl" });
    const stranger = await loginAs("vreemd@example.nl");
    expect((await send("GET", "/t/haven/today", undefined, stranger)).status).toBe(404);

    expect(
      (await send("POST", "/admin/tenants/haven/status", { status: "active" }, admin)).status,
    ).toBe(200);
    expect((await send("GET", "/t/haven/today", undefined, owner)).status).toBe(200);
    expect((await app.request("/public/haven/info")).status).toBe(200);
    const actions = (await db.select().from(auditLog)).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["tenant.suspend", "tenant.activate"]));
  });
});

describe("zaak verwijderen", () => {
  test("bevestiging vereist, alleen superadmin; verwijdert alles inclusief foto's en losse gebruikers", async () => {
    const { tenantId } = await tenantWithOwner("haven", "sanne@example.nl");
    // Mo zit in twee zaken: blijft bestaan
    const other = await tenantWithOwner("ander", "mo@example.nl");
    await db.insert(memberships).values({ tenantId, userId: other.userId, role: "manager" });
    await db.insert(users).values({ email: "dev@mep.nl", isSuperadmin: true });
    const owner = await loginAs("sanne@example.nl");
    const admin = await loginAs("dev@mep.nl");

    // gegevens in de zaak
    const { menu } = await (await send("POST", "/t/haven/menus", { name: "Diner" }, owner)).json();
    const { section } = await (
      await send("POST", `/t/haven/menus/${menu.id}/sections`, { name: "Voor" }, owner)
    ).json();
    await send(
      "POST",
      `/t/haven/sections/${section.id}/items`,
      { name: "Soep", priceCents: 800 },
      owner,
    );
    await send("POST", "/public/haven/forms", {
      name: "Gast",
      email: "gast@example.nl",
      message: "bericht",
    });
    const png = await sharp({ create: { width: 20, height: 20, channels: 3, background: "#fff" } })
      .png()
      .toBuffer();
    const form = new FormData();
    form.set("file", new File([new Uint8Array(png)], "x.png", { type: "image/png" }));
    await app.request("/t/haven/media", { method: "POST", headers: { cookie: owner }, body: form });
    expect(storage.keys().length).toBe(3);

    expect((await send("DELETE", "/admin/tenants/haven", undefined, owner)).status).toBe(403);
    expect((await send("DELETE", "/admin/tenants/haven", undefined, admin)).status).toBe(400); // zonder bevestiging
    expect(
      (await send("DELETE", "/admin/tenants/haven?confirm=verkeerd", undefined, admin)).status,
    ).toBe(400);
    expect(
      (await send("DELETE", "/admin/tenants/bestaat-niet?confirm=bestaat-niet", undefined, admin))
        .status,
    ).toBe(404);
    expect((await db.select().from(tenants).where(eq(tenants.slug, "haven"))).length).toBe(1);

    const res = await send("DELETE", "/admin/tenants/haven?confirm=haven", undefined, admin);
    expect(res.status).toBe(200);
    expect((await res.json()).removedUsers).toBe(1); // alleen Sanne

    expect(await db.select().from(tenants).where(eq(tenants.slug, "haven"))).toHaveLength(0);
    expect(await db.select().from(menuItems)).toHaveLength(0);
    expect(await db.select().from(submissions)).toHaveLength(0);
    expect(storage.keys()).toHaveLength(0); // foto's zijn weg
    const left = (await db.select().from(users)).map((u) => u.email).sort();
    expect(left).toEqual(["dev@mep.nl", "mo@example.nl"]); // Sanne weg; Mo (andere zaak) en superadmin blijven
    expect((await db.select().from(tenants)).map((t) => t.slug)).toEqual(["ander"]);

    // geen restanten van de zaak in het logboek, wel één regel dat het is gebeurd
    const logs = await db.select().from(auditLog);
    expect(logs.every((l) => l.tenantId === null)).toBe(true);
    const del = logs.find((l) => l.action === "tenant.delete");
    expect(del?.data).toMatchObject({ slug: "haven", removedUsers: 1 });
    // Sanne kan niet meer inloggen
    expect((await send("GET", "/t/haven/today", undefined, owner)).status).toBe(401);
  });
});
