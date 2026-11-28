"""Genera los mocks del proceso de diseño de una camisa con la API Espresso (F13).

Uso:  ESPRESSO_API_KEY=... python3 mocks/generate.py [id ...]
Escribe mocks/svg/<id>.svg (y <id>.png si se pidió photo) y mocks/results.json.
"""
import base64, json, os, sys, time, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor

BASE = "https://ls-espresso-openai-yezmxbhcwq-ew.a.run.app/v1/chat/completions"
KEY = os.environ.get("ESPRESSO_API_KEY", "proxy-injected")
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "svg")

with open(os.path.join(HERE, "prompts.json")) as f:
    PROMPTS = json.load(f)


def call(p):
    body = {"model": "espresso", "messages": [{"role": "user", "content": p["request"]}]}
    body.update(p.get("opts", {}))
    data = json.dumps(body).encode()
    for attempt in range(4):
        req = urllib.request.Request(BASE, data=data, headers={
            "Authorization": f"Bearer {KEY}", "Content-Type": "application/json"})
        t0 = time.time()
        try:
            with urllib.request.urlopen(req, timeout=300) as r:
                res = json.load(r)
            svg = res["choices"][0]["message"]["content"]
            open(os.path.join(OUT, p["id"] + ".svg"), "w").write(svg)
            photo = False
            gi = res.get("generated_image")
            if gi and gi.get("image", {}).get("b64_json"):
                open(os.path.join(OUT, p["id"] + ".png"), "wb").write(base64.b64decode(gi["image"]["b64_json"]))
                photo = True
            return {"id": p["id"], "ok": True, "secs": round(time.time() - t0, 1), "bytes": len(svg), "photo": photo}
        except urllib.error.HTTPError as e:
            err = e.read().decode(errors="replace")[:300]
            if e.code in (429, 502, 504):
                time.sleep(int(e.headers.get("Retry-After", 2)) + attempt * 2)
                continue
            return {"id": p["id"], "ok": False, "status": e.code, "error": err}
        except Exception as e:  # timeouts, network
            last = str(e)
            time.sleep(2)
    return {"id": p["id"], "ok": False, "error": "retries exhausted"}


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    only = set(sys.argv[1:])
    todo = [p for p in PROMPTS if not only or p["id"] in only]
    with ThreadPoolExecutor(max_workers=2) as ex:  # límite: 2 peticiones/segundo
        results = list(ex.map(call, todo))
    path = os.path.join(HERE, "results.json")
    old = {r["id"]: r for r in json.load(open(path))} if os.path.exists(path) else {}
    old.update({r["id"]: r for r in results})
    json.dump(list(old.values()), open(path, "w"), indent=1)
    for r in results:
        print(r)
