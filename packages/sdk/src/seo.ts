import type { Hours, Menu, Page, TenantInfo } from "./index";

const DAYS_EN = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

const SCHEMA_TYPE: Record<string, string> = {
  restaurant: "Restaurant",
  cafe: "CafeOrCoffeeShop",
  lunchroom: "CafeOrCoffeeShop",
  bar: "BarOrPub",
  beach_club: "Restaurant",
  hotel: "Hotel",
  other: "FoodEstablishment",
};

const DIET_URL: Record<string, string> = {
  vegetarian: "https://schema.org/VegetarianDiet",
  vegan: "https://schema.org/VeganDiet",
  glutenfree: "https://schema.org/GlutenFreeDiet",
  lactosefree: "https://schema.org/LowLactoseDiet",
  halal: "https://schema.org/HalalDiet",
};

const text = (page: Page | undefined, key: string) =>
  typeof page?.content[key] === "string" ? (page.content[key] as string) : "";

export interface JsonLdInput {
  info: TenantInfo;
  hours: Hours;
  /** Publieke URL van de klantsite, bv. "https://bistrodehaven.nl". */
  siteUrl: string;
  /** Het contact-paginaobject (`mep.page("contact")`). */
  contact?: Page;
  /** De homepagina (`mep.page("home")`): hoofdfoto en omschrijving. */
  home?: Page;
  menus?: Menu[];
  /** Maakt van een foto-id een volledige URL (`mep.photoUrl`). */
  photoUrl?: (id: string, width?: 400 | 800 | 1600) => string;
}

/**
 * schema.org-data (JSON-LD) voor Google: adres, openingstijden, foto en menukaart.
 * Alleen gegevens die de ondernemer heeft ingevuld komen erin; allergenen laten we weg
 * (die staan niet in schema.org en mogen niet verkeerd gelezen worden).
 */
export function restaurantJsonLd(input: JsonLdInput): Record<string, unknown> {
  const { info, hours, contact, home, menus = [] } = input;
  const out: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": SCHEMA_TYPE[info.type] ?? "FoodEstablishment",
    name: info.name,
    url: input.siteUrl,
  };

  const description = text(home, "heroText");
  if (description) out.description = description;

  const cuisine = text(home, "cuisine")
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean);
  if (cuisine.length > 0) out.servesCuisine = cuisine;

  const photo = home?.content.photo;
  if (photo && typeof photo === "object" && input.photoUrl)
    out.image = input.photoUrl(photo.id, 1600);

  const street = text(contact, "street");
  const city = text(contact, "city");
  if (street || city) {
    out.address = {
      "@type": "PostalAddress",
      ...(street && { streetAddress: street }),
      ...(text(contact, "postalCode") && { postalCode: text(contact, "postalCode") }),
      ...(city && { addressLocality: city }),
      addressCountry: "NL",
    };
  }
  if (text(contact, "phone")) out.telephone = text(contact, "phone");
  if (text(contact, "email")) out.email = text(contact, "email");
  const sameAs = [text(contact, "instagram"), text(contact, "facebook")].filter(Boolean);
  if (sameAs.length > 0) out.sameAs = sameAs;

  // Weekschema: één specificatie per dag en tijdvak. Uitzonderingen als aparte periodes.
  const specs: Record<string, unknown>[] = [];
  hours.venue.forEach((slots, i) => {
    for (const s of slots) {
      specs.push({
        "@type": "OpeningHoursSpecification",
        dayOfWeek: DAYS_EN[i],
        opens: s.open,
        closes: s.close,
      });
    }
  });
  for (const e of hours.exceptions) {
    if (e.closed || e.slots.length === 0) {
      // schema.org: opens en closes beide 00:00 = die dag gesloten
      specs.push({
        "@type": "OpeningHoursSpecification",
        opens: "00:00",
        closes: "00:00",
        validFrom: e.date,
        validThrough: e.date,
      });
    } else {
      for (const s of e.slots) {
        specs.push({
          "@type": "OpeningHoursSpecification",
          opens: s.open,
          closes: s.close,
          validFrom: e.date,
          validThrough: e.date,
        });
      }
    }
  }
  if (specs.length > 0) out.openingHoursSpecification = specs;

  const sections = menus.flatMap((m) =>
    m.sections
      .map((s) => ({
        "@type": "MenuSection",
        name: s.name,
        hasMenuItem: s.items
          .filter((i) => i.available)
          .map((i) => ({
            "@type": "MenuItem",
            name: i.name,
            ...(i.description && { description: i.description }),
            offers: {
              "@type": "Offer",
              price: (i.priceCents / 100).toFixed(2),
              priceCurrency: "EUR",
            },
            ...(i.diets.some((d) => DIET_URL[d]) && {
              suitableForDiet: i.diets.filter((d) => DIET_URL[d]).map((d) => DIET_URL[d]),
            }),
            ...(i.photo && input.photoUrl && { image: input.photoUrl(i.photo.id, 800) }),
          })),
      }))
      .filter((s) => s.hasMenuItem.length > 0),
  );
  // priceRange: laagste en hoogste prijs van de beschikbare gerechten, bv. "€8,50–€32,50".
  const prices = menus
    .flatMap((m) => m.sections.flatMap((s) => s.items))
    .filter((i) => i.available && i.priceCents > 0)
    .map((i) => i.priceCents);
  if (prices.length > 0) {
    const eur = (cents: number) => `€${(cents / 100).toFixed(2).replace(".", ",")}`;
    const [lo, hi] = [Math.min(...prices), Math.max(...prices)];
    out.priceRange = lo === hi ? eur(lo) : `${eur(lo)}–${eur(hi)}`;
  }
  if (sections.length > 0) {
    out.hasMenu = { "@type": "Menu", name: "Menukaart", hasMenuSection: sections };
  }
  return out;
}

const LINE_SEP = new RegExp(String.fromCharCode(0x2028), "g");
const PARA_SEP = new RegExp(String.fromCharCode(0x2029), "g");

/** JSON-LD als veilige tekst voor in een <script type="application/ld+json">-tag (voorkomt "</script>"-injectie). */
export const jsonLdString = (data: unknown) =>
  JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(LINE_SEP, "\\u2028")
    .replace(PARA_SEP, "\\u2029");
