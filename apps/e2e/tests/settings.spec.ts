import { expect, loginAs, test } from "./fixtures";

test("de eigenaar hernoemt zijn zaak en ziet dat terug in de activiteit", async ({
  page,
  tenant,
}) => {
  await loginAs(page, tenant.ownerEmail, `/t/${tenant.slug}/instellingen`);
  // Wacht tot de gegevens geladen zijn, anders overschrijft het laden wat we typen.
  await expect(page.getByLabel("Naam", { exact: true })).toHaveValue(tenant.name);
  await expect(page.getByRole("button", { name: "Opslaan" })).toBeDisabled(); // niets gewijzigd

  await page.getByLabel("Naam", { exact: true }).fill("x");
  await page.getByRole("button", { name: "Opslaan" }).click();
  await expect(page.getByRole("alert")).toContainText("minstens 2 tekens");

  await page.getByLabel("Naam", { exact: true }).fill("Bistro Nieuw");
  await page.getByLabel("Soort zaak").selectOption("beach_club");
  await page.getByRole("button", { name: "Opslaan" }).click();
  await expect(page.getByText("heeft de gegevens van de zaak gewijzigd")).toBeVisible();

  await page.goto(`/t/${tenant.slug}`);
  await expect(page.getByRole("heading", { name: "Bistro Nieuw" })).toBeVisible();
  const info = await (await page.request.get(`/api/public/${tenant.slug}/info`)).json();
  expect(info).toMatchObject({ name: "Bistro Nieuw", type: "beach_club" });
});

test("team: uitnodigen, dubbele uitnodiging, en de laatste eigenaar blijft beschermd", async ({
  page,
  tenant,
}) => {
  await loginAs(page, tenant.ownerEmail, `/t/${tenant.slug}/team`);
  await page.getByRole("button", { name: "Teamlid toevoegen" }).click();
  await page.getByLabel("E-mailadres").fill(`lotte-${tenant.slug}@e2e.test`);
  await page.getByRole("dialog").getByRole("button", { name: "Keuken", exact: true }).click();
  await page.getByRole("button", { name: "Uitnodigen" }).click();
  await expect(
    page.getByRole("button", { name: `lotte-${tenant.slug}@e2e.test Keuken` }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Teamlid toevoegen" }).click();
  await page.getByLabel("E-mailadres").fill(`lotte-${tenant.slug}@e2e.test`);
  await page.getByRole("button", { name: "Uitnodigen" }).click();
  await expect(page.getByText("hoort al bij het team")).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: /\(jij\)/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Manager", exact: true }).click();
  await page.getByRole("button", { name: "Rol opslaan" }).click();
  await expect(page.getByText("Er moet minstens één eigenaar overblijven")).toBeVisible();
});

test("pagina's: contactgegevens met een foutmelding bij een ongeldig adres, daarna publiek zichtbaar", async ({
  page,
  tenant,
}) => {
  await loginAs(page, tenant.ownerEmail, `/t/${tenant.slug}/paginas/contact`);
  await page.waitForLoadState("networkidle"); // formulier is gevuld vanuit de server
  await page.getByLabel("E-mail", { exact: true }).fill("geen-mail");
  await page.getByRole("button", { name: "Opslaan" }).click();
  await expect(page.getByRole("alert")).toContainText("Geen geldig e-mailadres");

  await page.getByLabel("Straat en nummer").fill("Havenkade 12");
  await page.getByLabel("E-mail", { exact: true }).fill("Info@Haven.nl");
  await page.getByRole("button", { name: "Opslaan" }).click();
  await expect(page.getByRole("heading", { name: "Pagina's en teksten" })).toBeVisible();
  const pub = await (await page.request.get(`/api/public/${tenant.slug}/pages/contact`)).json();
  expect(pub.content).toMatchObject({ street: "Havenkade 12", email: "info@haven.nl" });
});

test("evenement: een einde voor het begin geeft een duidelijke melding, wekelijks verschijnt op de agenda", async ({
  page,
  tenant,
}) => {
  await loginAs(page, tenant.ownerEmail, `/t/${tenant.slug}/evenementen/nieuw`);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Titel").fill("Pubquiz");
  await page.getByLabel("Eindigt om").fill("19:00");
  await page.getByRole("button", { name: "Opslaan" }).click();
  await expect(page.getByRole("alert")).toHaveText("Het einde moet na het begin liggen");

  await page.getByLabel("Eindigt om").fill("23:00");
  await page.getByRole("button", { name: /^Elke / }).click();
  await page.getByRole("button", { name: "Opslaan" }).click();
  await expect(page.getByText("Wekelijks", { exact: true })).toBeVisible();
  const pub = await (await page.request.get(`/api/public/${tenant.slug}/events?limit=3`)).json();
  expect(pub.events).toHaveLength(3);
  expect(new Set(pub.events.map((e: { occurrenceId: string }) => e.occurrenceId)).size).toBe(3);
});
