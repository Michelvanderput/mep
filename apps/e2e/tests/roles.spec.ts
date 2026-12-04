import { expect, loginAs, seedMenu, test } from "./fixtures";

async function inviteAndLogin(
  page: import("@playwright/test").Page,
  browser: import("@playwright/test").Browser,
  tenantSlug: string,
  email: string,
  role: string,
) {
  const res = await page.request.post(`/api/t/${tenantSlug}/team`, { data: { email, role } });
  expect(res.status()).toBe(201);
  const ctx = await browser.newContext({
    baseURL: "http://127.0.0.1:5173",
    locale: "nl-NL",
    viewport: { width: 390, height: 844 },
  });
  const other = await ctx.newPage();
  await loginAs(other, email, `/t/${tenantSlug}`);
  return { ctx, other };
}

test("keuken ziet alleen kaart en specials, en de server weigert de rest", async ({
  page,
  tenant,
  browser,
}) => {
  await loginAs(page, tenant.ownerEmail);
  await seedMenu(page, tenant.slug, [{ name: "Soep", priceCents: 800 }]);
  const { ctx, other } = await inviteAndLogin(
    page,
    browser,
    tenant.slug,
    `kok-${tenant.slug}@e2e.test`,
    "kitchen",
  );

  await expect(other.getByRole("button", { name: /Gerecht op/ })).toBeVisible();
  await expect(other.getByRole("button", { name: /Dagspecial/ })).toBeVisible();
  await expect(other.getByRole("button", { name: /Melding op site/ })).toHaveCount(0);
  await expect(other.getByRole("link", { name: "Tijden" })).toHaveCount(0);
  await expect(other.getByRole("link", { name: /Inbox/ })).toHaveCount(0);

  await other.getByRole("link", { name: "Meer" }).click();
  for (const hidden of [
    "Team en rollen",
    "Instellingen",
    "Alle gegevens downloaden",
    "Pagina's en teksten",
    "Vertalingen",
    "Evenementen",
  ]) {
    await expect(other.getByText(hidden, { exact: true })).toHaveCount(0);
  }

  // niet alleen verborgen: de server weigert het ook
  const status = async (path: string) =>
    (await other.request.get(`/api/t/${tenant.slug}${path}`)).status();
  expect(await status("/hours")).toBe(403);
  expect(await status("/submissions")).toBe(403);
  expect(await status("/team")).toBe(403);
  expect(await status("/export")).toBe(403);
  expect(await status("/pages")).toBe(403);
  expect(await status("/menus")).toBe(200);
  expect(await status("/media")).toBe(200);
  expect((await other.request.get("/api/t/een-andere-zaak/today")).status()).toBe(404);
  await ctx.close();
});

test("medewerker ziet inbox en pagina's maar niet de kaart of de tijden", async ({
  page,
  tenant,
  browser,
}) => {
  await loginAs(page, tenant.ownerEmail);
  const { ctx, other } = await inviteAndLogin(
    page,
    browser,
    tenant.slug,
    `staff-${tenant.slug}@e2e.test`,
    "staff",
  );
  await expect(other.getByRole("link", { name: /Inbox/ })).toBeVisible();
  await expect(other.getByRole("link", { name: "Kaart" })).toHaveCount(0);
  await expect(other.getByRole("link", { name: "Tijden" })).toHaveCount(0);
  expect((await other.request.get(`/api/t/${tenant.slug}/menus`)).status()).toBe(403);
  expect((await other.request.get(`/api/t/${tenant.slug}/submissions`)).status()).toBe(200);
  await ctx.close();
});

test("een manager beheert alles behalve het team", async ({ page, tenant, browser }) => {
  await loginAs(page, tenant.ownerEmail);
  const { ctx, other } = await inviteAndLogin(
    page,
    browser,
    tenant.slug,
    `mgr-${tenant.slug}@e2e.test`,
    "manager",
  );
  await other.getByRole("link", { name: "Meer" }).click();
  await expect(other.getByRole("link", { name: /Pagina's en teksten/ })).toBeVisible();
  await expect(other.getByText("Team en rollen", { exact: true })).toHaveCount(0);
  expect(
    (
      await other.request.post(`/api/t/${tenant.slug}/team`, {
        data: { email: "x@e2e.test", role: "staff" },
      })
    ).status(),
  ).toBe(403);
  await ctx.close();
});
