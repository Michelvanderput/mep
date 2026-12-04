# Verwerkersovereenkomst (concept)

> **CONCEPT, geen juridisch advies.** Dit is een uitgangspunt dat is afgestemd op wat MEP technisch doet. Laat het door een
> jurist toetsen voordat je het gebruikt. Alles tussen `[haken]` moet je invullen of controleren.

**Partijen**

- **Verwerkingsverantwoordelijke ("Klant")**: `[naam horecazaak, KvK-nummer, adres]`
- **Verwerker ("Verwerker")**: `[jouw bedrijfsnaam, KvK-nummer, adres, contact]`

Deze overeenkomst hoort bij de overeenkomst voor het gebruik van Mis en place (MEP), `[naam/datum hoofdovereenkomst]`
("Hoofdovereenkomst"). Bij strijd gaat deze overeenkomst voor wat betreft persoonsgegevens.

## 1. Onderwerp en duur

1.1 Verwerker verwerkt persoonsgegevens namens Klant voor het beheren en tonen van de website en het ontvangen van berichten
via het websiteformulier, zoals beschreven in Bijlage 1.
1.2 De overeenkomst duurt zolang de Hoofdovereenkomst duurt en eindigt daarmee.

## 2. Instructies

2.1 Verwerker verwerkt persoonsgegevens alleen op schriftelijke instructie van Klant, tenzij een wettelijke verplichting anders eist.
De Hoofdovereenkomst en het gebruik van MEP door Klant gelden als instructie.
2.2 Verwerker meldt Klant als een instructie volgens hem in strijd is met de AVG.
2.3 Verwerker gebruikt de gegevens niet voor eigen doeleinden.

## 3. Geheimhouding

Verwerker zorgt dat personen die toegang hebben tot de gegevens aan geheimhouding gebonden zijn.

## 4. Beveiliging (artikel 32 AVG)

Verwerker neemt passende technische en organisatorische maatregelen. De maatregelen staan in Bijlage 3. Verwerker evalueert ze
`[jaarlijks]` en past ze aan bij nieuwe risico's.

## 5. Subverwerkers

5.1 Klant geeft algemene toestemming voor de subverwerkers in Bijlage 2.
5.2 Verwerker meldt Klant een voorgenomen wijziging minstens `[14]` dagen vooraf. Klant kan binnen die termijn gemotiveerd bezwaar maken.
5.3 Verwerker legt subverwerkers dezelfde verplichtingen op en blijft verantwoordelijk voor hun naleving.

## 6. Doorgifte buiten de EER

Verwerker geeft persoonsgegevens alleen door buiten de EER met een passende waarborg (bijvoorbeeld standaardcontractbepalingen of een
adequaatheidsbesluit). `[Beschrijf hier welke subverwerkers gegevens buiten de EER verwerken en op welke grondslag. Controleer de
actuele status van het EU-VS-kader per leverancier. Doel: functies en database in de EU, zie de regio-controle in /api/health.]`

## 7. Rechten van betrokkenen

Verwerker helpt Klant, voor zover redelijk, bij verzoeken van betrokkenen (inzage, correctie, verwijdering, overdracht). Klant kan
al zijn gegevens als bestand downloaden (Meer, "Alle gegevens downloaden") en berichten zelf verwijderen. Verzoeken die rechtstreeks
bij Verwerker binnenkomen, stuurt Verwerker zonder onredelijke vertraging door naar Klant.

## 8. Datalekken

Verwerker meldt een inbreuk op persoonsgegevens zonder onredelijke vertraging aan Klant, uiterlijk binnen `[48]` uur nadat Verwerker
ervan weet, met de informatie die Klant nodig heeft voor een melding aan de Autoriteit Persoonsgegevens.

## 9. Audit

Verwerker geeft Klant op verzoek de informatie die nodig is om naleving aan te tonen en werkt mee aan redelijke audits, met
`[30]` dagen aankondiging en op kosten van Klant, tenzij een audit een tekortkoming aantoont.

## 10. Einde en verwijdering

10.1 Bij het einde van de Hoofdovereenkomst geeft Verwerker Klant op verzoek een export van alle gegevens (JSON).
10.2 Daarna verwijdert Verwerker de gegevens binnen `[30]` dagen, inclusief foto's. Gegevens in back-ups verdwijnen daar volgens de
bewaartermijn van die back-ups `[beschrijf, bv. binnen 30 dagen]`.

## 11. Aansprakelijkheid en recht

Aansprakelijkheid is geregeld in de Hoofdovereenkomst. Op deze overeenkomst is Nederlands recht van toepassing. `[Bevoegde rechter.]`

Plaats, datum en handtekeningen: `[Klant]` / `[Verwerker]`

---

## Bijlage 1: beschrijving van de verwerking

| | |
|---|---|
| **Doel** | Website en beheeromgeving van Klant exploiteren; berichten van bezoekers ontvangen en doorgeven aan Klant |
| **Betrokkenen** | Bezoekers die het formulier gebruiken; personeel van Klant dat MEP gebruikt |
| **Persoonsgegevens bezoekers** | Naam, e-mailadres, telefoonnummer (optioneel), bericht, en per formuliertype optionele velden (bijv. datum, aantal personen, gelegenheid, budget bij een groepsaanvraag) |
| **Technische gegevens** | Een gehasht (niet terug te rekenen) IP-adres bij elk bericht, uitsluitend om misbruik van het formulier te beperken; wordt met het bericht verwijderd |
| **Persoonsgegevens personeel** | Naam (optioneel), e-mailadres, rol, tijdstip van inloggen, overzicht van wijzigingen (wie, wat, wanneer) |
| **Bijzondere persoonsgegevens** | Niet bedoeld. Klant vraagt bezoekers er niet om. Een bericht kan toevallig dieetwensen bevatten; Klant gaat daar zorgvuldig mee om. |
| **Bewaartermijn** | Afgehandelde berichten: 12 maanden na afhandeling; afgehandelde sollicitaties: 28 dagen. Inlogtokens en sessies verlopen automatisch. Wijzigingsoverzicht: `[bepaal, nu onbeperkt]` |
| **Cookies en tracking** | De website zet standaard geen cookies en gebruikt geen trackers. De beheeromgeving gebruikt één functionele sessiecookie. Lettertypen worden vanaf de eigen server geladen, niet van derden. |

## Bijlage 2: subverwerkers

| Subverwerker | Doel | Locatie | Opmerking |
|---|---|---|---|
| Vercel Inc. | Hosting, functies, opslag van foto's (Blob) | `[regio functies en Blob invullen]` | `[Controleer actuele voorwaarden, regio en waarborg]` |
| Neon, Inc. | Database | `[regio invullen, bv. eu-central-1]` | `[Controleer regio in de Neon-console]` |
| `[Resend, Inc.]` | Versturen van e-mail (inloglinks, meldingen) | `[invullen]` | Alleen als je e-mail via Resend verstuurt |

## Bijlage 3: beveiligingsmaatregelen

Aanwezig in MEP (zie ook de audit in `docs/AUDIT.md`):

- Versleutelde verbindingen (HTTPS, HSTS); beveiligingsheaders; gegevens van het beheer worden niet gecachet.
- Inloggen met een eenmalige link per e-mail (geen wachtwoorden); sessies in de database; uitloggen wist de sessie.
- Toegang per rol (eigenaar, manager, keuken, medewerker); een medewerker ziet alleen wat bij zijn rol hoort.
- Strikte scheiding tussen klanten: elke zaak ziet alleen eigen gegevens; dit wordt automatisch getest op elk endpoint.
- Beperking van misbruik: limieten op berichten per afzender en per zaak; spamcontrole.
- Overzicht van wijzigingen (wie wat wanneer) per zaak.
- Automatische opruiming van verlopen tokens, sessies en afgehandelde berichten.
- Minimale gegevens; geen trackers; lettertypen zelf gehost.
- Export van alle gegevens per zaak.

Nog te regelen voordat je dit ondertekent: `[2FA voor het beheeraccount van Verwerker; herstelbare back-ups met bewezen herstel; monitoring en
alarmering; regio's volledig in de EU bevestigd]`.
