import { DIETS, formatPrice } from "@mep/schemas";
import { type FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, useLoad } from "../api";
import { dateShort, ErrorBox, Sheet, Spinner, Switch, useToast } from "../components/ui";
import { photoUrl } from "../photos";
import { useTenant } from "./TenantShell";

export interface MenuItemRow {
  mediaId: string | null;
  id: string;
  name: string;
  description: string;
  priceCents: number;
  allergens: string[];
  allergensChecked: boolean;
  diets: string[];
  unavailable: boolean;
  soldOut: boolean;
  soldOutUntil: string | null;
}
interface Section {
  id: string;
  name: string;
  items: MenuItemRow[];
}
interface MenuData {
  menus: { id: string; name: string; sections: Section[] }[];
}

const dietLabel = (id: string) => DIETS.find((d) => d.id === id)?.label ?? id;
const tomorrow = () =>
  new Date(Date.now() + 86_400_000).toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" });

export function Menu() {
  const { slug } = useTenant();
  const toast = useToast();
  const navigate = useNavigate();
  const { data, error, loading, reload } = useLoad(() => api<MenuData>(`/t/${slug}/menus`), [slug]);
  // Onthoud de gekozen kaart, ook na naar een gerecht gaan en terugkomen.
  const storeKey = `mep-active-menu-${slug}`;
  const [activeId, setActiveIdState] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem(storeKey);
    } catch {
      return null;
    }
  });
  const setActiveId = (id: string) => {
    setActiveIdState(id);
    try {
      sessionStorage.setItem(storeKey, id);
    } catch {
      // opslag niet beschikbaar: dan onthoudt hij het niet
    }
  };
  const [q, setQ] = useState("");
  const [sorting, setSorting] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [sheet, setSheet] = useState<
    | null
    | { kind: "menu" }
    | { kind: "section" }
    | { kind: "soldout"; item: MenuItemRow }
    | { kind: "rename"; section: Section }
    | { kind: "manage" }
  >(null);

  if (loading)
    return (
      <>
        <header className="topbar">
          <h1>Kaart</h1>
        </header>
        <Spinner />
      </>
    );
  if (error || !data)
    return (
      <>
        <header className="topbar">
          <h1>Kaart</h1>
        </header>
        <ErrorBox message={error?.message ?? "Onbekende fout"} onRetry={reload} />
      </>
    );

  const menu = data.menus.find((m) => m.id === activeId) ?? data.menus[0];

  async function run(fn: () => Promise<unknown>, ok?: string) {
    try {
      await fn();
      if (ok) toast(ok);
      await reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Opslaan mislukt", true);
    }
  }

  const toggle = (item: MenuItemRow, available: boolean) =>
    available
      ? run(
          () =>
            api(`/t/${slug}/items/${item.id}/soldout`, {
              method: "POST",
              body: { soldOut: false },
            }),
          `${item.name} is weer beschikbaar`,
        )
      : setSheet({ kind: "soldout", item });

  const move = (section: Section, index: number, dir: -1 | 1) => {
    const ids = section.items.map((i) => i.id);
    const target = index + dir;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target] as string, ids[index] as string];
    run(() => api(`/t/${slug}/sections/${section.id}/order`, { method: "PUT", body: { ids } }));
  };

  const moveSection = (index: number, dir: -1 | 1) => {
    if (!menu) return;
    const ids = menu.sections.map((x) => x.id);
    const target = index + dir;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target] as string, ids[index] as string];
    run(() => api(`/t/${slug}/menus/${menu.id}/order`, { method: "PUT", body: { ids } }));
  };

  async function newItem() {
    const section = menu?.sections[0];
    if (!section) return setSheet({ kind: "section" });
    navigate(`/t/${slug}/kaart/gerecht/nieuw?sectie=${section.id}`);
  }

  const needle = q.trim().toLowerCase();

  return (
    <>
      <header className="topbar">
        <h1>Kaart</h1>
        {menu && menu.sections.length > 0 && (
          <button
            type="button"
            className="btn sm"
            aria-pressed={sorting}
            onClick={() => setSorting(!sorting)}
          >
            {sorting ? "Klaar" : "Sorteren"}
          </button>
        )}
      </header>
      <main className="content">
        {data.menus.length === 0 ? (
          <div className="empty">
            <h2>Nog geen kaart</h2>
            <p>Begin met een kaart, bijvoorbeeld Diner of Lunch.</p>
            <button
              type="button"
              className="btn primary"
              onClick={() => setSheet({ kind: "menu" })}
            >
              Eerste kaart maken
            </button>
          </div>
        ) : (
          <>
            <div className="chips scroll" role="tablist" aria-label="Kaarten">
              {data.menus.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="tab"
                  className="chip"
                  aria-pressed={m.id === menu?.id}
                  onClick={() => setActiveId(m.id)}
                >
                  {m.name}
                </button>
              ))}
              <button type="button" className="chip" onClick={() => setSheet({ kind: "menu" })}>
                + Kaart
              </button>
              <button type="button" className="chip" onClick={() => setSheet({ kind: "manage" })}>
                Kaart beheren
              </button>
            </div>
            <input
              className="input"
              type="search"
              placeholder="Zoek een gerecht…"
              aria-label="Zoek een gerecht"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            {menu && menu.sections.length === 0 && (
              <div className="empty">
                <h2>Nog geen categorieën</h2>
                <p>Deel {menu.name} in, bijvoorbeeld Voorgerechten en Hoofdgerechten.</p>
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => setSheet({ kind: "section" })}
                >
                  Categorie toevoegen
                </button>
              </div>
            )}
            {menu?.sections.map((section, sIdx) => {
              const items = needle
                ? section.items.filter((i) => i.name.toLowerCase().includes(needle))
                : section.items;
              if (needle && items.length === 0) return null;
              const open = needle ? true : !collapsed[section.id];
              return (
                <section key={section.id} className="card" aria-label={section.name}>
                  <div className="row">
                    <button
                      type="button"
                      className="row grow"
                      style={{
                        background: "none",
                        border: 0,
                        padding: 0,
                        cursor: "pointer",
                        textAlign: "left",
                      }}
                      aria-expanded={open}
                      onClick={() => setCollapsed({ ...collapsed, [section.id]: open })}
                    >
                      <h2 className="t grow" style={{ fontSize: "1rem" }}>
                        {section.name} <span className="s">· {section.items.length}</span>
                      </h2>
                      <span aria-hidden>{open ? "⌃" : "⌄"}</span>
                    </button>
                    {sorting && (
                      <>
                        <button
                          type="button"
                          className="iconbtn"
                          aria-label={`Categorie ${section.name} omhoog`}
                          disabled={sIdx === 0}
                          onClick={() => moveSection(sIdx, -1)}
                        >
                          ▲
                        </button>
                        <button
                          type="button"
                          className="iconbtn"
                          aria-label={`Categorie ${section.name} omlaag`}
                          disabled={sIdx === (menu?.sections.length ?? 0) - 1}
                          onClick={() => moveSection(sIdx, 1)}
                        >
                          ▼
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="iconbtn"
                      aria-label={`${section.name} hernoemen`}
                      onClick={() => setSheet({ kind: "rename", section })}
                    >
                      ✎
                    </button>
                  </div>
                  {open && (
                    <div>
                      {items.length === 0 && (
                        <p className="s">Nog geen gerechten in deze categorie.</p>
                      )}
                      {items.map((item, idx) => (
                        <div key={item.id} className={`item${item.unavailable ? " off" : ""}`}>
                          {sorting && (
                            <div className="stack" style={{ gap: 2 }}>
                              <button
                                type="button"
                                className="iconbtn"
                                style={{ minHeight: 30 }}
                                aria-label={`${item.name} omhoog`}
                                disabled={idx === 0}
                                onClick={() => move(section, idx, -1)}
                              >
                                ▲
                              </button>
                              <button
                                type="button"
                                className="iconbtn"
                                style={{ minHeight: 30 }}
                                aria-label={`${item.name} omlaag`}
                                disabled={idx === items.length - 1}
                                onClick={() => move(section, idx, 1)}
                              >
                                ▼
                              </button>
                            </div>
                          )}
                          {item.mediaId ? (
                            <img
                              className="thumb"
                              src={photoUrl(item.mediaId)}
                              alt=""
                              loading="lazy"
                            />
                          ) : (
                            <span className="thumb empty" aria-hidden>
                              foto
                            </span>
                          )}
                          <Link className="main" to={`/t/${slug}/kaart/gerecht/${item.id}`}>
                            <div className="t">{item.name}</div>
                            <div className="s">
                              {formatPrice(item.priceCents)}
                              {item.diets.map((d) => (
                                <span key={d} className="pill" style={{ marginLeft: 6 }}>
                                  {dietLabel(d)}
                                </span>
                              ))}
                              {!item.allergensChecked && (
                                <span className="pill warn" style={{ marginLeft: 6 }}>
                                  Allergenen controleren
                                </span>
                              )}
                              {item.unavailable && (
                                <span className="pill warn" style={{ marginLeft: 6 }}>
                                  {item.soldOutUntil
                                    ? `Weer beschikbaar ${dateShort(item.soldOutUntil)}`
                                    : "Op"}
                                </span>
                              )}
                            </div>
                          </Link>
                          {!sorting && (
                            <Switch
                              checked={!item.unavailable}
                              onChange={(v) => toggle(item, v)}
                              label={`${item.name} beschikbaar`}
                            />
                          )}
                        </div>
                      ))}
                      {!sorting && (
                        <Link
                          className="btn sm ghost"
                          to={`/t/${slug}/kaart/gerecht/nieuw?sectie=${section.id}`}
                        >
                          + Gerecht in {section.name}
                        </Link>
                      )}
                    </div>
                  )}
                </section>
              );
            })}
            {menu && menu.sections.length > 0 && (
              <button type="button" className="btn" onClick={() => setSheet({ kind: "section" })}>
                + Categorie
              </button>
            )}
          </>
        )}
      </main>
      {menu && menu.sections.length > 0 && (
        <button type="button" className="fab" aria-label="Gerecht toevoegen" onClick={newItem}>
          +
        </button>
      )}

      {sheet?.kind === "menu" && (
        <NameSheet
          title="Nieuwe kaart"
          label="Naam van de kaart"
          placeholder="Bijvoorbeeld Lunch"
          onClose={() => setSheet(null)}
          onSave={(name) =>
            run(async () => {
              const r = await api<{ menu: { id: string } }>(`/t/${slug}/menus`, {
                method: "POST",
                body: { name },
              });
              setActiveId(r.menu.id);
              setSheet(null);
            })
          }
        />
      )}
      {sheet?.kind === "section" && menu && (
        <NameSheet
          title="Nieuwe categorie"
          label="Naam van de categorie"
          placeholder="Bijvoorbeeld Voorgerechten"
          onClose={() => setSheet(null)}
          onSave={(name) =>
            run(async () => {
              await api(`/t/${slug}/menus/${menu.id}/sections`, { method: "POST", body: { name } });
              setSheet(null);
            })
          }
        />
      )}
      {sheet?.kind === "rename" && (
        <NameSheet
          title="Categorie hernoemen"
          label="Naam"
          initial={sheet.section.name}
          onClose={() => setSheet(null)}
          onSave={(name) =>
            run(async () => {
              await api(`/t/${slug}/sections/${(sheet as { section: Section }).section.id}`, {
                method: "PATCH",
                body: { name },
              });
              setSheet(null);
            })
          }
        />
      )}
      {sheet?.kind === "manage" && menu && (
        <ManageMenuSheet
          menu={menu}
          index={data.menus.findIndex((m) => m.id === menu.id)}
          total={data.menus.length}
          onClose={() => setSheet(null)}
          onRename={(name) =>
            run(async () => {
              await api(`/t/${slug}/menus/${menu.id}`, { method: "PATCH", body: { name } });
              setSheet(null);
            }, "Kaart hernoemd")
          }
          onMove={(dir) => {
            const ids = data.menus.map((m) => m.id);
            const i = ids.indexOf(menu.id);
            const t = i + dir;
            if (t < 0 || t >= ids.length) return;
            [ids[i], ids[t]] = [ids[t] as string, ids[i] as string];
            run(() => api(`/t/${slug}/menus/order`, { method: "PUT", body: { ids } }));
          }}
          onDelete={() =>
            run(async () => {
              await api(`/t/${slug}/menus/${menu.id}`, { method: "DELETE" });
              try {
                sessionStorage.removeItem(storeKey);
              } catch {
                // niet belangrijk
              }
              setActiveIdState(null);
              setSheet(null);
            }, `Kaart ${menu.name} is verwijderd`)
          }
        />
      )}
      {sheet?.kind === "soldout" && (
        <SoldOutSheet
          item={sheet.item}
          onClose={() => setSheet(null)}
          onSave={(until) =>
            run(async () => {
              await api(`/t/${slug}/items/${(sheet as { item: MenuItemRow }).item.id}/soldout`, {
                method: "POST",
                body: { soldOut: true, until },
              });
              setSheet(null);
            }, `${sheet.item.name} staat op uitverkocht`)
          }
        />
      )}
    </>
  );
}

function NameSheet({
  title,
  label,
  placeholder,
  initial = "",
  onSave,
  onClose,
}: {
  title: string;
  label: string;
  placeholder?: string;
  initial?: string;
  onSave: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(initial);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim()) onSave(name.trim());
  };
  return (
    <Sheet title={title} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <div className="field">
          <label className="label" htmlFor="nm">
            {label}
          </label>
          <input
            id="nm"
            className="input"
            autoFocus
            value={name}
            maxLength={80}
            placeholder={placeholder}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <button type="submit" className="btn primary block" disabled={!name.trim()}>
          Opslaan
        </button>
      </form>
    </Sheet>
  );
}

function SoldOutSheet({
  item,
  onSave,
  onClose,
}: {
  item: MenuItemRow;
  onSave: (until: string | null) => void;
  onClose: () => void;
}) {
  const [custom, setCustom] = useState(tomorrow());
  const [pick, setPick] = useState(false);
  return (
    <Sheet title={`${item.name} is op`} onClose={onClose}>
      <p className="s">Tot wanneer is het gerecht niet beschikbaar?</p>
      <button type="button" className="btn primary block" onClick={() => onSave(tomorrow())}>
        Alleen vandaag, morgen weer
      </button>
      <button type="button" className="btn block" onClick={() => onSave(null)}>
        Tot ik hem zelf terugzet
      </button>
      {pick ? (
        <div className="row">
          <input
            className="input"
            type="date"
            aria-label="Weer beschikbaar vanaf"
            min={tomorrow()}
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
          />
          <button type="button" className="btn" onClick={() => onSave(custom)}>
            Kies
          </button>
        </div>
      ) : (
        <button type="button" className="btn ghost block" onClick={() => setPick(true)}>
          Kies een datum
        </button>
      )}
    </Sheet>
  );
}

function ManageMenuSheet({
  menu,
  index,
  total,
  onClose,
  onRename,
  onMove,
  onDelete,
}: {
  menu: { id: string; name: string; sections: { items: unknown[] }[] };
  index: number;
  total: number;
  onClose: () => void;
  onRename: (name: string) => void;
  onMove: (dir: -1 | 1) => void;
  onDelete: () => void;
}) {
  const [name, setName] = useState(menu.name);
  const [confirm, setConfirm] = useState(false);
  const items = menu.sections.reduce((n, sec) => n + sec.items.length, 0);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim() && name.trim() !== menu.name) onRename(name.trim());
  };
  return (
    <Sheet title={`Kaart ${menu.name}`} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <div className="field">
          <label className="label" htmlFor="mn">
            Naam van de kaart
          </label>
          <input
            id="mn"
            className="input"
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <button
          type="submit"
          className="btn primary block"
          disabled={!name.trim() || name.trim() === menu.name}
        >
          Naam opslaan
        </button>
      </form>
      <div className="stack">
        <span className="label">Volgorde van de tabbladen</span>
        <div className="row">
          <button
            type="button"
            className="btn grow"
            disabled={index <= 0}
            onClick={() => onMove(-1)}
          >
            ← Eerder
          </button>
          <button
            type="button"
            className="btn grow"
            disabled={index >= total - 1}
            onClick={() => onMove(1)}
          >
            Later →
          </button>
        </div>
      </div>
      {confirm ? (
        <div className="card">
          <p className="t">
            Kaart {menu.name} verwijderen? {menu.sections.length}{" "}
            {menu.sections.length === 1 ? "categorie" : "categorieën"} en {items}{" "}
            {items === 1 ? "gerecht" : "gerechten"} gaan ook weg. Dit kan niet ongedaan worden
            gemaakt.
          </p>
          <div className="row">
            <button type="button" className="btn danger grow" onClick={onDelete}>
              Ja, verwijderen
            </button>
            <button type="button" className="btn grow" onClick={() => setConfirm(false)}>
              Annuleren
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn danger block" onClick={() => setConfirm(true)}>
          Kaart verwijderen
        </button>
      )}
    </Sheet>
  );
}
