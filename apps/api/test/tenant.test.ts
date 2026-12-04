import { type Database, memberships, tenants, users } from "@mep/db";
import { createTestDb } from "@mep/db/testing";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, test } from "vitest";
import { createApp } from "../src/app";
import { loadConfig } from "../src/config";
import { memoryMailer } from "../src/mailer";
import { memoryStorage } from "../src/storage";

let db: Database;
let mailer: ReturnType<typeof memoryMailer>;
let app: ReturnType<typeof createApp>;
let tenantId: string;

const send = (method: string, path: string, body?: unknown, cookie?: string) =>
  app.request(path, {
    method,
    headers: { "content-type": "application/json", ...(cookie && { cookie }) },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });

async function login(email: string) {
  await send("POST", "/auth/request", { email });
  const token = /token=([\w-]+)/.exec(mailer.sent.at(-1)?.text ?? "")?.[1] ?? "";
  const res = await send("POST", "/auth/verify", { token });
  return (res.headers.get("set-cookie") ?? "").split(";")[0] as string;
}

async function addMember(
  email: string,
  role: "owner" | "manager" | "kitchen" | "staff",
  tId = tenantId,
) {
  const [u] = await db.insert(users).values({ email }).onConflictDoNothing().returning();
  const [user] = u ? [u] : await db.select().from(users).where(eq(users.email, email));
  await db.insert(memberships).values({ tenantId: tId, userId: user?.id as string, role });
  return login(email);
}

const week = [[], [{ open: "12:00", close: "22:00" }], [], [], [], [], []];

beforeEach(async () => {
  db = await createTestDb();
  mailer = memoryMailer();
  app = createApp({ db, mailer, config: loadConfig({}), storage: memoryStorage() });
  const [t] = await db.insert(tenants).values({ slug: "haven", name: "De Haven" }).returning();
  tenantId = t?.id as string;
});

describe("toegang", () => {
  test("zonder login 401, vreemde zaak 404", async () => {
    expect((await send("GET", "/t/haven/today")).status).toBe(401);
    const [other] = await db.insert(tenants).values({ slug: "ander", name: "Ander" }).returning();
    const cookie = await addMember("sanne@example.nl", "owner", other?.id);
    expect((await send("GET", "/t/haven/today", undefined, cookie)).status).toBe(404);
  });

  test("rollen: keuken mag kaart maar niet tijden of inbox", async () => {
    const cookie = await addMember("lotte@example.nl", "kitchen");
    expect((await send("GET", "/t/haven/menus", undefined, cookie)).status).toBe(200);
    expect((await send("GET", "/t/haven/hours", undefined, cookie)).status).toBe(403);
    expect((await send("GET", "/t/haven/submissions", undefined, cookie)).status).toBe(403);
    const today = await (await send("GET", "/t/haven/today", undefined, cookie)).json();
    expect(today.inbox).toBeNull();
  });
});

describe("openingstijden", () => {
  test("weekschema opslaan, valideren en uitzondering voor vandaag", async () => {
    const cookie = await addMember("sanne@example.nl", "owner");
    expect((await send("PUT", "/t/haven/hours/venue", { schedule: week }, cookie)).status).toBe(
      200,
    );
    const bad = [[{ open: "20:00", close: "20:00" }], [], [], [], [], [], []];
    expect((await send("PUT", "/t/haven/hours/venue", { schedule: bad }, cookie)).status).toBe(400);

    const got = await (await send("GET", "/t/haven/hours", undefined, cookie)).json();
    expect(got.venue[1]).toEqual([{ open: "12:00", close: "22:00" }]);

    await send("POST", "/t/haven/today/override", { mode: "closed", reason: "Ziekte" }, cookie);
    const today = await (await send("GET", "/t/haven/today", undefined, cookie)).json();
    expect(today.status.open).toBe(false);
    expect(today.status.exception.reason).toBe("Ziekte");

    await send("POST", "/t/haven/today/override", { mode: "reset" }, cookie);
    const again = await (await send("GET", "/t/haven/today", undefined, cookie)).json();
    expect(again.status.exception).toBeNull();
  });
});

describe("menukaart", () => {
  test("kaart, categorie, gerecht, op = op en verwijderen", async () => {
    const cookie = await addMember("sanne@example.nl", "owner");
    const { menu } = await (await send("POST", "/t/haven/menus", { name: "Diner" }, cookie)).json();
    const { section } = await (
      await send("POST", `/t/haven/menus/${menu.id}/sections`, { name: "Voorgerechten" }, cookie)
    ).json();
    const created = await send(
      "POST",
      `/t/haven/sections/${section.id}/items`,
      { name: "Gerookte paling", priceCents: 1450, allergens: ["fish", "gluten"] },
      cookie,
    );
    expect(created.status).toBe(201);
    const { item } = await created.json();

    await send("POST", `/t/haven/items/${item.id}/soldout`, { soldOut: true, until: null }, cookie);
    const list = await (await send("GET", "/t/haven/menus", undefined, cookie)).json();
    const listed = list.menus[0].sections[0].items[0];
    expect(listed).toMatchObject({
      name: "Gerookte paling",
      unavailable: true,
      allergensChecked: true,
    });

    // Uitverkocht tot een datum in het verleden telt niet meer
    await send(
      "POST",
      `/t/haven/items/${item.id}/soldout`,
      { soldOut: true, until: "2000-01-01" },
      cookie,
    );
    const past = await (await send("GET", `/t/haven/items/${item.id}`, undefined, cookie)).json();
    expect(past.item.unavailable).toBe(false);

    expect((await send("DELETE", `/t/haven/items/${item.id}`, undefined, cookie)).status).toBe(200);
    expect((await send("GET", `/t/haven/items/${item.id}`, undefined, cookie)).status).toBe(404);
  });

  test("ongeldig allergeen en lege naam worden geweigerd", async () => {
    const cookie = await addMember("sanne@example.nl", "owner");
    const { menu } = await (await send("POST", "/t/haven/menus", { name: "Diner" }, cookie)).json();
    const { section } = await (
      await send("POST", `/t/haven/menus/${menu.id}/sections`, { name: "A" }, cookie)
    ).json();
    const post = (b: unknown) => send("POST", `/t/haven/sections/${section.id}/items`, b, cookie);
    expect((await post({ name: "X", priceCents: 100, allergens: ["kaas"] })).status).toBe(400);
    expect((await post({ name: " ", priceCents: 100 })).status).toBe(400);
  });

  test("een andere zaak kan mijn gerecht niet wijzigen", async () => {
    const cookie = await addMember("sanne@example.nl", "owner");
    const { menu } = await (await send("POST", "/t/haven/menus", { name: "Diner" }, cookie)).json();
    const { section } = await (
      await send("POST", `/t/haven/menus/${menu.id}/sections`, { name: "A" }, cookie)
    ).json();
    const { item } = await (
      await send(
        "POST",
        `/t/haven/sections/${section.id}/items`,
        { name: "X", priceCents: 1 },
        cookie,
      )
    ).json();

    const [other] = await db.insert(tenants).values({ slug: "ander", name: "Ander" }).returning();
    const otherCookie = await addMember("piet@example.nl", "owner", other?.id);
    const res = await send("DELETE", `/t/ander/items/${item.id}`, undefined, otherCookie);
    expect(res.status).toBe(200); // geen fout, maar...
    expect((await send("GET", `/t/haven/items/${item.id}`, undefined, cookie)).status).toBe(200); // ...niets verwijderd
  });
});

describe("inbox", () => {
  test("publiek formulier komt binnen, status aanpassen", async () => {
    const res = await send("POST", "/public/haven/forms", {
      type: "group",
      name: "Jan",
      email: "Jan@Example.nl",
      message: "14 personen op 12 mei",
      data: { guests: 14 },
    });
    expect(res.status).toBe(201);
    expect(
      (
        await send("POST", "/public/haven/forms", {
          name: "Bot",
          email: "b@x.nl",
          message: "hi",
          website: "spam",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await send("POST", "/public/nietbestaand/forms", {
          name: "A",
          email: "a@x.nl",
          message: "hi",
        })
      ).status,
    ).toBe(404);

    const cookie = await addMember("sanne@example.nl", "owner");
    const today = await (await send("GET", "/t/haven/today", undefined, cookie)).json();
    expect(today.inbox.newCount).toBe(1);

    const list = await (
      await send("GET", "/t/haven/submissions?status=new", undefined, cookie)
    ).json();
    const id = list.submissions[0].id;
    expect(list.submissions[0].email).toBe("jan@example.nl");
    await send(
      "PATCH",
      `/t/haven/submissions/${id}`,
      { status: "in_progress", note: "Teruggebeld" },
      cookie,
    );
    const after = await (await send("GET", "/t/haven/submissions", undefined, cookie)).json();
    expect(after.counts).toEqual({ in_progress: 1 });
  });
});

describe("meldingen en specials (beheer)", () => {
  test("aanmaken, in /today zien, verwijderen; rechten per rol", async () => {
    const owner = await addMember("sanne@example.nl", "owner");
    const kitchen = await addMember("lotte@example.nl", "kitchen");
    const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" });

    expect(
      (
        await send(
          "POST",
          "/t/haven/announcements",
          { text: "Gesloten wegens ziekte", endsOn: today },
          owner,
        )
      ).status,
    ).toBe(201);
    expect((await send("POST", "/t/haven/announcements", { text: "x" }, kitchen)).status).toBe(403); // keuken: geen meldingen
    expect((await send("POST", "/t/haven/announcements", { text: "" }, owner)).status).toBe(400);

    const sp = await send(
      "POST",
      "/t/haven/specials",
      { name: "Dagsoep", priceCents: 750, startsOn: today, endsOn: today },
      kitchen,
    );
    expect(sp.status).toBe(201); // keuken mag specials
    expect(
      (
        await send(
          "POST",
          "/t/haven/specials",
          { name: "Fout", startsOn: today, endsOn: "2000-01-01" },
          owner,
        )
      ).status,
    ).toBe(400);

    const t = await (await send("GET", "/t/haven/today", undefined, owner)).json();
    expect(t.live.announcements).toHaveLength(1);
    expect(t.live.specials).toHaveLength(1);

    await send("DELETE", `/t/haven/specials/${t.live.specials[0].id}`, undefined, owner);
    await send("DELETE", `/t/haven/announcements/${t.live.announcements[0].id}`, undefined, owner);
    const after = await (await send("GET", "/t/haven/today", undefined, owner)).json();
    expect(after.live).toEqual({ announcements: [], specials: [] });
  });
});

describe("pagina's en teksten", () => {
  test("vaste pagina opslaan, valideren, openbaar lezen en eigen pagina beheren", async () => {
    const owner = await addMember("sanne@example.nl", "owner");
    const kitchen = await addMember("lotte@example.nl", "kitchen");

    const list = await (await send("GET", "/t/haven/pages", undefined, owner)).json();
    expect(list.pages.map((p: { key: string }) => p.key)).toEqual(["home", "about", "contact"]);
    expect(list.pages.every((p: { filled: boolean }) => !p.filled)).toBe(true);
    expect((await send("GET", "/t/haven/pages", undefined, kitchen)).status).toBe(403);

    const ok = await send(
      "PUT",
      "/t/haven/pages/contact",
      {
        content: {
          street: "Haven 1",
          city: "Amsterdam",
          phone: "020 123 45 67",
          email: "Info@Haven.nl",
          instagram: "https://instagram.com/haven",
          onbekend: "x",
        },
      },
      owner,
    );
    expect(ok.status).toBe(200);
    for (const bad of [
      { email: "geen-mail" },
      { instagram: "http://onveilig.nl" },
      { phone: "abc" },
      { street: "x".repeat(101) },
    ]) {
      expect((await send("PUT", "/t/haven/pages/contact", { content: bad }, owner)).status).toBe(
        400,
      );
    }

    const pub = await (await app.request("/public/haven/pages/contact")).json();
    expect(pub.content).toMatchObject({ street: "Haven 1", email: "info@haven.nl", route: "" });
    expect(pub.content.onbekend).toBeUndefined();

    // Foto van een andere zaak wordt genegeerd, eigen foto wordt uitgewerkt
    const home = await send(
      "PUT",
      "/t/haven/pages/home",
      { content: { heroTitle: "Welkom", photo: "00000000-0000-4000-8000-000000000000" } },
      owner,
    );
    expect(home.status).toBe(200);
    expect((await (await app.request("/public/haven/pages/home")).json()).content.photo).toBeNull();

    // Eigen pagina
    const created = await (
      await send("POST", "/t/haven/pages", { title: "Zaalverhuur & feesten" }, owner)
    ).json();
    expect(created.key).toBe("zaalverhuur-feesten");
    expect(
      (await send("POST", "/t/haven/pages", { title: "Zaalverhuur & feesten" }, owner)).status,
    ).toBe(201); // krijgt eigen sleutel
    await send(
      "PUT",
      `/t/haven/pages/${created.key}`,
      { title: "Zaalverhuur", content: { body: "Eerste alinea.\n\nTweede alinea." } },
      owner,
    );
    const custom = await (await app.request(`/public/haven/pages/${created.key}`)).json();
    expect(custom).toMatchObject({ title: "Zaalverhuur", custom: true });
    expect(custom.content.body).toContain("Tweede alinea.");

    expect((await app.request("/public/haven/pages/bestaat-niet")).status).toBe(404);
    expect((await send("DELETE", "/t/haven/pages/home", undefined, owner)).status).toBe(200); // vaste pagina blijft
    expect((await send("GET", "/t/haven/pages/home", undefined, owner)).status).toBe(200);
    await send("DELETE", `/t/haven/pages/${created.key}`, undefined, owner);
    expect((await app.request(`/public/haven/pages/${created.key}`)).status).toBe(404);

    const t = await (await send("GET", "/t/haven/today", undefined, owner)).json();
    expect(t.checklist.noContactYet).toBe(false);
  });
});

describe("evenementen", () => {
  test("aanmaken, wekelijks uitgeklapt op de site, validatie en rechten", async () => {
    const owner = await addMember("sanne@example.nl", "owner");
    const kitchen = await addMember("lotte@example.nl", "kitchen");
    const day = (n: number) =>
      new Date(Date.now() + n * 86_400_000).toLocaleDateString("sv-SE", {
        timeZone: "Europe/Amsterdam",
      });

    expect((await send("GET", "/t/haven/events", undefined, kitchen)).status).toBe(403);

    const weekly = await send(
      "POST",
      "/t/haven/events",
      {
        title: "Pubquiz",
        date: day(-14),
        startTime: "20:00",
        endTime: "23:00",
        repeat: "weekly",
        priceCents: 500,
      },
      owner,
    );
    expect(weekly.status).toBe(201);
    const once = await send(
      "POST",
      "/t/haven/events",
      {
        title: "Live muziek",
        date: day(3),
        startTime: "21:00",
        ticketUrl: "https://tickets.example/x",
      },
      owner,
    );
    await send(
      "POST",
      "/t/haven/events",
      { title: "Verleden", date: day(-3), startTime: "19:00" },
      owner,
    );

    expect(
      (
        await send(
          "POST",
          "/t/haven/events",
          { title: "X", date: day(1), startTime: "20:00" },
          owner,
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await send(
          "POST",
          "/t/haven/events",
          { title: "Fout", date: day(1), startTime: "20:00", endTime: "19:00" },
          owner,
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await send(
          "POST",
          "/t/haven/events",
          { title: "Fout", date: day(1), startTime: "20:00", ticketUrl: "http://onveilig" },
          owner,
        )
      ).status,
    ).toBe(400);

    const admin = await (await send("GET", "/t/haven/events", undefined, owner)).json();
    expect(
      admin.events.map((e: { title: string; past: boolean }) => [e.title, e.past]),
    ).toContainEqual(["Verleden", true]);
    expect(admin.events.at(-1).title).toBe("Verleden"); // afgelopen onderaan

    const pub = await (await app.request("/public/haven/events?limit=4")).json();
    expect(pub.events).toHaveLength(4);
    expect(pub.events.map((e: { title: string }) => e.title)).not.toContain("Verleden");
    expect(
      pub.events.filter((e: { title: string }) => e.title === "Pubquiz").length,
    ).toBeGreaterThanOrEqual(2);
    expect(
      pub.events.every(
        (e: { date: string }, i: number, a: { date: string }[]) =>
          i === 0 || (a[i - 1] as { date: string }).date <= e.date,
      ),
    ).toBe(true);

    const { event } = await once.json();
    await send(
      "PUT",
      `/t/haven/events/${event.id}`,
      { title: "Live jazz", date: day(3), startTime: "21:00", repeat: "none" },
      owner,
    );
    expect(
      (await (await app.request("/public/haven/events")).json()).events.map(
        (e: { title: string }) => e.title,
      ),
    ).toContain("Live jazz");
    await send("DELETE", `/t/haven/events/${event.id}`, undefined, owner);
    expect((await send("GET", `/t/haven/events/${event.id}`, undefined, owner)).status).toBe(404);
  });
});

describe("leesbare validatiemeldingen", () => {
  test("eerste melding staat in error, alle velden in issues; Engelse standaardtekst wordt Nederlands", async () => {
    const owner = await addMember("sanne@example.nl", "owner");
    const day = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" });

    const end = await send(
      "POST",
      "/t/haven/events",
      { title: "Quiz", date: day, startTime: "20:00", endTime: "19:00" },
      owner,
    );
    expect(end.status).toBe(400);
    expect(await end.json()).toMatchObject({
      error: "Het einde moet na het begin liggen",
      issues: [{ path: "endTime" }],
    });

    const link = await (
      await send(
        "POST",
        "/t/haven/events",
        { title: "Quiz", date: day, startTime: "20:00", ticketUrl: "http://onveilig" },
        owner,
      )
    ).json();
    expect(link.error).toBe("Begin met https://");

    const repeat = await (
      await send(
        "POST",
        "/t/haven/events",
        {
          title: "Quiz",
          date: day,
          startTime: "20:00",
          repeat: "weekly",
          repeatUntil: "2000-01-01",
        },
        owner,
      )
    ).json();
    expect(repeat.error).toContain("einddatum van de herhaling");

    // veld ontbreekt: zod-standaard is Engels, wij tonen een Nederlandse melding met het veld
    const missing = await (await send("POST", "/t/haven/menus", {}, owner)).json();
    expect(missing.error).toBe("Controleer de ingevulde velden (name)");
    expect(missing.issues[0].path).toBe("name");
  });
});

describe("kaarten beheren", () => {
  test("hernoemen, volgorde van kaarten en categorieën, verwijderen met alles erin", async () => {
    const owner = await addMember("sanne@example.nl", "owner");
    const kitchen = await addMember("lotte@example.nl", "kitchen");
    const mk = async (name: string) =>
      (await (await send("POST", "/t/haven/menus", { name }, owner)).json()).menu;
    const [lunch, diner, brunch] = [await mk("Lunch"), await mk("Diner"), await mk("Brunch")];
    const sec = async (menuId: string, name: string) =>
      (await (await send("POST", `/t/haven/menus/${menuId}/sections`, { name }, owner)).json())
        .section;
    const [a, b, c] = [
      await sec(diner.id, "Voor"),
      await sec(diner.id, "Hoofd"),
      await sec(diner.id, "Na"),
    ];
    await send("POST", `/t/haven/sections/${a.id}/items`, { name: "Soep", priceCents: 800 }, owner);

    expect(
      (await send("PATCH", `/t/haven/menus/${diner.id}`, { name: "Avond" }, owner)).status,
    ).toBe(200);
    expect((await send("PATCH", `/t/haven/menus/${diner.id}`, { name: " " }, owner)).status).toBe(
      400,
    );

    // volgorde van de kaarten: Brunch, Lunch, Avond
    expect(
      (await send("PUT", "/t/haven/menus/order", { ids: [brunch.id, lunch.id, diner.id] }, owner))
        .status,
    ).toBe(200);
    // categorieën: Na, Voor, Hoofd
    expect(
      (await send("PUT", `/t/haven/menus/${diner.id}/order`, { ids: [c.id, a.id, b.id] }, owner))
        .status,
    ).toBe(200);

    const list = await (await send("GET", "/t/haven/menus", undefined, owner)).json();
    expect(list.menus.map((m: { name: string }) => m.name)).toEqual(["Brunch", "Lunch", "Avond"]);
    expect(list.menus[2].sections.map((s: { name: string }) => s.name)).toEqual([
      "Na",
      "Voor",
      "Hoofd",
    ]);
    // ook publiek in dezelfde volgorde
    const pub = await (await app.request("/public/haven/menus")).json();
    expect(pub.menus.map((m: { name: string }) => m.name)).toEqual(["Brunch", "Lunch", "Avond"]);

    expect((await send("DELETE", `/t/haven/menus/${diner.id}`, undefined, kitchen)).status).toBe(
      200,
    ); // keuken beheert de kaart
    const after = await (await send("GET", "/t/haven/menus", undefined, owner)).json();
    expect(after.menus.map((m: { name: string }) => m.name)).toEqual(["Brunch", "Lunch"]);
    // gerechten van de verwijderde kaart zijn mee verwijderd
    const exported = await (await send("GET", "/t/haven/export", undefined, owner)).json();
    expect(exported.menuItems).toHaveLength(0);
    expect(exported.menuSections).toHaveLength(0);
  });
});

describe("instellingen en activiteit", () => {
  test("eigenaar wijzigt naam en soort; manager en keuken niet; validatie", async () => {
    const owner = await addMember("sanne@example.nl", "owner");
    const manager = await addMember("mo@example.nl", "manager");
    const kitchen = await addMember("lotte@example.nl", "kitchen");

    const get = await (await send("GET", "/t/haven/settings", undefined, owner)).json();
    expect(get).toMatchObject({ name: "De Haven", slug: "haven", type: "restaurant" });

    expect(
      (await send("PATCH", "/t/haven/settings", { name: "Nieuwe Naam", type: "cafe" }, owner))
        .status,
    ).toBe(200);
    expect(await (await send("GET", "/t/haven/settings", undefined, owner)).json()).toMatchObject({
      name: "Nieuwe Naam",
      type: "cafe",
    });
    expect((await (await app.request("/public/haven/info")).json()).name).toBe("Nieuwe Naam");

    const bad = await send("PATCH", "/t/haven/settings", { name: "x", type: "cafe" }, owner);
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toContain("minstens 2 tekens");
    expect(
      (await send("PATCH", "/t/haven/settings", { name: "Naam", type: "kasteel" }, owner)).status,
    ).toBe(400);

    for (const [who, cookie] of [
      ["manager", manager],
      ["keuken", kitchen],
    ] as const) {
      expect(
        (await send("PATCH", "/t/haven/settings", { name: "Gehackt", type: "cafe" }, cookie))
          .status,
        who,
      ).toBe(403);
      expect((await send("GET", "/t/haven/activity", undefined, cookie)).status).toBe(403);
    }
  });

  test("activiteit toont wie wat deed, alleen van deze zaak", async () => {
    const owner = await addMember("sanne@example.nl", "owner");
    const kitchen = await addMember("lotte@example.nl", "kitchen");
    await send("POST", "/t/haven/menus", { name: "Diner" }, kitchen);
    const { menu } = await (await send("POST", "/t/haven/menus", { name: "Lunch" }, owner)).json();
    await send("DELETE", `/t/haven/menus/${menu.id}`, undefined, owner);
    await send("PATCH", "/t/haven/settings", { name: "Nieuw", type: "bar" }, owner);

    const [other] = await db.insert(tenants).values({ slug: "ander", name: "Ander" }).returning();
    const otherOwner = await addMember("piet@example.nl", "owner", other?.id);
    await send("PATCH", "/t/ander/settings", { name: "Ander2", type: "cafe" }, otherOwner);

    const { activity } = await (await send("GET", "/t/haven/activity", undefined, owner)).json();
    const actions = activity.map((a: { action: string }) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["menu.delete", "settings.update"]));
    expect(activity[0]).toMatchObject({ action: "settings.update", email: "sanne@example.nl" });
    expect(activity.every((a: { email: string }) => a.email !== "piet@example.nl")).toBe(true);
    // nieuwste eerst
    const times = activity.map((a: { createdAt: string }) => new Date(a.createdAt).getTime());
    expect([...times].sort((x, y) => y - x)).toEqual(times);
  });
});

describe("allergenen: expliciet bevestigd", () => {
  test("onbekend, bewust geen en lijst; opslaan van iets anders verandert niets aan de status", async () => {
    const owner = await addMember("sanne@example.nl", "owner");
    const { menu } = await (await send("POST", "/t/haven/menus", { name: "Diner" }, owner)).json();
    const { section } = await (
      await send("POST", `/t/haven/menus/${menu.id}/sections`, { name: "Voor" }, owner)
    ).json();
    const add = async (body: object) =>
      (
        await (
          await send(
            "POST",
            `/t/haven/sections/${section.id}/items`,
            { priceCents: 800, ...body },
            owner,
          )
        ).json()
      ).item;
    const pub = async () =>
      (await (await app.request("/public/haven/menus")).json()).menus[0].sections[0].items;

    // zonder expliciete keuze: onbekend (niet "geen")
    const unknown = await add({ name: "Zonder keuze" });
    expect(unknown.allergensChecked).toBe(false);
    // bewust geen allergenen
    const none = await add({ name: "Bewust geen", allergensChecked: true });
    expect(none).toMatchObject({ allergensChecked: true, allergens: [] });
    // een lijst telt altijd als bekeken, ook zonder vlag
    const some = await add({ name: "Met lijst", allergens: ["fish"] });
    expect(some.allergensChecked).toBe(true);

    const items = await pub();
    expect(items.find((i: { name: string }) => i.name === "Zonder keuze").allergens).toBeNull();
    expect(items.find((i: { name: string }) => i.name === "Bewust geen").allergens).toEqual([]);
    expect(items.find((i: { name: string }) => i.name === "Met lijst").allergens).toEqual(["fish"]);

    // de prijs wijzigen mag een onbekende status niet stilletjes "gecontroleerd" maken
    await send(
      "PATCH",
      `/t/haven/items/${unknown.id}`,
      { name: "Zonder keuze", priceCents: 900, allergens: [], allergensChecked: false },
      owner,
    );
    expect(
      (await pub()).find((i: { name: string }) => i.name === "Zonder keuze").allergens,
    ).toBeNull();

    // Vandaag telt de onbekende gerechten
    const today = await (await send("GET", "/t/haven/today", undefined, owner)).json();
    expect(today.checklist.missingAllergens).toBe(1);
  });
});

describe("tijden na middernacht via de API", () => {
  test("opslaan mag, overlap en doorlopen in het midden niet; status klopt", async () => {
    const owner = await addMember("sanne@example.nl", "owner");
    const late = [{ open: "18:00", close: "02:00" }];
    const week = (d: unknown) => [[], [], [], [], d, [], []];

    expect(
      (await send("PUT", "/t/haven/hours/venue", { schedule: week(late) }, owner)).status,
    ).toBe(200);
    const stored = await (await send("GET", "/t/haven/hours", undefined, owner)).json();
    expect(stored.venue[4]).toEqual(late);

    const mid = await send(
      "PUT",
      "/t/haven/hours/venue",
      {
        schedule: week([
          { open: "12:00", close: "02:00" },
          { open: "18:00", close: "23:00" },
        ]),
      },
      owner,
    );
    expect(mid.status).toBe(400);
    expect((await mid.json()).error).toContain("laatste tijdvak");
    const overlap = await send(
      "PUT",
      "/t/haven/hours/venue",
      {
        schedule: week([
          { open: "12:00", close: "15:00" },
          { open: "14:00", close: "18:00" },
        ]),
      },
      owner,
    );
    expect((await overlap.json()).error).toContain("overlappen");
    expect(
      (
        await send(
          "PUT",
          "/t/haven/hours/venue",
          { schedule: week([{ open: "18:00", close: "18:00" }]) },
          owner,
        )
      ).status,
    ).toBe(400);

    // vandaag afwijkend tot na middernacht mag ook
    expect(
      (
        await send(
          "POST",
          "/t/haven/today/override",
          { mode: "hours", slots: [{ open: "20:00", close: "01:00" }] },
          owner,
        )
      ).status,
    ).toBe(200);
    const pub = await (await app.request("/public/haven/hours")).json();
    expect(pub.exceptions.at(-1).slots).toEqual([{ open: "20:00", close: "01:00" }]);
  });
});

describe("toegestane websites instellen", () => {
  test("eigenaar stelt ze in; schoon opgeslagen; ongeldige invoer geeft een duidelijke melding", async () => {
    const owner = await addMember("sanne@example.nl", "owner");
    expect(
      (await (await send("GET", "/t/haven/settings", undefined, owner)).json()).domains,
    ).toEqual([]);

    const ok = await send(
      "PATCH",
      "/t/haven/settings",
      { name: "De Haven", type: "restaurant", domains: ["https://www.Haven.nl/", "haven.nl", ""] },
      owner,
    );
    expect(ok.status).toBe(200);
    expect(
      (await (await send("GET", "/t/haven/settings", undefined, owner)).json()).domains,
    ).toEqual(["www.haven.nl", "haven.nl"]);

    const bad = await send(
      "PATCH",
      "/t/haven/settings",
      { name: "De Haven", type: "restaurant", domains: ["geen domein"] },
      owner,
    );
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toContain("geen geldig domein");

    // zonder domains-veld blijven ze staan
    await send("PATCH", "/t/haven/settings", { name: "De Haven 2", type: "restaurant" }, owner);
    expect(
      (await (await send("GET", "/t/haven/settings", undefined, owner)).json()).domains,
    ).toEqual(["www.haven.nl", "haven.nl"]);
    // en leegmaken kan
    await send(
      "PATCH",
      "/t/haven/settings",
      { name: "De Haven 2", type: "restaurant", domains: [] },
      owner,
    );
    expect(
      (await (await send("GET", "/t/haven/settings", undefined, owner)).json()).domains,
    ).toEqual([]);
  });
});
