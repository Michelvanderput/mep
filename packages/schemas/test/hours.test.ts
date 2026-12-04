import { describe, expect, test } from "vitest";
import { computeOpenStatus, parsePriceToCents, type WeekSchedule } from "../src";

const day = [{ open: "12:00", close: "22:00" }];
const schedule: WeekSchedule = [[], day, day, day, day, day, day]; // maandag dicht
const tz = "Europe/Amsterdam";
// 2026-05-12 is een dinsdag; 10:00 UTC = 12:00 Amsterdam (zomertijd)
const at = (iso: string) => new Date(iso);

describe("computeOpenStatus", () => {
  test("open binnen tijdvak", () => {
    const s = computeOpenStatus({
      schedule,
      exceptions: [],
      now: at("2026-05-12T10:00:00Z"),
      timeZone: tz,
    });
    expect(s).toMatchObject({ open: true, label: "Nu open · tot 22:00" });
  });
  test("voor opening: opent om", () => {
    const s = computeOpenStatus({
      schedule,
      exceptions: [],
      now: at("2026-05-12T07:00:00Z"),
      timeZone: tz,
    });
    expect(s).toMatchObject({ open: false, label: "Nu gesloten · opent 12:00" });
  });
  test("na sluiting", () => {
    const s = computeOpenStatus({
      schedule,
      exceptions: [],
      now: at("2026-05-12T21:00:00Z"),
      timeZone: tz,
    });
    expect(s).toMatchObject({ open: false, label: "Nu gesloten" });
  });
  test("maandag is gesloten", () => {
    const s = computeOpenStatus({
      schedule,
      exceptions: [],
      now: at("2026-05-11T10:00:00Z"),
      timeZone: tz,
    });
    expect(s).toMatchObject({ open: false, label: "Vandaag gesloten" });
  });
  test("uitzondering gaat voor weekschema", () => {
    const exceptions = [{ date: "2026-05-12", closed: true, slots: [] }];
    const s = computeOpenStatus({
      schedule,
      exceptions,
      now: at("2026-05-12T10:00:00Z"),
      timeZone: tz,
    });
    expect(s.open).toBe(false);
    expect(s.exception?.closed).toBe(true);
  });
  test("tijdzone: 23:30 UTC op 11 mei is al 12 mei in Amsterdam", () => {
    const s = computeOpenStatus({
      schedule,
      exceptions: [],
      now: at("2026-05-11T23:30:00Z"),
      timeZone: tz,
    });
    expect(s.todaySlots).toEqual(day);
  });
});

describe("parsePriceToCents", () => {
  test.each([
    ["14,50", 1450],
    ["14.5", 1450],
    ["14", 1400],
    ["€ 8,05", 805],
  ])("%s", (i, c) => {
    expect(parsePriceToCents(i as string)).toBe(c);
  });
  test("ongeldig", () => expect(parsePriceToCents("abc")).toBeNull());
});

import { dutchHolidays, upcomingHolidays } from "../src";

describe("feestdagen", () => {
  test("Pasen en afgeleide dagen 2026", () => {
    const h = Object.fromEntries(dutchHolidays(2026).map((x) => [x.name, x.date]));
    expect(h["Eerste paasdag"]).toBe("2026-04-05");
    expect(h["Tweede paasdag"]).toBe("2026-04-06");
    expect(h.Hemelvaartsdag).toBe("2026-05-14");
    expect(h["Tweede pinksterdag"]).toBe("2026-05-25");
  });
  test("komende feestdagen lopen door in het nieuwe jaar", () => {
    const next = upcomingHolidays("2026-12-27", 2);
    expect(next.map((x) => x.date)).toEqual(["2026-12-31", "2027-01-01"]);
  });
});

import { addDays, expandOccurrences, isPastEvent } from "../src";

describe("evenementen", () => {
  const ev = (
    o: Partial<{
      id: string;
      date: string;
      startTime: string;
      repeat: string;
      repeatUntil: string | null;
    }>,
  ) => ({
    id: "e",
    date: "2026-05-05",
    startTime: "20:00",
    repeat: "none",
    repeatUntil: null,
    ...o,
  });

  test("addDays over maand- en zomertijdgrens", () => {
    expect(addDays("2026-03-28", 7)).toBe("2026-04-04");
    expect(addDays("2026-12-28", 7)).toBe("2027-01-04");
    expect(addDays("2026-10-25", 1)).toBe("2026-10-26");
  });

  test("wekelijks evenement begint bij de eerste keer vanaf vandaag", () => {
    // elke dinsdag vanaf 5 mei; vandaag is woensdag 13 mei
    const out = expandOccurrences([ev({ repeat: "weekly" })], "2026-05-13", { limit: 3 });
    expect(out.map((o) => o.date)).toEqual(["2026-05-19", "2026-05-26", "2026-06-02"]);
  });

  test("vandaag zelf telt mee, einddatum begrenst", () => {
    const out = expandOccurrences(
      [ev({ repeat: "weekly", repeatUntil: "2026-05-26" })],
      "2026-05-12",
    );
    expect(out.map((o) => o.date)).toEqual(["2026-05-12", "2026-05-19", "2026-05-26"]);
  });

  test("eenmalig verleden valt weg; sorteert op datum en tijd; limiet en horizon", () => {
    const list = [
      ev({ id: "a", date: "2026-05-01" }),
      ev({ id: "b", date: "2026-05-20", startTime: "21:00" }),
      ev({ id: "c", date: "2026-05-20", startTime: "19:00" }),
    ];
    expect(expandOccurrences(list, "2026-05-12").map((o) => o.event.id)).toEqual(["c", "b"]);
    expect(
      expandOccurrences([ev({ repeat: "weekly" })], "2026-05-12", { limit: 100, horizonDays: 14 }),
    ).toHaveLength(3);
  });

  test("isPastEvent", () => {
    expect(isPastEvent(ev({ date: "2026-05-01" }), "2026-05-12")).toBe(true);
    expect(isPastEvent(ev({ repeat: "weekly" }), "2026-05-12")).toBe(false);
    expect(isPastEvent(ev({ repeat: "weekly", repeatUntil: "2026-05-01" }), "2026-05-12")).toBe(
      true,
    );
  });
});

import { formatOpenStatus } from "../src";

describe("vertaalde status", () => {
  test("alle toestanden in alle talen, onbekende taal valt terug op Nederlands", () => {
    expect(formatOpenStatus({ state: "open", time: "22:00" }, "en")).toBe("Open now · until 22:00");
    expect(formatOpenStatus({ state: "opens_later", time: "17:00" }, "de")).toBe(
      "Jetzt geschlossen · öffnet 17:00",
    );
    expect(formatOpenStatus({ state: "closed_today" }, "fr")).toBe("Fermé aujourd'hui");
    expect(formatOpenStatus({ state: "closed" }, "xx")).toBe("Nu gesloten");
    expect(formatOpenStatus({ state: "open", time: "22:00" })).toBe("Nu open · tot 22:00");
  });

  test("computeOpenStatus geeft state en time mee", () => {
    const day = [{ open: "12:00", close: "22:00" }];
    const week = [day, day, day, day, day, day, day];
    const s = computeOpenStatus({
      schedule: week,
      exceptions: [],
      now: new Date("2026-05-12T10:00:00Z"),
      timeZone: "Europe/Amsterdam",
    });
    expect(s).toMatchObject({ state: "open", time: "22:00" });
  });
});

import { allergenLabelFor, dietLabelFor, formatDateLong } from "../src";

describe("vertaalde labels", () => {
  test("allergenen, dieet en datum", () => {
    expect(allergenLabelFor("nuts", "en")).toBe("Tree nuts");
    expect(allergenLabelFor("fish", "de")).toBe("Fisch");
    expect(allergenLabelFor("fish")).toBe("Vis");
    expect(allergenLabelFor("fish", "xx")).toBe("Vis");
    expect(dietLabelFor("glutenfree", "fr")).toBe("Sans gluten");
    expect(formatDateLong("2026-11-27", "en")).toMatch(/Friday/);
    expect(formatDateLong("2026-11-27", "nl")).toMatch(/vrijdag/);
  });
});

import {
  crossesMidnight,
  daySlotsSchema,
  slotSchema,
  validateDaySlots,
  weekScheduleSchema,
} from "../src";

describe("tijden na middernacht", () => {
  // Vrijdag en zaterdag 18:00–02:00; verder gesloten. Weekdag 4 = vrijdag, 5 = zaterdag.
  const late = [{ open: "18:00", close: "02:00" }];
  const week: WeekSchedule = [[], [], [], [], late, late, []];
  const tz = "Europe/Amsterdam";
  const at = (
    iso: string,
    exceptions: { date: string; closed: boolean; slots: { open: string; close: string }[] }[] = [],
  ) => computeOpenStatus({ schedule: week, exceptions, now: new Date(iso), timeZone: tz });
  // 2026-05-15 is een vrijdag; Amsterdam = UTC+2

  test("vrijdagavond: eerst gesloten, dan open tot 02:00", () => {
    expect(at("2026-05-15T14:00:00Z")).toMatchObject({
      open: false,
      state: "opens_later",
      time: "18:00",
    }); // 16:00
    expect(at("2026-05-15T21:00:00Z")).toMatchObject({
      open: true,
      time: "02:00",
      label: "Nu open · tot 02:00",
    }); // 23:00
  });

  test("de nacht erna: zaterdag 01:00 is nog open, 02:00 niet meer", () => {
    expect(at("2026-05-15T23:00:00Z")).toMatchObject({ open: true, time: "02:00" }); // za 01:00
    expect(at("2026-05-16T00:00:00Z")).toMatchObject({ open: false }); // za 02:00 precies
  });

  test("zondagnacht: de zaterdagavond loopt door naar zondag 01:00", () => {
    expect(at("2026-05-16T23:00:00Z")).toMatchObject({ open: true, time: "02:00" }); // zo 01:00
  });

  test("maandagnacht is gesloten omdat zondag niet doorloopt", () => {
    expect(at("2026-05-17T23:00:00Z").open).toBe(false); // ma 01:00
  });

  test("uitzonderingen: gesloten vrijdag snijdt de nacht erna af; zaterdag dicht laat vrijdagnacht onaangetast", () => {
    // vrijdag 15 mei gesloten: zaterdag 01:00 niet open (er was geen vrijdagavond)
    expect(at("2026-05-15T23:00:00Z", [{ date: "2026-05-15", closed: true, slots: [] }]).open).toBe(
      false,
    );
    // zaterdag 16 mei gesloten: de nacht van vrijdag op zaterdag (za 01:00) blijft open
    expect(at("2026-05-15T23:00:00Z", [{ date: "2026-05-16", closed: true, slots: [] }]).open).toBe(
      true,
    );
    // vrijdag met afwijkende tijden tot 00:30: za 01:00 dicht, za 00:15 nog open
    const ex = [{ date: "2026-05-15", closed: false, slots: [{ open: "18:00", close: "00:30" }] }];
    expect(at("2026-05-15T22:15:00Z", ex).open).toBe(true); // za 00:15
    expect(at("2026-05-15T23:00:00Z", ex).open).toBe(false); // za 01:00
  });

  test("tot 00:00 betekent middernacht", () => {
    const w: WeekSchedule = [[], [], [], [], [{ open: "18:00", close: "00:00" }], [], []];
    const s = (iso: string) =>
      computeOpenStatus({ schedule: w, exceptions: [], now: new Date(iso), timeZone: tz });
    expect(s("2026-05-15T21:00:00Z")).toMatchObject({ open: true, time: "00:00" }); // 23:00
    expect(s("2026-05-15T22:00:00Z").open).toBe(false); // 00:00 zaterdag
  });
});

describe("validatie van tijdvakken", () => {
  test("hetzelfde moment mag niet, na middernacht mag wel", () => {
    expect(slotSchema.safeParse({ open: "18:00", close: "18:00" }).success).toBe(false);
    expect(slotSchema.safeParse({ open: "18:00", close: "01:00" }).success).toBe(true);
    expect(crossesMidnight({ open: "18:00", close: "01:00" })).toBe(true);
    expect(crossesMidnight({ open: "12:00", close: "14:00" })).toBe(false);
  });

  test("alleen het laatste tijdvak mag doorlopen en tijdvakken mogen niet overlappen", () => {
    expect(
      validateDaySlots([
        { open: "12:00", close: "14:30" },
        { open: "18:00", close: "01:00" },
      ]),
    ).toBeNull();
    expect(
      validateDaySlots([
        { open: "12:00", close: "02:00" },
        { open: "18:00", close: "23:00" },
      ]),
    ).toMatch(/laatste tijdvak/);
    expect(
      validateDaySlots([
        { open: "12:00", close: "15:00" },
        { open: "14:00", close: "18:00" },
      ]),
    ).toMatch(/overlappen/);
    expect(
      daySlotsSchema.safeParse([
        { open: "12:00", close: "15:00" },
        { open: "14:00", close: "18:00" },
      ]).success,
    ).toBe(false);
    expect(
      weekScheduleSchema.safeParse([[{ open: "18:00", close: "01:00" }], [], [], [], [], [], []])
        .success,
    ).toBe(true);
  });
});

import { domainListSchema, normalizeDomain, originAllowed } from "../src";

describe("toegestane websites", () => {
  test("normalizeDomain maakt schone hostnamen en weigert onzin", () => {
    expect(normalizeDomain("https://www.Bistro-De-Haven.nl/contact?x=1")).toBe(
      "www.bistro-de-haven.nl",
    );
    expect(normalizeDomain(" bistro.nl ")).toBe("bistro.nl");
    expect(normalizeDomain("bistro.nl:8080/pad")).toBe("bistro.nl");
    for (const bad of ["", "localhost", "geen domein", "-x.nl", "x..nl", "http://", "a@b.nl"])
      expect(normalizeDomain(bad)).toBeNull();
  });

  test("lijst: ontdubbelen, lege regels weg, foutmelding met de foute invoer, maximaal 10", () => {
    expect(domainListSchema.parse(["Bistro.nl", "https://bistro.nl/", "", "cafe.nl"])).toEqual([
      "bistro.nl",
      "cafe.nl",
    ]);
    const bad = domainListSchema.safeParse(["bistro.nl", "geen domein"]);
    expect(bad.success).toBe(false);
    expect(JSON.stringify(bad.error?.issues)).toContain("geen domein");
    expect(
      domainListSchema.safeParse(Array.from({ length: 11 }, (_, i) => `a${i}.nl`)).success,
    ).toBe(false);
  });

  test("originAllowed: lege lijst = alles; anders domein of subdomein, en zonder Origin niet", () => {
    expect(originAllowed([], undefined)).toBe(true);
    expect(originAllowed(["bistro.nl"], "https://bistro.nl")).toBe(true);
    expect(originAllowed(["bistro.nl"], "https://www.bistro.nl")).toBe(true);
    expect(originAllowed(["bistro.nl"], "https://evilbistro.nl")).toBe(false); // geen losse eindovereenkomst
    expect(originAllowed(["bistro.nl"], "https://bistro.nl.evil.com")).toBe(false);
    expect(originAllowed(["bistro.nl"], undefined)).toBe(false);
    expect(originAllowed(["bistro.nl"], "geen-url")).toBe(false);
  });
});
