# Luc's Mac: from zero to stage

We present from this Mac. Do steps 1–5 once, then step 6 before going on stage. Everything runs in the repo folder.

## 1. Tools (once)

```bash
brew install node git cloudflared
node --version          # must be 24 or newer: brew install node@24 if it is older
```

## 2. The code

```bash
git pull
npm install
```

Run both again after anyone pushes. The Mac needs push access to the repo: the live QR publishes one small file
(`docs/ar/live.json`) to `main`.

## 3. Keys

```bash
cp .env.example .env    # only if there is no .env yet
open -e .env
```

Fill in these two, nothing else is needed. Never commit `.env` and never paste a key into a chat.

```
ESPRESSO_API_KEY=       # F13
GEMINI_API_KEY=
CACHE_ONLY=0            # 0: live. 1: demo mode, everything from cache/, no network
```

## 4. Playwright, for the checks and the video (once, and again after a later `npm install`)

```bash
npm install --no-save playwright
npx playwright install chromium
```

It is not in `package.json`; `--no-save` keeps the repo untouched.

## 5. Check everything

Close the running app first (the checks start their own).

```bash
npm run check:all                # demo mode, internet blocked: this is what saves us if the Wi-Fi fails
npm run check:all -- --online    # live, with the keys (spends a little and adds files to cache/)
open qa-report/index.html        # green and red, the error of each failure, a screenshot of every demo step
npm run demo:video               # the backup video: qa-report/video/demo-backup.webm
open qa-report/video
```

Each run takes a while (the 3D checks are the slow part). One part only: `npm run check:all -- --only=demo`.
`qa-report/` is not committed: keep the video somewhere safe, on the Mac and on a stick.

## 6. Start the app for the demo (no watch mode, so it never restarts on stage)

Do not use `npm run dev` on stage. Open two terminals in the repo folder.

Terminal 1, the API:

```bash
NODE_USE_ENV_PROXY=1 NODE_NO_WARNINGS=1 node --env-file-if-exists=.env --import tsx server/index.ts
```

Terminal 2, the app:

```bash
npx vite
```

Open <http://localhost:5173> in Chrome. The pill in the header must say **Live** (green).

**Without internet:** stop terminal 1 and start it with `CACHE_ONLY=1` in front. The pill says **Demo cache**. Follow
`docs/demo-script.md`: only those steps are in the cache.

```bash
CACHE_ONLY=1 NODE_NO_WARNINGS=1 node --env-file-if-exists=.env --import tsx server/index.ts
```

Do not `git pull` while the demo is running: the app would reload.

## 7. The live QR (phones follow the stage; needs internet)

Terminal 3:

```bash
npm run live
```

1. Wait for `live.json published` (GitHub Pages shows it 1–2 minutes later).
2. In the app open **3D studio**, tab **CLIENT REVIEW** (right column), press **Share**, then **Go live**. The panel's
   header counts the phones that are watching. The phones only update while the 3D studio is open.
3. Phones scan the QR in that dialog or `docs/ar/qr-demo.png` (<https://shabarish001.github.io/f13shion/ar/>).
4. Their requests and votes arrive in the same tab: **Approve** or **Skip**.
5. When you finish: Ctrl+C in terminal 3 and wait for `live.json published: off`.

Each phone can send one request every 5 s, even when they all share the venue's Wi-Fi (to slow them down:
`LIVE_SUGGEST_SECONDS=15 npm run live`).

## 8. Before going on stage: the judges' phones

The team hands its own phones to the judges, with the page already open and **LIVE**. Start 10 minutes early; the Mac and
the phones need internet.

**On the Mac**

1. Plug it in, and keep it awake in a spare terminal: `caffeinate -dims`
2. Start the app (step 6) and `npm run live` (step 7). Wait for `live.json published`.
3. Open **3D studio** → **CLIENT REVIEW** → **Share** → **Go live**, then close the dialog.
4. Leave the 3D studio on screen. A hidden or minimised window stops drawing, and the phones stop updating.

**On each phone**

5. Do Not Disturb on, auto-lock as long as it allows, brightness up.
6. Scan the QR (`docs/ar/qr-demo.png`) or open <https://shabarish001.github.io/f13shion/ar/>.
7. Wait for **Live**, with its dot, at the top of the page. It appears by itself, without reloading, a few seconds
   after the page learns the address (GitHub Pages needs 1–2 minutes the first time). Still missing after 3 minutes:
   reload once.
8. Leave the page on its first screen. Further down, tapping a garment of **The collection** shows that one instead of
   the stage, and the **Live** mark stays: tap **On the studio screen, live** to return.
9. If a phone locks, unlock it: the page picks the show up again on its own.

**Rehearse once**

10. The panel's header must count the phones (`4 clients viewing`).
11. On one phone scroll down to **Suggest a change** and send `make the sleeves short`. On the Mac: **CLIENT REVIEW** → **Approve**. The phones show it within
    about 30 s. Then type `undo that` in the command bar to put the design back.
12. If you restart `npm run live`, the requests and votes start empty and the phones follow the new address on their
    own (give them a minute).

## If something fails

| What you see | Do |
|---|---|
| `Found another Vite dev process` | Close the other app or `npm run dev`, then retry |
| `Port 8787 is already in use` | `lsof -ti:8787 \| xargs kill` |
| `Playwright is not on this machine` | Step 4 |
| Pill red: key missing or rejected | Fix `.env`, restart terminal 1; or use demo mode |
| "not cached yet" in demo mode | That exact request was never warmed: go live for it |
| `cloudflared did not start` | `brew install cloudflared` |
