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

  if (me.loading || (me.data?.user.isSuperadmin && all.loading)) return <Spinner />;
  if (me.error?.status === 401) return <Navigate to="/login" replace />;
  if (me.error || !me.data)
    return <ErrorBox message={me.error?.message ?? "Onbekende fout"} onRetry={me.reload} />;

  const isSuper = me.data.user.isSuperadmin;
  const rows: { slug: string; name: string; sub: string }[] = isSuper
    ? (all.data ?? []).map((t) => ({
        slug: t.slug,
        name: t.name,
        sub: TYPE_LABELS[t.type] ?? t.type,
      }))
    : me.data.tenants.map((t) => ({ slug: t.slug, name: t.name, sub: "Jouw zaak" }));

  async function logout() {
    await api("/auth/logout", { method: "POST", body: {} });
    navigate("/login");
  }

  return (
    <div className="app">
      <header className="topbar">
        <h1>{isSuper ? "Alle zaken" : "Kies een zaak"}</h1>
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
                <div className="t">{t.name}</div>
                <div className="s">
                  {t.sub} · {t.slug}
                </div>
              </Link>
              {isSuper && (
                <button
                  type="button"
                  className="btn sm"
                  aria-label={`Inloglink voor de eigenaar van ${t.name}`}
                  onClick={() => setLinkFor({ slug: t.slug, name: t.name })}
                >
                  Inloglink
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
