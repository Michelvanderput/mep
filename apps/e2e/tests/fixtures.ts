import { type APIRequestContext, test as base, expect, type Page, request } from "@playwright/test";

export interface Tenant {
  slug: string;
  name: string;
  ownerEmail: string;
}

let counter = 0;
const uid = () =>
  `${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/** Meldt aan als de superadmin uit de voorbeelddata (alleen de lokale dev-server heeft /dev/login). */
async function superadmin(baseURL: string): Promise<APIRequestContext> {
  const ctx = await request.newContext({ baseURL });
  const res = await ctx.get("/api/dev/login?email=dev@mep.test&next=/");
  expect(res.ok(), "inloggen als superadmin").toBeTruthy();
  return ctx;
}

export const test = base.extend<{ admin: APIRequestContext; tenant: Tenant }>({
  admin: async ({ baseURL }, use) => {
    const ctx = await superadmin(baseURL as string);
    await use(ctx);
    await ctx.dispose();
  },
  // Een verse zaak met eigenaar, per test.
  tenant: async ({ admin }, use) => {
    const id = uid();
    const tenant = { slug: `t-${id}`, name: `Zaak ${id}`, ownerEmail: `owner-${id}@e2e.test` };
    const res = await admin.post("/api/admin/tenants", {
      data: {
        name: tenant.name,
        slug: tenant.slug,
        ownerEmail: tenant.ownerEmail,
        type: "restaurant",
      },
    });
    expect(res.status(), "zaak aanmaken").toBe(201);
    await use(tenant);
  },
});

export { expect };

export const week = (day: { open: string; close: string }[] | null) =>
  Array.from({ length: 7 }, () => day ?? []);

/** Logt in als dit e-mailadres (lokale dev-route) en gaat naar `next`. */
export async function loginAs(page: Page, email: string, next = "/") {
  await page.goto(
    `/api/dev/login?email=${encodeURIComponent(email)}&next=${encodeURIComponent(next)}`,
  );
}

/** Zaakgegevens aanmaken via de API (de ingelogde pagina deelt zijn cookies met `page.request`). */
export async function seedMenu(
  page: Page,
  slug: string,
  items: { name: string; priceCents: number; allergens?: string[]; allergensChecked?: boolean }[],
) {
  const api = page.request;
  const post = async (path: string, data: unknown) => {
    const res = await api.post(`/api/t/${slug}${path}`, { data });
    expect(res.ok(), `${path}: ${await res.text()}`).toBeTruthy();
    return res.json();
  };
  const { menu } = await post("/menus", { name: "Diner" });
  const { section } = await post(`/menus/${menu.id}/sections`, { name: "Voorgerechten" });
  const created = [];
  for (const item of items) created.push((await post(`/sections/${section.id}/items`, item)).item);
  return { menu, section, items: created };
}
