# A public link to the app

The judges' link is Render (`render.yaml`: one service for the app and its API) with Vercel forwarding to it
(`vercel.json`). This page is the **reserve**: Luc's Mac and a Cloudflare tunnel, no account. The link lives as long as
the Mac, its network and both terminals do, and it changes every time the tunnel starts.

## One command

```bash
npm run build
npm start          # the built app and the API on one port (PORT, default 8787), voice included. No Vite
```

## Luc's Mac and a tunnel

1. Once: `brew install node cloudflared`, and a `.env` with the keys (see `docs/qa/MAC-SETUP.md`).
2. `git pull && npm install && npm run build`
3. Terminal 1, the app (leave it running). `RATE_LIMIT` caps each visitor, so a shared link cannot drain the credits:

   ```bash
   RATE_LIMIT=300 PORT=8830 npm start
   ```

4. Terminal 2, the link:

   ```bash
   cloudflared tunnel --url http://localhost:8830
   ```

   It prints `https://….trycloudflare.com`. That is the link.
5. Terminal 3: `caffeinate -dims` so the Mac does not sleep.
6. Check it from a phone on mobile data: the header pill says **Live**; try an example, a typed change and the
   microphone.

Something running away: stop terminal 1 and start it with `CACHE_ONLY=1` in front (saved answers).

Stop with Ctrl+C. The live QR for phones (`npm run live`, see MAC-SETUP) is a separate thing and can run beside it;
its **Go live** only works in the app opened on the Mac itself, not through a public link.

## Environment variables (names only: never write a value in the repo)

| Name | Needed | What it does |
| --- | --- | --- |
| `ESPRESSO_API_KEY` | yes | F13 drawings |
| `GEMINI_API_KEY` | yes | voice, edits, spec, import, factory pack, photos |
| `GRADIUM_API_KEY` | no | speech in and out on Gradium; without it Gemini does both |
| `PORT` | no | default 8787 |
| `HOST` | Render | `0.0.0.0` on a host; the default `127.0.0.1` is right for a tunnel |
| `SERVE_APP` | Render | `1`: serve the built app (`npm start` does it by itself) |
| `RATE_LIMIT` | public link | paid calls (POSTs) per visitor per 10 minutes; unset: no limit |
| `ALLOWED_ORIGINS` | Vercel | other web addresses allowed to call the API, comma separated |
| `CACHE_ONLY` | no | `1`: saved answers from `cache/` |
| `NODE_VERSION` | Render | set in `render.yaml` |

A disk that cannot be written is fine: new answers are logged as not saved and still served.
