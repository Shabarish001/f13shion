// "Fit report" in the 3D studio: reads the settled cloth (room and stretch by zone), has F13 draw the bar charts, and
// keeps the report for the factory pack's "Fit approval" page. "Compare S · M · L" drapes the other sizes on the same
// body, without showing them.
import { useEffect, useState } from "react";
import { useStore } from "../store";
import { generatePattern } from "../pattern/engine";
import { activeView } from "../three/scenes/studio";
import { usePhysics } from "../three/physics";
import { draped } from "../three/sync";
import {
  chartRequests, COMPARED, loadReport, saveReport, signatureOf, WORDS, ZONES, zoneWord, type FitReport as Report, type Word, type Zone,
} from "../pack/fit";
import { postJson, SvgBox, useTask, type SvgOut } from "../pack/tasks";
import { drapeOn, measureZones } from "./fitMeasure";
import "./fit.css";

const word = (k: Word) => WORDS[k] as string;

/** The report of the cloth on screen now. */
function measureNow(): Report {
  const view = activeView(), s = useStore.getState();
  if (!view) throw new Error("The 3D view is not open");
  const cloth = [...view.objects.values()].filter((o) => o.mesh.visible && o.piece.drape)
    .map((o) => ({ pattern: o.piece.pattern, flat: o.flat, pos: o.mesh.geometry.getAttribute("position").array }));
  const zones = measureZones(cloth, view.avatar);
  if (!zones.length) throw new Error("This garment covers none of the report's zones");
  const size = s.measurements.size ?? "M", m = view.personMeasure ?? {};
  const girths: Report["girths"] = {};
  for (const k of ["chest", "waist", "hip"] as const) if (typeof m[k] === "number") girths[k] = Math.round(m[k]);
  return {
    signature: signatureOf(s.spec, size, s.pieces), garment: s.spec.garment ?? "garment", size, body: view.body, girths, zones,
    at: new Date().toISOString(),
  };
}

export function FitReport() {
  const signature = useStore((s) => signatureOf(s.spec, s.measurements.size ?? "M", s.pieces));
  const status = usePhysics((p) => p.status), on = usePhysics((p) => p.on);
  const settled = on && status === "settled";
  const [report, setReport] = useState<Report | null>(() => loadReport(signature));
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  useEffect(() => { setReport(loadReport(signature)); setProblem(""); }, [signature]);

  const keep = (r: Report) => { saveReport(r); setReport(r); };
  const run = () => {
    setProblem("");
    try {
      const now = measureNow(), old = loadReport(now.signature);
      keep({ ...now, ...(old?.sizes?.[now.size] && JSON.stringify(old.zones) === JSON.stringify(now.zones) ? { sizes: old.sizes } : {}) });
    } catch (e) { setProblem((e as Error).message); }
  };
  const compare = async () => {
    setProblem("");
    try {
      const now = measureNow(), view = activeView()!, avatar = view.avatar, s = useStore.getState();
      const sizes: Partial<Record<(typeof COMPARED)[number], Zone[]>> = {};
      for (const size of COMPARED) {
        if (size === now.size) { sizes[size] = now.zones; continue; }     // the one on screen, as it hangs
        setBusy(`Draping size ${size} on the same body…`);
        await new Promise((r) => setTimeout(r, 50));
        const spec = { ...s.spec, size }, measurements = { ...s.grading[size], size };
        const own = generatePattern(spec, s.grading[size]);
        const cut = draped({ spec, pieces: own.pieces, seams: own.seams, measurements });
        sizes[size] = measureZones(await drapeOn(avatar, spec, cut.pieces, cut.seams), avatar);
      }
      keep({ ...now, sizes });
    } catch (e) { setProblem((e as Error).message); }
    setBusy("");
  };

  const requests = report ? chartRequests(report, word) : null;
  const chart = (request: string) => () => postJson<SvgOut>("/api/pack/chart", { request }).catch((e: Error) => {
    if (/not cached/i.test(e.message)) return { svg: "", missing: true } as SvgOut & { cached?: boolean; ms?: number };
    throw e;
  });
  const [room, retryRoom] = useTask<SvgOut>(requests?.room ? chart(requests.room) : null, [requests?.room]);
  const [stretch, retryStretch] = useTask<SvgOut>(requests?.stretch ? chart(requests.stretch) : null, [requests?.stretch]);

  const compared = report?.sizes ? COMPARED.filter((s) => report.sizes![s]) : [];
  const columns: [string, Zone[]][] = report
    ? compared.length > 1 ? compared.map((s) => [s, report.sizes![s]!]) : [[report.size, report.zones]] : [];
  const rows = ZONES.filter((k) => columns.some(([, zones]) => zones.some((z) => z.key === k)));
  const cell = (zones: Zone[], key: string, value: (z: Zone) => number | null) => {
    const z = zones.find((q) => q.key === key), v = z ? value(z) : null;
    return v === null ? "—" : v;
  };
  const F13 = (task: typeof room, retry: () => void, label: string) =>
    task?.data?.missing ? <p className="fit-note">This chart is not saved for demo mode; F13 draws it when it is on.</p>
      : <SvgBox task={task} retry={retry} wait={`F13 is drawing the ${label} chart (about 15 s the first time)…`} className="fit-chart" />;

  return (
    <section className="fit" aria-label="Fit report">
      <div className="fit-actions">
        <button type="button" className="gl-btn gl-btn--inv" disabled={!settled || !!busy} onClick={run}>Fit report</button>
        <button type="button" className="gl-btn" disabled={!settled || !!busy} onClick={() => void compare()}
          title="Drape sizes S, M and L on this same body (about 20 s)">Compare S · M · L</button>
      </div>
      {!settled && <p className="fit-note" role="status">{on && status === "running" ? "Wait for the cloth to settle…" : "Press Simulate first: the report reads the settled cloth."}</p>}
      {busy && <p className="fit-note" role="status">{busy}</p>}
      {problem && <p className="fit-problem" role="alert">{problem}</p>}
      {report && (
        <>
          <p className="fit-note">{report.garment} · size {compared.length > 1 ? compared.join(", ") : report.size} · {report.body} model
            {report.girths.chest ? ` (chest ${report.girths.chest}, waist ${report.girths.waist}, hip ${report.girths.hip} cm)` : ""}
            {" "}· {new Date(report.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p>
          {([["roomUnit", (z: Zone) => z.roomCm], ["stretchUnit", (z: Zone) => z.stretchPct]] as const).map(([unit, value]) => (
            <table key={unit} className="fit-table">
              <thead><tr><th scope="col">{word(unit)}</th>{columns.map(([s]) => <th key={s} scope="col">{s}</th>)}</tr></thead>
              <tbody>{rows.map((k) => <tr key={k}><th scope="row">{word(zoneWord(k, report.body))}</th>{columns.map(([s, z]) => <td key={s}>{cell(z, k, value)}</td>)}</tr>)}</tbody>
            </table>
          ))}
          {requests?.room && F13(room, retryRoom, "room")}
          {requests?.stretch && F13(stretch, retryStretch, "stretch")}
          <p className="fit-note">{word("how")} The factory pack prints this as “{word("title")}”.</p>
        </>
      )}
    </section>
  );
}
