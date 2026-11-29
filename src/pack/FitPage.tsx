// The pack's "Fit approval" page: the fit report measured in the 3D studio on this very design and size (fit.ts), its
// numbers, F13's bar charts in the factory's language, and room to sign it off. Without a report, a note on screen.
import { useMemo, useState } from "react";
import { chartRequests, COMPARED, loadReport, signatureOf, WORD_KEYS, WORDS, ZONES, zoneWord, type Word, type Zone } from "./fit";
import { translateChunked } from "./PatternPages";
import type { PackInput } from "./snapshot";
import { postJson, SvgBox, useTask, type SvgOut, type Task, type TextOut } from "./tasks";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const PRINTED = WORD_KEYS.filter((k) => k !== "none");     // "none" is only ever a note on screen

export function useFit(input: PackInput, lang: string, en: boolean) {
  const [report] = useState(() => loadReport(signatureOf(input.spec, input.measurements.size ?? "M", input.pieces)));
  // their own translation request, so the rest of the pack keeps its saved translations
  const source = useMemo(() => [...PRINTED.map((k) => WORDS[k] as string), cap(input.spec.garment ?? "garment")], [input]);
  const [text, retryText] = useTask<TextOut>(en || !report ? null : () => translateChunked(lang, source), [lang]);
  const said = (i: number) => (!en && text?.data?.strings[i]) || source[i];
  const w = (key: Word) => (key === "none" ? WORDS.none : said(PRINTED.indexOf(key)));
  const garment = said(PRINTED.length);
  // the charts wait for the words; if the translation fails they are drawn in English
  const ready = en || text?.state === "done" || text?.state === "error";
  const requests = report && ready ? chartRequests(report, w) : null;
  // no alias: a saved chart with other numbers must never stand in for this one
  const chart = (request: string) => () => postJson<SvgOut>("/api/pack/chart", { request }).catch((e: Error) => {
    if (/not cached/i.test(e.message)) return { svg: "", missing: true } as SvgOut & { cached?: boolean; ms?: number };
    throw e;
  });
  const [room, retryRoom] = useTask<SvgOut>(requests?.room ? chart(requests.room) : null, [requests?.room]);
  const [stretch, retryStretch] = useTask<SvgOut>(requests?.stretch ? chart(requests.stretch) : null, [requests?.stretch]);

  const waiting: Task<unknown> = { state: "loading", t0: text?.t0 ?? Date.now() };
  const tasks: [string, Task<unknown> | null, () => void][] = !report ? [] : [
    ...(en ? [] : [["Fit page labels (Gemini)", text, retryText]] as [string, Task<unknown> | null, () => void][]),
    ["Fit chart: room (F13)", room ?? waiting, retryRoom],
    ...(report.zones.some((z) => z.stretchPct !== null) ? [["Fit chart: stretch (F13)", stretch ?? waiting, retryStretch]] as [string, Task<unknown> | null, () => void][] : []),
  ];
  return { report, w, garment, translated: en || Boolean(text?.data?.complete), room, retryRoom, stretch, retryStretch, tasks };
}

export function FitSheet({ fit, lang }: { fit: ReturnType<typeof useFit>; lang: string }) {
  const { report, w, garment, room, retryRoom, stretch, retryStretch, translated } = fit;
  if (!report) return <p className="pack-note no-print" role="status">{WORDS.none}</p>;
  const compared = report.sizes ? COMPARED.filter((s) => report.sizes![s]) : [];
  const columns: [string, Zone[]][] = compared.length > 1 ? compared.map((s) => [s, report.sizes![s]!]) : [[report.size, report.zones]];
  const rows = ZONES.filter((k) => columns.some(([, zones]) => zones.some((z) => z.key === k)));
  const number = (n: number | null | undefined) => (n === null || n === undefined ? "—" : new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(n));
  const table = (unit: Word, value: (z: Zone) => number | null) => (
    <table className="grid size-table">
      <thead><tr><th>{w(unit)}</th>{columns.map(([s]) => <th key={s} className={compared.length > 1 && s === report.size ? "base" : ""}>{s}</th>)}</tr></thead>
      <tbody>
        {rows.map((k) => (
          <tr key={k}><th scope="row">{w(zoneWord(k, report.body))}</th>
            {columns.map(([s, zones]) => { const z = zones.find((q) => q.key === k); return <td key={s} className="num">{number(z ? value(z) : null)}</td>; })}</tr>
        ))}
      </tbody>
    </table>
  );
  const draw = (task: typeof room, retry: () => void) =>
    task?.data?.missing ? <p className="pack-note no-print" role="status">This chart is not saved for demo mode; it is drawn when F13 is on.</p>
      : <SvgBox task={task} retry={retry} wait="F13 is drawing the fit chart (about 15 s the first time)…" className="chart whole fit-chart" />;
  const g = report.girths;
  return (
    <section className="sheet sheet-fit">
      <h2>{w("title")} <small>({garment} · {w("size")} {report.size})</small></h2>
      {!translated && <p className="pack-note no-print" role="status">Some labels could not be translated and are shown in English.</p>}
      <p>{w("measured")} {new Date(report.at).toLocaleString(lang, { dateStyle: "medium", timeStyle: "short" })}
        {g.chest ? <> · {w("model")}: {w(zoneWord("chest", report.body))} {g.chest}, {w("waist")} {g.waist}, {w("hip")} {g.hip}</> : null}</p>
      <div className="fit-pair">
        <div>{table("roomUnit", (z) => z.roomCm)}{draw(room, retryRoom)}</div>
        <div>{table("stretchUnit", (z) => z.stretchPct)}{report.zones.some((z) => z.stretchPct !== null) && draw(stretch, retryStretch)}</div>
      </div>
      <p className="fit-how">{w("how")}</p>
      <dl className="fit-sign">
        <div><dt>{w("approved")}</dt><dd /></div>
        <div><dt>{w("date")}</dt><dd /></div>
        <div className="wide"><dt>{w("comments")}</dt><dd /></div>
      </dl>
    </section>
  );
}
