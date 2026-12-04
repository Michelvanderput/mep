import { expect, loginAs, test } from "./fixtures";

test("een bericht van de site komt in de inbox en gaat van nieuw naar bezig naar klaar", async ({
  page,
  tenant,
}) => {
  const res = await page.request.post(`/api/public/${tenant.slug}/forms`, {
    data: {
      type: "group",
      name: "Jan de Vries",
      email: "jan@example.nl",
      phone: "06 12345678",
      message: "14 personen op 12 mei",
      data: { guests: 14 },
    },
  });
  expect(res.status()).toBe(201);

  await loginAs(page, tenant.ownerEmail, `/t/${tenant.slug}`);
  await expect(page.getByText("Jan de Vries · 14 pers.")).toBeVisible(); // Vandaag laat het al zien

  await page.getByRole("link", { name: /Inbox/ }).click();
  await expect(page.getByRole("button", { name: "Nieuw 1" })).toBeVisible();
  await page.getByRole("button", { name: /Jan de Vries/ }).click();
  await expect(page.getByText("14 personen op 12 mei")).toBeVisible();
  await expect(page.getByRole("link", { name: "Mail" })).toHaveAttribute(
    "href",
    "mailto:jan@example.nl",
  );

  await page.getByRole("button", { name: "Zet op bezig" }).click();
  await expect(page.getByRole("button", { name: "Bezig 1" })).toBeVisible();
  await page.getByRole("button", { name: "Bezig 1" }).click();
  await page.getByRole("button", { name: /Jan de Vries/ }).click();
  await page.getByRole("article").getByRole("button", { name: "Klaar", exact: true }).click();
  await expect(page.getByRole("button", { name: "Klaar 1" })).toBeVisible();
});

test("een lege inbox zegt dat er niets openstaat", async ({ page, tenant }) => {
  await loginAs(page, tenant.ownerEmail, `/t/${tenant.slug}/inbox`);
  await expect(page.getByRole("heading", { name: "Niets openstaand" })).toBeVisible();
});

test("het formulier weigert een andere website zodra de zaak toegestane websites heeft", async ({
  page,
  tenant,
}) => {
  await loginAs(page, tenant.ownerEmail, `/t/${tenant.slug}/instellingen`);
  await page.getByLabel("Toegestane websites voor het formulier").fill("geen domein");
  await page.getByRole("button", { name: "Opslaan" }).click();
  await expect(page.getByRole("alert")).toContainText("geen geldig domein");

  await page.getByLabel("Toegestane websites voor het formulier").fill("haven-voorbeeld.nl");
  await page.getByRole("button", { name: "Opslaan" }).click();
  await expect(page.getByText("Opgeslagen", { exact: true })).toBeVisible();

  const form = { name: "Gast", email: "g@example.nl", message: "hoi" };
  const bad = await page.request.post(`/api/public/${tenant.slug}/forms`, {
    data: form,
    headers: { origin: "https://evil.example" },
  });
  expect(bad.status()).toBe(403);
  const ok = await page.request.post(`/api/public/${tenant.slug}/forms`, {
    data: form,
    headers: { origin: "https://www.haven-voorbeeld.nl" },
  });
  expect(ok.status()).toBe(201);
});
