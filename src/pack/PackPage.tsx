// /pack?lang=<code>: the printable factory pack (A4; window.print() gives a clean PDF), in the factory's language.
// Made from the snapshot factory_pack() saved (else the store's own state). Each section loads on its own:
//   text    Gemini: every label, design value and sewing step in the factory's language
//   front   F13 labelled sketch, back: same request, back view        (10-30 s live, instant from cache)
//   notes   Gemini: construction, care, quality, care symbols
//   chart   F13 size chart from store.grading, flow: F13 sewing-order flowchart from the seams' `order`
//   cost, schedule, map   F13 donut, Gantt and factory map from what the user typed (ProductionPages.tsx)
// Garments outside PATTERN_GARMENTS get the pack without pattern sections, with a notice saying so.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "../store";
import { chartRequest, flowRequest, packModel, UI, type PackModel, type UIKey } from "./build";
import { CareSymbols } from "./CareSymbols";
import { announceReady, ConstructionSpec, CuttingSheet, Finishing, PaperPicker, PomSheet, PatternSheets, toleranceOf, usePatternWords } from "./PatternPages";
import { svgUrl } from "./pieceSvg";
import { CostSheet, FactoryMap, ScheduleSheet, useProduction } from "./ProductionPages";
import { FitSheet, useFit } from "./FitPage";
import { loadSnapshot, snapshotOf, SIZES, type PackInput } from "./snapshot";
import { postJson, SvgBox, useTask, type SvgOut, type Task, type TextOut } from "./tasks";
import "./pack.css";

// Languages offered in the picker (F13 labels drawings in 55; any code can be typed in the URL: ?lang=xx).
const LANGS = ["en", "pt", "tr", "zh", "es", "de", "fr", "it", "pl", "ro", "bg", "hu", "cs", "nl", "el", "ru",
  "uk", "ar", "fa", "hi", "bn", "ur", "ta", "si", "ne", "vi", "th", "km", "my", "id", "ms", "ja", "ko", "sw", "am"];

const langName = (code: string, inLang = code) => {
  try { return new Intl.DisplayNames([inLang], { type: "language" }).of(code) ?? code; } catch { return code; }
};

interface NotesOut { construction: string[]; care: string[]; quality: string[]; careSymbols: string[]; fibre: string; model: string }

// ---------- page ----------

export function PackPage() {
  const params = new URLSearchParams(window.location.search);
  const lang = params.get("lang") || "en";
  const dev = params.has("dev");
  const [{ input, fromApp }] = useState(() => {
    const snap = loadSnapshot();
    return { input: snap ?? snapshotOf(useStore.getState()), fromApp: Boolean(snap) };
  });
  const model = useMemo(() => packModel(input), [input]);

  const setLang = (code: string) => {
    const u = new URL(window.location.href);
    u.searchParams.set("lang", code);
    window.location.assign(u.toString());
  };

  const en = lang === "en" || lang.startsWith("en-");
  const [text, retryText] = useTask<TextOut>(
    () => postJson("/api/pack/text", { language: lang, strings: en ? [] : model.source, steps: model.steps }), [lang]);
  const [front, retryFront] = useTask<SvgOut>(
    () => postJson("/api/pack/sketch", { request: model.frontRequest, view: "front", language: lang }), [lang]);
  const [back, retryBack] = useTask<SvgOut>(
    () => postJson("/api/pack/sketch", { request: model.frontRequest, view: "back", language: lang }), [lang]);
  const [notes, retryNotes] = useTask<NotesOut>(
    () => postJson("/api/pack/notes", {
      language: lang, spec: input.spec, hasPattern: model.hasPattern, seamAllowanceCm: model.seamAllowanceCm,
      seamNotes: model.seamNotes, fabricWidthCm: input.layout?.fabricWidthCm,
      // Only when it isn't buttons, so the cached notes of button-front packs keep their keys.
      ...(model.hasPattern && model.closure !== "buttons" ? { closure: model.closure } : {}),
    }), [lang]);

  // Cover: C's render when there is one, else a Gemini flat lay (labelled as AI), else the sketch.
  const [cover, retryCover] = useTask<{ image: string; model: string }>(
    input.renderImage ? null : () => postJson("/api/pack/cover", { spec: input.spec, request: model.frontRequest }), []);

  // The pattern pages' own words (their own request, so the saved translations above still hit).
  const patternWords = usePatternWords(lang, en);
  const pwReady = en || patternWords.task?.state === "done" || patternWords.task?.state === "error";

  // Words in the factory's language, falling back to English per string.
  const words = useMemo(() => {
    const out = new Map<string, string>();
    model.keys.forEach((k, i) => out.set(k, (!en && text?.data?.strings[i]) || model.source[i]));
    return out;
  }, [text, model, en]);
  const t = useCallback((k: string) => words.get(k) ?? patternWords.pw.get(k) ?? UI[k as UIKey] ?? k, [words, patternWords.pw]);
  const steps = text?.data?.steps ?? null;

  const ready = text?.state === "done";
  const chartReq = ready && pwReady && model.hasPattern
    ? chartRequest(t("sizeChartTitle"), model.sizeRows.slice(0, 4).map((r) => ({ label: t(r.label), values: SIZES.map((s) => r.values[s]) })))
    : null;
  const flowReq = ready && model.hasPattern && steps?.length ? flowRequest(t("sewingOrder"), steps) : null;
  const alias = (kind: string) => ({ kind, lang, brief: input.brief || input.spec.brief, garment: input.spec.garment });
  const [chart, retryChart] = useTask<SvgOut>(chartReq ? () => postJson("/api/pack/chart", { request: chartReq, alias: alias("size") }) : null, [chartReq]);
  const [flow, retryFlow] = useTask<SvgOut>(flowReq ? () => postJson("/api/pack/chart", { request: flowReq, alias: alias("flow") }) : null, [flowReq]);

  const production = useProduction(input, lang, en);
  const fit = useFit(input, lang, en);        // the 3D studio's fit report for this design, if there is one

  const tag = (who: string) => (dev ? ` (${who})` : "");
  const tasks: [string, Task<unknown> | null, () => void][] = [
    [en ? `Sewing steps${tag("Gemini")}` : `Translation to ${langName(lang, "en")}${tag("Gemini")}`, text, retryText],
    ...(en || !model.hasPattern ? [] : [[`Pattern pages' words${tag("Gemini")}`, patternWords.task, patternWords.retry]] as [string, Task<unknown> | null, () => void][]),
    [`Labelled front sketch${tag("F13")}`, front, retryFront],
    [`Labelled back sketch${tag("F13")}`, back, retryBack],
    [`Construction and care notes${tag("Gemini")}`, notes, retryNotes],
    ...(input.renderImage ? [] : [[`Cover image${tag("Gemini")}`, cover, retryCover]] as [string, Task<unknown> | null, () => void][]),
    ...(model.hasPattern ? [[`Size chart${tag("F13")}`, chart ?? waiting(text), retryChart], [`Sewing-order flowchart${tag("F13")}`, flow ?? waiting(text), retryFlow]] as [string, Task<unknown> | null, () => void][] : []),
    ...production.tasks,
    ...fit.tasks,
  ];

  const allDone = tasks.every(([, k]) => k?.state === "done");
  const settled = tasks.every(([, k]) => k?.state === "done" || k?.state === "error");
  const t0 = useRef(performance.now());
  const [total, setTotal] = useState<number | null>(null);
  useEffect(() => {
    if (settled && total === null) {
      const ms = Math.round(performance.now() - t0.current);
      setTotal(ms);
      announceReady({ lang, ms, savedAt: input.savedAt });
    }
    if (allDone && !document.documentElement.dataset.packReady) {
      const ms = Math.round(performance.now() - t0.current);
      document.documentElement.dataset.packReady = String(ms);   // read by src/pack/check.ts
    }
  }, [settled, allDone, total, lang, input.savedAt]);
  useEffect(() => { document.title = `${t("packTitle")} · ${input.spec.brief || model.garment} · ${lang}`; }, [t, input, model, lang]);
  useTicker(!settled);

  const date = new Date(input.savedAt).toLocaleDateString(lang);
  const style = t("v:style");
  const sizeRange = `${SIZES[0]}–${SIZES.at(-1)}`;

  return (
    <div className="pack" lang={lang}>
      <header className="pack-bar no-print">
        <a href="/" className="pack-back">← f13shion</a>
        <label className="pack-lang">
          <span>Factory language</span>
          <select value={LANGS.includes(lang) ? lang : ""} onChange={(e) => e.target.value && setLang(e.target.value)}>
            {!LANGS.includes(lang) && <option value="">{langName(lang, "en")} ({lang})</option>}
            {LANGS.map((c) => <option key={c} value={c}>{langName(c, "en")} · {langName(c)} ({c})</option>)}
          </select>
        </label>
        <PaperPicker />
        <button type="button" className="pack-print" onClick={() => window.print()} disabled={!ready}>
          Print / save PDF
        </button>
        <ol className="pack-tasks" aria-live="polite">
          {tasks.map(([label, k, retry]) => {
            const shownLabel = dev ? label : label.replace(/\s*\((?:Gemini|F13)\)/g, "");
            return (
              <li key={label} className={`task task-${k?.state ?? "waiting"}`}>
                <span className="task-dot" aria-hidden />
                <span className="task-label">{shownLabel}</span>
                <span className="task-time">{taskTime(k, dev)}</span>
                {k?.state === "error" && <>
                  <span className="task-error" role="alert">{k.error}</span>
                  <button type="button" onClick={retry}>Retry</button>
                </>}
              </li>
            );
          })}
          {total !== null && <li className="task task-total">Ready in {(total / 1000).toFixed(2)} s</li>}
        </ol>
        {!fromApp && <p className="pack-mock">No design was sent from the app, so this pack shows the starting (mock) shirt. Use “Factory pack” in the app to make one for your design.</p>}
      </header>

      {!ready ? (
        <main className="pack-doc pack-wait" aria-busy="true">
          <div className="sheet sheet-placeholder">
            <p>{text?.state === "error" ? "The translation failed. Retry it above; nothing else is lost." : en ? "Preparing the pack…" : `Writing the pack in ${langName(lang, "en")}…`}</p>
          </div>
        </main>
      ) : (
        <main className="pack-doc">
          {!text?.data?.complete && !en && <p className="pack-warn no-print" role="status">Some strings could not be translated and are shown in English.</p>}

          {/* ---------- cover ---------- */}
          <section className="sheet cover">
            <div className="cover-head">
              <p className="kicker">{t("techPack")} · f13shion</p>
              <h1>{t("packTitle")}</h1>
              <p className="cover-style">{style}</p>
            </div>
            <figure className="cover-figure">
              {input.renderImage
                ? <img src={input.renderImage} alt={t("coverRender")} />
                : cover?.data ? <><img src={cover.data.image} alt={t("coverRender")} /><figcaption className="ai-note">{t("aiImage")}</figcaption></>
                : cover?.state === "loading" ? <span className="cover-wait"><span className="spinner" aria-hidden />Gemini is making the cover (about 7 s)…</span>
                : input.sketch ? <img src={svgUrl(input.sketch.svg)} alt={t("coverSketch")} />
                : front?.data ? <img src={svgUrl(front.data.svg)} alt={t("coverSketch")} /> : <span className="spinner" aria-hidden />}
            </figure>
            <dl className="cover-facts">
              <div><dt>{t("garment")}</dt><dd>{t("v:garment")}</dd></div>
              <div><dt>{t("fabric")}</dt><dd>{t(`v:fabric:${cap(input.spec.fabric)}`)}</dd></div>
              <div><dt>{t("baseSize")}</dt><dd>{model.baseSize}</dd></div>
              {model.hasPattern && <div><dt>{t("sizeRange")}</dt><dd>{sizeRange}</dd></div>}
              <div><dt>{t("date")}</dt><dd>{date}</dd></div>
              <div><dt>{t("language")}</dt><dd>{langName(lang)} ({lang})</dd></div>
            </dl>
            <FactoryMap input={input} production={production} />
            {!model.hasPattern && <p className="notice" role="note"><strong>{t("patternOnly")}:</strong> {t("noPattern")}</p>}
            <p className="units">{t("units")}</p>
          </section>

          {/* ---------- sketches (no pattern: spec and BOM share this sheet, fewer pages) ---------- */}
          <section className={`sheet ${model.hasPattern ? "" : "sheet-joined"}`}>
            <h2>{t("sketch")}</h2>
            <div className="sketches">
              {front?.state === "error" && input.sketch
                ? <figure className="svg-box">
                    <figcaption>{t("front")}</figcaption>
                    <div className="svg-frame"><img src={svgUrl(input.sketch.svg)} alt={t("front")} /></div>
                    <p className="sketch-fallback">{t("pw:sketchFallback")} <button type="button" className="no-print" onClick={retryFront}>Retry</button></p>
                  </figure>
                : <SvgBox title={t("front")} task={front} retry={retryFront} wait="F13 is drawing the labelled front (10–30 s)…" />}
              {back?.state === "error" && input.backSketchSvg
                ? <figure className="svg-box">
                    <figcaption>{t("back")}</figcaption>
                    <div className="svg-frame"><img src={svgUrl(input.backSketchSvg)} alt={t("back")} /></div>
                    <p className="sketch-fallback">{t("pw:sketchFallback")} <button type="button" className="no-print" onClick={retryBack}>Retry</button></p>
                  </figure>
                : <SvgBox title={t("back")} task={back} retry={retryBack} wait="F13 is drawing the labelled back (10–30 s)…" />}
            </div>
          </section>

          {/* ---------- spec + BOM ---------- */}
          <section className={`sheet ${model.hasPattern ? "" : "sheet-cont"}`}>
            <h2>{t("spec")}</h2>
            <table className="grid spec-table">
              <tbody>
                {model.specRows.map((r, i) => (
                  <tr key={i}>
                    <th scope="row">{t(r.labelKey)}</th>
                    <td>
                      {r.swatches
                        ? <ul className="swatches">{r.swatches.map((s) => (
                            <li key={s.partKey}><span className="swatch" style={{ background: s.hex }} />{t(s.partKey)} <code>{s.hex}</code></li>
                          ))}</ul>
                        : t(r.valueKey)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <h2>{t("bom")}</h2>
            <table className="grid bom-table">
              <thead><tr><th>{t("item")}</th><th>{t("quantity")}</th><th>{t("notes")}</th></tr></thead>
              <tbody>
                {model.bom.map((b) => (
                  <tr key={b.itemKey}>
                    <td>{t(b.itemKey)}{b.estimate && <span className="tag">{t("estimate")}</span>}</td>
                    <td className="num">{b.quantity}</td>
                    <td>{bomNote(b, t, input)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <CostSheet input={input} production={production} lang={lang} />

          {/* ---------- size chart ---------- */}
          {model.hasPattern && (
            <section className="sheet">
              <h2>{t("sizeChart")} <small>(cm)</small></h2>
              <table className="grid size-table">
                <thead><tr><th>{t("measurement")}</th>{SIZES.map((s) => <th key={s} className={s === model.baseSize ? "base" : ""}>{s}</th>)}<th className="num">{t("pw:tol")}</th></tr></thead>
                <tbody>
                  {model.sizeRows.map((r) => (
                    <tr key={r.key}><th scope="row">{t(r.label)}</th>
                      {SIZES.map((s) => <td key={s} className={`num ${s === model.baseSize ? "base" : ""}`}>{r.values[s] ?? "—"}</td>)}<td className="num">± {toleranceOf(r.key)}</td></tr>
                  ))}
                </tbody>
              </table>
              <SvgBox task={chart} retry={retryChart} wait="F13 is drawing the size chart (about 2 s)…" className="chart" />
            </section>
          )}

          {/* ---------- cutting table and marker (PatternPages.tsx) ---------- */}
          {model.hasPattern && <PomSheet input={input} t={t} baseSize={model.baseSize} />}
          <FitSheet fit={fit} lang={lang} />
          {model.hasPattern && <CuttingSheet input={input} t={t} baseSize={model.baseSize} />}

          {/* ---------- sewing order ---------- */}
          {model.hasPattern && (
            <section className="sheet">
              <h2>{t("sewingOrder")}</h2>
              <SvgBox task={flow} retry={retryFlow} wait="F13 is drawing the sewing order (about 2 s)…" className="flow" />
              <ol className="steps">{(steps ?? model.steps).map((s, i) => <li key={i}>{s}</li>)}</ol>
              <Finishing input={input} t={t} start={(steps ?? model.steps).length + 1} />
            </section>
          )}

          <ScheduleSheet production={production} />

          {model.hasPattern && <ConstructionSpec input={input} t={t} bomItems={model.bom.map((b) => b.itemKey)} />}

          {/* ---------- construction, care, QC ---------- */}
          <section className="sheet">
            <h2>{t("construction")}</h2>
            <Notes task={notes} retry={retryNotes}>
              {(n) => <>
                <ol className="notes">{n.construction.map((s, i) => <li key={i}>{s}</li>)}</ol>
                <div className="care-quality">
                  <div>
                    <h3>{t("care")}</h3>
                    <CareSymbols codes={n.careSymbols} />
                    <p className="fibre">{n.fibre}</p>
                    <ul>{n.care.map((s, i) => <li key={i}>{s}</li>)}</ul>
                  </div>
                  <div>
                    <h3>{t("quality")}</h3>
                    <ul>{n.quality.map((s, i) => <li key={i}>{s}</li>)}</ul>
                  </div>
                </div>
              </>}
            </Notes>
          </section>

          {/* ---------- pattern pieces ---------- */}
          {model.hasPattern && <PatternSheets input={input} t={t} baseSize={model.baseSize} style={style} />}

          <footer className="print-footer">{style} · {t("v:garment")} · {model.baseSize} · {lang} · f13shion</footer>
        </main>
      )}
    </div>
  );
}

// ---------- bits ----------

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function bomNote(b: PackModel["bom"][number], t: (k: string) => string, input: PackInput) {
  const parts = b.noteKeys.map(t);
  if (b.itemKey === "mainFabric" && b.noteRaw && input.layout) {
    return `${parts[0]} · ${t("markerNote")} ${b.noteRaw.replace(/·$/, "")} ${t("usageNote")}`;
  }
  if (b.itemKey === "buttons" && b.noteRaw) return `${b.noteRaw} (${parts.join("; ")})`;
  return parts.join(" · ");
}

function waiting(text: Task<unknown> | null): Task<unknown> | null {
  if (text?.state === "error") return { state: "error", error: "Waits for the translation.", t0: Date.now() };
  return text ? { state: "loading", t0: text.t0 } : null;
}

function taskTime(k: Task<unknown> | null, dev: boolean) {
  if (!k) return "";
  if (k.state === "loading") return `${((Date.now() - k.t0) / 1000).toFixed(0)} s`;
  if (k.state === "done") return dev ? (k.cached ? "cache" : k.ms != null ? `${(k.ms / 1000).toFixed(1)} s` : "done") : "done";
  return "";
}

function useTicker(on: boolean) {
  const [, set] = useState(0);
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => set((n) => n + 1), 500);
    return () => clearInterval(id);
  }, [on]);
}

function Notes({ task, retry, children }: { task: Task<NotesOut> | null; retry: () => void; children: (n: NotesOut) => React.ReactNode }) {
  if (task?.state === "done" && task.data) return <>{children(task.data)}</>;
  if (task?.state === "error") return <div className="svg-msg" role="alert">{task.error} <button type="button" className="no-print" onClick={retry}>Retry</button></div>;
  return <div className="svg-msg notes-wait"><span className="spinner" aria-hidden />Gemini is writing the construction and care notes…</div>;
}
