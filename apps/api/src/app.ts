import {
  auditLog,
  type Database,
  mediaAssets,
  memberships,
  submissions,
  tenants,
  users as usersTable,
} from "@mep/db";
import {
  createTenantSchema,
  MEDIA_WIDTHS,
  originAllowed,
  publicSubmissionSchema,
  requestLoginSchema,
  verifyLoginSchema,
} from "@mep/schemas";
import { and, count, desc, eq, gte } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { cors } from "hono/cors";
import { createMiddleware } from "hono/factory";
import { secureHeaders } from "hono/secure-headers";
import { clientIpHash } from "./abuse";
import {
  createLoginToken,
  destroySession,
  findSessionUser,
  loginUrl,
  requestLogin,
  verifyLogin,
} from "./auth";
import { runCleanup } from "./cleanup";
import { type Config, isEuDatabaseRegion, isEuFunctionRegion } from "./config";
import type { Mailer } from "./mailer";
import {
  completeChallenge,
  disable as disableMfa,
  enable as enableMfa,
  needsMfaSetup,
  regenerateRecovery,
  startSetup,
} from "./mfa";
import { notifyNewSubmission } from "./notify";
import { publicRoutes } from "./routes/public";
import { tenantRoutes } from "./routes/tenant";
import type { Storage } from "./storage";
import { createTenantWithOwner, SlugTakenError } from "./tenants";
import type { Env, User } from "./types";
import { zValidator } from "./validate";

const SESSION_COOKIE = "mep_session";

export interface Deps {
  db: Database;
  mailer: Mailer;
  config: Config;
  storage: Storage;
}

export function createApp({ db, mailer, config, storage }: Deps) {
  const app = new Hono<Env>();

  // Foto's moeten op klantwebsites (andere origin) geladen kunnen worden, vandaar cross-origin.
  app.use(secureHeaders({ crossOriginResourcePolicy: "cross-origin" }));

  // Beheerdata is persoonlijk en altijd actueel: nooit in een browser- of CDN-cache bewaren.
  // Let op: padpatronen (geen c.req.path), want op Vercel hangt de app onder /api.
  const noStore = createMiddleware<Env>(async (c, next) => {
    await next();
    c.header("cache-control", "no-store");
  });
  for (const pattern of ["/t/*", "/me", "/admin/*", "/auth/*"]) app.use(pattern, noStore);

  app.use(
    createMiddleware<Env>(async (c, next) => {
      const token = getCookie(c, SESSION_COOKIE);
      const found = token ? await findSessionUser(db, token) : null;
      // Een halve sessie (2FA-code nog niet ingevoerd) telt nergens als ingelogd.
      c.set("user", found && !found.mfaPending ? found.user : null);
      c.set("mfaPending", Boolean(found?.mfaPending));
      await next();
    }),
  );

  const unauthorized = (c: Context<Env>) =>
    c.get("mfaPending")
      ? c.json({ error: "Voer je 2FA-code in", mfaRequired: true }, 401)
      : c.json({ error: "Niet ingelogd" }, 401);

  const requireUser = createMiddleware<Env>(async (c, next) => {
    if (!c.get("user")) return unauthorized(c);
    await next();
  });

  const requireSuperadmin = createMiddleware<Env>(async (c, next) => {
    const user = c.get("user");
    if (!user) return unauthorized(c);
    if (!user.isSuperadmin) return c.json({ error: "Geen toegang" }, 403);
    if (needsMfaSetup(config, user)) {
      return c.json(
        { error: "Stel eerst 2FA in voor je beheeraccount", mfaSetupRequired: true },
        403,
      );
    }
    await next();
  });

  // Gezondheid en regio's. Handig om te controleren dat functie én database in de EU staan (AVG).
  app.get("/health", (c) => {
    const fn = config.functionRegion;
    const dbr = config.databaseRegion;
    const fnEu = isEuFunctionRegion(fn);
    const dbEu = isEuDatabaseRegion(dbr);
    return c.json({
      ok: true,
      regions: {
        function: fn,
        database: dbr,
        eu: fnEu === null || dbEu === null ? null : fnEu && dbEu,
      },
    });
  });

  // --- Auth (magic link) ---
  app.post("/auth/request", zValidator("json", requestLoginSchema), async (c) => {
    await requestLogin(db, mailer, config, c.req.valid("json").email);
    // Altijd hetzelfde antwoord, ook als het account niet bestaat.
    return c.json({ ok: true });
  });

  app.post("/auth/verify", zValidator("json", verifyLoginSchema), async (c) => {
    const session = await verifyLogin(db, config, c.req.valid("json").token);
    if (!session) return c.json({ error: "Link ongeldig of verlopen" }, 400);
    setCookie(c, SESSION_COOKIE, session.sessionToken, {
      httpOnly: true,
      sameSite: "Lax",
      secure: config.production,
      path: "/",
      expires: session.expiresAt,
    });
    return c.json({ ok: true, mfaPending: session.mfaPending });
  });

  // --- Twee-staps-verificatie (TOTP) ---
  const codeBody = async (c: Context<Env>) => {
    const body = (await c.req.json().catch(() => ({}))) as { code?: unknown };
    return typeof body.code === "string" ? body.code.slice(0, 32) : "";
  };
  const audit = (userId: string, action: string) =>
    db.insert(auditLog).values({ userId, action, entity: "user", entityId: userId });

  app.get("/auth/2fa", requireUser, (c) => {
    const user = c.get("user") as User;
    return c.json({
      enabled: Boolean(user.totpEnabledAt),
      required: config.require2faSuperadmin && user.isSuperadmin,
      recoveryCodesLeft: user.recoveryCodes?.length ?? 0,
    });
  });

  app.post("/auth/2fa/setup", requireUser, async (c) => {
    const setup = await startSetup(db, config, c.get("user") as User);
    if (!setup) return c.json({ error: "2FA staat al aan" }, 409);
    return c.json(setup);
  });

  app.post("/auth/2fa/enable", requireUser, async (c) => {
    const user = c.get("user") as User;
    const codes = await enableMfa(db, config, user, await codeBody(c));
    if (!codes) return c.json({ error: "Die code klopt niet. Probeer de nieuwste code." }, 400);
    await audit(user.id, "mfa.enable");
    return c.json({ recoveryCodes: codes });
  });

  app.post("/auth/2fa/disable", requireUser, async (c) => {
    const user = c.get("user") as User;
    if (config.require2faSuperadmin && user.isSuperadmin) {
      return c.json({ error: "Voor een beheeraccount is 2FA verplicht" }, 403);
    }
    if (!(await disableMfa(db, config, user, await codeBody(c)))) {
      return c.json({ error: "Die code klopt niet" }, 400);
    }
    await audit(user.id, "mfa.disable");
    return c.json({ ok: true });
  });

  app.post("/auth/2fa/recovery", requireUser, async (c) => {
    const codes = await regenerateRecovery(db, config, c.get("user") as User, await codeBody(c));
    if (!codes) return c.json({ error: "Die code klopt niet" }, 400);
    return c.json({ recoveryCodes: codes });
  });

  // Tweede stap bij het inloggen: werkt op de halve sessie die de inloglink gaf.
  app.post("/auth/2fa/challenge", async (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    const found = token ? await findSessionUser(db, token) : null;
    if (!token || !found?.mfaPending) return c.json({ error: "Niet ingelogd" }, 401);
    const result = await completeChallenge(db, config, token, found.user, await codeBody(c));
    if (result === "locked") {
      deleteCookie(c, SESSION_COOKIE, { path: "/" });
      return c.json(
        { error: "Te veel pogingen. Vraag een nieuwe inloglink aan.", locked: true },
        429,
      );
    }
    if (result === "wrong") return c.json({ error: "Die code klopt niet" }, 400);
    await audit(found.user.id, "mfa.login");
    return c.json({ ok: true });
  });

  app.post("/auth/logout", async (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (token) await destroySession(db, token);
    deleteCookie(c, SESSION_COOKIE, { path: "/" });
    return c.json({ ok: true });
  });

  app.get("/me", requireUser, async (c) => {
    const user = c.get("user") as User;
    const rows = await db
      .select({
        tenantId: tenants.id,
        slug: tenants.slug,
        name: tenants.name,
        role: memberships.role,
      })
      .from(memberships)
      .innerJoin(tenants, eq(tenants.id, memberships.tenantId))
      .where(eq(memberships.userId, user.id));
    return c.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        isSuperadmin: user.isSuperadmin,
        mfaEnabled: Boolean(user.totpEnabledAt),
      },
      tenants: rows,
    });
  });

  // --- Superadmin ---
  /**
   * Inloglink voor de eigenaar van een zaak, om zelf door te sturen (WhatsApp, mail) zolang er geen
   * mailprovider is. Alleen voor de superadmin: 24 uur geldig en eenmalig te gebruiken. Bewust geen
   * route voor eigenaren, anders kan iemand die ook in een andere zaak zit daarmee inloggen als die persoon.
   */
  const OWNER_LINK_TTL_MS = 24 * 60 * 60 * 1000;
  app.post("/admin/tenants/:slug/owner-link", requireSuperadmin, async (c) => {
    const [tenant] = await db
      .select()
      .from(tenants)
      .where(eq(tenants.slug, c.req.param("slug")))
      .limit(1);
    if (!tenant) return c.json({ error: "Zaak niet gevonden" }, 404);
    const owners = await db
      .select({ id: usersTable.id, email: usersTable.email })
      .from(memberships)
      .innerJoin(usersTable, eq(usersTable.id, memberships.userId))
      .where(and(eq(memberships.tenantId, tenant.id), eq(memberships.role, "owner")));
    const wanted = c.req.query("email")?.toLowerCase();
    const owner = wanted ? owners.find((o) => o.email === wanted) : owners[0];
    if (!owner) return c.json({ error: "Deze zaak heeft geen eigenaar" }, 404);
    const token = await createLoginToken(db, owner.id, OWNER_LINK_TTL_MS);
    await db.insert(auditLog).values({
      tenantId: tenant.id,
      userId: (c.get("user") as User).id,
      action: "owner-link.create",
      entity: "user",
      entityId: owner.id,
    });
    return c.json({
      url: loginUrl(config, token),
      email: owner.email,
      owners: owners.map((o) => o.email),
      expiresAt: new Date(Date.now() + OWNER_LINK_TTL_MS).toISOString(),
    });
  });

  /** Schorsen of weer activeren. Een geschorste zaak: site en formulier uit, alleen de superadmin heeft nog toegang. */
  app.post("/admin/tenants/:slug/status", requireSuperadmin, async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { status?: string };
    if (body.status !== "active" && body.status !== "suspended") {
      return c.json({ error: "Kies actief of geschorst" }, 400);
    }
    const [tenant] = await db
      .update(tenants)
      .set({ status: body.status })
      .where(eq(tenants.slug, c.req.param("slug")))
      .returning();
    if (!tenant) return c.json({ error: "Zaak niet gevonden" }, 404);
    await db.insert(auditLog).values({
      tenantId: tenant.id,
      userId: (c.get("user") as User).id,
      action: body.status === "suspended" ? "tenant.suspend" : "tenant.activate",
    });
    return c.json({ ok: true, status: tenant.status });
  });

  /**
   * Verwijdert een zaak met ALLES: gegevens, foto's, berichten, team en gebruikers die nergens anders
   * in zitten. Onomkeerbaar; download eerst de export. Vereist `?confirm=<korte naam>`.
   */
  app.delete("/admin/tenants/:slug", requireSuperadmin, async (c) => {
    const slug = c.req.param("slug");
    if (c.req.query("confirm") !== slug) {
      return c.json({ error: "Typ de korte naam van de zaak ter bevestiging" }, 400);
    }
    const [tenant] = await db.select().from(tenants).where(eq(tenants.slug, slug)).limit(1);
    if (!tenant) return c.json({ error: "Zaak niet gevonden" }, 404);

    const memberIds = (
      await db
        .select({ id: memberships.userId })
        .from(memberships)
        .where(eq(memberships.tenantId, tenant.id))
    ).map((m) => m.id);

    await storage.deletePrefix(tenant.id); // alle foto's van deze zaak
    await db.delete(auditLog).where(eq(auditLog.tenantId, tenant.id));
    await db.delete(tenants).where(eq(tenants.id, tenant.id)); // de rest gaat mee via de database

    // Gebruikers die nergens anders lid van zijn (en geen superadmin) mogen niet achterblijven.
    let removedUsers = 0;
    for (const id of memberIds) {
      const [other] = await db
        .select({ id: memberships.id })
        .from(memberships)
        .where(eq(memberships.userId, id))
        .limit(1);
      if (other) continue;
      const gone = await db
        .delete(usersTable)
        .where(and(eq(usersTable.id, id), eq(usersTable.isSuperadmin, false)))
        .returning({ id: usersTable.id });
      removedUsers += gone.length;
    }
    await db.insert(auditLog).values({
      userId: (c.get("user") as User).id,
      action: "tenant.delete",
      data: { slug: tenant.slug, name: tenant.name, removedUsers },
    });
    return c.json({ ok: true, removedUsers });
  });

  app.get("/admin/tenants", requireSuperadmin, async (c) => {
    const rows = await db.select().from(tenants).orderBy(desc(tenants.createdAt));
    return c.json({ tenants: rows });
  });

  app.post(
    "/admin/tenants",
    requireSuperadmin,
    zValidator("json", createTenantSchema),
    async (c) => {
      try {
        const { tenant } = await createTenantWithOwner(
          db,
          mailer,
          config,
          c.req.valid("json"),
          (c.get("user") as User).id,
        );
        return c.json({ tenant }, 201);
      } catch (err) {
        if (err instanceof SlugTakenError) return c.json({ error: err.message }, 409);
        throw err;
      }
    },
  );

  // --- Dagelijkse opruiming (Vercel Cron stuurt "Authorization: Bearer $CRON_SECRET") ---
  app.get("/cron/cleanup", async (c) => {
    if (!config.cronSecret) return c.json({ error: "Niet beschikbaar" }, 404);
    if (c.req.header("authorization") !== `Bearer ${config.cronSecret}`)
      return c.json({ error: "Niet toegestaan" }, 401);
    return c.json({ ok: true, removed: await runCleanup(db) });
  });

  // --- Beheer per zaak ---
  app.route("/t/:slug", tenantRoutes(db, storage, { mailer, config }));

  // --- Publiek: foto's (onraadbare id's, onveranderlijk dus lang cachebaar) ---
  app.get("/media/:id/:file", async (c) => {
    const m = /^(\d+)\.webp$/.exec(c.req.param("file"));
    const width = Number(m?.[1]);
    if (!m || !(MEDIA_WIDTHS as readonly number[]).includes(width))
      return c.text("Niet gevonden", 404);
    const [asset] = await db
      .select()
      .from(mediaAssets)
      .where(eq(mediaAssets.id, c.req.param("id")))
      .limit(1);
    if (!asset) return c.text("Niet gevonden", 404);
    const key = `${asset.storagePrefix}/${width}.webp`;
    const cache = "public, max-age=31536000, immutable";
    const url = await storage.publicUrl?.(key);
    if (url) {
      // id -> bestand verandert nooit: browser en CDN mogen de redirect lang onthouden (sneller laden).
      c.header("cache-control", cache);
      return c.redirect(url, 302);
    }
    const file = await storage.get(key);
    if (!file) return c.text("Niet gevonden", 404);
    return c.body(new Uint8Array(file.data), 200, {
      "content-type": file.contentType,
      "cache-control": cache,
    });
  });

  // --- Publiek: formulieren vanaf klantwebsites ---
  app.use("/public/*", cors({ origin: "*", allowMethods: ["GET", "POST", "OPTIONS"] }));
  app.route("/public/:slug", publicRoutes(db));
  app.post("/public/:slug/forms", zValidator("json", publicSubmissionSchema), async (c) => {
    const [tenant] = await db
      .select()
      .from(tenants)
      .where(eq(tenants.slug, c.req.param("slug")))
      .limit(1);
    if (tenant?.status !== "active") return c.json({ error: "Zaak niet gevonden" }, 404);
    const b = c.req.valid("json");

    // Toegestane websites: heeft de zaak er ingesteld, dan moet het verzoek van een van die sites komen.
    // (Een browser stuurt altijd een Origin mee; een script zonder Origin wordt dan geweigerd.)
    if (!originAllowed(tenant.domains, c.req.header("origin"))) {
      return c.json(
        { error: "Dit formulier mag alleen vanaf de website van de zaak worden verstuurd" },
        403,
      );
    }
    const ipHash = clientIpHash(c.req.raw.headers, config.ipHashSalt);

    // Spambeveiliging (werkt ook serverless, want de tellers staan in de database):
    // per zaak max. 60 berichten per uur, per afzender max. 3 per 10 minuten.
    const since = (ms: number) => new Date(Date.now() - ms);
    const [{ perTenant } = { perTenant: 0 }] = await db
      .select({ perTenant: count() })
      .from(submissions)
      .where(
        and(eq(submissions.tenantId, tenant.id), gte(submissions.createdAt, since(3_600_000))),
      );
    const [{ perSender } = { perSender: 0 }] = await db
      .select({ perSender: count() })
      .from(submissions)
      .where(
        and(
          eq(submissions.tenantId, tenant.id),
          eq(submissions.email, b.email),
          gte(submissions.createdAt, since(600_000)),
        ),
      );
    // Per bezoeker (gehasht IP): max. 5 per uur bij deze zaak en 20 per uur bij alle zaken samen.
    let ipBlocked = false;
    if (ipHash) {
      const [{ ipHere } = { ipHere: 0 }] = await db
        .select({ ipHere: count() })
        .from(submissions)
        .where(
          and(
            eq(submissions.ipHash, ipHash),
            eq(submissions.tenantId, tenant.id),
            gte(submissions.createdAt, since(3_600_000)),
          ),
        );
      const [{ ipAll } = { ipAll: 0 }] = await db
        .select({ ipAll: count() })
        .from(submissions)
        .where(and(eq(submissions.ipHash, ipHash), gte(submissions.createdAt, since(3_600_000))));
      ipBlocked = ipHere >= 5 || ipAll >= 20;
    }
    if (perTenant >= 60 || perSender >= 3 || ipBlocked) {
      return c.json(
        {
          error: "Je hebt net al een bericht gestuurd. Probeer het over een paar minuten opnieuw.",
        },
        429,
      );
    }

    await db.insert(submissions).values({
      tenantId: tenant.id,
      type: b.type,
      name: b.name,
      email: b.email,
      phone: b.phone ?? null,
      message: b.message,
      data: b.data ?? null,
      ipHash,
    });

    // Laat de ondernemer het weten. Hoogstens 10 mails per uur per zaak, zodat spam zijn
    // mailbox niet vult (de berichten staan dan wel gewoon in de inbox).
    if (perTenant < 10) {
      await notifyNewSubmission({ db, mailer, config }, tenant, {
        type: b.type,
        name: b.name,
        email: b.email,
        phone: b.phone ?? null,
        message: b.message,
        data: b.data ?? null,
      });
    }
    return c.json({ ok: true }, 201);
  });

  return app;
}
