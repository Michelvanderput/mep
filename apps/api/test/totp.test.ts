import { describe, expect, test } from "vitest";
import {
  base32Decode,
  base32Encode,
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  hotp,
  totpStep,
  verifyTotp,
} from "../src/totp";

// RFC 6238, bijlage B (SHA-1, geheim "12345678901234567890"), 6 cijfers.
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890"));
const VECTORS: [number, string][] = [
  [59, "287082"],
  [1111111109, "081804"],
  [1234567890, "005924"],
  [2000000000, "279037"],
];

describe("totp", () => {
  test.each(VECTORS)("RFC 6238-vector op t=%i", (t, code) => {
    expect(hotp(base32Decode(RFC_SECRET), totpStep(t * 1000))).toBe(code);
    expect(verifyTotp(RFC_SECRET, code, t * 1000)).toBe(totpStep(t * 1000));
  });

  test("base32 rondt af", () => {
    const buf = Buffer.from([1, 2, 3, 250, 251, 252, 253]);
    expect(base32Decode(base32Encode(buf))).toEqual(buf);
    expect(base32Decode("gezd gnbv-gy3t qojq")).toEqual(Buffer.from("1234567890"));
  });

  test("één stap klokverschil mag, twee niet", () => {
    const now = 1_700_000_000_000;
    const code = hotp(base32Decode(RFC_SECRET), totpStep(now));
    expect(verifyTotp(RFC_SECRET, code, now + 30_000)).not.toBeNull();
    expect(verifyTotp(RFC_SECRET, code, now - 30_000)).not.toBeNull();
    expect(verifyTotp(RFC_SECRET, code, now + 90_000)).toBeNull();
  });

  test("een gebruikte stap werkt niet opnieuw", () => {
    const now = 1_700_000_000_000;
    const step = totpStep(now);
    const code = hotp(base32Decode(RFC_SECRET), step);
    expect(verifyTotp(RFC_SECRET, code, now, step)).toBeNull();
    expect(verifyTotp(RFC_SECRET, code, now, step - 1)).toBe(step);
  });

  test("onzin wordt geweigerd", () => {
    for (const bad of ["", "12345", "1234567", "abcdef", "12 345"]) {
      expect(verifyTotp(RFC_SECRET, bad, 59_000)).toBeNull();
    }
  });

  test("geheim versleutelen: rondrit, andere sleutel of knoeien faalt", () => {
    const enc = encryptSecret("JBSWY3DPEHPK3PXP", "sleutel");
    expect(enc).not.toContain("JBSWY3DPEHPK3PXP");
    expect(decryptSecret(enc, "sleutel")).toBe("JBSWY3DPEHPK3PXP");
    expect(() => decryptSecret(enc, "andere")).toThrow();
    expect(() => decryptSecret(`${enc.slice(0, -2)}AA`, "sleutel")).toThrow();
  });

  test("herstelcodes zijn uniek en hebben het formaat xxxx-xxxx", () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(8);
    expect(new Set(codes).size).toBe(8);
    for (const c of codes) expect(c).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}$/);
  });
});
