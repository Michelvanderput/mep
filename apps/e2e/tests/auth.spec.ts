import { expect, loginAs, test } from "./fixtures";

test("anoniem wordt naar inloggen gestuurd en een inloglink aanvragen toont een bevestiging", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("E-mailadres").fill("iemand@e2e.test");
  await page.getByRole("button", { name: "Stuur inloglink" }).click();
  await expect(page.getByRole("heading", { name: "Check je mail" })).toBeVisible();
});

test("een verlopen of verkeerde inloglink geeft een duidelijke melding", async ({ page }) => {
  await page.goto(`/login/verify?token=${"x".repeat(30)}`);
  await expect(page.getByRole("heading", { name: "Deze link werkt niet meer" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Nieuwe link aanvragen" })).toBeVisible();
});

test("de eigenaar komt op zijn zaak, ziet geen andere zaken, en kan uitloggen", async ({
  page,
  tenant,
}) => {
  await loginAs(page, tenant.ownerEmail);
  await expect(page).toHaveURL(new RegExp(`/t/${tenant.slug}$`));
  await expect(page.getByRole("heading", { name: tenant.name })).toBeVisible();

  await page.getByRole("link", { name: "Meer" }).click();
  await page.getByRole("button", { name: "Uitloggen" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto(`/t/${tenant.slug}`);
  await expect(page).toHaveURL(/\/login$/);
});
