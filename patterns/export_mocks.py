"""Exporta el patrón como datos de prueba (mocks) para el equipo.

Escribe en mocks/:
  pieces_<talla>.json   piezas listas para 3D (izquierda y derecha, piezas al doblez abiertas) + costuras
  seams_<talla>.svg     mapa visual: cada costura con su color y número en los dos bordes
  grading.json          medidas por talla
  layout.json           metros de tela y aprovechamiento por talla

Uso: python3 patterns/export_mocks.py
"""
import json, math, os
from shirt_pattern import SIZES, SEAM, draft, area, bbox, shelf_pack, OUT as PATTERN_OUT

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MOCKS = os.path.join(ROOT, "mocks")

# nombre de pieza (es) -> id de patrón (en)
PATTERN_ID = {"Canesú": "yoke", "Espalda": "back", "Delantero": "front", "Manga": "sleeve",
              "Pie de cuello": "collar_stand", "Cuello": "collar", "Puño": "cuff",
              "Bolsillo": "pocket", "Tapeta manga": "sleeve_placket"}
NAME_EN = {"yoke": "Yoke", "back": "Back", "front": "Front", "sleeve": "Sleeve", "collar_stand": "Collar stand",
           "collar": "Collar", "cuff": "Cuff", "pocket": "Pocket", "sleeve_placket": "Sleeve placket"}
FOLD_X = {"yoke": 0.0, "back": -3.0, "collar_stand": 0.0, "collar": 0.0}


def signed_area(poly):
    return sum(a[0]*b[1]-b[0]*a[1] for a, b in zip(poly, poly[1:]+poly[:1])) / 2


def dedupe(poly):
    out = []
    for p in poly:
        if not out or math.dist(out[-1], p) > 1e-6:
            out.append(p)
    if math.dist(out[0], out[-1]) < 1e-6:
        out.pop()
    return out


def unfold(poly, fx):
    """Abre una pieza cortada al doblez: refleja la mitad sobre la línea x = fx."""
    n = len(poly)
    k = next(i for i in range(n) if abs(poly[i][0]-fx) < 1e-6 and abs(poly[(i+1) % n][0]-fx) < 1e-6)
    chain = poly[k+1:] + poly[:k+1]            # de un extremo del doblez al otro, sin el borde del doblez
    mirrored = [(2*fx-x, y) for x, y in reversed(chain)]
    return chain + mirrored[1:-1]


def mirror(poly, ax):
    return [(2*ax-x, y) for x, y in reversed(poly)]


def norm(poly):
    poly = dedupe(poly)
    return poly if signed_area(poly) > 0 else list(reversed(poly))


def nearest(poly, pt):
    return min(range(len(poly)), key=lambda i: math.dist(poly[i], pt))


def walk(n, i, j, d):
    out = [i]
    while out[-1] != j:
        out.append((out[-1]+d) % n)
    return out


def plen(poly, idx):
    return sum(math.dist(poly[a], poly[b]) for a, b in zip(idx, idx[1:]))


class Builder:
    def __init__(self, size, m):
        self.size, self.m = size, m
        self.P = draft(m)
        self.pieces, self.seams = {}, []

    def add(self, pid, pattern, side, poly, keys, src, drape=True, mirror_ax=None):
        fx = FOLD_X.get(pattern)
        tf = (lambda p: p) if mirror_ax is None else (lambda p: (2*mirror_ax-p[0], p[1]))
        full = unfold(src["poly"], fx) if fx is not None else src["poly"]
        if mirror_ax is not None:
            full = mirror(full, mirror_ax)
        full = norm(full)
        k = {}
        for name, pt in keys.items():
            k[name] = tf(pt)
            if fx is not None:                    # la otra mitad de una pieza al doblez
                k[name + "_r"] = tf((2*fx-pt[0], pt[1]))
        self.pieces[pid] = dict(id=pid, name=f"{NAME_EN[pattern]}" + (f" ({side})" if side != "center" else ""),
                                pattern=pattern, side=side, outline=full, keys=k, src=src, drape=drape,
                                notches=[tf(p) for p in src["notches"]])

    def side(self, pid, a, b, via=None):
        pc = self.pieces[pid]
        poly, n = pc["outline"], len(pc["outline"])
        i, j = nearest(poly, pc["keys"][a] if isinstance(a, str) else a), nearest(poly, pc["keys"][b] if isinstance(b, str) else b)
        f, r = walk(n, i, j, 1), walk(n, i, j, -1)
        if via is not None:
            v = nearest(poly, pc["keys"][via])
            idx, d = (f, 1) if v in f else (r, -1)
        else:
            idx, d = (f, 1) if plen(poly, f) <= plen(poly, r) else (r, -1)
        return dict(piece=pid, start=i, end=j, dir=d, lengthCm=round(plen(poly, idx), 2)), idx

    def seam(self, sid, kind, order, a, b, note=None):
        (sa, _), (sb, _) = a, b
        s = dict(id=sid, type=kind, order=order, a=sa, b=sb)
        if note:
            s["note"] = note
        self.seams.append(s)


def build(size):
    m = SIZES[size]
    B = Builder(size, m)
    P = B.P
    for es, pid in PATTERN_ID.items():
        P[es]["keys"] = P[es].get("keys", {})
    g = lambda es: P[es]
    B.add("yoke", "yoke", "center", None, g("Canesú")["keys"], g("Canesú"))
    B.add("back", "back", "center", None, g("Espalda")["keys"], g("Espalda"))
    B.add("front_left", "front", "left", None, g("Delantero")["keys"], g("Delantero"))
    B.add("front_right", "front", "right", None, g("Delantero")["keys"], g("Delantero"), mirror_ax=0.0)
    hw = g("Manga")["keys"]["front_under"][0] / 2   # eje del centro de la manga (la copa es asimétrica)
    B.add("sleeve_left", "sleeve", "left", None, g("Manga")["keys"], g("Manga"))
    B.add("sleeve_right", "sleeve", "right", None, g("Manga")["keys"], g("Manga"), mirror_ax=hw)
    cw = g("Puño")["keys"]["top_b"][0]
    B.add("cuff_left", "cuff", "left", None, g("Puño")["keys"], g("Puño"))
    B.add("cuff_right", "cuff", "right", None, g("Puño")["keys"], g("Puño"), mirror_ax=cw/2)
    B.add("collar_stand", "collar_stand", "center", None, g("Pie de cuello")["keys"], g("Pie de cuello"))
    B.add("collar", "collar", "center", None, g("Cuello")["keys"], g("Cuello"))
    B.add("pocket", "pocket", "left", None, {}, g("Bolsillo"), drape=False)
    B.add("sleeve_placket_left", "sleeve_placket", "left", None, {}, g("Tapeta manga"), drape=False)
    B.add("sleeve_placket_right", "sleeve_placket", "right", None, {}, g("Tapeta manga"), drape=False, mirror_ax=2.5)

    S = B.side
    # 1 bolsillo: pespunte sobre el delantero izquierdo (no es un borde con borde)
    pk = B.pieces["front_left"]["keys"]["pocket"]
    B.seams.append(dict(id="pocket", type="topstitch", order=1, a=dict(piece="pocket", placeOn="front_left",
                    at=[round(pk[0], 2), round(pk[1], 2)]), note="Pocket is topstitched on all sides except the top, at this point (its top-left corner) on the front."))
    # 2 canesú con espalda (ancho completo; la espalda lleva 3 cm de pliegue)
    B.seam("yoke_back", "seam", 2, S("yoke", "arm_low_r", "arm_low", via="cb_low"), S("back", "arm_top_r", "arm_top", via="cb_top"),
           note="Back is 6 cm longer here: a 3 cm box pleat at centre back.")
    for side, fr, sl, cf in (("left", "front_left", "sleeve_left", "cuff_left"), ("right", "front_right", "sleeve_right", "cuff_right")):
        r = "" if side == "left" else "_r"
        # 3 hombros
        B.seam(f"shoulder_{side}", "seam", 3, S("yoke", "hnp" + r, "sp" + r), S(fr, "hnp", "sp"))
        # 6 sisa: manga con canesú + espalda (espalda) y con delantero (delante)
        back_half = "back_under"
        _, cap_idx = S(sl, "top", back_half)
        yoke_arm_len = S("yoke", "sp" + r, "arm_low" + r)[0]["lengthCm"]
        poly = B.pieces[sl]["outline"]
        acc, split = 0.0, cap_idx[-1]
        for a_, b_ in zip(cap_idx, cap_idx[1:]):
            acc += math.dist(poly[a_], poly[b_])
            if acc >= yoke_arm_len - 0.01:
                split = b_
                break
        B.pieces[sl]["keys"]["cap_split"] = poly[split]
        B.seam(f"armhole_yoke_{side}", "seam", 6, S("yoke", "sp" + r, "arm_low" + r), S(sl, "top", "cap_split"))
        B.seam(f"armhole_back_{side}", "seam", 6, S("back", "arm_top" + r, "underarm" + r), S(sl, "cap_split", back_half))
        B.seam(f"armhole_front_{side}", "seam", 6, S(fr, "sp", "underarm"), S(sl, "top", "front_under"),
               note="Sleeve cap is about 1 cm longer than the armhole (0.5 cm back, 0.5 cm front): ease it in.")
        # 7 costados y bajo manga
        B.seam(f"side_{side}", "seam", 7, S(fr, "underarm", "side_low"), S("back", "underarm" + r, "side_low" + r))
        B.seam(f"underarm_{side}", "seam", 7, S(sl, "back_under", "hem_back"), S(sl, "front_under", "hem_front"))
        # 8 puños (la manga lleva 2 pliegues de 2,5 cm)
        B.seam(f"cuff_{side}", "seam", 8, S(sl, "hem_back", "hem_front"), S(cf, "top_a", "top_b"),
               note="Sleeve hem is wider than the cuff: two 2.5 cm pleats near the placket.")
    # 4 cuello con pie de cuello
    B.seam("collar_to_stand", "seam", 4, S("collar", "end_bottom_r", "end_bottom", via="cb_bottom"),
           S("collar_stand", "collar_end_r", "collar_end", via="cb_top"))
    # 5 pie de cuello con escote: dividido en delantero dcho + canesú + delantero izq por longitud
    stand_side, stand_idx = S("collar_stand", "end_bottom_r", "end_bottom", via="cb_bottom")
    parts = [S("front_right", "placket_neck", "hnp"), S("yoke", "hnp_r", "hnp", via="cb_neck"), S("front_left", "hnp", "placket_neck")]
    total = sum(p[0]["lengthCm"] for p in parts)
    poly = B.pieces["collar_stand"]["outline"]
    cum = [0.0]
    for a_, b_ in zip(stand_idx, stand_idx[1:]):
        cum.append(cum[-1] + math.dist(poly[a_], poly[b_]))
    cuts, acc = [], 0.0
    for p in parts[:-1]:
        acc += p[0]["lengthCm"] / total * cum[-1]
        cuts.append(stand_idx[min(range(len(cum)), key=lambda t: abs(cum[t]-acc))])
    bounds = [stand_idx[0]] + cuts + [stand_idx[-1]]
    for (seg_a, seg_b), p, nm in zip(zip(bounds, bounds[1:]), parts, ("neck_front_right", "neck_back", "neck_front_left")):
        sd = dict(piece="collar_stand", start=seg_a, end=seg_b, dir=stand_side["dir"],
                  lengthCm=round(plen(poly, walk(len(poly), seg_a, seg_b, stand_side["dir"])), 2))
        B.seams.append(dict(id=nm, type="seam", order=5, a=sd, b=p[0]))
    # 9 cierre: tapeta izquierda sobre derecha (abotonado, no cosido)
    B.seam("closure", "closure", 9, S("front_left", "placket_neck", "placket_hem"), S("front_right", "placket_neck", "placket_hem"),
           note="Buttoned, not sewn: lay left over right with the centre-front lines (3.5 cm in from these edges) on top of each other.")
    return B


def to_json(B):
    m = B.m
    cut = {"yoke": 2, "back": 1, "front": 2, "sleeve": 2, "collar_stand": 2, "collar": 2, "cuff": 4, "pocket": 1, "sleeve_placket": 2}
    pieces = []
    for pc in B.pieces.values():
        x0, y0, x1, y1 = bbox(pc["outline"])
        pieces.append(dict(
            id=pc["id"], name=pc["name"], pattern=pc["pattern"], side=pc["side"], drape=pc["drape"],
            cutInFabric=cut[pc["pattern"]], grain="vertical" if pc["src"]["grain"] == "v" else "horizontal",
            seamAllowanceCm=SEAM, bbox=[round(x0, 2), round(y0, 2), round(x1, 2), round(y1, 2)],
            areaCm2=round(area(pc["outline"]), 1),
            outline=[[round(x, 2), round(y, 2)] for x, y in pc["outline"]],
            notches=[[round(x, 2), round(y, 2)] for x, y in pc["notches"]],
            graphics=[]))
    return dict(
        size=B.size, units="cm",
        conventions=("Outlines are the sewing line (cut line = outline offset by seamAllowanceCm), y points down, "
                     "points in order with a positive shoelace area. Every piece the 3D drape needs is listed once "
                     "(left and right fronts, sleeves and cuffs; fold pieces already opened out). A seam side walks "
                     "from `start` to `end` stepping `dir` (+1 or -1) through the outline indices, wrapping; a.start "
                     "meets b.start and a.end meets b.end. `order` is the sewing sequence. Pieces with drape=false are "
                     "pattern-only (pocket is topstitched at its placement)."),
        measurements=dict(size=B.size, chest=m["chest"], neck=m["neck"], backLength=m["back_length"],
                          shoulder=m["shoulder"], sleeve=m["sleeve"], wrist=m["wrist"]),
        pieces=pieces, seams=B.seams)


COLORS = ["#e6194b", "#3cb44b", "#4363d8", "#f58231", "#911eb4", "#42d4f4", "#f032e6", "#9a6324", "#469990", "#800000", "#808000", "#000075"]


def seams_svg(B, data):
    by_id = {p["id"]: p for p in data["pieces"]}
    placed, H = shelf_pack([(p["id"], [tuple(q) for q in p["outline"]], 1) for p in data["pieces"]], 190, 6)
    off = {pid: (dx, dy) for pid, _, dx, dy in placed}
    body = []
    for pid, poly, dx, dy in placed:
        d = "M" + " L".join(f"{x+dx:.2f},{y+dy+8:.2f}" for x, y in poly) + " Z"
        p = by_id[pid]
        fill = "#fdf6d8" if p["drape"] else "#eeeeee"
        body.append(f'<path d="{d}" fill="{fill}" stroke="#555" stroke-width="0.12"/>')
        x0, y0, x1, y1 = p["bbox"]
        body.append(f'<text x="{(x0+x1)/2+dx:.1f}" y="{(y0+y1)/2+dy+8:.1f}" font-size="1.6" text-anchor="middle" fill="#333">{pid}</text>')
    for n, s in enumerate(data["seams"]):
        col = COLORS[n % len(COLORS)]
        for key in ("a", "b"):
            sd = s.get(key)
            if not sd or "start" not in sd:
                continue
            p = by_id[sd["piece"]]
            dx, dy = off[sd["piece"]]
            idx = walk(len(p["outline"]), sd["start"], sd["end"], sd["dir"])
            pts = [p["outline"][i] for i in idx]
            body.append('<polyline points="' + " ".join(f"{x+dx:.2f},{y+dy+8:.2f}" for x, y in pts) +
                        f'" fill="none" stroke="{col}" stroke-width="0.6" stroke-linecap="round"/>')
            sx, sy = pts[0]
            body.append(f'<circle cx="{sx+dx:.2f}" cy="{sy+dy+8:.2f}" r="0.55" fill="{col}"/>')
            mx, my = pts[len(pts)//2]
            body.append(f'<text x="{mx+dx:.1f}" y="{my+dy+8-0.8:.1f}" font-size="1.5" font-weight="700" fill="{col}">{n+1}</text>')
    legend = [f'<text x="2" y="3" font-size="2" font-weight="700">Seams, size {B.size}: same colour and number = sewn together; dot = start of each side</text>']
    for n, s in enumerate(data["seams"]):
        col = COLORS[n % len(COLORS)]
        la = s["a"].get("lengthCm"); lb = s.get("b", {}).get("lengthCm")
        lens = f" ({la} / {lb} cm)" if la else ""
        legend.append(f'<text x="{2 + (n % 3) * 64}" y="{H + 14 + (n // 3) * 2.4:.1f}" font-size="1.5" fill="{col}">{n+1} {s["id"]} · order {s["order"]}{lens}</text>')
    h = H + 16 + (len(data["seams"]) // 3 + 1) * 2.4
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{194*4}" height="{h*4:.0f}" viewBox="0 0 194 {h:.1f}" '
            f'font-family="Helvetica, Arial, sans-serif"><rect width="100%" height="100%" fill="#fff"/>' + "".join(legend + body) + "</svg>")


def main():
    os.makedirs(MOCKS, exist_ok=True)
    report = []
    for size in ("M", "L"):
        B = build(size)
        data = to_json(B)
        json.dump(data, open(os.path.join(MOCKS, f"pieces_{size}.json"), "w"), indent=1)
        open(os.path.join(MOCKS, f"seams_{size}.svg"), "w").write(seams_svg(B, data))
        for s in data["seams"]:
            la, lb = s["a"].get("lengthCm"), s.get("b", {}).get("lengthCm")
            if la is not None:
                report.append(f"{size} {s['id']:<22} {la:7.2f} {lb:7.2f}  diff {la-lb:+6.2f}")
    grading = {k: dict(chest=v["chest"], neck=v["neck"], backLength=v["back_length"], shoulder=v["shoulder"],
                       sleeve=v["sleeve"], wrist=v["wrist"]) for k, v in SIZES.items()}
    json.dump(dict(units="cm", sizes=grading), open(os.path.join(MOCKS, "grading.json"), "w"), indent=1)
    summ = json.load(open(os.path.join(PATTERN_OUT, "summary.json")))
    json.dump(dict(fabricWidthCm=150, sizes={k: dict(lengthCm=v["fabric_cm"], usage=v["utilisation"]) for k, v in summ.items()}),
              open(os.path.join(MOCKS, "layout.json"), "w"), indent=1)
    print("\n".join(report))


if __name__ == "__main__":
    main()
