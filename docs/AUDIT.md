# Audit Mis en place (MEP)

Datum: 30 november 2026 · Peildatum code: laatste commit op `claude/ecstatic-johnson-0kw0r3` · Live: https://mep-sage.vercel.app

Deze audit is gebaseerd op de code, de configuratie, de live omgeving (headers, regio), een geautomatiseerde
toegankelijkheidsscan van 14 beheerschermen, `pnpm audit` en de testrondes die met Claude in Chrome zijn gedaan.
Waar iets een aanname of mijn kennis van externe voorwaarden is, staat dat erbij. Ernst: **P0** = oplossen vóór je
betalende klanten neemt, **P1** = binnen de eerste maand, **P2** = plannen.

---

## 1. Oordeel in één alinea

Het fundament is sterk: tenant-scheiding wordt systematisch aangevallen in tests, de API heeft rate limiting,
beveiligingsheaders en `no-store`, er is een data-export, en de kernfuncties zijn live getest op echte infrastructuur.
**Foolproof is het nog niet.** Er zijn vijf dingen die je niet moet laten liggen voordat een echte ondernemer erop
vertrouwt: (1) allergenen worden als "gecontroleerd" gemarkeerd zonder dat iemand dat bevestigt, (2) een nieuw bericht
bereikt de ondernemer nergens buiten de app, (3) openingstijden na middernacht kunnen niet worden ingevoerd, (4) de
functies draaien in de VS en er is geen verwerkersovereenkomst, en (5) Vercel Hobby is voor zover ik weet niet bedoeld
voor commercieel gebruik. Daarnaast is de kwaliteitsbewaking hol: de linter staat feitelijk uit, de CI heeft op deze
branch nooit gedraaid en de beheer-app heeft nul geautomatiseerde tests.

---

## Voortgang P0 (bijgewerkt)

| P0 | Status | Wat er gedaan is | Wat jij nog moet doen |
|---|---|---|---|
| **D1 Allergenen** | Opgelost (code) | Expliciete keuze: nog niet gecontroleerd, geen allergenen, of een lijst. Onbekend toont op de site altijd "vraag de bediening" (SDK `allergenInfo`). Migratie zet bestaande gerechten zonder allergenen terug naar "controleren". | Bestaande klanten vooraf waarschuwen dat ze opnieuw bevestigen. |
| **F1 Melding bij nieuw bericht** | Opgelost (code) | Mail naar eigenaar en manager bij elk bericht, met reply-to naar de gast, max. 10 per uur, onderwerpregel kogelvrij. Waarschuwing in de logs zonder mailprovider. | Mailprovider en domein instellen (`docs/LAUNCH-CHECKLIST.md` B). |
| **D2 Tijden na middernacht** | Opgelost (code) | Tijdvakken over middernacht in status, validatie, uitzonderingen, beheer-app en Google-data. | Niets. |
| **S1 Regio** | Gedeeltelijk | `/api/health` toont functie- en databaseregio en of alles in de EU staat; `MEP_FUNCTION_REGION` zet de functieregio; lettertypen zelf gehost (geen verkeer naar Google); sollicitaties na 28 dagen verwijderd. | Database naar de EU verplaatsen indien nodig en daarna de functieregio zetten (`docs/LAUNCH-CHECKLIST.md` A). |
| **S2 Juridisch** | Sjablonen | Concepten in `docs/legal/`: verwerkersovereenkomst, privacyverklaring voor de klantsite, checklist algemene voorwaarden. | Laten toetsen door een jurist en invullen. |
| **H1 Vercel-plan** | Besluit voor jou | Beschreven in de checklist. | Voorwaarden lezen en het juiste plan kiezen vóór de eerste betalende klant. |

---

## Voortgang P1 (bijgewerkt)

| P1 | Status | Wat er gedaan is |
|---|---|---|
| **K1 Linter** | Klaar | Aanbevolen regels weer aan. Dit leverde echte meldingen op: ARIA-fouten (tabs met `aria-pressed`), icoontjes zonder verberging, een tijdvak-sleutel die het veld bij elke wijziging opnieuw opbouwde, en meer. Bewuste uitzonderingen staan in de README. |
| **K2 CI** | Klaar | Draait op elke push en pull request, met de builds van beheer-app en demo-site en een niet-blokkerende `pnpm audit`. (Nog niet gezien draaien op GitHub zelf.) |
| **S5 Headers** | Klaar | Strikte CSP en beveiligingsheaders op de beheer-app, getest op alle schermen zonder één overtreding. Zod draait in de browser eval-vrij. |
| **S3 Formulierdata** | Klaar | Extra velden begrensd (20 sleutels, 2 KB). |
| **S4 Formulier-hardening** | Klaar | Limiet per bezoeker (gehasht IP, nooit het adres opgeslagen), toegestane websites per zaak met een instelling in de app. |
| **S7 Fotoformaten** | Klaar | Alleen JPG, PNG, WebP, AVIF en GIF; SVG wordt geweigerd. |
| **S8 Schorsen/verwijderen** | Klaar | Schorsen blokkeert eigenaar en team (superadmin kan er nog in), site en formulier staan uit. Verwijderen wist alles incl. foto's en losse gebruikers, met typbevestiging. |
| K3 UI-tests in de repo | Klaar | `apps/e2e`: 27 Playwright-tests (inloggen, kaart, tijden, vandaag, inbox, rollen incl. 403's, team/instellingen, zaakbeheer, axe-toegankelijkheidsscan) + CI-job `e2e`. Contrastfouten (`--mute`, `--warn`) zijn hierbij opgelost. |
| D3 Prullenbak | Open | |
| D4 Gelijktijdig bewerken | Open | |
| D5 Back-ups | Open | Vooral accountwerk: zie `docs/LAUNCH-CHECKLIST.md`. |
| S6 2FA voor superadmin | Klaar | TOTP (authenticator-app) voor iedereen, 8 herstelcodes, geheim versleuteld (AES-GCM), code werkt één keer, 5 pogingen per login. Verplicht voor de superadmin met `REQUIRE_2FA_SUPERADMIN=1`. 24 API-tests (RFC 6238-vectoren) + 3 e2e. Nog niet: kortere sessies voor de superadmin, passkeys. |
| K5 Monitoring | Open | Gratis foutmonitoring en uptime-controle. |

---

## 2. Wat er staat (feiten)

| Onderdeel | Stand |
|---|---|
| Code | ±10.600 regels TypeScript, monorepo (pnpm), 4 pakketten + 3 apps |
| Tests | 86 geautomatiseerd (volgens de testrunner): API 51, schemas 21, SDK 13, db 1, **beheer-app 0** |
| Live | Beheer-app + API op Vercel (Hobby), Neon Postgres (Free), Vercel Blob; demo-site op eigen project |
| Getest op live | Alle schermen, rollen (keuken), foto-upload, publieke API, formulier, export, Google Rich Results (2 items geldig), PageSpeed (Perf 70 / A11y 97 / BP 100 / SEO 100 voor de demo-site) |
| Gratis gebruik | Neon: 0,15 CU-uur, 33 MB; Vercel Free; ruim onder alle limieten |

Wat het goed doet (niet weggooien): isolatietest met route-bewaker, spamlimieten in de database (werkt serverless),
`no-store` op alle beheerdata (ook onder `/api`), data-export per zaak, magic-link zonder wachtwoorden, minimale
afhankelijkheden, gedeelde Zod-schema's, nette Nederlandse foutmeldingen, overal een bevestiging bij verwijderen.

---

## 3. Bevindingen

### 3.1 Veiligheid en privacy

| # | Ernst | Bevinding | Bewijs | Oplossing |
|---|---|---|---|---|
| S1 | **P0** | **Functies draaien in de VS.** Voor een Nederlands horecabedrijf met gastgegevens (naam, e-mail, bericht) is dat een AVG-punt, en het plan zegt "data binnen de EU". | `x-vercel-id: iad1::…` op `/` en `/api/health`; geen `regions` in `.vc-config.json`. De regio van de Neon-database is niet door mij gecontroleerd. | `"regions": ["fra1"]` in `scripts/build-vercel.mjs`; Neon-project in `eu-central-1` (controleer in de Neon-console; verplaatsen = nieuw project + migreren). |
| S2 | **P0** | **Juridisch ontbreekt.** Geen verwerkersovereenkomst, geen privacyverklaring, geen algemene voorwaarden. Dit is geen code. | Niet aanwezig in repo of site. | Laten opstellen of een sjabloon gebruiken voordat een klant live gaat. |
| S3 | **P1** | **Formulier `data` is onbegrensd in aantal sleutels.** Een aanvaller kan per verzoek tot de body-limiet van Vercel (4,5 MB) aan JSON opslaan, 60 keer per uur per zaak. Dat vult de gratis database (0,5 GB) snel. | `publicSubmissionSchema.data = z.record(...)` zonder `max`; zie `packages/schemas/src/menu.ts`. | Maximaal 20 sleutels en 2 KB totaal; bericht blijft 3000 tekens. |
| S4 | **P1** | **De publieke formulierroute accepteert elk domein en kan een zaak "leegtrekken".** CORS is `*`, en de limiet van 60 per uur per zaak betekent dat één spammer alle echte berichten kan blokkeren. De kolom `tenants.domains` bestaat maar wordt nergens gebruikt. | `app.use("/public/*", cors({ origin: "*" }))`; `grep domains apps/api/src` geeft niets. | Per zaak toegestane domeinen controleren (Origin) en de limiet per IP-hash naast de globale; een verborgen tijdcontrole of Turnstile voor de formulieren. |
| S5 | **P1** | **De statische beheer-app heeft geen beveiligingsheaders** (alleen HSTS). Geen `X-Frame-Options`/CSP, dus clickjacking van de beheer-app is mogelijk, en geen `nosniff`. De API heeft ze wel. | `curl -I https://mep-sage.vercel.app/` toont alleen `strict-transport-security`. | `headers` in de Build Output `config.json`: `X-Frame-Options: DENY`, `Content-Security-Policy` (default-src 'self', Google Fonts toestaan), `Referrer-Policy`, `X-Content-Type-Options`, `X-Robots-Tag: noindex`. |
| S6 | **P1** | **Eén account heeft toegang tot alle klanten (superadmin) en er is geen 2FA.** Wie het e-mailaccount van de superadmin overneemt, neemt alles over. Het plan beloofde 2FA. | `grep totp/2fa` geeft niets. | Zorg minimaal dat het e-mailaccount van de superadmin 2FA heeft; bouw later e-mail-2FA of passkeys voor superadmin/eigenaars; kortere sessies (nu 30 dagen) voor superadmin. |
| S7 | **P1** | **Foto-upload accepteert elk formaat dat `sharp` kent, ook SVG.** Een kwaadwillende eigenaar kan een speciaal SVG laten renderen op onze server. Praktisch laag risico (alleen ingelogd), maar goedkoop te sluiten. | `processImage` in `apps/api/src/images.ts` controleert geen `metadata().format`. | Alleen jpeg, png, webp, avif en gif toestaan op basis van `metadata`. |
| S8 | **P1** | **Een geschorste zaak kan nog inloggen en bewerken.** Alleen de publieke API controleert `status`. Er is ook geen scherm om een zaak te schorsen of te verwijderen. | `grep suspended apps/api/src` is leeg; de enum bestaat in `schema.ts`. | Controle in de `/t/:slug`-middleware (superadmin uitgezonderd) + knop "Schorsen" en "Verwijderen (na export)" in Alle zaken. Nodig voor wanbetalers en opzeggers. |
| S9 | P2 | **Inloglinks staan in de Vercel-logs** zolang er geen mailprovider is. Iedereen met toegang tot het Vercel-project kan inloggen als iedere gebruiker (15 minuten, eenmalig). | `consoleMailer` print de link. | Mailprovider instellen (zie O2); daarna `consoleMailer` in productie uitzetten. |
| S10 | P2 | **Magic-link-token staat in de URL** (browsergeschiedenis, Referer). Eenmalig en 15 minuten, dus laag. | `/login/verify?token=`. | Optioneel: token in de hash (`#token=`) zodat het niet naar de server of Referer gaat. |
| S11 | P2 | **Geen rate limit per IP op `/auth/request`.** Per adres maximaal 5 actieve tokens, maar iemand kan een bekend adres blijven mailen. | `MAX_ACTIVE_LOGIN_TOKENS` in `auth.ts`. | Beperk per IP-hash en per uur; pas nuttig zodra er echt gemaild wordt. |
| S12 | P2 | **Transitieve kwetsbaarheid** (`zod < 4.6.6`) via `@vercel/blob`. Niet bereikbaar met gebruikersinvoer. | `pnpm audit --prod`: 1 hoog, pad `@vercel/blob > @vercel/oidc > @vercel/cli-config > zod`. | `@vercel/blob` bijwerken, Renovate aanzetten. |

### 3.2 Betrouwbaarheid en data

| # | Ernst | Bevinding | Bewijs | Oplossing |
|---|---|---|---|---|
| D1 | **P0** | **Allergenen worden impliciet "gecontroleerd".** Bij elk opslaan van een gerecht wordt `allergensChecked = true`, ook als de ondernemer nooit een allergeen heeft bekeken. De site toont bij een lege lijst niets, en een gast leest "niets vermeld" als "veilig". Dit is een gezondheidsrisico. | `apps/api/src/routes/tenant.ts` regels ±452 en ±499: `allergensChecked: true` bij create én update; de SDK geeft `[]` als "gecontroleerd, geen". | Expliciete keuze in het formulier: **Nog niet gecontroleerd / Geen allergenen / lijst**; `allergensChecked` alleen na bevestiging. SDK en demo tonen altijd "Allergenen: vraag het de bediening" bij onbekend of leeg. |
| D2 | **P1** | **Openingstijden na middernacht kunnen niet worden ingevoerd.** Sluiten moet na openen liggen. Bars en cafés (kern van de doelgroep) sluiten vaak om 01:00 of 02:00. | `slotSchema`: `s.close > s.open`. | Toestaan dat `close <= open` "de volgende dag" betekent; `computeOpenStatus`, JSON-LD (`closes` blijft HH:MM) en de UI aanpassen. |
| D3 | **P1** | **Alles is direct live; er is geen concept, voorbeeld, inplannen of versiegeschiedenis** (het plan noemde dat "Should"). Een typfout in een prijs staat meteen online, verwijderen is onomkeerbaar (een hele kaart met 9 gerechten kan met één bevestiging weg). | Er is geen `status`/`version` op menu, pagina of evenement. | Prullenbak (30 dagen) voor kaarten, gerechten en pagina's; later inplannen per datum. Een kaart verwijderen kan al wel met een telling in de bevestiging. |
| D4 | P1 | **Gelijktijdig bewerken = laatste wint.** Het weekschema wordt als geheel overschreven. Twee mensen die tegelijk de tijden aanpassen overschrijven elkaar zonder melding. | `PUT /hours/:kind` vervangt `schedule`. | `updatedAt`-controle (409 bij verouderde versie) op tijden en pagina's. |
| D5 | P1 | **Back-ups en herstel zijn niet in eigen hand.** Alleen de ingebouwde Neon-bescherming (op het gratis plan een kort herstelvenster; controleer de actuele duur). Er is een export per zaak, maar die is handmatig. | Geen back-upscript in de repo. | Wekelijkse `pg_dump` naar een tweede locatie (GitHub Action of Vercel Cron) en minstens één keer een herstel oefenen. |
| D6 | P2 | **Wees-bestanden zijn mogelijk** als een databaseschrijf mislukt na een geslaagde upload (of omgekeerd bij verwijderen). | Upload: eerst `storage.put`, dan `insert`. | Periodiek opruimen op `storagePrefix`; laag risico. |
| D7 | P2 | **De activiteit bewaart geen namen** (alleen "een gerecht verwijderd"). Terugzoeken van een foutje kan niet. | `auditLog` heeft `entityId` maar geen titel. | Korte titel meeschrijven (bijv. gerechtnaam). |

### 3.3 Foolproof voor de ondernemer

| # | Ernst | Bevinding | Oplossing |
|---|---|---|---|
| F1 | **P0** | **Nieuwe berichten bereiken de ondernemer alleen als hij de app opent.** De enige e-mail die MEP verstuurt is een inloglink (`grep mailer.send` geeft één plek). Een groepsaanvraag voor zaterdag kan dagen blijven liggen. | Mail bij elk nieuw bericht aan de eigenaar (en de rol "medewerker"), plus een dagelijkse samenvatting. Vraagt een mailprovider en eigen domein. Later push via de PWA. |
| F2 | P1 | **Inloggen hangt aan één mailadres.** Verandert dat adres of is de mail kwijt, dan kan alleen jij helpen. | Procedure + de nieuwe "Inloglink"-knop voor de superadmin; later een tweede herstelmanier. |
| F3 | P1 | **Foutmeldingen staan bij de knoppen en niet bij het veld.** De melding scrolt wel in beeld, maar je moet zelf zoeken welk veld fout is. | `issues[].path` is al beschikbaar; markeer het veld en koppel `aria-describedby`. |
| F4 | P2 | **Geen offline-ondersteuning.** De app is installeerbaar (manifest) maar heeft geen service worker. Valt de wifi in de keuken weg, dan toont elke actie een fout, zonder wachtrij. | Eenvoudige retry-melding nu; later een service worker voor lezen. |
| F5 | P2 | **Weinig sturing bij de eerste keer.** Een nieuwe zaak start leeg: de checklist op Vandaag helpt, maar er is geen begeleide onboarding. | Stappenlijstje "Tijden → Kaart → Contact → Foto → Site" met voortgang. |
| F6 | P2 | **Gerechten verplaatsen** kan alleen via het bewerkscherm, kaarten niet slepen (pijltjes). Voor grote kaarten is dat traag. | Slepen of "verplaats naar…". |
| F7 | P2 | **Menu laadt alles in één verzoek.** Prima voor ±300 gerechten, trager daarboven. | Pas nodig bij grote kaarten (wijnkaarten). |

### 3.4 Toegankelijkheid (geautomatiseerde scan, 14 schermen, axe-core)

Geen blokkerende fouten, wel echte punten:

- **Kleurcontrast** (ernstig) op 8 schermen: grijze hulpteksten (`--mute`) halen 4,5:1 niet op de grijze achtergrond (bv. "Vandaag geen openingstijden", 17 plekken op Vertalingen).
- **ARIA verkeerd gebruikt** (kritiek volgens axe): `role="tab"` met `aria-pressed` op de kaartchips en inbox-filters; een `tablist` zonder echte tabpanelen. Oplossing: gewone knoppen met `aria-pressed` (geen `role="tab"`), of echte tabs met `aria-selected` en panelen.
- **Voortgangsbalk zonder naam** op Vertalingen (`aria-progressbar-name`).
- Zwevende "+"-knop buiten een landmark op Evenementen (laag).
- Niet gecontroleerd: schermlezers, toetsenbord-volgorde in de sheets, zoomen tot 200%.

### 3.5 Kwaliteit en onderhoud

| # | Ernst | Bevinding | Bewijs | Oplossing |
|---|---|---|---|---|
| K1 | **P1** | **De linter staat feitelijk uit.** `biome migrate` heeft de regels op `"preset": "none"` gezet. Een bestand met `any`, een ongebruikte variabele, `==` en `eval` komt zonder melding door. De regel "lint is groen" in CI betekent dus niets. | `biome.json` (`"rules": { "preset": "none" }`); proef met slechte code gaf "No fixes applied". | `"preset": "recommended"` terugzetten en de meldingen oplossen. |
| K2 | **P1** | **CI heeft op deze branch nooit gedraaid.** De workflow draait alleen op pushes naar `main` en op pull requests; er is nooit een PR geweest. | `.github/workflows/ci.yml`: `push.branches: [main]`, `pull_request`. | Ook `push` op alle branches, of een PR openen. |
| K3 | **P1** | **De beheer-app heeft geen enkele geautomatiseerde test.** Alle UI-controles die ik deed (±25 scripts) staan buiten de repo. Een UI-regressie merk je pas live. | `apps/admin`: 0 tests, `--passWithNoTests`. | De belangrijkste flows als Playwright-tests in de repo (login, gerecht, tijden, inbox, rol keuken) en in CI. |
| K4 | P2 | **Grote bestanden.** `apps/api/src/routes/tenant.ts` is 1208 regels, `Today.tsx` 700, `Menu.tsx` 650. Moeilijker te reviewen en te testen. | `wc -l`. | Splitsen per module (menu, uren, pagina's, team). |
| K5 | P2 | **Geen foutmonitoring of uptime-controle.** De Vercel-logs op Hobby gaan ongeveer een uur terug. | Waargenomen in de testrondes. | Sentry (gratis plan) en een gratis uptime-monitor op `/api/health`. |
| K6 | P2 | **De Vercel-cron wordt als "legacy" aangemerkt.** | Melding in het dashboard. | Migreren naar het nieuwe schema wanneer duidelijk is wat Vercel vraagt. |
| K7 | P2 | **Database-tests draaien op PGlite, productie op Neon.** Verschillen in gedrag (rollen, RLS, pooling) worden niet gevangen. | `createTestDb()`. | Eén CI-job tegen een echte Postgres-container. |
| K8 | P2 | **Row Level Security ontbreekt.** Scheiding zit alleen in de API-laag (goed getest, maar één vergeten `tenantId` in een nieuwe query is voldoende voor een lek). | Bewust uitgesteld, zie README. | Doe dit op het echte platform, met de isolatietest als vangnet. |

### 3.6 Hosting, kosten en juridisch

| # | Ernst | Bevinding | Aanbeveling |
|---|---|---|---|
| H1 | **P0** | **Vercel Hobby is, voor zover ik weet, bedoeld voor persoonlijk, niet-commercieel gebruik.** Zodra je klanten laat betalen voor een dienst die erop draait, past dat niet binnen de voorwaarden. **Controleer de actuele voorwaarden zelf.** | Neem het betaalde plan van Vercel vóór de eerste betalende klant, of kies een host zonder die beperking. |
| H2 | P1 | **Eén bouwer, één leverancierstack.** Valt Vercel of Neon uit, dan ligt alles stil, en jij bent de enige die kan ingrijpen. | Schrijf een korte storingsprocedure (statuspagina's, wie belt je, wat zeg je) en spreek verwachtingen af (geen 24/7). |
| H3 | P1 | **Kosten wijzigen zodra je groeit.** Het gratis niveau is voor testen. Reken met vaste kosten voor Vercel (betaald plan), Neon (betaald zodra je de gratis limieten raakt), een domein en een mailprovider. | Neem de actuele prijzen over uit de dashboards. Indicatief: ruwweg € 50–70 per maand vast, dus ongeveer 2 tot 3 betalende klanten om break-even te zijn bij € 29–49 per klant. **Controleer de actuele prijzen; dit is een schatting.** |
| H4 | P2 | **Eén domein voor beheer en API.** Een eigen domein (`beheer.jouwnaam.nl`) maakt de dienst herkenbaar en laat inloglinks er betrouwbaar uitzien. | Domein kopen, aan het project koppelen, `ADMIN_URL` aanpassen. |

---

## 4. Hoe gaan we dit gebruiken

**Rollen.** Jij bent superadmin. De ondernemer is eigenaar van zijn zaak en nodigt zelf manager, keuken en medewerkers uit.
De keuken ziet alleen kaart, specials en foto's; medewerkers inbox, evenementen en pagina's; de manager alles behalve het team.

**Werkwijze per klant (richtlijn)**
1. Kennismaking en keuze: thema (kopie van `apps/site-demo`) of maatwerk.
2. Zaak aanmaken in Alle zaken; de inloglink van de eigenaar kopieer je en stuur je (WhatsApp of mail).
3. Inrichten, het liefst samen op de telefoon van de ondernemer: tijden, kaart met allergenen, contactgegevens, foto's.
4. Klantsite bouwen of aanpassen en koppelen met `@mep/sdk` (`VITE_MEP_API`, `VITE_MEP_TENANT`).
5. Controle voor livegang: Google Rich Results Test, PageSpeed, de testtaken uit de wireframes.
6. Domein koppelen en livegang; training van 30 tot 45 minuten.
7. Na twee weken een controle; daarna een maandelijkse korte check of de gegevens nog kloppen (verouderde kaart, verlopen evenementen).

**Aanbevolen start: een pilot.** Eén zaak, vier weken, vooraf vastgelegde criteria: de ondernemer wijzigt zelf minstens één keer een prijs,
een uitverkocht gerecht en de tijden; geen gemiste berichten; geen vragen over "waar vind ik …". Wat hij mist, bepaalt de volgende bouwronde.

**Voorwaarden om een betalende klant te nemen:** de vijf P0-punten hieronder zijn opgelost, een mailprovider staat, en er is een
verwerkersovereenkomst en privacyverklaring.

---

## 5. Plan versus gebouwd

| Gebouwd | Niet gebouwd (uit `docs/PLAN.md`) |
|---|---|
| Dashboard "Vandaag", kaarten met allergenen en "op = op", dagspecials, openingstijden + uitzonderingen, media, vaste en eigen pagina's, evenementen (eenmalig/wekelijks), meldingen, inbox, team en rollen, meertaligheid, SEO-data, export, activiteit, instellingen | Concept/inplannen/versies, QR-menu en PDF-kaart, statistieken, groepsaanvragen als eigen proces, vacatures, Google-reviews, nieuwsbrief, Google Business-sync, cadeaubonnen, eigen reserveringssysteem, online bestellen, meerdere vestigingen, 2FA, e-mailnotificaties |

De reserveringskoppeling (Formitable, Zenchef, enz.) staat in het plan als Must maar is niet gebouwd: een klant verwijst nu zelf naar zijn systeem op de site.

---

## 6. Voorgestelde volgorde

**Sprint 1, vóór een betalende klant (P0)**
1. D1: expliciete allergenen-bevestiging (+ SDK/demo tonen "vraag de bediening" bij onbekend).
2. F1 + S9: mailprovider en domein; notificatiemail bij nieuw bericht.
3. D2: openingstijden na middernacht.
4. S1: functie-regio `fra1` en Neon in EU; S2 juridisch (verwerkersovereenkomst, privacy).
5. H1: Vercel-plan en voorwaarden controleren.

**Sprint 2, eerste maand (P1)**
S3, S4, S5, S7, S8 (hardening + schorsen/verwijderen), K1, K2, K3 (linter, CI, UI-tests), D3 (prullenbak), D4, D5 (back-up), S6 (2FA voor superadmin), K5 (monitoring).

**Daarna (P2)**
Toegankelijkheid (contrast, ARIA), veldfouten, bestanden splitsen, RLS, onboarding, offline, QR/PDF-kaart, statistieken.

---

## 7. Wat ik niet kon beoordelen

- De werkelijke regio en het herstelvenster van de Neon-database (controleer in de Neon-console).
- De actuele voorwaarden en prijzen van Vercel, Neon en Resend (staan in hun dashboards en websites).
- De echte bestandskiezer en camera op een telefoon, een echt smal venster en schermlezers.
- Belasting en prestaties onder meer dan een handvol gelijktijdige gebruikers.
- Juridische geschiktheid (AVG, consumentenregels): dat moet een jurist beoordelen.
