# Lanceerchecklist: voor je eerste betalende klant

Dit zijn de stappen die code niet voor je kan doen: accounts, geld, regio's en juridische keuzes. Vink af in volgorde.

## A. Regio en hosting (AVG en prestaties)

1. **Controleer waar het nu draait.** Open `https://mep-sage.vercel.app/api/health`. Het antwoord bevat
   `regions: { function, database, eu }`.
   - `eu: true`: functie én database staan in de EU. Klaar.
   - `eu: false`: minstens één van de twee staat buiten de EU.
   - `eu: null`: onbekend (bijvoorbeeld de database-host is niet herkend). Controleer het in de dashboards.
2. **Database naar de EU (als hij in de VS staat).** Een Neon-database kan niet van regio wisselen.
   1. Maak in Neon een nieuw project in Frankfurt (`aws-eu-central-1`), op het gewenste plan.
   2. Zet in Vercel (Production) de nieuwe `DATABASE_URL` (de gepoolde URL, met `-pooler` in de host).
   3. Deploy. In een productiebouw draaien de migraties automatisch.
   4. Maak jezelf opnieuw superadmin (Neon SQL-editor):
      `INSERT INTO users (email, is_superadmin) VALUES ('jouw@mail.nl', true) ON CONFLICT (email) DO UPDATE SET is_superadmin = true;`
   5. Maak de zaken opnieuw aan. Een importfunctie bestaat nog niet; zolang je alleen testgegevens hebt, is opnieuw beginnen het simpelst.
3. **Functies in dezelfde regio.** Zet in Vercel (Production) `MEP_FUNCTION_REGION=fra1` en deploy opnieuw. Zet dit **pas** nadat de
   database ook in Frankfurt staat, anders wordt elke aanvraag trager. Controleer daarna `/api/health` (`function: "fra1"`, `eu: true`).
4. **Vercel-plan.** Zoals ik het ken is het gratis Hobby-plan bedoeld voor persoonlijk, niet-commercieel gebruik. Zodra klanten
   betalen voor een dienst die erop draait, past dat niet. **Lees de actuele voorwaarden zelf** (vercel.com/legal) en neem het
   betaalde plan (of een andere host) vóór de eerste betalende klant.
5. **Neon-plan en back-ups.** Controleer in de Neon-console het plan, de limieten en hoe ver je terug kunt herstellen. Het gratis plan
   heeft een kort herstelvenster. Besluit wanneer je naar betaald gaat en plan een eigen back-up (zie `docs/AUDIT.md` D5).

## B. E-mail (nodig voor meldingen en uitnodigingen)

1. Koop een domein (bijvoorbeeld `jouwnaam.nl`).
2. Maak een Resend-account, voeg het domein toe en zet de DNS-records (SPF en DKIM) bij je domeinregistrar. Wacht tot Resend "verified" toont.
3. Zet in Vercel (Production): `RESEND_API_KEY` en `MAIL_FROM` (bijv. `Mis en place <no-reply@jouwnaam.nl>`).
4. Deploy. De waarschuwing "geen RESEND_API_KEY" in de logs verdwijnt.
5. Test: nodig jezelf uit als teamlid, en stuur een bericht via het formulier van de demo-site. Je moet een melding krijgen waarop je
   kunt antwoorden (het antwoord gaat naar de gast).
6. Aanbevolen: een DMARC-record, zodat je mail niet in de spam belandt.

Zonder eigen domein kan Resend alleen vanaf `onboarding@resend.dev` naar het adres van je eigen Resend-account mailen: genoeg om te testen, niet voor klanten.

## C. Juridisch

1. Laat `docs/legal/verwerkersovereenkomst.md`, `privacyverklaring-sjabloon.md` en `algemene-voorwaarden-checklist.md` door een jurist toetsen en invullen.
2. Vul in de verwerkersovereenkomst de regio's en subverwerkers in met wat de dashboards laten zien.
3. Zet per klant de privacyverklaring op zijn website (en controleer of zijn site geen cookies of derden toevoegt).
4. Overweeg een beroeps- en cyberverzekering en controleer je KvK-inschrijving en btw-situatie.

## D. Eenmalig na deze update

- **De allergenen-migratie draait bij de eerstvolgende productiedeploy.** Alle gerechten zonder allergenen komen op "Allergenen
  controleren": de ondernemer moet ze opnieuw bevestigen (Vandaag toont hoeveel). Zeg dat vooraf tegen een bestaande klant.
- Zet de Read-only-schakelaar in de Neon-SQL-editor weer aan.

## E. Per nieuwe klant

1. Zaak aanmaken in Alle zaken, met het e-mailadres van de eigenaar.
2. Inloglink doorsturen (of per mail, als B klaar is).
3. Samen invullen op de telefoon van de ondernemer: tijden (ook na middernacht), kaart **met expliciet bevestigde allergenen**,
   contactgegevens, foto's.
4. Verwerkersovereenkomst tekenen en privacyverklaring op zijn site.
5. Klantsite koppelen (`VITE_MEP_API`, `VITE_MEP_TENANT`), Google Rich Results Test, PageSpeed.
6. Training van 30 tot 45 minuten; na twee weken een controle.

## 2FA voor het beheeraccount

1. Zet in Vercel (Production) `REQUIRE_2FA_SUPERADMIN=1` en `MFA_ENCRYPTION_KEY` (een lange willekeurige tekst; bewaar hem in je wachtwoordmanager).
   Zonder `MFA_ENCRYPTION_KEY` wordt `CRON_SECRET` gebruikt. Wijzig de sleutel later niet: dan zijn alle gekoppelde apps onbruikbaar.
2. Log in als superadmin. Je wordt naar **Beveiliging** gestuurd: koppel je authenticator-app en bewaar de herstelcodes buiten je telefoon.
3. **Kwijt je telefoon én je herstelcodes?** Zet 2FA uit via de Neon SQL-editor (zet de editor daarvoor tijdelijk op schrijven):
   `UPDATE users SET totp_secret = NULL, totp_enabled_at = NULL, totp_last_step = NULL, recovery_codes = NULL WHERE email = 'jouw@mail.nl';`
   Log daarna in met een inloglink en stel 2FA opnieuw in. Hetzelfde geldt voor een eigenaar die zijn telefoon kwijt is: dat kan alleen jij als beheerder.
