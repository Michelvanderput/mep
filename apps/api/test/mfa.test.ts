import { type Database, memberships, tenants, users } from "@mep/db";
import { createTestDb } from "@mep/db/testing";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { createApp } from "../src/app";
import { loadConfig } from "../src/config";
import { memoryMailer } from "../src/mailer";
import { memoryStorage } from "../src/storage";
import { base32Decode, hotp, totpStep } from "../src/totp";

let db: Database;
let mailer: ReturnType<typeof memoryMailer>;
let app: ReturnType<typeof createApp>;

const send = (method: string, path: string, body?: unknown, cookie?: string) =>
  app.request(path, {
    method,
    headers: { "content-type": "application/json", ...(cookie && { cookie }) },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });

const cookieOf = (res: Response) => (res.headers.get("set-cookie") ?? "").split(";")[0] as string;

async function loginLink(email: string) {
  await send("POST", "/auth/request", { email });
  const token = /token=([\w-]+)/.exec(mailer.sent.at(-1)?.text ?? "")?.[1];
  return cookieOf(await send("POST", "/auth/verify", { token }));
}
const codeFor = (secret: string, offsetSteps = 0) =>
  hotp(base32Decode(secret), totpStep(Date.now()) + offsetSteps);

async function enableFor(cookie: string) {
  const setup = (await (await send("POST", "/auth/2fa/setup", {}, cookie)).json()) as {
    secret: string;
    uri: string;
  };
  const res = await send("POST", "/auth/2fa/enable", { code: codeFor(setup.secret) }, cookie);
  return {
    secret: setup.secret,
    res,
    ...((await res.clone().json()) as { recoveryCodes?: string[] }),
  };
}

function build(env: Record<string, string> = {}) {
  app = createApp({
    db,
    mailer,
    config: loadConfig({ CRON_SECRET: "geheim", ...env }),
    storage: memoryStorage(),
  });
}

beforeEach(async () => {
  db = await createTestDb();
  mailer = memoryMailer();
  build();
  const [t] = await db.insert(tenants).values({ slug: "haven", name: "De Haven" }).returning();
  const [u] = await db.insert(users).values({ email: "sanne@haven.test" }).returning();
  await db
    .insert(memberships)
    .values({ tenantId: t?.id as string, userId: u?.id as string, role: "owner" });
  await db.insert(users).values({ email: "dev@mep.test", isSuperadmin: true });
});

describe("2FA instellen", () => {
  test("setup geeft een geheim en otpauth-link; een foute code zet niets aan", async () => {
    const cookie = await loginLink("sanne@haven.test");
    const setup = (await (await send("POST", "/auth/2fa/setup", {}, cookie)).json()) as {
      secret: string;
      uri: string;
    };
    expect(setup.uri).toMatch(/^otpauth:\/\/totp\/.+secret=/);
    const bad = await send("POST", "/auth/2fa/enable", { code: "000000" }, cookie);
    expect(bad.status).toBe(400);
    expect(
      ((await (await send("GET", "/auth/2fa", undefined, cookie)).json()) as { enabled: boolean })
        .enabled,
    ).toBe(false);
  });

  test("het geheim staat versleuteld in de database", async () => {
    const cookie = await loginLink("sanne@haven.test");
    const setup = (await (await send("POST", "/auth/2fa/setup", {}, cookie)).json()) as {
      secret: string;
    };
    const [u] = await db.select().from(users);
    const stored = (await db.select().from(users)).find((x) => x.email === "sanne@haven.test");
    expect(stored?.totpSecret).toBeTruthy();
    expect(stored?.totpSecret).not.toContain(setup.secret);
    expect(u).toBeTruthy();
  });

  test("enable levert 8 herstelcodes; de database bewaart alleen hashes", async () => {
    const cookie = await loginLink("sanne@haven.test");
    const { res, recoveryCodes } = await enableFor(cookie);
    expect(res.status).toBe(200);
    expect(recoveryCodes).toHaveLength(8);
    const stored = (await db.select().from(users)).find((x) => x.email === "sanne@haven.test");
    expect(stored?.recoveryCodes).toHaveLength(8);
    for (const c of recoveryCodes ?? []) expect(stored?.recoveryCodes).not.toContain(c);
    // opnieuw instellen kan niet zomaar
    expect((await send("POST", "/auth/2fa/setup", {}, cookie)).status).toBe(409);
  });
});

describe("inloggen met 2FA", () => {
  async function userWith2fa() {
    const first = await loginLink("sanne@haven.test");
    const { secret, recoveryCodes } = await enableFor(first);
    return { secret, recoveryCodes: recoveryCodes as string[] };
  }

  test("de link alleen geeft geen toegang: eerst de code", async () => {
    await userWith2fa();
    const half = await loginLink("sanne@haven.test");
    const me = await send("GET", "/me", undefined, half);
    expect(me.status).toBe(401);
    expect(await me.json()).toMatchObject({ mfaRequired: true });
    expect((await send("GET", "/t/haven/today", undefined, half)).status).toBe(401);
    expect((await send("GET", "/t/haven/export", undefined, half)).status).toBe(401);
  });

  test("met de juiste code volgt toegang; dezelfde code werkt daarna niet opnieuw", async () => {
    const { secret } = await userWith2fa();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      // enable gebruikte de stap van nu: wacht een stap vooruit
      vi.setSystemTime(Date.now() + 30_000);
      const half = await loginLink("sanne@haven.test");
      const code = codeFor(secret);
      expect((await send("POST", "/auth/2fa/challenge", { code }, half)).status).toBe(200);
      expect((await send("GET", "/me", undefined, half)).status).toBe(200);

      const second = await loginLink("sanne@haven.test");
      const replay = await send("POST", "/auth/2fa/challenge", { code }, second);
      expect(replay.status).toBe(400);
    } finally {
      vi.useRealTimers();
    }
  });

  test("een herstelcode werkt precies één keer", async () => {
    const { recoveryCodes } = await userWith2fa();
    const code = recoveryCodes[0] as string;
    const a = await loginLink("sanne@haven.test");
    expect(
      (await send("POST", "/auth/2fa/challenge", { code: code.toUpperCase() }, a)).status,
    ).toBe(200);
    const b = await loginLink("sanne@haven.test");
    expect((await send("POST", "/auth/2fa/challenge", { code }, b)).status).toBe(400);
    const stored = (await db.select().from(users)).find((x) => x.email === "sanne@haven.test");
    expect(stored?.recoveryCodes).toHaveLength(7);
  });

  test("na 5 foute codes vervalt de halve sessie", async () => {
    await userWith2fa();
    const half = await loginLink("sanne@haven.test");
    for (let i = 0; i < 4; i++) {
      expect((await send("POST", "/auth/2fa/challenge", { code: "111111" }, half)).status).toBe(
        400,
      );
    }
    const last = await send("POST", "/auth/2fa/challenge", { code: "111111" }, half);
    expect(last.status).toBe(429);
    expect(await last.json()).toMatchObject({ locked: true });
    expect((await send("POST", "/auth/2fa/challenge", { code: "111111" }, half)).status).toBe(401);
  });

  test("een gewone sessie zonder 2FA kan de challenge niet gebruiken", async () => {
    const cookie = await loginLink("dev@mep.test");
    expect((await send("POST", "/auth/2fa/challenge", { code: "123456" }, cookie)).status).toBe(
      401,
    );
    expect((await send("POST", "/auth/2fa/challenge", { code: "123456" })).status).toBe(401);
  });
});

describe("uitzetten en herstelcodes", () => {
  test("uitzetten vraagt een geldige code en wist alles", async () => {
    const cookie = await loginLink("sanne@haven.test");
    const { recoveryCodes } = await enableFor(cookie);
    expect((await send("POST", "/auth/2fa/disable", { code: "000000" }, cookie)).status).toBe(400);
    expect(
      (await send("POST", "/auth/2fa/disable", { code: recoveryCodes?.[0] }, cookie)).status,
    ).toBe(200);
    const stored = (await db.select().from(users)).find((x) => x.email === "sanne@haven.test");
    expect(stored).toMatchObject({ totpSecret: null, totpEnabledAt: null, recoveryCodes: null });
    // en weer gewoon inloggen met alleen de link
    expect((await send("GET", "/me", undefined, await loginLink("sanne@haven.test"))).status).toBe(
      200,
    );
  });

  test("nieuwe herstelcodes maken de oude ongeldig", async () => {
    const cookie = await loginLink("sanne@haven.test");
    const { recoveryCodes } = await enableFor(cookie);
    const res = await send("POST", "/auth/2fa/recovery", { code: recoveryCodes?.[0] }, cookie);
    const fresh = ((await res.json()) as { recoveryCodes: string[] }).recoveryCodes;
    expect(fresh).toHaveLength(8);
    expect(fresh).not.toContain(recoveryCodes?.[1]);
    const half = await loginLink("sanne@haven.test");
    expect(
      (await send("POST", "/auth/2fa/challenge", { code: recoveryCodes?.[1] }, half)).status,
    ).toBe(400);
  });

  test("aan- en uitzetten komt in het logboek", async () => {
    const cookie = await loginLink("sanne@haven.test");
    const { recoveryCodes } = await enableFor(cookie);
    await send("POST", "/auth/2fa/disable", { code: recoveryCodes?.[0] }, cookie);
    const { auditLog } = await import("@mep/db");
    const actions = (await db.select().from(auditLog)).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["mfa.enable", "mfa.disable"]));
  });
});

describe("verplicht voor de superadmin", () => {
  test("zonder 2FA geen beheerfuncties, wel instellen; uitzetten kan niet meer", async () => {
    build({ REQUIRE_2FA_SUPERADMIN: "1" });
    const cookie = await loginLink("dev@mep.test");
    const blocked = await send("GET", "/admin/tenants", undefined, cookie);
    expect(blocked.status).toBe(403);
    expect(await blocked.json()).toMatchObject({ mfaSetupRequired: true });
    expect((await send("GET", "/t/haven/today", undefined, cookie)).status).toBe(403);
    expect((await send("GET", "/me", undefined, cookie)).status).toBe(200);
    expect(await (await send("GET", "/auth/2fa", undefined, cookie)).json()).toMatchObject({
      enabled: false,
      required: true,
    });

    const { recoveryCodes, secret } = await enableFor(cookie);
    expect((await send("GET", "/admin/tenants", undefined, cookie)).status).toBe(200);
    expect(
      (await send("POST", "/auth/2fa/disable", { code: recoveryCodes?.[0] }, cookie)).status,
    ).toBe(403);
    expect(secret).toBeTruthy();
  });

  test("een eigenaar hoeft niet, ook niet als het voor de superadmin verplicht is", async () => {
    build({ REQUIRE_2FA_SUPERADMIN: "1" });
    const cookie = await loginLink("sanne@haven.test");
    expect((await send("GET", "/t/haven/today", undefined, cookie)).status).toBe(200);
  });

  test("standaard (lokaal/test) is het niet verplicht", async () => {
    const cookie = await loginLink("dev@mep.test");
    expect((await send("GET", "/admin/tenants", undefined, cookie)).status).toBe(200);
  });
});
