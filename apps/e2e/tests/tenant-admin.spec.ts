import { expect, loginAs, test } from "./fixtures";

test("superadmin schorst een zaak, de eigenaar wordt geweigerd, en activeren herstelt", async ({
  page,
  browser,
  tenant,
}) => {
  const ownerCtx = await browser.newContext({
    baseURL: "http://127.0.0.1:5173",
    locale: "nl-NL",
    viewport: { width: 390, height: 844 },
  });
  const owner = await ownerCtx.newPage();
  await loginAs(owner, tenant.ownerEmail, `/t/${tenant.slug}`);
  await expect(owner.getByRole("button", { name: /Gerecht op/ })).toBeVisible();

  await loginAs(page, "dev@mep.test", "/zaken");
  await page.getByRole("button", { name: `Beheer van ${tenant.name}` }).click();
  await page.getByRole("button", { name: "Schorsen" }).click();
  await expect(page.getByText("Zaak geschorst")).toBeVisible();
  await expect(page.getByText("Geschorst", { exact: true })).toBeVisible();

  await owner.reload();
  await expect(owner.getByText("Deze zaak is geschorst")).toBeVisible();
  expect((await owner.request.get(`/api/public/${tenant.slug}/info`)).status()).toBe(404);

  await page.getByRole("button", { name: `Beheer van ${tenant.name}` }).click();
  await page.getByRole("button", { name: "Weer activeren" }).click();
  await owner.reload();
  await expect(owner.getByRole("button", { name: /Gerecht op/ })).toBeVisible();
  await ownerCtx.close();
});

test("een zaak definitief verwijderen vereist het intypen van de korte naam", async ({
  page,
  tenant,
}) => {
  await loginAs(page, "dev@mep.test", "/zaken");
  await page.getByRole("button", { name: `Beheer van ${tenant.name}` }).click();
  await page.getByRole("button", { name: "Zaak verwijderen…" }).click();
  const confirm = page.getByRole("button", { name: "Definitief verwijderen" });
  await expect(confirm).toBeDisabled();
  await page.getByLabel(/Typ .* om te bevestigen/).fill(`${tenant.slug}-x`);
  await expect(confirm).toBeDisabled();
  await page.getByLabel(/Typ .* om te bevestigen/).fill(tenant.slug);
  await confirm.click();
  await expect(page.getByText(`${tenant.name} is verwijderd`)).toBeVisible();
  expect((await page.request.get(`/api/public/${tenant.slug}/info`)).status()).toBe(404);
});

test("een nieuwe zaak aanmaken toont meteen de inloglink voor de eigenaar, die één keer werkt", async ({
  page,
  browser,
}) => {
  await loginAs(page, "dev@mep.test", "/zaken");
  const id = Date.now().toString(36);
  await page.getByRole("button", { name: "Nieuwe zaak" }).click();
  await page.getByLabel("Naam van de zaak").fill(`Nieuw ${id}`);
  await page.getByLabel("E-mail van de eigenaar").fill(`nieuw-${id}@e2e.test`);
  await page.getByRole("button", { name: "Zaak aanmaken" }).click();
  await expect(page.getByRole("heading", { name: `Inloglink voor Nieuw ${id}` })).toBeVisible();
  const link = await page.locator("#owner-link").inputValue();
  expect(link).toMatch(/\/login\/verify\?token=/);

  const path = link.replace(/^https?:\/\/[^/]+/, "");
  const first = await (await browser.newContext({ baseURL: "http://127.0.0.1:5173" })).newPage();
  await first.goto(path);
  await expect(first).toHaveURL(/\/t\/nieuw-/);
  const again = await (await browser.newContext({ baseURL: "http://127.0.0.1:5173" })).newPage();
  await again.goto(path);
  await expect(again.getByRole("heading", { name: "Deze link werkt niet meer" })).toBeVisible();
});
