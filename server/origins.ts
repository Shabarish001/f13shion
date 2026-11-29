// Which web pages may call the API. Locally: localhost only. Deployed: also the site's own public address (Render sets
// RENDER_EXTERNAL_URL) and any address in ALLOWED_ORIGINS (comma-separated, e.g. the Vercel site that forwards /api).
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/;

const listed = new Set(
  [process.env.RENDER_EXTERNAL_URL, ...(process.env.ALLOWED_ORIGINS ?? "").split(",")]
    .map((o) => (o ?? "").trim().replace(/\/+$/, ""))
    .filter(Boolean),
);

/** npm start: also reached through a tunnel, whose address is new each time. The page this server served may call it. */
const SERVED_HERE = process.argv.includes("--serve");
const sameHost = (origin: string, host?: string) => { try { return !!host && new URL(origin).host === host; } catch { return false; } };

export const allowedOrigin = (origin: string, host?: string) =>
  LOCAL_ORIGIN.test(origin) || listed.has(origin.replace(/\/+$/, "")) || (SERVED_HERE && sameHost(origin, host));
