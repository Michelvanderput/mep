import { expect, loginAs, test } from "./fixtures";

test("kaart opbouwen vanuit niets: kaart, categorie, gerechten met expliciete allergenen", async ({
  page,
  tenant,
}) => {
  await loginAs(page, tenant.ownerEmail, `/t/${tenant.slug}/kaart`);

  await expect(page.getByRole("heading", { name: "Nog geen kaart" })).toBeVisible();
  await page.getByRole("button", { name: "Eerste kaart maken" }).click();
  await page.getByLabel("Naam van de kaart").fill("Diner");
  await page.getByRole("button", { name: "Opslaan" }).click();

  await expect(page.getByRole("heading", { name: "Nog geen categorieën" })).toBeVisible();
  await page.getByRole("button", { name: "Categorie toevoegen" }).click();
  await page.getByLabel("Naam van de categorie").fill("Voorgerechten");
  await page.getByRole("button", { name: "Opslaan" }).click();

  // gerecht 1: bewust "Geen allergenen"
  await page.getByRole("link", { name: "+ Gerecht in Voorgerechten" }).click();
  await page.getByLabel("Naam", { exact: true }).fill("Gerookte paling");
  await page.getByLabel("Prijs").fill("14,50");
  await page.getByRole("button", { name: "Geen allergenen" }).click();
  await page.getByRole("button", { name: "Opslaan" }).click();
  await expect(page.getByText("Gerookte paling", { exact: true })).toBeVisible();
  await expect(page.getByText("€ 14,50")).toBeVisible();

  // gerecht 2: niets gekozen => onbekend, en dat is zichtbaar
  await page.getByRole("link", { name: "+ Gerecht in Voorgerechten" }).click();
  await page.getByLabel("Naam", { exact: true }).fill("Soep");
  await page.getByLabel("Prijs").fill("8,50");
  await page.getByRole("button", { name: "Opslaan" }).click();
  await expect(page.getByText("Allergenen controleren")).toBeVisible();

  // de publieke site toont het verschil tussen "geen" en "onbekend"
  const pub = await (await page.request.get(`/api/public/${tenant.slug}/menus`)).json();
  const items = pub.menus[0].sections[0].items as { name: string; allergens: string[] | null }[];
  expect(items.find((i) => i.name === "Gerookte paling")?.allergens).toEqual([]);
  expect(items.find((i) => i.name === "Soep")?.allergens).toBeNull();
});

test("allergenen kiezen: 'bevat' zonder keuze wordt geweigerd, met keuze opgeslagen", async ({
  page,
  tenant,
}) => {
  await loginAs(page, tenant.ownerEmail);
  const api = page.request;
  const { menu } = await (
    await api.post(`/api/t/${tenant.slug}/menus`, { data: { name: "Diner" } })
  ).json();
  const { section } = await (
    await api.post(`/api/t/${tenant.slug}/menus/${menu.id}/sections`, { data: { name: "Voor" } })
  ).json();

  await page.goto(`/t/${tenant.slug}/kaart/gerecht/nieuw?sectie=${section.id}`);
  await page.getByLabel("Naam", { exact: true }).fill("Zalm");
  await page.getByLabel("Prijs").fill("19,00");
  await page.getByRole("button", { name: "Bevat allergenen" }).click();
  await page.getByRole("button", { name: "Opslaan" }).click();
  await expect(page.getByRole("alert")).toContainText("Kies minstens één allergeen");

  await page.getByRole("button", { name: "Vis", exact: true }).click();
  await page.getByRole("button", { name: "Opslaan" }).click();
  await expect(page.getByText("Zalm", { exact: true })).toBeVisible();
  const pub = await (await api.get(`/api/public/${tenant.slug}/menus`)).json();
  expect(pub.menus[0].sections[0].items[0].allergens).toEqual(["fish"]);
});

test("op = op: uitverkocht melden en weer beschikbaar maken", async ({ page, tenant }) => {
  await loginAs(page, tenant.ownerEmail);
  const { seedMenu } = await import("./fixtures");
  await seedMenu(page, tenant.slug, [
    { name: "Tartaar", priceCents: 1350, allergensChecked: true },
  ]);

  await page.goto(`/t/${tenant.slug}/kaart`);
  await page.getByRole("switch", { name: "Tartaar beschikbaar" }).click();
  await page.getByRole("button", { name: "Alleen vandaag, morgen weer" }).click();
  await expect(page.getByText(/Weer beschikbaar \d/)).toBeVisible();
  const pub = await (await page.request.get(`/api/public/${tenant.slug}/menus`)).json();
  expect(pub.menus[0].sections[0].items[0].available).toBe(false);

  await page.getByRole("switch", { name: "Tartaar beschikbaar" }).click();
  await expect(page.getByText("Tartaar is weer beschikbaar")).toBeVisible();
});

test("kaart beheren: hernoemen, volgorde en verwijderen met telling in de bevestiging", async ({
  page,
  tenant,
}) => {
  await loginAs(page, tenant.ownerEmail);
  const { seedMenu } = await import("./fixtures");
  await seedMenu(page, tenant.slug, [
    { name: "Soep", priceCents: 800 },
    { name: "Salade", priceCents: 900 },
  ]);
  await page.request.post(`/api/t/${tenant.slug}/menus`, { data: { name: "Lunch" } });

  await page.goto(`/t/${tenant.slug}/kaart`);
  await page.getByRole("button", { name: "Diner", exact: true }).click();
  await page.getByRole("button", { name: "Kaart beheren" }).click();
  await page.getByLabel("Naam van de kaart").fill("Avondkaart");
  await page.getByRole("button", { name: "Naam opslaan" }).click();
  await expect(page.getByRole("button", { name: "Avondkaart", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Avondkaart", exact: true }).click();
  await page.getByRole("button", { name: "Kaart beheren" }).click();
  await page.getByRole("button", { name: "Later →" }).click();
  const order = await (await page.request.get(`/api/t/${tenant.slug}/menus`)).json();
  expect(order.menus.map((m: { name: string }) => m.name)).toEqual(["Lunch", "Avondkaart"]);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Avondkaart", exact: true }).click();
  await page.getByRole("button", { name: "Kaart beheren" }).click();
  await page.getByRole("button", { name: "Kaart verwijderen" }).click();
  await expect(page.getByRole("dialog")).toContainText("1 categorie en 2 gerechten gaan ook weg");
  await page.getByRole("button", { name: "Ja, verwijderen" }).click();
  await expect(page.getByRole("button", { name: "Avondkaart", exact: true })).toHaveCount(0);
});
