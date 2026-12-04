import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { useToast } from "../components/ui";
import { useTenant } from "./TenantShell";

const ROLE_NL = {
  owner: "Eigenaar",
  manager: "Manager",
  kitchen: "Keuken",
  staff: "Medewerker",
} as const;
const SOON = ["Nieuws en acties"];

export function More() {
  const { slug, name, role, me, can } = useTenant();
  const navigate = useNavigate();
  const toast = useToast();
  return (
    <>
      <header className="topbar">
        <h1>Meer</h1>
      </header>
      <main className="content">
        <section className="card">
          <div className="label">Ingelogd als</div>
          <div className="t">{me.user.name ?? me.user.email}</div>
          <div className="s">
            {me.user.email} · {ROLE_NL[role]} bij {name}
          </div>
        </section>
        {can("media") && (
          <Link
            to={`/t/${slug}/fotos`}
            className="card"
            style={{ textDecoration: "none", color: "inherit" }}
          >
            <div className="row">
              <div className="grow">
                <div className="t">Foto's</div>
                <div className="s">Je fotobibliotheek, beschrijvingen en uitsnede</div>
              </div>
              <span aria-hidden>›</span>
            </div>
          </Link>
        )}
        {can("settings") && (
          <>
            <Link
              to={`/t/${slug}/instellingen`}
              className="card"
              style={{ textDecoration: "none", color: "inherit" }}
            >
              <div className="row">
                <div className="grow">
                  <div className="t">Instellingen</div>
                  <div className="s">Naam van je zaak en wie wat heeft gewijzigd</div>
                </div>
                <span aria-hidden>›</span>
              </div>
            </Link>
            <Link
              to={`/t/${slug}/team`}
              className="card"
              style={{ textDecoration: "none", color: "inherit" }}
            >
              <div className="row">
                <div className="grow">
                  <div className="t">Team en rollen</div>
                  <div className="s">Nodig collega's uit en bepaal wat ze mogen</div>
                </div>
                <span aria-hidden>›</span>
              </div>
            </Link>
            <a
              href={`/api/t/${slug}/export`}
              className="card"
              style={{ textDecoration: "none", color: "inherit" }}
              download
              onClick={() => toast("Download gestart")}
            >
              <div className="row">
                <div className="grow">
                  <div className="t">Alle gegevens downloaden</div>
                  <div className="s">Een bestand met alles wat je in MEP hebt staan</div>
                </div>
                <span aria-hidden>↓</span>
              </div>
            </a>
          </>
        )}
        {can("pages") && (
          <Link
            to={`/t/${slug}/vertalingen`}
            className="card"
            style={{ textDecoration: "none", color: "inherit" }}
          >
            <div className="row">
              <div className="grow">
                <div className="t">Vertalingen</div>
                <div className="s">Je site in het Engels, Duits of Frans</div>
              </div>
              <span aria-hidden>›</span>
            </div>
          </Link>
        )}
        {can("events") && (
          <Link
            to={`/t/${slug}/evenementen`}
            className="card"
            style={{ textDecoration: "none", color: "inherit" }}
          >
            <div className="row">
              <div className="grow">
                <div className="t">Evenementen</div>
                <div className="s">Pubquiz, live muziek en andere avonden</div>
              </div>
              <span aria-hidden>›</span>
            </div>
          </Link>
        )}
        {can("pages") && (
          <Link
            to={`/t/${slug}/paginas`}
            className="card"
            style={{ textDecoration: "none", color: "inherit" }}
          >
            <div className="row">
              <div className="grow">
                <div className="t">Pagina's en teksten</div>
                <div className="s">Home, over ons, contact en eigen pagina's</div>
              </div>
              <span aria-hidden>›</span>
            </div>
          </Link>
        )}
        <Link
          to="/beveiliging"
          className="card"
          style={{ textDecoration: "none", color: "inherit" }}
        >
          <div className="row">
            <div className="grow">
              <div className="t">Beveiliging</div>
              <div className="s">Tweestapsverificatie: {me.user.mfaEnabled ? "aan" : "uit"}</div>
            </div>
            <span aria-hidden>›</span>
          </div>
        </Link>
        <section className="card" aria-label="Binnenkort">
          <div className="label">Binnenkort beschikbaar</div>
          {SOON.map((s) => (
            <div key={s} className="item">
              <span className="grow">{s}</span>
              <span className="pill">Binnenkort</span>
            </div>
          ))}
        </section>
        {(me.user.isSuperadmin || me.tenants.length > 1) && (
          <Link className="btn" to="/zaken">
            Naar andere zaak
          </Link>
        )}
        <button
          type="button"
          className="btn"
          onClick={async () => {
            await api("/auth/logout", { method: "POST", body: {} });
            navigate("/login");
          }}
        >
          Uitloggen
        </button>
      </main>
    </>
  );
}
