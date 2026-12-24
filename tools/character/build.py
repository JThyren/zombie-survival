"""
Builds the runner's body from public-domain MakeHuman data:

    npm pack ara3d-data@1.4.0 && tar xzf ara3d-data-1.4.0.tgz
    python3 tools/character/build.py package/assets src/assets/runner

Writes runner.bin (one skinned mesh, three materials) and its textures.
Needs numpy and Pillow. The game itself never runs this.
"""
import io, json, struct, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from human import Human, triangles

ASSETS, OUT = sys.argv[1].rstrip('/') + '/', Path(sys.argv[2])
SIZE = 0.1075  # decimetres to metres, 1.88 m tall
SHAPE = {
    'macrodetails/caucasian-male-young': 1,
    'macrodetails/universal-male-young-maxmuscle-averageweight': 0.3,
    'macrodetails/universal-male-young-averagemuscle-minweight': 0.35,
    'macrodetails/proportions/male-young-averagemuscle-averageweight-idealproportions': 0.6,
}
h = Human(ASSETS, SHAPE)
unit = lambda v: v / np.maximum(1e-12, np.linalg.norm(v, axis=-1, keepdims=True))


# --- Relaxed fingers, half closed ---------------------------------------------------------
def rotate(axis, angle):
    x, y, z = axis
    c, s = np.cos(angle), np.sin(angle)
    k = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) * c + s * k + (1 - c) * np.outer(axis, axis)


def close_hands():
    moved = {}
    for side in 'LR':
        base = [h.joint(f'finger{f}-1.{side}') for f in range(2, 6)]
        out = unit(base[1] - h.joint(f'wrist.{side}'))
        across = unit((base[3] - base[0]) - out * np.dot(base[3] - base[0], out))
        # Curl towards the palm: the fingers' own slight bend at rest shows which way that is.
        tip = h.joint(f'finger3-3.{side}', 'tail') - h.joint(f'finger3-1.{side}')
        if np.dot(np.cross(across, out), tip) < 0:
            across = -across
        for f in range(2, 6):
            turn, shift = np.eye(3), np.zeros(3)
            for k, angle in enumerate((0.55, 0.75, 0.5), 1):
                at = turn @ h.joint(f'finger{f}-{k}.{side}') + shift
                more = rotate(across, angle + 0.08 * (f - 2))
                shift = more @ (shift - at) + at
                turn = more @ turn
                moved[f'finger{f}-{k}.{side}'] = (turn.copy(), shift.copy())
    v = np.zeros_like(h.v)
    for i, name in enumerate(h.names):
        turn, shift = moved.get(name, (np.eye(3), np.zeros(3)))
        v += h.w[:, i : i + 1] * (h.v @ turn.T + shift)
    return v


skeleton = {n: h.joint(n) for n in ['upperleg01.L', 'lowerleg01.L', 'foot.L', 'upperarm01.L', 'lowerarm01.L', 'wrist.L', 'neck01', 'head']}
clothes = h.proxy('outfit_male_casualsuit05')
shoes = h.proxy('shoes_shoes05')
eyes = h.proxy('eyes_low-poly')
floor = shoes['v'][:, 1].min()
h.v = close_hands()
# Only the head, neck and hands show.
skin = h.skin(hide=[clothes['dele'], shoes['dele']], regions=[0, 1, 6])


# --- Hood: a shell around the head that falls to the collar ----------------------------------
def hood():
    rows, cols = 15, 25
    # Height, half width, how far back, how far forward, and how far round it closes.
    ring = np.array([
        [5.55, 1.28, 1.22, 0.95, 0.93],
        [5.95, 1.02, 1.02, 0.86, 0.90],
        [6.35, 0.92, 1.02, 0.92, 0.84],
        [6.80, 0.93, 1.16, 1.08, 0.775],
        [7.25, 0.965, 1.28, 1.26, 0.745],
        [7.70, 0.965, 1.33, 1.44, 0.76],
        [8.10, 0.93, 1.29, 1.56, 0.83],
        [8.40, 0.80, 1.14, 1.54, 0.93],
        [8.60, 0.52, 0.82, 1.30, 1.0],
        [8.68, 0.02, 0.30, 0.75, 1.0],
    ])
    centre = np.array([0, 0, 0.55])
    neck, top = skeleton['neck01'][1], h.v[:13380, 1].max()
    ring[:, 0] = neck + (ring[:, 0] - 5.9) * (top - neck) / 2.5
    mid = neck + 0.4
    v = []
    for r in np.linspace(0, len(ring) - 1, rows):
        i = min(int(r), len(ring) - 2)
        y, wide, back, ahead, close = ring[i] + (ring[i + 1] - ring[i]) * (r - i)
        for a in np.linspace(-1, 1, cols):
            turn = a * close * np.pi
            c, s = np.cos(turn), np.sin(turn)
            deep = back if c > 0 else ahead
            # Slightly square, like cloth over a skull, with a few soft folds at the neck.
            p = np.array([s * wide, y, -c * deep])
            soft = np.exp(-((y - mid) / 0.5) ** 2)
            p[[0, 2]] *= 1 + 0.045 * soft * np.sin(turn * 7 + y * 2)
            p[1] += 0.05 * soft * np.sin(turn * 5 + 1)
            # The peak hangs down over the forehead.
            p[1] -= 0.42 * abs(a) ** 5 * np.clip((r - 4.5) / 2, 0, 1)
            v.append(p + centre)
    v = np.array(v)
    q, uv = [], []
    for i in range(rows):
        for j in range(cols):
            # Borrow the creased cloth of a sleeve.
            uv.append([0.375 + 0.1 * abs(j / (cols - 1) * 2 - 1), 1 - (0.4 + 0.11 * i / (rows - 1))])
    for i in range(rows - 1):
        for j in range(cols - 1):
            a = i * cols + j
            q.append([a, a + cols, a + cols + 1, a + 1])
    # The rim turns inwards, so the edge has some thickness.
    n = len(v)
    lip = []
    for j, d in ((0, 1), (cols - 1, -1)):
        start = len(v) + len(lip)
        for i in range(rows):
            p = v[i * cols + j]
            inner = v[i * cols + j + 2 * d]
            lip.append(p + unit(np.array([0, p[1], 0.55]) - p) * 0.13 + (inner - p) * 0.25)
            uv.append(uv[i * cols + j])
        for i in range(rows - 1):
            a, b = i * cols + j, (i + 1) * cols + j
            f = [a, start + i, start + i + 1, b]
            q.append(f if d > 0 else f[::-1])
    v = np.concatenate([v, np.array(lip)])
    w = np.zeros((len(v), len(h.names)))
    k = np.clip((v[:, 1] - neck + 0.2) / 0.9, 0, 1)
    k = k * k * (3 - 2 * k)
    w[:, h.names.index('head')] = k
    w[:, h.names.index('spine01')] = 1 - k
    q = np.array(q)
    return dict(v=v, w=w, q=q, qu=q, tri3=np.zeros(len(q), bool), uv=np.array(uv), meta={})


# --- Textures ----------------------------------------------------------------------------------
def picture(name):
    return Image.open(ASSETS + 'textures/' + name).convert('RGB')


def spread(image, mask, steps):
    """Grow the painted parts outwards, so no background shows at the seams."""
    a, m = np.asarray(image).astype(float), mask.astype(float)
    for _ in range(steps):
        total, count = np.zeros_like(a), np.zeros_like(m)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            total += np.roll(a * m[..., None], (dy, dx), (0, 1))
            count += np.roll(m, (dy, dx), (0, 1))
        new = (m == 0) & (count > 0)
        a[new] = total[new] / count[new][:, None]
        m[new] = 1
    a[m == 0] = a[m > 0].mean(0)
    return Image.fromarray(a.clip(0, 255).astype(np.uint8))


def dye():
    size = 1024
    a = np.asarray(picture('outfit_male_casualsuit05.jpg').resize((size, size), Image.LANCZOS)).astype(float) / 255
    y, x = np.mgrid[0:size, 0:size] / size
    light = a.mean(-1)
    jeans = (x < 0.595) & (y > 0.555)
    shirt = ((x > 0.575) & (x < 0.7) & (y < 0.305)) | ((x > 0.83) & (y > 0.25) & (y < 0.56)) | ((x < 0.21) & (y < 0.22) & (x < 0.17)) | ((x > 0.6) & (x < 0.8) & (y > 0.555) & (y < 0.63))
    painted = light > 0.09
    out = np.zeros_like(a)
    # A waxed rain shell in a burnt orange; seams stay darker.
    cloth = np.clip(light / 0.275, 0.35, 1.25)[..., None]
    out[:] = np.array([0.60, 0.17, 0.055]) * cloth**1.5
    # Reflective tape across the back and round the sleeves.
    tape = (x > 0.0) & (x < 0.24) & (np.abs(y - 0.395) < 0.0075)
    tape |= (x > 0.3) & (x < 0.57) & (np.abs((y - 0.36) - (x - 0.42) * 0.42) < 0.0065)
    tape |= (x > 0.57) & (x < 0.84) & (np.abs((y - 0.385) + (x - 0.70) * 0.42) < 0.0065)
    out[tape] = np.array([0.74, 0.76, 0.78])
    out[jeans] = (np.array([0.085, 0.09, 0.105]) * (0.5 + 1.5 * light[..., None]))[jeans]
    out[shirt] = np.array([0.075, 0.078, 0.085])
    mask = painted | shirt | tape
    mask = np.asarray(Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3))) > 0
    return spread(Image.fromarray((out.clip(0, 1) * 255).astype(np.uint8)), mask, 14), tape & mask


def save(image, name, quality):
    image.save(OUT / name, 'WEBP', quality=quality, method=6)
    print(name, image.size, (OUT / name).stat().st_size)


OUT.mkdir(parents=True, exist_ok=True)
cloth_map, tape = dye()
save(cloth_map, 'cloth.webp', 80)
save(picture('outfit_male_casualsuit05_normal.jpg').resize((1024, 1024), Image.LANCZOS), 'cloth-normal.webp', 82)
save(picture('outfit_shoes05.jpg').resize((512, 512), Image.LANCZOS), 'shoes.webp', 80)
face = picture('skin_young_caucasian_male.jpg').resize((1024, 1024), Image.LANCZOS)
# Eyes go in a corner of the skin that nothing uses.
used = triangles(skin)
covered = Image.new('L', face.size, 0)
draw = ImageDraw.Draw(covered)
for tri in used['uv'][used['idx']]:
    draw.polygon([(u * 1024, (1 - v) * 1024) for u, v in tri], fill=255)
covered = covered.filter(ImageFilter.MaxFilter(9))
face = Image.composite(face, Image.new('RGB', face.size, (204, 156, 128)), covered)
CORNER = (0.0, 0.0, 0.11)
eye = picture('eyes_brown.png').resize((int(1024 * CORNER[2]),) * 2, Image.LANCZOS)
face.paste(eye, (int(1024 * CORNER[0]), 1024 - int(1024 * CORNER[1]) - eye.size[1]))
eyes['uv'] = eyes['uv'] * CORNER[2] + CORNER[:2]
save(face, 'skin.webp', 82)

# --- Bones ----------------------------------------------------------------------------------------
BONES = ['pelvis', 'spine', 'chest', 'neck', 'head']
for s in 'LR':
    BONES += [b + s for b in ('collar', 'armA', 'armB', 'foreA', 'foreB', 'hand', 'thighA', 'thighB', 'shin', 'foot', 'toe')]
OWN = {'root': 'pelvis', 'spine05': 'pelvis', 'spine04': 'spine', 'spine03': 'spine', 'spine02': 'chest', 'spine01': 'chest', 'neck01': 'neck', 'neck02': 'neck', 'neck03': 'neck', 'head': 'head'}
for s in 'LR':
    OWN |= {f'pelvis.{s}': 'pelvis', f'clavicle.{s}': 'collar' + s, f'shoulder01.{s}': 'collar' + s, f'upperarm01.{s}': 'armA' + s, f'upperarm02.{s}': 'armB' + s,
            f'lowerarm01.{s}': 'foreA' + s, f'lowerarm02.{s}': 'foreB' + s, f'wrist.{s}': 'hand' + s, f'upperleg01.{s}': 'thighA' + s, f'upperleg02.{s}': 'thighB' + s,
            f'lowerleg01.{s}': 'shin' + s, f'lowerleg02.{s}': 'shin' + s, f'foot.{s}': 'foot' + s}
    OWN |= {f'toe{t}-1.{s}': 'toe' + s for t in range(1, 6)}
gather = np.zeros((len(h.names), len(BONES)))
for i, name in enumerate(h.names):
    at = name
    while at not in OWN:
        at = h.parent[at]
    gather[i, BONES.index(OWN[at])] = 1

place = lambda p: (np.asarray(p) - [0, floor, 0]) * SIZE
parts = [('cloth', [clothes, hood()]), ('skin', [skin, eyes]), ('shoes', [shoes])]
P, N, U, I, W, X, groups = [], [], [], [], [], [], []
count = 0
start = 0
for name, meshes in parts:
    begin = start
    for mesh in meshes:
        t = triangles(mesh)
        w = t['w'] @ gather
        best = np.argsort(-w, 1)[:, :4]
        value = np.take_along_axis(w, best, 1)
        value = np.round(value / value.sum(1, keepdims=True) * 255).astype(int)
        value[:, 0] += 255 - value.sum(1)
        P.append(place(t['v'])); N.append(t['n']); U.append(t['uv']); W.append(value); I.append(best); X.append(t['idx'] + count)
        count += len(t['v'])
        start += t['idx'].size
    groups.append([name, begin, start - begin])
P, N, U, I, W, X = (np.concatenate(a) for a in (P, N, U, I, W, X))
low, high = P.min(0), P.max(0)
print(len(P), 'vertices', len(X), 'triangles', low.round(3), high.round(3))
blobs = [
    ((P - low) / (high - low) * 65535).round().astype('<u2'),
    (N * 127).round().astype('i1'),
    (np.clip(U, 0, 1) * 65535).round().astype('<u2'),
    I.astype('u1'), W.astype('u1'), X.astype('<u2'),
]
head = {
    'vertices': len(P), 'indices': int(X.size), 'low': low.round(5).tolist(), 'high': high.round(5).tolist(), 'groups': groups, 'bones': BONES,
    'joints': {n.replace('.L', ''): place(p).round(4).tolist() for n, p in skeleton.items()},
}
text = json.dumps(head, separators=(',', ':')).encode()
text += b' ' * (-len(text) % 4)
data = struct.pack('<I', len(text)) + text
for b in blobs:
    raw = b.tobytes()
    data += raw + b'\0' * (-len(raw) % 4)
(OUT / 'runner.bin').write_bytes(data)
print('runner.bin', len(data), head['joints'])
