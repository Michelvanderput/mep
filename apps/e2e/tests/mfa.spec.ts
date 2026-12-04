import { createHmac } from "node:crypto";
import { expect, loginAs, test } from "./fixtures";

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** TOTP (RFC 6238) zoals een authenticator-app het doet; `stepOffset` kijkt een stap vooruit. */
function totp(secretBase32: string, stepOffset = 0): string {
  let bits = "";
  for (const ch of secretBase32.replace(/\s/g, ""))
    bits += B32.indexOf(ch).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g)?.map((b) => Number.parseInt(b, 2)) ?? []);
  const counter = Math.floor(Date.now() / 30000) + stepOffset;
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac("sha1", key).update(msg).digest();
  const o = (mac[mac.length - 1] as number) & 15;
  const bin = (mac.readUInt32BE(o) & 0x7fffffff) % 1_000_000;
  return String(bin).padStart(6, "0");
}

test("2FA aanzetten, dan is de link alleen niet genoeg; app-code en herstelcode werken", async ({
  page,
  browser,
  tenant,
}) => {
  await loginAs(page, tenant.ownerEmail, "/beveiliging");
  await page.getByRole("button", { name: "Instellen" }).click();
  const secret = ((await page.locator("code").textContent()) ?? "").replace(/\s/g, "");

  await page.getByLabel(/Vul de code van 6 cijfers/).fill("000000");
  await page.getByRole("button", { name: "Aanzetten" }).click();
  await expect(page.getByRole("alert")).toContainText("klopt niet");

  await page.getByLabel(/Vul de code van 6 cijfers/).fill(totp(secret));
  await page.getByRole("button", { name: "Aanzetten" }).click();
  await expect(page.getByRole("heading", { name: "Bewaar je herstelcodes" })).toBeVisible();
  const recovery = await page
    .getByRole("list", { name: "Codes" })
    .getByRole("listitem")
    .allInnerTexts();
  expect(recovery).toHaveLength(8);
  await page.getByRole("button", { name: "Ik heb ze bewaard" }).click();
  await expect(page.getByText("Aan", { exact: true })).toBeVisible();

  // Nieuw apparaat: de link geeft een halve sessie en stuurt door naar de tweede stap.
  const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:5173", locale: "nl-NL" });
  const other = await ctx.newPage();
  await loginAs(other, tenant.ownerEmail, "/");
  await expect(other).toHaveURL(/\/login\/2fa/);
  expect((await other.request.get("/api/me")).status()).toBe(401);

  await other.getByLabel("Code").fill("111111");
  await other.getByRole("button", { name: "Doorgaan" }).click();
  await expect(other.getByRole("alert")).toContainText("klopt niet");

  await other.getByLabel("Code").fill(totp(secret, 1)); // volgende stap: de huidige is al gebruikt
  await other.getByRole("button", { name: "Doorgaan" }).click();
  await expect(other).toHaveURL(new RegExp(`/t/${tenant.slug}`));
  await ctx.close();

  // Een herstelcode werkt precies één keer.
  const ctx2 = await browser.newContext({ baseURL: "http://127.0.0.1:5173", locale: "nl-NL" });
  const third = await ctx2.newPage();
  await loginAs(third, tenant.ownerEmail, "/");
  await third.getByRole("button", { name: "Ik heb mijn telefoon niet bij me" }).click();
  await third.getByLabel("Herstelcode").fill(recovery[0] as string);
  await third.getByRole("button", { name: "Doorgaan" }).click();
  await expect(third).toHaveURL(new RegExp(`/t/${tenant.slug}`));

  const ctx3 = await browser.newContext({ baseURL: "http://127.0.0.1:5173", locale: "nl-NL" });
  const fourth = await ctx3.newPage();
  await loginAs(fourth, tenant.ownerEmail, "/");
  await fourth.getByRole("button", { name: "Ik heb mijn telefoon niet bij me" }).click();
  await fourth.getByLabel("Herstelcode").fill(recovery[0] as string);
  await fourth.getByRole("button", { name: "Doorgaan" }).click();
  await expect(fourth.getByRole("alert")).toContainText("klopt niet");
  await ctx2.close();
  await ctx3.close();
});

test("na vijf foute codes is een nieuwe inloglink nodig", async ({ page, browser, tenant }) => {
  await loginAs(page, tenant.ownerEmail, "/beveiliging");
  await page.getByRole("button", { name: "Instellen" }).click();
  const secret = ((await page.locator("code").textContent()) ?? "").replace(/\s/g, "");
  await page.getByLabel(/Vul de code van 6 cijfers/).fill(totp(secret));
  await page.getByRole("button", { name: "Aanzetten" }).click();
  await page.getByRole("button", { name: "Ik heb ze bewaard" }).click();

  const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:5173", locale: "nl-NL" });
  const other = await ctx.newPage();
  await loginAs(other, tenant.ownerEmail, "/");
  for (let i = 0; i < 5; i++) {
    await other.getByLabel("Code").fill("222222");
    await other.getByRole("button", { name: "Doorgaan" }).click();
    if (i < 4) await expect(other.getByRole("alert")).toContainText("klopt niet");
  }
  await expect(other.getByRole("heading", { name: "Opnieuw inloggen" })).toBeVisible();
  await ctx.close();
});

test("uitzetten kan met een code, en daarna werkt de link weer alleen", async ({
  page,
  browser,
  tenant,
}) => {
  await loginAs(page, tenant.ownerEmail, "/beveiliging");
  await page.getByRole("button", { name: "Instellen" }).click();
  const secret = ((await page.locator("code").textContent()) ?? "").replace(/\s/g, "");
  await page.getByLabel(/Vul de code van 6 cijfers/).fill(totp(secret));
  await page.getByRole("button", { name: "Aanzetten" }).click();
  await page.getByRole("button", { name: "Ik heb ze bewaard" }).click();

  await page.getByLabel("Code uit je app of herstelcode").fill(totp(secret, 1));
  await page.getByRole("button", { name: "Tweestapsverificatie uitzetten" }).click();
  await expect(page.getByRole("button", { name: "Instellen" })).toBeVisible();

  const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:5173", locale: "nl-NL" });
  const other = await ctx.newPage();
  await loginAs(other, tenant.ownerEmail, "/");
  await expect(other).toHaveURL(new RegExp(`/t/${tenant.slug}`));
  await ctx.close();
});
