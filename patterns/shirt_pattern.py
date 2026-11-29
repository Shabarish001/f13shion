"""Patronaje paramétrico de una camisa básica de hombre (bloque simplificado).

Entra: medidas corporales en cm.  Sale: SVG a escala real 1:1 (imprimible en cm):
  out/shirt_<talla>.svg  piezas con margen de costura, hilo, piquetes y textos
  out/grading_front.svg  escalado del delantero XS-XL superpuesto
  out/marker_<talla>.svg marcada sobre tela de 150 cm y % de aprovechamiento
Es un bloque didáctico: valídalo siempre con una toile antes de cortar tela buena.

Uso: python3 patterns/shirt_pattern.py
"""
import json, math, os

SIZES = {  # cm (tabla igual a la del gráfico de escalado de Espresso)
    "XS": dict(chest=92, neck=37, back_length=74, shoulder=43, sleeve=61, wrist=16.5),
    "S":  dict(chest=98, neck=38, back_length=76, shoulder=44.5, sleeve=62, wrist=17),
    "M":  dict(chest=104, neck=40, back_length=78, shoulder=46, sleeve=64, wrist=17.5),
    "L":  dict(chest=110, neck=42, back_length=80, shoulder=47.5, sleeve=66, wrist=18),
    "XL": dict(chest=116, neck=44, back_length=82, shoulder=49, sleeve=67, wrist=18.5),
}
EASE, SEAM, CUFF_H = 12, 1.0, 6.5
CAP_EASE = 1.0  # embebido total de la copa de manga (cm): camisa
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")


def quad(p0, c, p1, n=14):
    return [((1-t)**2*p0[0]+2*(1-t)*t*c[0]+t*t*p1[0], (1-t)**2*p0[1]+2*(1-t)*t*c[1]+t*t*p1[1])
            for t in (i/n for i in range(n+1))]


def cubic(p0, c1, c2, p1, n=18):
    pts = []
    for i in range(n+1):
        t = i/n; u = 1-t
        pts.append(tuple(u**3*a + 3*u*u*t*b + 3*u*t*t*c + t**3*d for a, b, c, d in zip(p0, c1, c2, p1)))
    return pts


def length(pts):
    return sum(math.dist(a, b) for a, b in zip(pts, pts[1:]))


def area(poly):
    return abs(sum(a[0]*b[1]-b[0]*a[1] for a, b in zip(poly, poly[1:]+poly[:1]))) / 2


def insert_at(pts, s):
    """pts con un punto nuevo a la distancia s (a lo largo de la línea) desde el primero."""
    acc = 0.0
    for i in range(1, len(pts)):
        d = math.dist(pts[i-1], pts[i])
        if acc + d >= s:
            t = (s - acc) / d if d else 0.0
            if t < 1e-3 or t > 1 - 1e-3:
                return pts
            return pts[:i] + [(pts[i-1][0] + (pts[i][0]-pts[i-1][0])*t, pts[i-1][1] + (pts[i][1]-pts[i-1][1])*t)] + pts[i:]
        acc += d
    return pts


def solve(f, target, lo, hi):
    """Bisección: el x en [lo, hi] con f(x) = target (f creciente)."""
    for _ in range(50):
        mid = (lo + hi) / 2
        if f(mid) < target: lo = mid
        else: hi = mid
    return (lo + hi) / 2


def draft(m):
    q = (m["chest"] + EASE) / 4             # cuarto de contorno
    nw = m["neck"] / 6 + 0.5                # ancho de escote
    sx, sy = m["shoulder"] / 2, 4.5         # punto de hombro
    ad = m["chest"] / 4 + 1                 # profundidad de sisa
    L = m["back_length"]
    yoke_y = 10
    P = {}
    # canesú (medio, al doblez en centro espalda)
    P["Canesú"] = dict(poly=[(0, 2)] + quad((0, 2), (nw*0.7, 2), (nw, 0))[1:] + [(sx, sy), (sx-0.6, yoke_y+1), (0, yoke_y)],
                       grain="v", fold=True, cut="Cortar 2 (exterior + interior) al doblez", notches=[(sx-0.6, yoke_y+1)],
                       keys=dict(cb_neck=(0, 2), hnp=(nw, 0), sp=(sx, sy), arm_low=(sx-0.6, yoke_y+1), cb_low=(0, yoke_y)))
    # espalda (al doblez, +3 cm de pliegue). El pliegue vive en el canesú: el costado se retira 3 cm, así la espalda
    # mide q de ancho de la sisa al bajo (cae recta, sin vuelo) y solo arriba sobran los 3 cm que se pliegan.
    # Cintura: 1 cm menos en cada costado (camisa regular).
    qb, sup, wy = q - 3, 1.0, L * 0.56
    back_arm = cubic((sx-0.6, yoke_y+1), (sx-1.0, ad-4), (sx-1.2, ad+2), (qb, ad+2))
    P["Espalda"] = dict(poly=[(-3, yoke_y), (sx-0.6, yoke_y+1)] + back_arm[1:] + [(qb-sup, wy), (qb, L-7)] + quad((qb, L-7), (qb*0.6, L+0.5), (0, L+1))[1:] + [(-3, L+1)],
                        grain="v", fold=True, cut="Cortar 1 al doblez (pliegue 3 cm)", notches=[back_arm[len(back_arm)//2]],
                        keys=dict(cb_top=(-3, yoke_y), arm_top=(sx-0.6, yoke_y+1), underarm=(qb, ad+2), waist_side=(qb-sup, wy), side_low=(qb, L-7), cb_hem=(-3, L+1)))
    # delantero (medio) con tapeta 3.5 cm
    fnd = m["neck"] / 6 + 2
    front_arm = cubic((sx, sy+2.5), (sx-1.5, ad-8), (sx-3.0, ad+2), (q, ad+2))
    P["Delantero"] = dict(poly=[(0, fnd+2)] + quad((0, fnd+2), (nw*0.9, fnd+1.5), (nw, 2.5))[1:] + [(sx, sy+2.5)] + front_arm[1:]
                               + [(q-sup, wy), (q, L-7)] + quad((q, L-7), (q*0.55, L-1.5), (0, L-1))[1:] + [(-3.5, L-1), (-3.5, fnd+2)],
                          grain="v", cut="Cortar 2 (izq. y der.)", notches=[front_arm[len(front_arm)//2]],
                          marks=[("rect", (q*0.35, ad-7, 12, 14), "bolsillo")] + [("dot", (-1.75, fnd+3.5+i*9.5), None) for i in range(7)],
                          keys=dict(placket_neck=(-3.5, fnd+2), hnp=(nw, 2.5), sp=(sx, sy+2.5), underarm=(q, ad+2), waist_side=(q-sup, wy), side_low=(q, L-7),
                                    placket_hem=(-3.5, L-1), pocket=(q*0.35, ad-7)))
    # manga: copa plana de camisa
    # Copa: cada mitad se resuelve contra la longitud real de su curva (no la recta), para 1 cm de embebido en total:
    # la mitad trasera = canesú + espalda + 0,5 cm, la delantera = delantero + 0,5 cm. Copa asimétrica.
    ch = 13
    back_t = math.dist((sx, sy), (sx-0.6, yoke_y+1)) + length(back_arm) + CAP_EASE/2
    front_t = length(front_arm) + CAP_EASE/2
    hb = solve(lambda w: length(quad((0, ch), (w*0.55, 0.5), (w, 0))), back_t, 4, 60)
    hf = solve(lambda w: length(quad((0, ch), (w*0.55, 0.5), (w, 0))), front_t, 4, 60)
    W = hb + hf; c = W/2                    # ancho de la manga; el bajo se centra para que las costuras bajo manga midan igual
    sl = m["sleeve"] - CUFF_H - ch + 2       # largo de manga desde el punto del hombro: menos copa y puño, + 2 cm de blusado
    hem = m["wrist"] + 4 + 2*2.5            # + holgura + 2 pliegues
    # punto exacto donde acaba el canesú (medido desde arriba), para que el canesú y la espalda casen cada uno
    back_q = list(reversed(insert_at(list(reversed(quad((0, ch), (hb*0.55, 0.5), (hb, 0)))), math.dist((sx, sy), (sx-0.6, yoke_y+1)))))
    cap = back_q + quad((hb, 0), (hb + hf*0.45, 0.5), (W, ch))[1:]
    P["Manga"] = dict(poly=cap + [(c+hem/2, ch+sl), (c-hem/2, ch+sl)],
                      grain="v", cut="Cortar 2", notches=[(hb, 0), (hb*0.45, ch*0.35), (hb + hf*0.55, ch*0.35)],
                      marks=[("line", (c-hem/4+0.5, ch+sl, c-hem/4+0.5, ch+sl-13), "abertura")],
                      keys=dict(back_under=(0, ch), top=(hb, 0), front_under=(W, ch), hem_front=(c+hem/2, ch+sl), hem_back=(c-hem/2, ch+sl)))
    # pie de cuello y cuello (medios, al doblez CE)
    half = m["neck"] / 2
    P["Pie de cuello"] = dict(poly=quad((0, 3.5), (half*0.7, 3.6), (half+1.5, 2.0)) + [(half+1.5, 0.6)] + quad((half+1.5, 0.6), (half*0.7, 0.3), (0, 0))[1:],
                              grain="h", fold=True, cut="Cortar 2 + entretela", notches=[(half*0.5, 3.5)],
                              keys=dict(cb_bottom=(0, 3.5), end_bottom=(half+1.5, 2.0), end_top=(half+1.5, 0.6), cb_top=(0, 0), collar_end=(half+0.5, 0.45)))
    P["Cuello"] = dict(poly=quad((0, 4.5), (half*0.6, 4.6), (half+0.5, 4.0)) + [(half+2.5, -1.2), (half+0.3, -0.2)] + quad((half+0.3, -0.2), (half*0.6, 0), (0, 0))[1:],
                       grain="h", fold=True, cut="Cortar 2 + entretela", notches=[],
                       keys=dict(cb_bottom=(0, 4.5), end_bottom=(half+0.5, 4.0)))
    cw = m["wrist"] + 6
    P["Puño"] = dict(poly=[(0, 0), (cw, 0), (cw, CUFF_H), (0, CUFF_H)], grain="h", cut="Cortar 4 + entretela", notches=[(cw/2, 0)], keys=dict(top_a=(0, 0), top_b=(cw, 0)))
    P["Bolsillo"] = dict(poly=[(0, 0), (12, 0), (12, 12.5), (6, 14), (0, 12.5)], grain="v", cut="Cortar 1", notches=[])
    P["Tapeta manga"] = dict(poly=[(0, 0), (5, 0), (5, 14), (2.5, 16), (0, 14)], grain="v", cut="Cortar 2", notches=[])
    return P


def bbox(poly, pad=0):
    xs, ys = [p[0] for p in poly], [p[1] for p in poly]
    return min(xs)-pad, min(ys)-pad, max(xs)+pad, max(ys)+pad


def path(poly, dx=0, dy=0):
    return "M" + " L".join(f"{x+dx:.2f},{y+dy:.2f}" for x, y in poly) + " Z"


def piece_svg(name, pc, dx, dy, size):
    d = path(pc["poly"], dx, dy)
    x0, y0, x1, y1 = bbox(pc["poly"])
    cx, cy = (x0+x1)/2+dx, (y0+y1)/2+dy
    g = [f'<g class="piece">',
         # margen de costura: trazo grueso negro + blanco => línea de corte a 1 cm
         f'<path d="{d}" fill="none" stroke="#111" stroke-width="{2*SEAM+0.06}" stroke-linejoin="round"/>',
         f'<path d="{d}" fill="#fff" stroke="#fff" stroke-width="{2*SEAM-0.06}" stroke-linejoin="round"/>',
         f'<path d="{d}" fill="#fdf6d8" stroke="#111" stroke-width="0.06" stroke-dasharray="0.4 0.25"/>']
    h = min(y1-y0, x1-x0)
    if pc["grain"] == "v":
        L = (y1-y0)*0.45
        g.append(f'<path d="M{cx:.2f},{cy-L/2:.2f} V{cy+L/2:.2f} M{cx-0.5:.2f},{cy-L/2+0.9:.2f} L{cx:.2f},{cy-L/2:.2f} L{cx+0.5:.2f},{cy-L/2+0.9:.2f} M{cx-0.5:.2f},{cy+L/2-0.9:.2f} L{cx:.2f},{cy+L/2:.2f} L{cx+0.5:.2f},{cy+L/2-0.9:.2f}" stroke="#111" stroke-width="0.08" fill="none"/>')
    else:
        L = (x1-x0)*0.4
        g.append(f'<path d="M{cx-L/2:.2f},{cy:.2f} H{cx+L/2:.2f}" stroke="#111" stroke-width="0.08" marker-end="url(#a)" marker-start="url(#a)"/>')
    for nx, ny in pc["notches"]:
        g.append(f'<circle cx="{nx+dx:.2f}" cy="{ny+dy:.2f}" r="0.35" fill="#e0b400" stroke="#111" stroke-width="0.05"/>')
    for kind, v, label in pc.get("marks", []):
        if kind == "rect":
            g.append(f'<rect x="{v[0]+dx:.2f}" y="{v[1]+dy:.2f}" width="{v[2]}" height="{v[3]}" fill="none" stroke="#888" stroke-width="0.06" stroke-dasharray="0.6 0.3"/>')
        elif kind == "dot":
            g.append(f'<circle cx="{v[0]+dx:.2f}" cy="{v[1]+dy:.2f}" r="0.25" fill="#888"/>')
        elif kind == "line":
            g.append(f'<line x1="{v[0]+dx:.2f}" y1="{v[1]+dy:.2f}" x2="{v[2]+dx:.2f}" y2="{v[3]+dy:.2f}" stroke="#888" stroke-width="0.08"/>')
    if pc.get("fold"):
        g.append(f'<text x="{x0+dx-0.4:.2f}" y="{cy:.2f}" font-size="0.8" transform="rotate(-90 {x0+dx-0.4:.2f} {cy:.2f})" text-anchor="middle" fill="#c00">DOBLEZ / FOLD</text>')
    fs = max(0.7, min(1.6, h/9))
    ty = cy + (1.5*fs if pc["grain"] == "v" else -1.2*fs)
    tx = cx + (1.2*fs if pc["grain"] == "v" else 0)
    anchor = "start" if pc["grain"] == "v" else "middle"
    g.append(f'<text x="{tx:.2f}" y="{ty:.2f}" font-size="{fs:.2f}" font-weight="700" text-anchor="{anchor}">{name.upper()} · {size}</text>')
    g.append(f'<text x="{tx:.2f}" y="{ty+fs*1.1:.2f}" font-size="{fs*0.6:.2f}" text-anchor="{anchor}">{pc["cut"]}</text>')
    g.append("</g>")
    return "\n".join(g)


def doc(w, h, body, title):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w:.1f}cm" height="{h:.1f}cm" viewBox="0 0 {w:.2f} {h:.2f}" '
            f'font-family="Helvetica, Arial, sans-serif"><title>{title}</title>'
            '<defs><marker id="a" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse">'
            '<path d="M0,0 L10,5 L0,10 z"/></marker></defs>'
            f'<rect width="100%" height="100%" fill="#fff"/>{body}</svg>')


def shelf_pack(items, width, gap):
    """Colocación "skyline" (abajo-izquierda) por cajas envolventes, sin girar
    las piezas para respetar el hilo. items: (name, poly, copies)."""
    flat = [(name, poly) for name, poly, n in items for _ in range(n)]
    flat.sort(key=lambda it: -(bbox(it[1])[3]-bbox(it[1])[1]) * (bbox(it[1])[2]-bbox(it[1])[0]))
    sky = [(0.0, width, 0.0)]  # segmentos (x, ancho, altura)
    placed, top = [], 0.0
    for name, poly in flat:
        x0, y0, x1, y1 = bbox(poly, SEAM)
        w, h = x1-x0+gap, y1-y0+gap
        best = None
        for i, (sx, _, _) in enumerate(sky):
            if sx + w > width + 1e-6:
                break
            y, covered, j = 0.0, 0.0, i
            while covered < w and j < len(sky):
                y = max(y, sky[j][2]); covered = sky[j][0] + sky[j][1] - sx; j += 1
            if covered + 1e-6 < w:
                continue
            if best is None or (y + h, sx) < (best[0] + h, best[1]):
                best = (y, sx)
        y, sx = best
        placed.append((name, poly, sx - x0, y - y0))
        top = max(top, y + h - gap)
        new = []
        for (a, b, c) in sky:  # recortar segmentos tapados
            if a + b <= sx or a >= sx + w:
                new.append((a, b, c))
            else:
                if a < sx: new.append((a, sx - a, c))
                if a + b > sx + w: new.append((sx + w, a + b - sx - w, c))
        new.append((sx, w, y + h))
        new.sort()
        merged = []
        for seg in new:
            if merged and abs(merged[-1][2] - seg[2]) < 1e-6 and abs(merged[-1][0] + merged[-1][1] - seg[0]) < 1e-6:
                merged[-1] = (merged[-1][0], merged[-1][1] + seg[1], seg[2])
            else:
                merged.append(seg)
        sky = merged
    return placed, top


def main():
    os.makedirs(OUT, exist_ok=True)
    COPIES = {"Canesú": 2, "Espalda": 1, "Delantero": 2, "Manga": 2, "Pie de cuello": 2, "Cuello": 2, "Puño": 4, "Bolsillo": 1, "Tapeta manga": 2}
    summary = {}
    for size, m in SIZES.items():
        P = draft(m)
        # hoja de patrones 1:1 (una de cada pieza)
        placed, H = shelf_pack([(n, p["poly"], 1) for n, p in P.items()], 150, 4)
        body = "".join(piece_svg(n, P[n], dx+2, dy+5, size) for n, _, dx, dy in placed)
        hdr = (f'<text x="2" y="2.2" font-size="1.4" font-weight="700">Camisa básica · talla {size} · escala 1:1 (cm)</text>'
               f'<text x="2" y="3.6" font-size="0.8">Contorno pecho {m["chest"]} · cuello {m["neck"]} · largo espalda {m["back_length"]} · '
               f'hombros {m["shoulder"]} · manga {m["sleeve"]} · muñeca {m["wrist"]} · holgura {EASE} · margen costura {SEAM} cm (línea continua = corte, discontinua = costura)</text>'
               '<rect x="140" y="0.8" width="10" height="3" fill="none" stroke="#111" stroke-width="0.06"/><text x="145" y="2.7" font-size="0.8" text-anchor="middle">10 cm</text>')
        open(os.path.join(OUT, f"shirt_{size}.svg"), "w").write(doc(154, H+8, hdr+body, f"Camisa {size}"))
        # marcada: piezas reales x copias sobre tela de 150 cm
        mk, mh = shelf_pack([(n, P[n]["poly"], c) for n, c in COPIES.items()], 150, 1)
        used = sum(area(p) for _, p, _, _ in mk)
        util = used / (150 * mh)
        rects = "".join(f'<path d="{path(p, dx, dy+4)}" fill="hsl({(i*47)%360},60%,85%)" stroke="#333" stroke-width="0.12"/>'
                        f'<text x="{(bbox(p)[0]+bbox(p)[2])/2+dx:.1f}" y="{(bbox(p)[1]+bbox(p)[3])/2+dy+4:.1f}" font-size="{min(2, (bbox(p)[2]-bbox(p)[0])/len(n)*1.6):.2f}" text-anchor="middle">{n}</text>'
                        for i, (n, p, dx, dy) in enumerate(mk))
        mhdr = (f'<rect x="0" y="4" width="150" height="{mh:.1f}" fill="#f4f4f4" stroke="#111" stroke-width="0.3"/>'
                f'<text x="0" y="2.6" font-size="2.2" font-weight="700">Marcada talla {size}: tela 150 cm × {mh:.0f} cm · aprovechamiento {util*100:.0f}%</text>')
        open(os.path.join(OUT, f"marker_{size}.svg"), "w").write(doc(150, mh+6, mhdr+rects, f"Marcada {size}"))
        summary[size] = dict(fabric_cm=round(mh, 1), utilisation=round(util, 3))
    # escalado: delantero de todas las tallas superpuesto, alineado en CF/hombro
    cols = ["#1f77b4", "#2ca02c", "#111", "#ff7f0e", "#d62728"]
    body = ""
    for (size, m), c in zip(SIZES.items(), cols):
        poly = draft(m)["Delantero"]["poly"]
        body += f'<path d="{path(poly, 6, 4)}" fill="none" stroke="{c}" stroke-width="0.12"/>'
        x0, y0, x1, y1 = bbox(poly)
        body += f'<text x="{x1+6.3:.1f}" y="{y1+3.6:.1f}" font-size="1.1" fill="{c}">{size}</text>'
    body = '<text x="1" y="2" font-size="1.4" font-weight="700">Escalado del delantero XS–XL (1:1, cm)</text>' + body
    open(os.path.join(OUT, "grading_front.svg"), "w").write(doc(46, 90, body, "Escalado delantero"))
    json.dump(summary, open(os.path.join(OUT, "summary.json"), "w"), indent=1)
    print(summary)


if __name__ == "__main__":
    main()
