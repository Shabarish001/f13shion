// ISO 3758-style care symbols, drawn inline (no fonts, prints sharp). Codes come from /api/pack/notes.
const S = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinejoin: "round" as const };

function Cross() { return <path d="M4 4L28 28M28 4L4 28" {...S} />; }

function Symbol({ code }: { code: string }) {
  const no = code.startsWith("no-");
  const kind = code.replace(/^no-/, "");
  let body: React.JSX.Element | null = null;
  if (kind.startsWith("wash") || kind === "hand-wash") {
    const t = kind.match(/\d+/)?.[0];
    body = <>
      <path d="M3 9L6 27H26L29 9" {...S} /><path d="M3 9Q8 13 12 9T20 9T29 9" {...S} />
      {t && <text x="16" y="23" textAnchor="middle" fontSize="9" fontFamily="sans-serif" fill="currentColor">{t}</text>}
      {kind === "hand-wash" && <path d="M12 22q2-5 4-4l3 3" {...S} />}
    </>;
  } else if (kind === "bleach") body = <path d="M16 4L29 27H3Z" {...S} />;
  else if (kind.startsWith("tumble")) {
    body = <><rect x="4" y="4" width="24" height="24" {...S} /><circle cx="16" cy="16" r="9" {...S} />
      <circle cx="16" cy="16" r="1.4" fill="currentColor" />
      {kind === "tumble-normal" && <circle cx="12.5" cy="16" r="1.4" fill="currentColor" />}</>;
    if (kind === "tumble-normal") body = <>{body}<circle cx="19.5" cy="16" r="1.4" fill="currentColor" /></>;
  } else if (kind.startsWith("iron")) {
    const dots = kind === "iron-low" ? 1 : kind === "iron-medium" ? 2 : kind === "iron-high" ? 3 : 0;
    body = <><path d="M4 25H28V19Q28 9 16 9H10Q8 9 7 12Z" {...S} />
      {Array.from({ length: dots }, (_, i) => <circle key={i} cx={16 + (i - (dots - 1) / 2) * 4.5} cy="19" r="1.3" fill="currentColor" />)}</>;
  } else if (kind.startsWith("dry-clean")) {
    const letter = kind.split("-")[2]?.toUpperCase();
    body = <><circle cx="16" cy="16" r="12" {...S} />
      {letter && <text x="16" y="20.5" textAnchor="middle" fontSize="12" fontFamily="sans-serif" fill="currentColor">{letter}</text>}</>;
  }
  if (!body) return null;
  return <svg viewBox="0 0 32 32" width="32" height="32" role="img" aria-label={code}>{body}{no && <Cross />}</svg>;
}

export function CareSymbols({ codes }: { codes: string[] }) {
  return <div className="care-symbols">{codes.map((c) => <Symbol key={c} code={c} />)}</div>;
}
