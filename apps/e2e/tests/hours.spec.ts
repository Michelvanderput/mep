import { expect, loginAs, test } from "./fixtures";

test("tijden na middernacht: 17:00 tot 01:00 opslaan en publiek terugzien", async ({
  page,
  tenant,
}) => {
  await loginAs(page, tenant.ownerEmail, `/t/${tenant.slug}/tijden`);
  const vr = page.locator(".day", { hasText: /^Vr/ });
  await vr.getByRole("switch", { name: "vrijdag open" }).click();
  await vr.locator('input[type="time"]').nth(1).fill("01:00");
  await page.getByRole("button", { name: "Opslaan" }).click();
  await expect(page.getByText("Openingstijden opgeslagen")).toBeVisible();

  const pub = await (await page.request.get(`/api/public/${tenant.slug}/hours`)).json();
  expect(pub.venue[4]).toEqual([{ open: "17:00", close: "01:00" }]);
});

test("tijdvakken die elkaar overlappen of in het midden doorlopen krijgen een duidelijke melding", async ({
  page,
  tenant,
}) => {
  await loginAs(page, tenant.ownerEmail, `/t/${tenant.slug}/tijden`);
  const za = page.locator(".day", { hasText: /^Za/ });
  await za.getByRole("switch", { name: "zaterdag open" }).click();
  await za.getByRole("button", { name: "+ Tweede tijdvak" }).click();
  const times = za.locator('input[type="time"]');
  await times.nth(1).fill("02:00"); // eerste tijdvak loopt over middernacht, maar er volgt er nog een
  await expect(
    page.getByText("Alleen het laatste tijdvak van een dag mag na middernacht doorlopen"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Opslaan" }).click();
  await expect(page.getByText("Controleer zaterdag")).toBeVisible();

  await times.nth(1).fill("19:00"); // eerste 17:00–19:00, tweede start 19:00: precies aansluitend is toegestaan
  await expect(page.getByText(/Controleer zaterdag/)).toHaveCount(0);
  await times.nth(2).fill("18:00"); // tweede start 18:00 = overlap
  await expect(page.getByText("Tijdvakken mogen elkaar niet overlappen")).toBeVisible();
});

test("een uitzondering voor een datum toevoegen en weer verwijderen", async ({ page, tenant }) => {
  await loginAs(page, tenant.ownerEmail, `/t/${tenant.slug}/tijden`);
  await page.getByRole("button", { name: "+ Toevoegen" }).click();
  await page.getByLabel("Datum").fill("2099-12-25");
  await page.getByLabel("Reden (optioneel)").fill("Eerste kerstdag");
  await page.getByRole("button", { name: "Opslaan" }).click();
  await expect(page.getByText("Gesloten · Eerste kerstdag")).toBeVisible();

  const pub = await (await page.request.get(`/api/public/${tenant.slug}/hours`)).json();
  expect(pub.exceptions).toContainEqual(
    expect.objectContaining({ date: "2099-12-25", closed: true }),
  );

  await page.getByRole("button", { name: /Uitzondering .* verwijderen/ }).click();
  await expect(page.getByText("Geen uitzonderingen gepland.")).toBeVisible();
});
