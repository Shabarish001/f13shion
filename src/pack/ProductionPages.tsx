// The pack's production pages: the cost of one garment (F13 donut), the production calendar (F13 Gantt) and the
// factory on a map (F13, on the cover). The small forms are for the screen only; the pages print the values used.
import { useCallback, useMemo, useState } from "react";
import {
  costParts, costRequest, ganttRequest, isExample, loadTyped, mapRequest, PHASES, plural, saveTyped, schedule, totalOf,
  valueOf, WORD_KEYS, WORDS, type Field, type Typed, type Word,
} from "./production";
import { translateChunked } from "./PatternPages";
import { FabricSourcing, FactorySourcing } from "./Sourcing";
import type { PackInput } from "./snapshot";
import { postJson, SvgBox, useTask, type SvgOut, type Task, type TextOut } from "./tasks";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export interface Production {
  typed: Typed;
  update(patch: Typed): void;
  /** The words in the factory's language, English where there is none. */
  w(key: Word): string;
  garment: string;
  translated: boolean;
  donut: Task<SvgOut> | null; retryDonut(): void;
  gantt: Task<SvgOut> | null; retryGantt(): void;
  map: Task<SvgOut> | null; retryMap(): void;
  tasks: [string, Task<unknown> | null, () => void][];
}

export function useProduction(input: PackInput, lang: string, en: boolean): Production {
  const [typed, setTyped] = useState(loadTyped);
  const update = useCallback((patch: Typed) => setTyped((old) => {
    const next = { ...old, ...patch };
    saveTyped(next);
    return next;
  }), []);

  // Their own translation request, so the rest of the pack keeps its saved translations.
  const source = useMemo(
    () => [...WORD_KEYS.map((k) => WORDS[k] as string), cap(input.spec.garment), plural(input.spec.garment)],
    [input],
  );
  const [text, retryText] = useTask<TextOut>(
    en ? null : () => translateChunked(lang, source), [lang]);   // chunked: one long list fell back to English (tr)
  const said = (i: number) => (!en && text?.data?.strings[i]) || source[i];
  const w = (key: Word) => said(WORD_KEYS.indexOf(key));
  const garment = said(WORD_KEYS.length);
  const garments = said(WORD_KEYS.length + 1);
  // the charts wait for the words; if the translation fails they are drawn in English (and the page says so)
  const ready = en || text?.state === "done" || text?.state === "error";

  const parts = useMemo(() => costParts(input, typed), [input, typed]);
  const plan = useMemo(() => schedule(typed), [typed]);
  const donutReq = ready && parts.length ? costRequest(w("costTitle"), garment, parts, w) : null;
  const ganttReq = ready && plan ? ganttRequest(w("scheduleTitle"), plan.quantity, garments, plan.steps, w) : null;
  const mapReq = mapRequest(typed);
  // no alias: a saved chart with other numbers or another city must never stand in for this one
  // In demo mode a chart with these numbers may never have been drawn: that is no error, the table has them.
  const chart = (request: string) => () => postJson<SvgOut>("/api/pack/chart", { request }).catch((e: Error) => {
    if (/not cached/i.test(e.message)) return { svg: "", missing: true } as SvgOut & { cached?: boolean; ms?: number };
    throw e;
  });
  const [donut, retryDonut] = useTask<SvgOut>(donutReq ? chart(donutReq) : null, [donutReq]);
  const [gantt, retryGantt] = useTask<SvgOut>(ganttReq ? chart(ganttReq) : null, [ganttReq]);
  const [map, retryMap] = useTask<SvgOut>(mapReq ? chart(mapReq) : null, [mapReq]);

  const waiting: Task<unknown> = { state: "loading", t0: text?.t0 ?? Date.now() };
  const tasks: Production["tasks"] = [
    ...(en ? [] : [["Production labels (Gemini)", text, retryText]] as Production["tasks"]),
    ...(parts.length ? [["Cost donut (F13)", donut ?? waiting, retryDonut]] as Production["tasks"] : []),
    ...(plan ? [["Production Gantt (F13)", gantt ?? waiting, retryGantt]] as Production["tasks"] : []),
    ...(mapReq ? [["Factory map (F13)", map ?? waiting, retryMap]] as Production["tasks"] : []),
  ];
  return {
    typed, update, w, garment, translated: en || Boolean(text?.data?.complete), donut, retryDonut, gantt, retryGantt, map, retryMap, tasks,
  };
}

// ---------- the forms (screen only) ----------

/** Typed values go to the page on "Update", so F13 is not asked at every keystroke. */
function Form({ production, fields, action, label }: {
  production: Production; fields: [Field, string, ("number" | "text")?][]; action: string; label: string;
}) {
  const { typed, update } = production;
  const [draft, setDraft] = useState<Typed>({});
  return (
    <form className="prod-form no-print" aria-label={label} onSubmit={(e) => { e.preventDefault(); update(draft); setDraft({}); }}>
      {fields.map(([field, name, kind = "number"]) => (
        <label key={field}>
          <span>{name}{draft[field] === undefined && isExample(typed, field) && <em className="tag">example</em>}</span>
          <input name={field} inputMode={kind === "number" ? "decimal" : "text"} maxLength={60}
            value={draft[field] ?? valueOf(typed, field)} onChange={(e) => setDraft((d) => ({ ...d, [field]: e.target.value }))} />
        </label>
      ))}
      <button type="submit" disabled={!Object.keys(draft).length}>{action}</button>
    </form>
  );
}

const Example = ({ on, word }: { on: boolean; word: string }) => (on ? <span className="tag">{word}</span> : null);

/** The F13 drawing, or a quiet note when demo mode has none saved. */
function Chart(props: Parameters<typeof SvgBox>[0]) {
  if (!props.task?.data?.missing) return <SvgBox {...props} />;
  return <p className="pack-note no-print" role="status">{props.title ? `${props.title}. ` : ""}This chart is not saved for demo mode; it is drawn when F13 is on.</p>;
}

// ---------- the pages ----------

export function CostSheet({ input, production, lang }: { input: PackInput; production: Production; lang: string }) {
  const { w, typed, donut, retryDonut, translated } = production;
  const parts = costParts(input, typed);
  const euros = (n: number) => new Intl.NumberFormat(lang, { style: "currency", currency: "EUR" }).format(n);
  const number = (n: number) => new Intl.NumberFormat(lang, { maximumFractionDigits: 2 }).format(n);
  return (
    <section className="sheet sheet-cost">
      <h2>{w("costTitle")} <small>({input.measurements.size ?? "M"})</small></h2>
      <Form production={production} label="Prices in euros" action="Update the cost" fields={[
        ["perMetre", "Fabric, € per metre"], ["perButton", "€ per button"], ["labour", "Labour, €"],
        ["packaging", "Packaging, €"], ["shipping", "Shipping, €"],
      ]} />
      <FabricSourcing input={input} production={production} />
      {!translated && <p className="pack-note no-print" role="status">Some labels could not be translated and are shown in English.</p>}
      {parts.length ? (
        <>
          <Chart task={donut} retry={retryDonut} wait="F13 is drawing the cost chart (about 3 s)…" className="chart whole donut" />
          <table className="grid cost-table">
            <thead><tr><th>{w("item")}</th><th>{w("basis")}</th><th>{w("cost")}</th></tr></thead>
            <tbody>
              {parts.map((p) => (
                <tr key={p.key}>
                  <th scope="row">{w(p.key)}<Example on={p.example} word={w("example")} /></th>
                  <td>{p.amount ? p.amount.unit === "m"
                    ? `${number(p.amount.value)} m × ${euros(p.amount.price)} ${w("perMetre")}`
                    : `${p.amount.value} × ${euros(p.amount.price)} ${w("perButton")}` : "—"}</td>
                  <td className="num">{euros(p.euros)}</td>
                </tr>
              ))}
              <tr className="total"><th scope="row" colSpan={2}>{w("total")}</th><td className="num">{euros(totalOf(parts))}</td></tr>
            </tbody>
          </table>
        </>
      ) : <p className="notice">{w("noCost")}</p>}
    </section>
  );
}

export function ScheduleSheet({ production }: { production: Production }) {
  const { w, typed, garment, gantt, retryGantt } = production;
  const plan = schedule(typed);
  return (
    <section className="sheet sheet-schedule">
      <h2>{w("scheduleTitle")}</h2>
      <Form production={production} label="Production order and weeks per phase" action="Update the schedule" fields={[
        ["quantity", "Quantity"], ["startWeek", "Start week"],
        ...PHASES.map((p): [Field, string] => [`weeks:${p}`, `${p === "fabricOrder" ? "Fabric order" : p === "qualityCheck" ? "Quality check" : cap(p)}, weeks`]),
      ]} />
      {plan ? (
        <>
          <p className="order">
            {w("quantity")}: <strong>{plan.quantity}</strong> × {garment} <Example on={isExample(typed, "quantity")} word={w("example")} />
            {" · "}{w("startWeek")}: <strong>{plan.steps[0].from}</strong> <Example on={isExample(typed, "startWeek")} word={w("example")} />
          </p>
          <Chart task={gantt} retry={retryGantt} wait="F13 is drawing the schedule (about 4 s)…" className="chart whole gantt" />
          <table className="grid schedule-table">
            <thead><tr><th>{w("phase")}</th><th>{w("week")}</th></tr></thead>
            <tbody>
              {plan.steps.map((s) => (
                <tr key={s.key}>
                  <th scope="row">{w(s.key)}<Example on={s.example} word={w("example")} /></th>
                  <td className="num">{s.from}{s.to > s.from ? `–${s.to}` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : <p className="notice no-print">Fill in the quantity, the start week and every phase with whole numbers to get the schedule.</p>}
    </section>
  );
}

/** On the cover, once the user has chosen the factory's city and country. */
export function FactoryMap({ input, production }: { input: PackInput; production: Production }) {
  const { w, typed, map, retryMap } = production;
  const request = mapRequest(typed);
  return (
    <div className={`factory ${request ? "" : "no-print"}`}>
      {request && <Chart title={`${w("mapTitle")}: ${valueOf(typed, "city").trim()}, ${valueOf(typed, "country").trim()}`}
        task={map} retry={retryMap} wait="F13 is drawing the map (about 5 s)…" className="map whole" />}
      <Form production={production} label="Factory location" action="Mark the factory" fields={[["city", "Factory city", "text"], ["country", "Country", "text"]]} />
      <FactorySourcing input={input} production={production} />
    </div>
  );
}
