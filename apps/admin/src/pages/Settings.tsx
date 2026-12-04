import { TENANT_TYPES } from "@mep/schemas";
import { type FormEvent, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, useLoad } from "../api";
import { ErrorBox, FormError, Spinner, timeAgo, useToast } from "../components/ui";
import { useTenant } from "./TenantShell";
import { TYPE_LABELS } from "./Tenants";

interface Entry {
  id: string;
  action: string;
  createdAt: string;
  email: string | null;
  name: string | null;
}

/** Leesbare omschrijving van een gelogde actie (onbekende acties tonen we zoals ze zijn). */
const ACTIONS: Record<string, string> = {
  "tenant.create": "heeft de zaak aangemaakt",
  "settings.update": "heeft de gegevens van de zaak gewijzigd",
  "hours.update.venue": "heeft de openingstijden gewijzigd",
  "hours.update.kitchen": "heeft de keukentijden gewijzigd",
  "hours.exception.set": "heeft een uitzondering op de openingstijden gezet",
  "hours.override.closed": "heeft vandaag op gesloten gezet",
  "hours.override.hours": "heeft vandaag andere tijden gegeven",
  "hours.override.reset": "heeft vandaag teruggezet naar het weekschema",
  "menu.delete": "heeft een kaart verwijderd",
  "menu.section.delete": "heeft een categorie verwijderd",
  "menu.item.create": "heeft een gerecht toegevoegd",
  "menu.item.update": "heeft een gerecht gewijzigd",
  "menu.item.delete": "heeft een gerecht verwijderd",
  "menu.item.soldout": "heeft een gerecht op uitverkocht gezet",
  "menu.item.available": "heeft een gerecht weer beschikbaar gemaakt",
  "page.create": "heeft een pagina aangemaakt",
  "page.update": "heeft een pagina gewijzigd",
  "page.delete": "heeft een pagina verwijderd",
  "event.create": "heeft een evenement toegevoegd",
  "event.update": "heeft een evenement gewijzigd",
  "event.delete": "heeft een evenement verwijderd",
  "announcement.create": "heeft een melding geplaatst",
  "special.create": "heeft een dagspecial geplaatst",
  "media.upload": "heeft een foto toegevoegd",
  "media.delete": "heeft een foto verwijderd",
  "team.add": "heeft iemand aan het team toegevoegd",
  "team.role": "heeft de rol van een teamlid gewijzigd",
  "team.remove": "heeft iemand uit het team gehaald",
  "owner-link.create": "heeft een inloglink voor de eigenaar gemaakt",
};

export function Settings() {
  const { slug, refreshMe } = useTenant();
  const toast = useToast();
  const settings = useLoad(
    () =>
      api<{ name: string; type: string; slug: string; domains: string[] }>(`/t/${slug}/settings`),
    [slug],
  );
  const activity = useLoad(
    () => api<{ activity: Entry[] }>(`/t/${slug}/activity?limit=50`),
    [slug],
  );
  const [name, setName] = useState("");
  const [type, setType] = useState("restaurant");
  const [domainsText, setDomainsText] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    if (!settings.data) return;
    setName(settings.data.name);
    setType(settings.data.type);
    setDomainsText(settings.data.domains.join("\n"));
  }, [settings.data]);

  if (settings.loading) return <Spinner />;
  if (settings.error || !settings.data)
    return (
      <ErrorBox message={settings.error?.message ?? "Onbekende fout"} onRetry={settings.reload} />
    );

  const domains = domainsText
    .split(/[\n,]/)
    .map((d) => d.trim())
    .filter(Boolean);
  const dirty =
    name.trim() !== settings.data.name ||
    type !== settings.data.type ||
    JSON.stringify(domains) !== JSON.stringify(settings.data.domains);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setProblem("");
    try {
      await api(`/t/${slug}/settings`, { method: "PATCH", body: { name, type, domains } });
      toast("Opgeslagen");
      refreshMe();
      await Promise.all([settings.reload(), activity.reload()]);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "Opslaan mislukt");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <header className="topbar">
        <Link to={`/t/${slug}/meer`} className="iconbtn" aria-label="Terug">
          ‹
        </Link>
        <h1>Instellingen</h1>
      </header>
      <main className="content">
        <form className="card" onSubmit={save} noValidate>
          <h2 className="t">Je zaak</h2>
          <div className="field">
            <label className="label" htmlFor="sn">
              Naam
            </label>
            <input
              id="sn"
              className="input"
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="st">
              Soort zaak
            </label>
            <select
              id="st"
              className="input"
              value={type}
              onChange={(e) => setType(e.target.value)}
            >
              {TENANT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABELS[t]}
                </option>
              ))}
            </select>
            <span className="hint">Helpt Google je zaak te begrijpen.</span>
          </div>
          <div className="field">
            <label className="label" htmlFor="sd">
              Toegestane websites voor het formulier
            </label>
            <textarea
              id="sd"
              className="input"
              style={{ minHeight: 80 }}
              value={domainsText}
              onChange={(e) => setDomainsText(e.target.value)}
              placeholder={"bistrodehaven.nl\nwww.bistrodehaven.nl"}
            />
            <span className="hint">
              Eén per regel. Alleen deze websites (en hun subdomeinen) kunnen berichten naar je
              inbox sturen. Laat leeg om elke website toe te staan. Vul dit in zodra je site live
              is: dat houdt spam van andere sites tegen.
            </span>
          </div>
          <div className="s">
            Korte naam in de URL: {settings.data.slug} (kan niet gewijzigd worden)
          </div>
          {problem && <FormError message={problem} />}
          <button type="submit" className="btn primary" disabled={busy || !dirty}>
            {busy ? "Opslaan…" : "Opslaan"}
          </button>
        </form>

        <section className="card" aria-label="Activiteit">
          <h2 className="t">Recente activiteit</h2>
          {activity.loading && <Spinner />}
          {activity.error && (
            <ErrorBox message={activity.error.message} onRetry={activity.reload} />
          )}
          {activity.data?.activity.length === 0 && <p className="s">Nog niets gewijzigd.</p>}
          {activity.data?.activity.map((a) => (
            <div className="item" key={a.id}>
              <div className="grow">
                <div>
                  <b>{a.name ?? a.email ?? "Onbekend"}</b> {ACTIONS[a.action] ?? a.action}
                </div>
              </div>
              <span className="s" style={{ whiteSpace: "nowrap" }}>
                {timeAgo(a.createdAt)}
              </span>
            </div>
          ))}
        </section>
      </main>
    </>
  );
}
