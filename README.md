# Mis en place (MEP)

Een eenvoudig, horeca-specifiek CMS. Zie [docs/PLAN.md](docs/PLAN.md) voor het volledige projectplan.

## Status: fase 0 afgerond, beheer-UI v1

Aanwezig:

- Monorepo (pnpm + Turborepo), Biome (lint/format), Vitest, GitHub Actions CI
- `packages/schemas` — gedeelde Zod-schema's (modules, rollen, tenant-invoer)
- `packages/db` — Drizzle-schema + migraties: tenants, users, memberships, login-tokens, sessies, audit-log
- `apps/api` — Hono-API met magic-link-login, `/me` en superadmin-routes voor zaken
- CLI om een superadmin en nieuwe klanten aan te maken
- `apps/admin` — mobiele beheer-app (React + Vite) met Vandaag, Kaart, Gerecht bewerken, Openingstijden, Inbox en Meer
- Tenant-API (`/t/:slug/...`) met rechten per rol (eigenaar, manager, keuken, medewerker) en een publiek formulier-endpoint (`POST /public/:slug/forms`)

Eigen pagina's zonder tekst zijn nog "concept" en staan niet in de publieke API. Pagina's: vaste pagina's (Home, Over ons, Contact) met vaste velden plus eigen tekstpagina's; platte tekst, een lege regel is een nieuwe alinea.

Evenementen zijn eenmalig of wekelijks (bv. "elke dinsdag pubquiz", met optionele einddatum); aanmelden en tickets lopen via een ticketlink of het contactformulier.

Nog te doen: nieuws, aanmeldingen voor evenementen, meertaligheid, de eerste echte Vercel-deploy en Row Level Security (nu wordt tenant-scheiding in de API afgedwongen en getest).

Kaarten kun je hernoemen, in volgorde zetten (tabbladen) en verwijderen (met alle categorieën en gerechten erin, na bevestiging); categorieën en gerechten verplaats je met de pijltjes onder "Sorteren". De volgorde geldt ook op de publieke site.

Afwijkingen van de wireframes: gerechten worden direct live opgeslagen (geen concept/voorbeeld); sorteren gaat met pijltjes in plaats van slepen.

## Snel proberen (zonder database)

```bash
pnpm install
pnpm dev:local     # API met in-memory database + voorbeeldzaak, en de beheer-app
```

Open daarna `http://localhost:5173/api/dev/login?email=sanne@dehaven.test` (eigenaar),
`lotte@dehaven.test` (keuken) of `dev@mep.test` (superadmin) om direct in te loggen.

## Aan de slag met een echte database

```bash
pnpm install
cp .env.example .env            # vul DATABASE_URL in (PostgreSQL)
pnpm db:migrate
pnpm mep:new-tenant --superadmin jij@example.nl
pnpm dev                        # API op http://localhost:8787
```

Een inloglink aanvragen en de link in de terminal zien (MAIL_DRIVER=console):

```bash
curl -X POST localhost:8787/auth/request -H 'content-type: application/json' -d '{"email":"jij@example.nl"}'
```

Nieuwe klant aanmaken:

```bash
pnpm mep:new-tenant --name "Bistro De Haven" --owner sanne@example.nl
```

## Klantwebsites koppelen (`@mep/sdk`)

Een klantsite haalt zijn gegevens uit de publieke, alleen-lezen API (`/api/public/<slug>/info|hours|menus|announcements|specials|pages|events`, met `?lang=en` voor vertalingen; de CDN bewaart antwoorden 30 s en mag ze daarna nog 30 s verouderd tonen, browsers controleren altijd, dus een wijziging staat binnen ongeveer een minuut op je site)
via `@mep/sdk`:

```ts
import { createClient, weekRowsGrouped } from "@mep/sdk";
const mep = createClient({
  baseUrl: "https://beheer.jouwdomein.nl/api",
  tenant: "bistro-de-haven",
});
const [hours, menus] = await Promise.all([mep.hours(), mep.menus()]);
mep.openStatus(hours).label; // "Nu open · tot 22:00", rekent zelf door op een gecachte pagina
mep.photoSrcSet(photoId); // srcset voor <img>
await mep.submit({ name, email, message }); // komt in de inbox
```

Allergenen zijn `null` zolang de ondernemer ze niet gecontroleerd heeft: toon dan niets in plaats van "geen allergenen".
`apps/site-demo` is een werkend voorbeeld (`pnpm dev:local`, daarna `pnpm --filter @mep/site-demo dev`, poort 5174).

## Vindbaarheid in Google

`restaurantJsonLd()` in de SDK maakt schema.org-data (JSON-LD) van wat de ondernemer invulde: type zaak, adres,
telefoon, sociale links, hoofdfoto, openingstijden per dag en tijdvak (uitzonderingen als aparte periodes, een
gesloten dag als `00:00–00:00`) en de menukaart met prijzen en dieetlabels. Alleen ingevulde gegevens komen erin;
allergenen laten we bewust weg. `jsonLdString()` maakt het veilig voor in een `<script type="application/ld+json">`.
`apps/site-demo` laat het zien, plus meta-beschrijving en OG-tags. Een echte klantsite genereert dit bij het bouwen
(statisch of server-side) in plaats van in de browser, zodat Google het zonder JavaScript leest.

### Een klantsite op Vercel zetten (voorbeeld: `apps/site-demo`)

1. Nieuw Vercel-project uit dezelfde repo, **Root Directory** `apps/site-demo`, framework Vite.
2. Omgevingsvariabelen: `VITE_MEP_API` (bv. `https://mep-sage.vercel.app/api`) en `VITE_MEP_TENANT` (de korte naam van de zaak).
3. `apps/site-demo/vercel.json` regelt install en build (vanuit de repo-root, want de site gebruikt de pakketten in `packages/`). Dat bestand is nodig: de `vercel.json` in de root geldt anders ook voor dit project en probeert de API te bouwen. Deploy. De site toont dan de live gegevens van die zaak; wijzigingen in de beheer-app staan er binnen ongeveer een minuut.
4. Voor een eigen klant kopieer je `apps/site-demo` naar een eigen map en pas je ontwerp en teksten aan.

Dit is nog niet getest op een echt Vercel-project (de demo-site bouwt wel).

## Foto's

Foto's worden bij het uploaden in de browser verkleind (max. 2000 px, onder 4 MB) en op de server omgezet naar
WebP in drie breedtes (400/800/1600 px), gedraaid volgens EXIF en ontdaan van metadata zoals GPS. Elke foto heeft een
beschrijving (alt-tekst) en een focuspunt voor het bijsnijden. Publieke URL: `/api/media/<id>/<400|800|1600>.webp`.

## Deployen op Vercel

Het hele platform draait in één Vercel-project: de beheer-app als statische site en de API als één Node-functie op
`/api` (zelfde origin, dus cookies werken). `vercel.json` + `scripts/build-vercel.mjs` bouwen dit als Vercel Build Output.

1. Importeer de repo in Vercel (root: de repo zelf, framework: Other). Install/build staan in `vercel.json`.
2. Voeg een **Postgres**-database toe (bv. Neon via de Marketplace) en zet `DATABASE_URL` (gepoolde URL).
3. Maak een **Blob store** aan; `BLOB_READ_WRITE_TOKEN` wordt automatisch gezet.
4. Maak een **Resend**-account, verifieer je afzenderdomein en zet `RESEND_API_KEY` en `MAIL_FROM`.
5. Zet `CRON_SECRET` (willekeurige lange tekst): Vercel Cron roept dagelijks `/api/cron/cleanup` aan en ruimt verlopen inlogtokens en sessies op, en afgehandelde berichten ouder dan 12 maanden (AVG).
6. Zet `ADMIN_URL` op de publieke URL van het project (komt in de inloglinks).
7. Eerste keer: `DATABASE_URL=… pnpm db:migrate` en `DATABASE_URL=… pnpm mep:new-tenant --superadmin jij@example.nl`.
   Bij elke productiedeploy draaien de migraties automatisch tijdens de build.

Let op: Vercel-functies accepteren maximaal 4,5 MB per request; daarom is de uploadlimiet 4 MB en verkleint de app
foto's vooraf. De functie is lokaal als bundel getest (routing en sharp), maar nog niet op een echt Vercel-project.

## Meertaligheid

De eigenaar zet talen aan (Engels, Duits, Frans; Nederlands is de brontaal) en vult vertalingen in onder Meer →
Vertalingen: kaart, categorieën, gerechten, pagina's, evenementen, specials en meldingen, met voortgang en een filter op
wat nog ontbreekt. De publieke API en SDK (`lang`) leveren de vertaalde tekst en vallen per tekst terug op Nederlands.
Vaste paginatitels (Home, Over ons, Contact) hebben ingebouwde vertalingen. De SDK vertaalt zelf wat niet van de
ondernemer komt, in de taal van de client: de open/dicht-status (`mep.openStatus(hours).label`), openingstijden per dag
(`mep.week(hours.venue)`), allergenen en dieetlabels (`mep.allergenLabel`, `mep.dietLabel`) en datums
(`mep.formatDate`). De koppen en vaste teksten van je eigen site vertaal je in het sitesjabloon; `apps/site-demo`
laat zien hoe (woordenlijst `UI`). Een automatische vertaalsuggestie (AI) staat er niet in.

## Team, veiligheid en AVG

- **Zaak schorsen of verwijderen (superadmin):** in "Alle zaken" heeft elke zaak een knop _Beheer_. _Schorsen_ zet de publieke site en het formulier uit en blokkeert de eigenaar en zijn team (de superadmin heeft nog toegang); _Weer activeren_ herstelt dat. _Zaak verwijderen_ (na het intypen van de korte naam) wist onomkeerbaar alle gegevens, berichten, foto's en de gebruikers die nergens anders lid van zijn, en laat één regel in het logboek achter. Download eerst de export.
- **Klant onboarden zonder mailprovider:** in "Alle zaken" (superadmin) heeft elke zaak een knop _Inloglink_. Die toont een link voor de eigenaar (24 uur, eenmalig) om zelf door te sturen, bv. via WhatsApp. Na het aanmaken van een zaak verschijnt hij direct. Bewust alleen voor de superadmin: een eigenaar kan dit niet, omdat dezelfde gebruiker in meerdere zaken kan zitten. Vervang dit door gewone uitnodigingsmail zodra `RESEND_API_KEY` en een eigen domein er zijn.
- **Headers op de beheer-app:** `scripts/security-headers.mjs` zet op alle niet-API-paden een strikte Content Security Policy (alleen eigen scripts; foto's van de eigen API of Vercel Blob), `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` (het inlogtoken lekt zo nooit via een Referer), `nosniff`, `Permissions-Policy` en `noindex`. Zod draait in de browser eval-vrij (`jitless`), zodat de CSP geen `unsafe-eval` nodig heeft. Een klantsite met een eigen CSP moet daar ook rekening mee houden.
- **Team:** de eigenaar nodigt collega's uit (Meer → Team en rollen) als eigenaar, manager, keuken of medewerker; ze krijgen een inloglink per mail. Er blijft altijd minstens één eigenaar over.
- **Tijden na middernacht:** een tijdvak met een sluitingstijd vóór de openingstijd (18:00–01:00) loopt door tot de volgende dag. Alleen het laatste tijdvak van een dag mag dat; de status ("Nu open · tot 01:00") houdt rekening met de avond ervoor, ook bij uitzonderingen, en de Google-data splitst zo'n tijdvak in een avond- en een nachtdeel.
- **Melding bij een nieuw bericht:** eigenaren en managers krijgen een mail zodra er via de website een bericht, groepsaanvraag of sollicitatie binnenkomt (met `reply-to` naar de gast, dus je kunt direct antwoorden). Hoogstens 10 mails per uur per zaak, zodat spam je mailbox niet vult. Dit werkt pas met een mailprovider: zet `RESEND_API_KEY` en `MAIL_FROM`. Zonder eigen domein kan Resend alleen vanaf `onboarding@resend.dev` naar het adres van je eigen Resend-account mailen; voor echte klanten heb je een geverifieerd domein nodig. Zonder provider staat er bij de start een waarschuwing in de logs.
- **Regio en AVG:** `/api/health` toont in welke regio de functie en de database draaien en of beide in de EU staan. `MEP_FUNCTION_REGION` (bijv. `fra1`) zet de functieregio bij de build; zet dit pas als de database in dezelfde regio staat. Lettertypen worden zelf gehost (geen verzoeken naar Google). Afgehandelde berichten verdwijnen na 12 maanden, sollicitaties na 28 dagen. Zie `docs/LAUNCH-CHECKLIST.md` en `docs/legal/`.
- **Instellingen en activiteit:** de eigenaar wijzigt de naam en het soort zaak (de korte naam in de URL blijft vast) en ziet onder Meer → Instellingen wie wat wanneer heeft gewijzigd (de laatste 50 acties, in gewone taal).
- **Export:** de eigenaar kan alle gegevens van de zaak als JSON downloaden (geen lock-in, AVG-inzage).
- **Tenant-isolatie:** elke zaak ziet alleen zijn eigen gegevens. `apps/api/test/isolation.test.ts` valt elk id-gebonden endpoint aan met id's van een andere zaak en vergelijkt daarna de volledige export; een bewaker laat de test falen zodra een nieuwe route niet is opgenomen. Row Level Security in de database is nog niet toegevoegd (bewust uitgesteld: zie hieronder).
- **Tweestapsverificatie (TOTP):** onder Meer → Beveiliging koppelt iedereen een authenticator-app (Google/Microsoft Authenticator, 1Password, ...). Daarna geeft de inloglink alleen een halve sessie die nergens toegang toe geeft totdat de code (of een herstelcode) is ingevoerd; na 5 foute pogingen vervalt die sessie. Het geheim staat versleuteld (AES-256-GCM, sleutel `MFA_ENCRYPTION_KEY`, valt terug op `CRON_SECRET`: wijzig die sleutel niet zonder 2FA opnieuw in te stellen), herstelcodes alleen als hash, en een code werkt maar één keer. Zet `REQUIRE_2FA_SUPERADMIN=1` in productie: de superadmin kan dan niets beheren zonder 2FA en kan het ook niet meer uitzetten.
- **Formulier-hardening:** de extra velden zijn begrensd (20 sleutels, 2 KB); per bezoeker (gehasht IP-adres, nooit het adres zelf opgeslagen) max. 5 berichten per uur per zaak en 20 per uur in totaal; per zaak kun je onder Instellingen de websites kiezen die het formulier mogen gebruiken. Zet `IP_HASH_SALT` in productie (valt anders terug op `CRON_SECRET`). Fotouploads accepteren alleen JPG, PNG, WebP, AVIF en GIF (geen SVG).
- **Spambeveiliging formulieren:** verborgen controleveld, max. 3 berichten per afzender per 10 minuten en 60 per zaak per uur (tellers in de database, dus geschikt voor serverless).
- **Headers:** de API stuurt beveiligingsheaders (`nosniff`, `X-Frame-Options`, enz.); foto's blijven cross-origin laadbaar.
- **Bewaartermijn:** afgehandelde berichten worden na 12 maanden automatisch verwijderd.

### Row Level Security (nog niet gedaan)

RLS zou de tenant-scheiding ook in de database afdwingen. Het vraagt een niet-eigenaar-rol (`SET LOCAL ROLE`), een
tenant-instelling per transactie en aanpassing van alle publieke routes en de cron, en gedraagt zich anders per
Postgres-aanbieder (Neon, gepoolde verbindingen). Doe dit op het echte platform, met de isolatietest als vangnet.

## Kwaliteit

`pnpm lint` (Biome, aanbevolen regels), `pnpm typecheck` en `pnpm test` draaien in CI op elke push en pull request, samen met de builds van de beheer-app en de demo-site. Bewuste uitzonderingen in `biome.json`:

- `noAutofocus` uit: sheets en formulieren openen met de focus op het eerste veld (belangrijk op een telefoon).
- `useSemanticElements` uit: `role="group"` met `aria-label` is gelijkwaardig aan een `fieldset` en voorkomt layoutproblemen.
- `noUndeclaredEnvVars` uit: alleen relevant voor Turborepo-caching, die niet van omgevingsvariabelen afhangt.
- `noDescendingSpecificity` uit: te ruis-gevoelig voor onze CSS; de cascade controleren we visueel.
- `noExplicitAny` uit in testbestanden (vrije JSON-structuren) en `useExhaustiveDependencies` uit voor `apps/admin/src/api.ts` (`useLoad` krijgt zijn afhankelijkheden van de aanroeper).

### UI-tests (Playwright)

`pnpm test:e2e` start de API met een in-memory PGlite-database (`dev:local`) en de beheer-app, en draait de tests in een mobiele browser (Pixel 7). Elke test maakt een eigen zaak aan, dus tests hinderen elkaar niet. Eerste keer lokaal: `pnpm --filter @mep/e2e exec playwright install chromium`. `a11y.spec.ts` controleert alle hoofdschermen met axe en faalt bij ernstige WCAG-A/AA-fouten. In CI draait dit als aparte job `e2e`; bij een fout worden de traces bewaard.

## Scripts

| Commando                    | Doel                                                                   |
| --------------------------- | ---------------------------------------------------------------------- |
| `pnpm test`                 | Alle tests (DB-tests draaien op in-memory PGlite, geen Postgres nodig) |
| `pnpm typecheck`            | TypeScript-controle                                                    |
| `pnpm lint` / `pnpm format` | Biome                                                                  |
| `pnpm db:generate`          | Migratie genereren na een schemawijziging                              |
