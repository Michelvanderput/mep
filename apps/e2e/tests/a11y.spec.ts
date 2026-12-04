import AxeBuilder from "@axe-core/playwright";
import { expect, loginAs, seedMenu, test } from "./fixtures";

const SCREENS = [
  "",
  "/kaart",
  "/tijden",
  "/inbox",
  "/meer",
  "/paginas",
  "/evenementen",
  "/team",
  "/instellingen",
  "/media",
];

test("hoofdschermen hebben geen ernstige toegankelijkheidsfouten", async ({ page, tenant }) => {
  await loginAs(page, tenant.ownerEmail);
  await seedMenu(page, tenant.slug, [{ name: "Soep", priceCents: 800 }]);
  for (const path of SCREENS) {
    await page.goto(`/t/${tenant.slug}${path}`);
    await page.waitForLoadState("networkidle");
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(
      serious.map(
        (v) => `${path || "/"}: ${v.id} (${v.nodes.length}) ${v.nodes[0]?.target.join(" ")}`,
      ),
    ).toEqual([]);
  }
});
