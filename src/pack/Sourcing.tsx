// Sourcing in the factory pack, from the live web (Tavily, via POST /api/research): real fabric suppliers with the
// € per metre their page states, and real garment factories in the factory's country. Nothing is filled in on its
// own: the user picks a find, its price goes into the cost, and the pack prints where it came from (link and date).
// Only an addition: without a Tavily key (and outside demo mode) the buttons are not shown, a failed search leaves a
// quiet note, and an error boundary keeps any fault here from touching the rest of the pack. The typed forms work
// exactly as before either way.
import { Component, useEffect, useState, type ReactNode } from "react";
import { valueOf } from "./production";
import type { Production } from "./ProductionPages";
import type { PackInput } from "./snapshot";
import { postJson } from "./tasks";

interface Find { title: string; url: string; site: string; snippet: string; price?: number | null }
interface Answer { kind: "fabric" | "factory"; query: string; answer: string | null; results: Find[] }
interface Picked { title: string; url: string; site: string; price?: number; at: string }
type Chosen = Partial<Record<"fabric" | "factory", Picked>>;

const KEY = "f13shion.sourcing";
const isPicked = (v: unknown): v is Picked => {
  const p = v as Picked;
  return Boolean(p) && typeof p.title === "string" && typeof p.url === "string" && /^https?:\/\//.test(p.url) &&
    typeof p.site === "string" && typeof p.at === "string" && (p.price === undefined || Number.isFinite(p.price));
};
const load = (): Chosen => {
  try {
    const j = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, unknown>;
    const out: Chosen = {};
    if (isPicked(j.fabric)) out.fabric = j.fabric;
    if (isPicked(j.factory)) out.factory = j.factory;
    return out;
  } catch { return {}; }
};
const save = (c: Chosen) => { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* kept for this page */ } };

function useChosen() {
  const [chosen, setChosen] = useState(load);
  const pick = (kind: keyof Chosen, p: Picked | undefined) => setChosen((old) => {
    const next = { ...old, [kind]: p };
    if (!p) delete next[kind];
    save(next);
    return next;
  });
  return [chosen, pick] as const;
}

function useSearch() {
  const [state, setState] = useState<{ busy: boolean; data?: Answer; error?: string; cached?: boolean; ms?: number }>({ busy: false });
  const run = (body: Record<string, string>) => {
    setState({ busy: true });
    postJson<Answer>("/api/research", body).then(
      (data) => setState({ busy: false, data: { ...data, results: Array.isArray(data.results) ? data.results : [] }, cached: data.cached, ms: data.ms }),
      (e: Error) => setState({ busy: false, error: e.message }),
    );
  };
  return [state, run] as const;
}

const today = () => new Date().toISOString().slice(0, 10);

/** Is web search on? A Tavily key on the server, or demo mode (saved answers). Asked once per page. */
let availability: Promise<boolean> | null = null;
function useAvailable() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    availability ??= fetch("/api/health").then((r) => r.json())
      .then((h: { keys?: { tavily?: boolean }; cacheOnly?: boolean }) => Boolean(h?.keys?.tavily || h?.cacheOnly))
      .catch(() => false);
    availability.then((v) => live && setOn(v));
    return () => { live = false; };
  }, []);
  return on;
}

/** Anything that goes wrong in sourcing hides sourcing, never the page around it. */
class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: Error) { console.warn("[sourcing] hidden after an error:", e.message); }
  render() { return this.state.failed ? null : this.props.children; }
}

/** One web find: its title links to the page. */
function FindRow({ f, action }: { f: Find; action: ReactNode }) {
  return (
    <li>
      <div className="find-head">
        <a href={f.url} target="_blank" rel="noreferrer noopener">{f.title}</a>
        <span className="find-site">{f.site}</span>
      </div>
      {f.snippet && <p className="find-snippet">{f.snippet}</p>}
      <div className="find-act">{action}</div>
    </li>
  );
}

function Results({ state, empty }: { state: ReturnType<typeof useSearch>[0]; empty: string }) {
  if (state.busy) return <p className="sourcing-msg"><span className="spinner" aria-hidden /> Searching the web (Tavily)…</p>;
  if (state.error) return (
    <p className="sourcing-msg" role="status" title={state.error}>
      Web search isn't available right now ({state.error}). The prices and factory you type above work as before.
    </p>
  );
  if (state.data && !state.data.results.length) return <p className="sourcing-msg">{empty}</p>;
  return null;
}

const Meta = ({ state }: { state: ReturnType<typeof useSearch>[0] }) => state.data ? (
  <p className="sourcing-meta">Live web search by Tavily{state.cached ? " · saved answer" : state.ms ? ` · ${(state.ms / 1000).toFixed(1)} s` : ""}</p>
) : null;

/** On the cost sheet: real suppliers of the spec's fabric; "Use" puts a find's price into the fabric cost. */
function FabricFinder({ input, production }: { input: PackInput; production: Production }) {
  const on = useAvailable();
  const [state, run] = useSearch();
  const [chosen, pick] = useChosen();
  const fabric = input.spec.fabric?.trim() ?? "";
  const picked = chosen.fabric;
  const typedPrice = valueOf(production.typed, "perMetre").trim().replace(",", ".");
  // the source is printed only while the cost still uses its price
  const stillUsed = picked?.price !== undefined && Number(typedPrice) === picked.price;
  if (!on && !stillUsed) return null;

  return (
    <div className="sourcing">
      {stillUsed && picked && (
        <p className="sourcing-source">
          Fabric price {picked.price!.toFixed(2)} € per metre from <a href={picked.url} target="_blank" rel="noreferrer noopener">{picked.site}</a>, found on {picked.at}.
        </p>
      )}
      {on && <>
      <div className="sourcing-bar no-print">
        <button type="button" disabled={state.busy || !fabric}
          onClick={() => run({ kind: "fabric", fabric, garment: input.spec.garment })}>
          Find real {fabric || "fabric"} suppliers
        </button>
        <span>Searches the web now for prices per metre, with links.</span>
      </div>
      <div className="no-print">
        <Results state={state} empty="No suppliers found for this fabric." />
        {state.data?.answer && <p className="sourcing-answer">{state.data.answer}</p>}
        {state.data && state.data.results.length > 0 && (
          <ul className="finds">
            {state.data.results.map((f) => (
              <FindRow key={f.url} f={f} action={typeof f.price === "number" ? (
                <button type="button" onClick={() => {
                  production.update({ perMetre: f.price!.toFixed(2) });
                  pick("fabric", { title: f.title, url: f.url, site: f.site, price: f.price!, at: today() });
                }}>Use {f.price.toFixed(2)} € / m</button>
              ) : <span className="find-none">no € per metre on the page</span>} />
            ))}
          </ul>
        )}
        <Meta state={state} />
      </div>
      </>}
    </div>
  );
}

/** Beside the factory map: real garment factories in the typed country; "Pick" prints it on the cover. */
function FactoryFinder({ input, production }: { input: PackInput; production: Production }) {
  const on = useAvailable();
  const [state, run] = useSearch();
  const [chosen, pick] = useChosen();
  const country = valueOf(production.typed, "country").trim();
  const picked = chosen.factory;
  if (!on && !picked) return null;

  return (
    <div className="sourcing">
      {picked && (
        <p className="sourcing-source">
          Factory: <a href={picked.url} target="_blank" rel="noreferrer noopener">{picked.title}</a> ({picked.site}), found on {picked.at}.
          <button type="button" className="link no-print" onClick={() => pick("factory", undefined)}>remove</button>
        </p>
      )}
      {on && <>
      <div className="sourcing-bar no-print">
        <button type="button" disabled={state.busy || !country}
          onClick={() => run({ kind: "factory", country, garment: input.spec.garment })}>
          {country ? `Find ${input.spec.garment} factories in ${country}` : "Find factories"}
        </button>
        <span>{country ? "Searches the web now, with links." : "Mark the factory's country first."}</span>
      </div>
      <div className="no-print">
        <Results state={state} empty={`No factories found in ${country}.`} />
        {state.data?.answer && <p className="sourcing-answer">{state.data.answer}</p>}
        {state.data && state.data.results.length > 0 && (
          <ul className="finds">
            {state.data.results.map((f) => (
              <FindRow key={f.url} f={f} action={picked?.url === f.url ? <span className="find-none">picked</span> : (
                <button type="button" onClick={() => pick("factory", { title: f.title, url: f.url, site: f.site, at: today() })}>Pick</button>
              )} />
            ))}
          </ul>
        )}
        <Meta state={state} />
      </div>
      </>}
    </div>
  );
}

type Props = { input: PackInput; production: Production };
export const FabricSourcing = (p: Props) => <Guard><FabricFinder {...p} /></Guard>;
export const FactorySourcing = (p: Props) => <Guard><FactoryFinder {...p} /></Guard>;
