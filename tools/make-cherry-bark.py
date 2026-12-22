#!/usr/bin/env python3
"""サクラの老木の樹皮画像（assets/bark/sakura-basecolor.jpg・sakura-normal.png・sakura-orm.png）を計算で描く。

  pip install numpy scipy pillow
  mkdir /tmp/bark && for f in basecolor.jpg normal.png; do git show 807723f:assets/bark/sakura-$f > /tmp/bark/sakura-$f; done
  python3 tools/make-cherry-bark.py /tmp/bark [出力先]

1枚は実寸 0.8m 四方で、上下左右がつながる。横が幹の周方向、縦が成長方向（画像の上が枝先側）。
縦長の板が不ぞろいに重なり、間の溝は暗く、剥がれた跡は赤褐色になる。色・法線・遮蔽・粗さを同じ高さから作る。
板の表面の細かな割れと繊維は、以前の樹皮画像（上の git show で取り出す）を90度回して使う。
若い樹皮と皮目は、この画像をもとに 099-young-bark.js がアプリの中で作るので、ここには描かない。
"""
import pathlib, sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree

SIZE, SCALE, METRES = 1024, 2, .8
R = SIZE * SCALE
SOURCE = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else pathlib.Path(__file__).resolve().parent.parent / 'assets/bark'


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def noise(u, v, fu, fv, seed):
    """周期つきのグラディエントノイズ。fu・fv は1枚あたりの山の数（整数）"""
    angle = np.random.default_rng(seed).random((fv, fu)) * 2 * np.pi
    gx, gy = np.cos(angle).astype(np.float32), np.sin(angle).astype(np.float32)
    x, y = u * fu, v * fv
    i, j = np.floor(x).astype(np.int32), np.floor(y).astype(np.int32)
    fx, fy = x - i, y - j
    a, b = [t * t * t * (t * (t * 6 - 15) + 10) for t in (fx, fy)]
    out = 0
    for di, wx in ((0, 1 - a), (1, a)):
        for dj, wy in ((0, 1 - b), (1, b)):
            g = (j + dj) % fv, (i + di) % fu
            out = out + wx * wy * (gx[g] * (fx - di) + gy[g] * (fy - dj))
    return (out * 1.6).astype(np.float32)


def plates(u, v, half_width, half_length, spacing, seed):
    """縦長の板。一番近い板と2番目の板の距離の差（0 が境目）、板の乱数、板の中の縦の位置を返す"""
    rng = np.random.default_rng(seed)
    aspect = half_length / half_width
    columns, rows = round(METRES / spacing), max(2, round(METRES / spacing / aspect))
    x, y = np.meshgrid(np.arange(columns), np.arange(rows))
    px = ((x + (y % 2) * .5 + .5 + (rng.random(x.shape) - .5) * .95) / columns % 1).ravel()
    py = ((y + .5 + (rng.random(x.shape) - .5) * 1.1) / rows % 1).ravel()
    dice = rng.random((px.size, 4)).astype(np.float32)
    # 縦を縮めた空間で近い板を探す。周期は箱の大きさで表す
    tree = cKDTree(np.c_[px * METRES, py * METRES / aspect], boxsize=[METRES, METRES / aspect])
    where = np.c_[(u % 1).ravel() * METRES, (v % 1).ravel() * METRES / aspect]
    where = np.minimum(where, [METRES * (1 - 1e-9), METRES / aspect * (1 - 1e-9)])
    near = min(8, px.size)
    dist, ids = tree.query(where, k=near, workers=-1)
    dist = dist / half_width - .35 * dice[ids, 0]
    order = np.argpartition(dist, 1, axis=1)[:, :2]
    pair = np.take_along_axis(dist, order, 1)
    first = order[np.arange(len(order)), pair.argmin(1)]
    owner = ids[np.arange(len(ids)), first]
    along = (v.ravel() - py[owner] + .5) % 1 - .5
    shape = u.shape
    return (np.abs(pair[:, 1] - pair[:, 0]) * .5).reshape(shape).astype(np.float32), \
        dice[owner].reshape(*shape, 4), (along * METRES / half_length).reshape(shape).astype(np.float32)


def surface_detail():
    """以前の画像を90度回し、大きなむらを除いた細かな明暗と法線の傾きを返す"""
    read = lambda name: np.asarray(Image.open(SOURCE / name).convert('RGB').resize((R, R), Image.LANCZOS), np.float32) / 255
    color, normal = np.rot90(read('sakura-basecolor.jpg')), np.rot90(read('sakura-normal.png')) * 2 - 1
    wide = np.stack([gaussian_filter(color[..., c], 26, mode='wrap') for c in range(3)], -1)
    # 画像を左へ90度回すと、右向きは上向きに、上向きは左向きになる
    return color / wide, -normal[..., 1], normal[..., 0]


def main():
    tint, lean_u, lean_v = surface_detail()
    axis = (np.arange(R, dtype=np.float32) + .5) / R
    u, v = np.meshgrid(axis, axis)
    n = lambda fu, fv, seed: noise(u, v, fu, fv, seed)
    # 板の輪郭は大きく波打たせ、細かく欠けさせる
    wu = u + .019 * n(10, 6, 1) + .0070 * n(34, 24, 2) + .0036 * n(90, 70, 3) + .0014 * n(230, 190, 6)
    wv = v + .034 * n(8, 7, 4) + .0140 * n(34, 26, 5) + .0045 * n(100, 80, 7)
    edge, dice, along = plates(wu, wv, .030, .105, .050, 11)
    big, mid = n(3, 2, 21), n(14, 10, 22)
    edge = edge * (.62 + .85 * step(-.4, .5, n(6, 5, 23)))
    fade = .45 + .55 * step(-.35, .35, n(5, 4, 24))
    grit = n(118, 118, 25) + .7 * n(256, 256, 26)
    fibre = n(150, 9, 27) + .6 * n(330, 22, 28)
    body = step(0, .075, edge)
    groove = (1 - step(0, .045 + .06 * dice[..., 2], edge)) * fade
    chip, bits, chip_along = plates(wu, wv, .0155, .055, .025, 12)

    # 高さ（m）。板ごとに厚みと傾きを変え、上に薄い剥がれを重ねる
    height = body * (.0120 * (.45 + .55 * dice[..., 0]) * fade + .0075 * (dice[..., 1] - .4) + .0052 * along * (dice[..., 2] - .3))
    height += step(0, .11, chip) * (.0015 + .0036 * (bits[..., 1] - .4) - .0020 * chip_along)
    height += .00025 * fibre + .0016 * n(24, 24, 29) + .0006 * grit

    # 色（sRGB 0〜1）：灰色の板、剥がれた跡の赤褐色、暗い溝、乾いて明るい縁
    t = np.clip(.36 + .36 * dice[..., 0] + .36 * (bits[..., 1] - .5) + .30 * big + .20 * fibre + .16 * grit, 0, 1)
    color = np.stack([.262 + .235 * t, .238 + .222 * t, .216 + .210 * t], -1)
    fresh = .40 * step(.76, .86, 1 - dice[..., 1]) + .42 * step(.82, .94, bits[..., 2]) * (1 - step(.3, .6, bits[..., 1]))
    fresh = np.minimum(.42, fresh) * (.6 + .6 * step(-.2, .4, big + .5 * mid))
    layers = [(fresh, (.455, .300, .215)), (.34 * (1 - step(0, .05, chip)), (.12, .095, .075)),
              (.74 * groove, (.175, .120, .092)), (.24 * step(.10, .17, edge) * (1 - step(.17, .30, edge)), (.63, .56, .50))]
    for amount, tone in layers:
        color += (np.array(tone, np.float32) - color) * amount[..., None]

    color *= np.clip(tint, .25, 2.2) ** .92

    # 遮蔽は、ならした高さより低い所ほど暗くする
    blur = lambda a, metres: gaussian_filter(a, metres / METRES * R, mode='wrap')
    sunk = np.clip((blur(height, .008) - height) / .008, 0, 1) * .6 + np.clip((blur(height, .022) - height) / .014, 0, 1) * .5
    ao = np.clip(1 - .62 * sunk - .20 * groove, .25, 1)
    rough = np.clip(.86 + .05 * grit + .07 * groove - .06 * step(.1, .2, edge) * dice[..., 0], 0, 1)

    # 法線（OpenGL 形式）。画像の上が +V
    pitch = 2 * METRES / R
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / pitch
    dy = (np.roll(height, 1, 0) - np.roll(height, -1, 0)) / pitch
    normal = np.stack([-dx + 1.5 * lean_u, -dy + 1.5 * lean_v, np.ones_like(dx) * 1.15], -1)
    normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
    shrink = lambda a: a.reshape(SIZE, SCALE, SIZE, SCALE, -1).mean((1, 3))
    normal = shrink(normal)
    normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
    to8 = lambda a: Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8), 'RGB')
    OUT.mkdir(parents=True, exist_ok=True)
    to8(shrink(color)).save(OUT / 'sakura-basecolor.jpg', quality=92, subsampling=0)
    to8(normal * .5 + .5).save(OUT / 'sakura-normal.png', optimize=True)
    to8(shrink(np.stack([ao, rough, np.zeros_like(ao)], -1))).save(OUT / 'sakura-orm.png', optimize=True)


main()
