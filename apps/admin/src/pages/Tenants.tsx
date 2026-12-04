import { slugify, TENANT_TYPES } from "@mep/schemas";
import { type FormEvent, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { api, type Me, useLoad } from "../api";
import { ErrorBox, Sheet, Spinner, useToast } from "../components/ui";

interface TenantRow {
  id: string;
  slug: string;
  name: string;
  type: string;
  status: string;
}

export const TYPE_LABELS: Record<string, string> = {
  restaurant: "Restaurant",
  cafe: "Café",
  lunchroom: "Lunchroom",
  bar: "Bar",
  beach_club: "Strandpaviljoen",
  hotel: "Hotel",
  other: "Anders",
};

export function Tenants() {
  const navigate = useNavigate();
  const me = useLoad(() => api<Me>("/me"), []);
  const all = useLoad(
    async () =>
      me.data?.user.isSuperadmin
        ? (await api<{ tenants: TenantRow[] }>("/admin/tenants")).tenants
        : [],
    [me.data?.user.isSuperadmin],
  );
  const [creating, setCreating] = useState(false);
  const [linkFor, setLinkFor] = useState<{ slug: string; name: string } | null>(null);
  const [manage, setManage] = useState<{ slug: string; name: string; suspended: boolean } | null>(
    null,
  );

  if (me.loading || (me.data?.user.isSuperadmin && all.loading)) return <Spinner />;
  if (me.error?.status === 401) return <Navigate to="/login" replace />;
  if (me.error || !me.data)
    return <ErrorBox message={me.error?.message ?? "Onbekende fout"} onRetry={me.reload} />;

  const isSuper = me.data.user.isSuperadmin;
  const rows: { slug: string; name: string; sub: string; suspended: boolean }[] = isSuper
    ? (all.data ?? []).map((t) => ({
        slug: t.slug,
        name: t.name,
        sub: TYPE_LABELS[t.type] ?? t.type,
        suspended: t.status === "suspended",
      }))
    : me.data.tenants.map((t) => ({
        slug: t.slug,
        name: t.name,
        sub: "Jouw zaak",
        suspended: false,
      }));

  async function logout() {
    await api("/auth/logout", { method: "POST", body: {} });
    navigate("/login");
  }

  return (
    <div className="app">
      <header className="topbar">
        <h1>{isSuper ? "Alle zaken" : "Kies een zaak"}</h1>
        <Link to="/beveiliging" className="btn sm ghost">
          Beveiliging
        </Link>
        <button type="button" className="btn sm ghost" onClick={logout}>
          Uitloggen
        </button>
      </header>
      <main className="content">
        {rows.length === 0 && (
          <div className="empty">
            <h2>Nog geen zaken</h2>
            <p>
              {isSuper ? "Maak de eerste klant aan." : "Je bent nog niet aan een zaak gekoppeld."}
            </p>
          </div>
        )}
        {rows.map((t) => (
          <div key={t.slug} className="card">
            <div className="row">
              <Link
                to={`/t/${t.slug}`}
                className="grow"
                style={{ textDecoration: "none", color: "inherit" }}
              >
                <div className="t">
                  {t.name}
                  {t.suspended && (
                    <span className="pill warn" style={{ marginLeft: 8 }}>
                      Geschorst
                    </span>
                  )}
                </div>
                <div className="s">
                  {t.sub} · {t.slug}
                </div>
              </Link>
              {isSuper && (
                <button
                  type="button"
                  className="btn sm"
                  aria-label={`Beheer van ${t.name}`}
                  onClick={() => setManage({ slug: t.slug, name: t.name, suspended: t.suspended })}
                >
                  Beheer
                </button>
              )}
              <Link
                to={`/t/${t.slug}`}
                aria-label={`Open ${t.name}`}
                style={{ textDecoration: "none" }}
              >
                ›
              </Link>
            </div>
          </div>
        ))}
      </main>
      {isSuper && (
        <button
          type="button"
          className="fab"
          aria-label="Nieuwe zaak"
          onClick={() => setCreating(true)}
        >
          +
        </button>
      )}
      {creating && (
        <NewTenant
          onClose={() => setCreating(false)}
          onCreated={(created) => {
            setCreating(false);
            all.reload();
            // Er is nog geen mailprovider nodig: toon meteen de link om aan de eigenaar door te sturen.
            setLinkFor(created);
          }}
        />
      )}
      {linkFor && <OwnerLinkSheet tenant={linkFor} onClose={() => setLinkFor(null)} />}
      {manage && (
        <TenantAdminSheet
          tenant={manage}
          onClose={() => setManage(null)}
          onLink={() => {
            setLinkFor({ slug: manage.slug, name: manage.name });
            setManage(null);
          }}
          onChanged={() => {
            setManage(null);
            all.reload();
          }}
        />
      )}
    </div>
  );
}

function NewTenant({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (t: { slug: string; name: string }) => void;
}) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [type, setType] = useState("restaurant");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/admin/tenants", { method: "POST", body: { name, slug, type, ownerEmail } });
      toast(`${name} is aangemaakt, de eigenaar krijgt een mail`);
      onCreated({ slug, name });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Aanmaken mislukt");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title="Nieuwe zaak" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <div className="field">
          <label className="label" htmlFor="tn">
            Naam van de zaak
          </label>
          <input
            id="tn"
            className="input"
            required
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (!slugTouched) setSlug(slugify(e.target.value));
            }}
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="ts">
            Korte naam (voor de URL)
          </label>
          <input
            id="ts"
            className="input"
            required
            value={slug}
            onChange={(e) => {
              setSlug(e.target.value);
              setSlugTouched(true);
            }}
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="tt">
            Soort zaak
          </label>
          <select id="tt" className="input" value={type} onChange={(e) => setType(e.target.value)}>
            {TENANT_TYPES.map((t) => (
              <option key={t} value={t}>
                {TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="label" htmlFor="to">
            E-mail van de eigenaar
          </label>
          <input
            id="to"
            className="input"
            type="email"
            required
            value={ownerEmail}
            onChange={(e) => setOwnerEmail(e.target.value)}
          />
          <span className="hint">De eigenaar krijgt direct een inloglink.</span>
        </div>
        {error && (
          <div className="err" role="alert">
            {error}
          </div>
        )}
        <button type="submit" className="btn primary block" disabled={busy}>
          {busy ? "Aanmaken…" : "Zaak aanmaken"}
        </button>
      </form>
    </Sheet>
  );
}

/** Toont een inloglink voor de eigenaar (24 uur, eenmalig) die je zelf doorstuurt, bv. via WhatsApp of mail. */
function OwnerLinkSheet({
  tenant,
  onClose,
}: {
  tenant: { slug: string; name: string };
  onClose: () => void;
}) {
  const toast = useToast();
  const [email, setEmail] = useState<string | undefined>(undefined);
  const { data, error, loading } = useLoad(
    () =>
      api<{ url: string; email: string; owners: string[]; expiresAt: string }>(
        `/admin/tenants/${tenant.slug}/owner-link${email ? `?email=${encodeURIComponent(email)}` : ""}`,
        { method: "POST", body: {} },
      ),
    [tenant.slug, email],
  );

  const message = data
    ? `Welkom bij Mis en place! Log hier in voor ${tenant.name}: ${data.url} (de link is 24 uur geldig en werkt één keer)`
    : "";

  async function copy() {
    try {
      await navigator.clipboard.writeText(data?.url ?? "");
      toast("Link gekopieerd");
    } catch {
      document.getElementById("owner-link")?.focus();
      toast("Kopiëren lukte niet: selecteer de link en kopieer hem zelf", true);
    }
  }

  return (
    <Sheet title={`Inloglink voor ${tenant.name}`} onClose={onClose}>
      {loading && <Spinner />}
      {error && (
        <div className="err" role="alert">
          {error.message}
        </div>
      )}
      {data && (
        <div className="stack">
          <p className="s">
            Voor <b>{data.email}</b>. De link is 24 uur geldig en werkt één keer. Stuur hem alleen
            naar de eigenaar zelf: wie de link heeft, kan inloggen als die persoon.
          </p>
          {data.owners.length > 1 && (
            <div className="chips" role="group" aria-label="Eigenaar">
              {data.owners.map((o) => (
                <button
                  key={o}
                  type="button"
                  className="chip"
                  aria-pressed={o === data.email}
                  onClick={() => setEmail(o)}
                >
                  {o}
                </button>
              ))}
            </div>
          )}
          <input
            id="owner-link"
            className="input"
            readOnly
            value={data.url}
            aria-label="Inloglink"
            onFocus={(e) => e.currentTarget.select()}
          />
          <button type="button" className="btn primary block" onClick={copy}>
            Link kopiëren
          </button>
          <a
            className="btn block"
            href={`https://wa.me/?text=${encodeURIComponent(message)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Delen via WhatsApp
          </a>
          <span className="hint">
            Een nieuwe link maken maakt de vorige niet ongeldig; ze verlopen beide vanzelf.
          </span>
        </div>
      )}
    </Sheet>
  );
}

/** Beheer van één zaak door de superadmin: inloglink, export, schorsen en definitief verwijderen. */
function TenantAdminSheet({
  tenant,
  onClose,
  onLink,
  onChanged,
}: {
  tenant: { slug: string; name: string; suspended: boolean };
  onClose: () => void;
  onLink: () => void;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [confirm, setConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try {
      await fn();
      toast(ok);
      onChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Het is niet gelukt", true);
      setBusy(false);
    }
  }

  return (
    <Sheet title={tenant.name} onClose={onClose}>
      <div className="stack">
        <button type="button" className="btn block" onClick={onLink}>
          Inloglink voor de eigenaar
        </button>
        <a className="btn block" href={`/api/t/${tenant.slug}/export`} download>
          Gegevens downloaden (export)
        </a>
        <button
          type="button"
          className="btn block"
          disabled={busy}
          onClick={() =>
            run(
              () =>
                api(`/admin/tenants/${tenant.slug}/status`, {
                  method: "POST",
                  body: { status: tenant.suspended ? "active" : "suspended" },
                }),
              tenant.suspended ? "Zaak weer actief" : "Zaak geschorst",
            )
          }
        >
          {tenant.suspended ? "Weer activeren" : "Schorsen"}
        </button>
        <span className="hint">
          {tenant.suspended
            ? "Deze zaak is geschorst: de website en het formulier staan uit en de eigenaar kan niet inloggen."
            : "Schorsen zet de website en het formulier uit en blokkeert de eigenaar, zonder iets te verwijderen."}
        </span>
        {deleting ? (
          <div className="card">
            <p className="t">
              {tenant.name} definitief verwijderen? Alle gegevens, berichten, foto's en gebruikers
              die nergens anders in zitten verdwijnen. Dit kan niet ongedaan worden gemaakt.
              Download eerst de export.
            </p>
            <div className="field">
              <label className="label" htmlFor="del-confirm">
                Typ <b>{tenant.slug}</b> om te bevestigen
              </label>
              <input
                id="del-confirm"
                className="input"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoCapitalize="off"
                autoCorrect="off"
              />
            </div>
            <div className="row">
              <button
                type="button"
                className="btn danger grow"
                disabled={busy || confirm !== tenant.slug}
                onClick={() =>
                  run(
                    () =>
                      api(`/admin/tenants/${tenant.slug}?confirm=${encodeURIComponent(confirm)}`, {
                        method: "DELETE",
                      }),
                    `${tenant.name} is verwijderd`,
                  )
                }
              >
                Definitief verwijderen
              </button>
              <button type="button" className="btn grow" onClick={() => setDeleting(false)}>
                Annuleren
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className="btn danger block" onClick={() => setDeleting(true)}>
            Zaak verwijderen…
          </button>
        )}
      </div>
    </Sheet>
  );
}
