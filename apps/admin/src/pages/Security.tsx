import { type FormEvent, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { api, useLoad } from "../api";
import { ErrorBox, Spinner, useToast } from "../components/ui";

interface Status {
  enabled: boolean;
  required: boolean;
  recoveryCodesLeft: number;
}

/** Tweede stap bij het inloggen: 6-cijferige code uit de app, of een herstelcode. */
export function Challenge() {
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [locked, setLocked] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/auth/2fa/challenge", { method: "POST", body: { code } });
      navigate("/", { replace: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Controleren mislukt";
      if (
        (err as { status?: number }).status === 429 ||
        (err as { status?: number }).status === 401
      )
        setLocked(true);
      setError(msg);
      setCode("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="center">
      <div className="brand">Mis en place</div>
      {locked ? (
        <div className="stack" role="alert">
          <h1 className="big">Opnieuw inloggen</h1>
          <p className="muted">{error}</p>
          <button type="button" className="btn primary" onClick={() => navigate("/login")}>
            Nieuwe inloglink aanvragen
          </button>
        </div>
      ) : (
        <form className="stack" onSubmit={submit}>
          <h1 className="big">Tweede stap</h1>
          <p className="muted">
            {recovery
              ? "Vul een van je herstelcodes in. Elke code werkt één keer."
              : "Open je authenticator-app en vul de code van 6 cijfers in."}
          </p>
          <div className="field">
            <label className="label" htmlFor="code">
              {recovery ? "Herstelcode" : "Code"}
            </label>
            <input
              id="code"
              className="input"
              inputMode={recovery ? "text" : "numeric"}
              autoComplete="one-time-code"
              autoFocus
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder={recovery ? "abcd-efgh" : "123456"}
            />
          </div>
          {error && (
            <div className="err" role="alert">
              {error}
            </div>
          )}
          <button type="submit" className="btn primary block" disabled={busy}>
            {busy ? "Controleren…" : "Doorgaan"}
          </button>
          <button
            type="button"
            className="btn ghost block"
            onClick={() => {
              setRecovery(!recovery);
              setCode("");
              setError("");
            }}
          >
            {recovery ? "Toch de app-code gebruiken" : "Ik heb mijn telefoon niet bij me"}
          </button>
        </form>
      )}
    </main>
  );
}

const group = (secret: string) => secret.replace(/(.{4})/g, "$1 ").trim();

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const toast = useToast();
  return (
    <section className="card stack" aria-label="Herstelcodes">
      <h2 className="t">Bewaar je herstelcodes</h2>
      <p className="muted">
        Raak je je telefoon kwijt? Met een van deze codes kom je weer binnen. Elke code werkt één
        keer. Je ziet ze hierna niet meer: bewaar ze in een wachtwoordmanager of print ze uit.
      </p>
      <ul className="stack" aria-label="Codes" style={{ fontFamily: "monospace", fontSize: 18 }}>
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <button
        type="button"
        className="btn"
        onClick={() => {
          navigator.clipboard
            ?.writeText(codes.join("\n"))
            .then(() => toast("Codes gekopieerd"))
            .catch(() => toast("Kopiëren lukt niet, schrijf ze over"));
        }}
      >
        Kopieer codes
      </button>
      <button type="button" className="btn primary" onClick={onDone}>
        Ik heb ze bewaard
      </button>
    </section>
  );
}

function CodeForm({
  label,
  action,
  danger,
  onSubmit,
}: {
  label: string;
  action: string;
  danger?: boolean;
  onSubmit: (code: string) => Promise<void>;
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onSubmit(code);
      setCode("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Mislukt");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="stack" onSubmit={submit}>
      <div className="field">
        <label className="label" htmlFor={`c-${action}`}>
          {label}
        </label>
        <input
          id={`c-${action}`}
          className="input"
          inputMode="text"
          autoComplete="one-time-code"
          required
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
      </div>
      {error && (
        <div className="err" role="alert">
          {error}
        </div>
      )}
      <button type="submit" className={`btn ${danger ? "danger" : "primary"}`} disabled={busy}>
        {action}
      </button>
    </form>
  );
}

export function Security() {
  const toast = useToast();
  const { data, error, loading, reload } = useLoad(() => api<Status>("/auth/2fa"), []);
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);

  if (loading) return <Spinner />;
  if (error?.status === 401) return <Navigate to="/login" replace />;
  if (error || !data)
    return <ErrorBox message={error?.message ?? "Onbekende fout"} onRetry={reload} />;

  async function start() {
    setBusy(true);
    try {
      setSetup(await api("/auth/2fa/setup", { method: "POST", body: {} }));
    } catch (e) {
      toast(e instanceof Error ? e.message : "Mislukt");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <header className="topbar">
        <Link to="/" className="back" aria-label="Terug">
          ‹
        </Link>
        <h1>Beveiliging</h1>
      </header>
      <main className="content">
        {data.required && !data.enabled && (
          <div className="err" role="alert">
            Voor jouw account is tweestapsverificatie verplicht. Stel het eerst in om verder te
            gaan.
          </div>
        )}
        {codes ? (
          <RecoveryCodes
            codes={codes}
            onDone={() => {
              setCodes(null);
              reload();
            }}
          />
        ) : data.enabled ? (
          <>
            <section className="card">
              <div className="label">Tweestapsverificatie</div>
              <div className="t">Aan</div>
              <div className="s">
                Bij het inloggen vragen we naast de link ook een code uit je app. Nog{" "}
                {data.recoveryCodesLeft} herstelcodes over.
              </div>
            </section>
            <section className="card stack">
              <h2 className="t">Nieuwe herstelcodes</h2>
              <p className="s">De oude codes werken daarna niet meer.</p>
              <CodeForm
                label="Code uit je app"
                action="Nieuwe codes maken"
                onSubmit={async (code) => {
                  const r = await api<{ recoveryCodes: string[] }>("/auth/2fa/recovery", {
                    method: "POST",
                    body: { code },
                  });
                  setCodes(r.recoveryCodes);
                }}
              />
            </section>
            {!data.required && (
              <section className="card stack">
                <h2 className="t">Uitzetten</h2>
                <CodeForm
                  label="Code uit je app of herstelcode"
                  action="Tweestapsverificatie uitzetten"
                  danger
                  onSubmit={async (code) => {
                    await api("/auth/2fa/disable", { method: "POST", body: { code } });
                    toast("Tweestapsverificatie staat uit");
                    reload();
                  }}
                />
              </section>
            )}
          </>
        ) : setup ? (
          <section className="card stack" aria-label="Koppelen">
            <h2 className="t">Koppel je authenticator-app</h2>
            <ol className="stack">
              <li>
                Open een app zoals Google Authenticator, Microsoft Authenticator of 1Password.
              </li>
              <li>
                Op je telefoon: <a href={setup.uri}>open deze link</a>. Op een computer: kies
                "handmatig invoeren" en vul de sleutel hieronder in.
              </li>
            </ol>
            <div>
              <div className="label">Sleutel</div>
              <code style={{ fontSize: 18, wordBreak: "break-all" }}>{group(setup.secret)}</code>
            </div>
            <CodeForm
              label="Vul de code van 6 cijfers uit de app in"
              action="Aanzetten"
              onSubmit={async (code) => {
                const r = await api<{ recoveryCodes: string[] }>("/auth/2fa/enable", {
                  method: "POST",
                  body: { code },
                });
                setSetup(null);
                setCodes(r.recoveryCodes);
              }}
            />
          </section>
        ) : (
          <section className="card stack">
            <div className="label">Tweestapsverificatie</div>
            <div className="t">Uit</div>
            <p className="s">
              Extra slot op je account: naast de inloglink uit je mail heb je dan ook een code uit
              je telefoon nodig.
            </p>
            <button type="button" className="btn primary" onClick={start} disabled={busy}>
              Instellen
            </button>
          </section>
        )}
      </main>
    </>
  );
}
