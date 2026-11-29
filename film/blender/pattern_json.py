# Exports the tee's 2D pattern outlines (cm) from the same numbers as garment.py, for the HTML scenes.
import json, math, os
P = dict(HALF_W=31.0, LEN=70.0, ARM=23.0, NECK_W=10.0, NECK_DROP_F=9.0, NECK_DROP_B=2.0, RISE=3.0, SLV_LEN=25.0, CUFF=0.92)

def top_y(x, p, drop):
    ax = abs(x)
    if ax >= p['NECK_W']: return p['LEN'] + p['RISE'] * (p['HALF_W'] - ax) / (p['HALF_W'] - p['NECK_W'])
    t = ax / p['NECK_W']; return p['LEN'] + p['RISE'] - drop * math.sqrt(max(0, 1 - t * t))

def body(p, drop, n=48):
    # counter-clockwise from bottom-left: hem, right side, shoulder/neck top, left side
    W = p['HALF_W']; pts = [(-W, 0), (W, 0), (W, p['LEN'])]
    for k in range(n + 1):
        x = W - 2 * W * k / n; pts.append((x, top_y(x, p, drop)))
    pts.append((-W, 0)); return [(round(x, 2), round(y, 2)) for x, y in pts[:-1]]

def sleeve(p):
    c = 2 * p['ARM']; cw = c * p['CUFF']; L = p['SLV_LEN']
    # cap gently domed (drop shoulder: low cap), cuff straight
    pts = [(-cw / 2, 0), (cw / 2, 0), (c / 2, L)]
    for k in range(1, 24):
        t = k / 24; x = c / 2 - c * t; pts.append((x, L + 2.2 * math.sin(math.pi * t)))
    pts.append((-c / 2, L)); return [(round(x, 2), round(y, 2)) for x, y in pts]

def pattern(over):
    p = dict(P, **over)
    return {'front': body(p, p['NECK_DROP_F']), 'back': body(p, p['NECK_DROP_B']), 'sleeve': sleeve(p), 'p': p}

grade = {}
for i, s in enumerate(['XS', 'S', 'M', 'L', 'XL']):
    d = i - 2; grade[s] = pattern({'HALF_W': 31 + 2.5 * d, 'LEN': 70 + 1.5 * d, 'ARM': 23 + 0.8 * d, 'SLV_LEN': 25 + 0.6 * d, 'NECK_W': 10 + 0.3 * d})
out = {'A': pattern({}), 'H': pattern({'LEN': 62}), 'B': pattern({'LEN': 62, 'SLV_LEN': 20}), 'grade': grade}
dst = os.path.join(os.path.dirname(__file__), '..', 'video', 'assets', 'data', 'pattern.json')
json.dump(out, open(dst, 'w')); print('wrote', dst, {k: len(v['front']) for k, v in out.items() if k != 'grade'})
