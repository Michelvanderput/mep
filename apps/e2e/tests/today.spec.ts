import { expect, loginAs, seedMenu, test, week } from "./fixtures";

test("vandaag afwijkend of dicht zetten en terugzetten naar het weekschema", async ({
  page,
  tenant,
}) => {
  await loginAs(page, tenant.ownerEmail);
  // de hele dag open, zodat het resultaat niet van het tijdstip afhangt
  await page.request.put(`/api/t/${tenant.slug}/hours/venue`, {
    data: { schedule: week([{ open: "00:00", close: "23:59" }]) },
  });

  await page.goto(`/t/${tenant.slug}`);
  await expect(page.getByText("Nu open")).toBeVisible();

  await page.getByRole("button", { name: "Vandaag afwijkend of dicht" }).click();
  await page.getByLabel("Reden (optioneel)").fill("Besloten feest");
  await page.getByRole("button", { name: "Opslaan" }).click();
  await expect(page.getByText("Afwijkend vandaag")).toBeVisible();
  await expect(page.getByText("Vandaag geen openingstijden")).toBeVisible();
  const pub = await (await page.request.get(`/api/public/${tenant.slug}/hours`)).json();
  expect(pub.status.open).toBe(false);

  await page.getByRole("button", { name: "Vandaag afwijkend of dicht" }).click();
  await page.getByRole("button", { name: "Terug naar weekschema" }).click();
  await expect(page.getByText("Nu open")).toBeVisible();
});

test("gerecht op melden vanaf het startscherm", async ({ page, tenant }) => {
  await loginAs(page, tenant.ownerEmail);
  await seedMenu(page, tenant.slug, [
    { name: "Tartaar", priceCents: 1350, allergensChecked: true },
  ]);
  await page.goto(`/t/${tenant.slug}`);
  await page.getByRole("button", { name: /Gerecht op/ }).click();
  await page.getByRole("button", { name: "Op tot morgen" }).click();
  await expect(page.getByText("Tartaar is op tot morgen")).toBeVisible();
});

test("melding en dagspecial plaatsen en weer weghalen; de publieke API volgt", async ({
  page,
  tenant,
}) => {
  await loginAs(page, tenant.ownerEmail, `/t/${tenant.slug}`);
  await page.getByRole("button", { name: /Melding op site/ }).click();
  await page.getByLabel("Wat wil je laten weten?").fill("Vanavond live muziek");
  await page.getByRole("button", { name: "Plaatsen" }).click();
  await expect(page.getByText("Nu op je site")).toBeVisible();

  await page.getByRole("button", { name: /Dagspecial/ }).click();
  await page.getByLabel("Naam", { exact: true }).fill("Dagsoep tomaat");
  await page.getByLabel("Prijs (optioneel)").fill("7,50");
  await page.getByRole("button", { name: "Plaatsen" }).click();
  await expect(page.getByText(/Dagspecial · € 7,50/)).toBeVisible();

  const ann = await (await page.request.get(`/api/public/${tenant.slug}/announcements`)).json();
  expect(ann.announcements.map((a: { text: string }) => a.text)).toEqual(["Vanavond live muziek"]);

  await page.getByRole("button", { name: "Melding Vanavond live muziek weghalen" }).click();
  await page.getByRole("button", { name: "Special Dagsoep tomaat weghalen" }).click();
  await expect(page.getByText("Nu op je site")).toHaveCount(0);
});
