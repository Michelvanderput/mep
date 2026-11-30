import { describe, expect, test } from "vitest";
import { type Hours, jsonLdString, type Menu, type Page, restaurantJsonLd } from "../src";

const day = [{ open: "17:00", close: "22:00" }];
const hours: Hours = {
  timezone: "Europe/Amsterdam",
  venue: [
    [],
    day,
    day,
    day,
    [
      { open: "12:00", close: "14:30" },
      { open: "17:00", close: "23:00" },
    ],
    [],
    [],
  ],
  kitchen: [[], [], [], [], [], [], []],
  exceptions: [
    { date: "2026-12-25", closed: true, slots: [] },
    {
      date: "2026-12-31",
      closed: false,
      slots: [{ open: "17:00", close: "20:00" }],
      reason: "Oudjaar",
    },
  ],
  generatedAt: "2026-11-27T10:00:00Z",
};
const info = {
  name: "Bistro De Haven",
  type: "restaurant",
  locales: ["nl"],
  timezone: "Europe/Amsterdam",
  modules: [],
};
const contact: Page = {
  key: "contact",
  title: "Contact",
  custom: false,
  content: {
    street: "Havenkade 12",
    postalCode: "1011 AB",
    city: "Amsterdam",
    phone: "020 123 45 67",
    email: "info@haven.nl",
    instagram: "https://instagram.com/haven",
    facebook: "",
  },
};
const home: Page = {
  key: "home",
  title: "Home",
  custom: false,
  content: {
    heroText: "Seizoensgebonden koken.",
    cuisine: "Frans,  Mediterraan, ",
    photo: { id: "p1", path: "/media/p1/1600.webp" },
  },
};
const menus: Menu[] = [
  {
    id: "m",
    name: "Diner",
    sections: [
      {
        id: "s",
        name: "Voor",
        items: [
          {
            id: "i1",
            name: "Soep",
            description: "Pompoen",
            priceCents: 850,
            allergens: ["celery"],
            diets: ["vegan", "spicy"],
            available: true,
            photo: null,
          },
          {
            id: "i2",
            name: "Op",
            description: "",
            priceCents: 1000,
            allergens: null,
            diets: [],
            available: false,
            photo: null,
          },
        ],
      },
      { id: "leeg", name: "Leeg", items: [] },
    ],
  },
];
const photoUrl = (id: string, w = 800) => `https://x/api/media/${id}/${w}.webp`;

describe("restaurantJsonLd", () => {
  const ld = restaurantJsonLd({
    info,
    hours,
    contact,
    home,
    menus,
    siteUrl: "https://haven.nl",
    photoUrl,
  }) as Record<string, any>;

  test("basis, adres, contact en foto", () => {
    expect(ld).toMatchObject({
      "@context": "https://schema.org",
      "@type": "Restaurant",
      name: "Bistro De Haven",
      url: "https://haven.nl",
      description: "Seizoensgebonden koken.",
      telephone: "020 123 45 67",
      email: "info@haven.nl",
      image: "https://x/api/media/p1/1600.webp",
    });
    expect(ld.address).toEqual({
      "@type": "PostalAddress",
      streetAddress: "Havenkade 12",
      postalCode: "1011 AB",
      addressLocality: "Amsterdam",
      addressCountry: "NL",
    });
    expect(ld.sameAs).toEqual(["https://instagram.com/haven"]); // lege facebook valt weg
  });

  test("keuken en prijsklasse voor Google", () => {
    expect(ld.servesCuisine).toEqual(["Frans", "Mediterraan"]);
    expect(ld.priceRange).toBe("€8,50"); // "Op" (€10,00) is niet beschikbaar en telt niet mee
  });

  test("openingstijden per dag en tijdvak, uitzonderingen als periode", () => {
    const specs = ld.openingHoursSpecification as Record<string, string>[];
    expect(specs.filter((s) => s.dayOfWeek === "Friday")).toEqual([
      expect.objectContaining({ opens: "12:00", closes: "14:30" }),
      expect.objectContaining({ opens: "17:00", closes: "23:00" }),
    ]);
    expect(specs.some((s) => s.dayOfWeek === "Monday")).toBe(false); // gesloten dagen ontbreken
    expect(specs).toContainEqual(
      expect.objectContaining({
        opens: "00:00",
        closes: "00:00",
        validFrom: "2026-12-25",
        validThrough: "2026-12-25",
      }),
    );
    expect(specs).toContainEqual(
      expect.objectContaining({ opens: "17:00", closes: "20:00", validFrom: "2026-12-31" }),
    );
  });

  test("menu: alleen beschikbare gerechten, prijs, dieet; geen allergenen; lege categorie weg", () => {
    const sections = ld.hasMenu.hasMenuSection;
    expect(sections).toHaveLength(1);
    expect(sections[0].hasMenuItem).toHaveLength(1);
    expect(sections[0].hasMenuItem[0]).toMatchObject({
      name: "Soep",
      offers: { price: "8.50", priceCurrency: "EUR" },
      suitableForDiet: ["https://schema.org/VeganDiet"],
    });
    expect(JSON.stringify(ld)).not.toMatch(/celery|allergen/i);
  });

  test("soort zaak bepaalt het type; ontbrekende gegevens geven geen lege velden", () => {
    const bare = restaurantJsonLd({
      info: { ...info, type: "bar" },
      hours: { ...hours, venue: [[], [], [], [], [], [], []], exceptions: [] },
      siteUrl: "https://x.nl",
    });
    expect(bare["@type"]).toBe("BarOrPub");
    expect(Object.keys(bare).sort()).toEqual(["@context", "@type", "name", "url"]);
  });

  test("jsonLdString maakt </script>-injectie onmogelijk", () => {
    const s = jsonLdString({ name: "</script><script>alert(1)</script>" });
    expect(s).not.toContain("</script>");
    expect(JSON.parse(s).name).toBe("</script><script>alert(1)</script>");
  });
});

describe("tijden na middernacht in de Google-data", () => {
  test("een tijdvak over middernacht wordt een avond- en een nachtdeel op de volgende dag", () => {
    const night: Hours = {
      ...hours,
      venue: [
        [],
        [],
        [],
        [],
        [{ open: "18:00", close: "02:00" }],
        [{ open: "18:00", close: "00:00" }],
        [{ open: "20:00", close: "01:00" }],
      ],
      exceptions: [
        { date: "2026-12-31", closed: false, slots: [{ open: "20:00", close: "03:00" }] },
      ],
    };
    const ld = restaurantJsonLd({ info, hours: night, siteUrl: "https://x.nl" }) as Record<
      string,
      any
    >;
    const specs = ld.openingHoursSpecification as Record<string, string>[];
    // vrijdag 18:00 -> 23:59 en zaterdag 00:00 -> 02:00
    expect(specs).toContainEqual(
      expect.objectContaining({ dayOfWeek: "Friday", opens: "18:00", closes: "23:59" }),
    );
    expect(specs).toContainEqual(
      expect.objectContaining({ dayOfWeek: "Saturday", opens: "00:00", closes: "02:00" }),
    );
    // zaterdag tot 00:00 = middernacht, geen nachtdeel op zondag
    expect(specs).toContainEqual(
      expect.objectContaining({ dayOfWeek: "Saturday", opens: "18:00", closes: "23:59" }),
    );
    // zondag 20:00 -> 01:00 loopt door naar maandag
    expect(specs).toContainEqual(
      expect.objectContaining({ dayOfWeek: "Monday", opens: "00:00", closes: "01:00" }),
    );
    // oudjaarsavond: nachtdeel op 1 januari
    expect(specs).toContainEqual(
      expect.objectContaining({ validFrom: "2026-12-31", opens: "20:00", closes: "23:59" }),
    );
    expect(specs).toContainEqual(
      expect.objectContaining({
        validFrom: "2027-01-01",
        validThrough: "2027-01-01",
        opens: "00:00",
        closes: "03:00",
      }),
    );
    // geen enkele specificatie sluit vroeger dan hij opent
    expect(
      specs.every(
        (s) => (s.closes ?? "") > (s.opens ?? "") || (s.opens === "00:00" && s.closes === "00:00"),
      ),
    ).toBe(true);
  });
});
