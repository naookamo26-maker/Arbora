#!/usr/bin/env python3
"""モミジの葉の画像（assets/surface/momiji-leaf.jpg・momiji-leaf-normal.jpg・momiji-leaf-rough.jpg）を計算で描く。

  pip install numpy scipy pillow
  python3 tools/make-momiji-leaf.py [出力先]

1枚に葉を4つ（2×2）並べる。どれも真上から見た葉で、葉柄の付く点から裂片の先へ主脈が掌状に走る。
- momiji-leaf.jpg：白に近い灰色の明暗と葉脈。葉の色は小枝ごとに 112-leaf-lod.js が掛ける。
- momiji-leaf-rough.jpg：G がつや。R は葉の中の色づきのずれ（0.5 が基準、明るいほど黄に、暗いほど赤に寄る）、B は枯れて茶色い所。
  R と B は 113-autumn.js の leafTint が、紅葉しているときだけ葉の色に掛ける。4つの葉で色の移り方が違う（TINTS）。
輪郭と鋸歯はメッシュで表す（アルファなし）。裂片の角度・長さ・幅と画像の範囲は 110-leaf-shapes.js の MAPLE・mapleUV と合わせる。
左上の葉の、左上の角は葉柄と小枝の色見本。
"""
import pathlib, sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree

CELL, SCALE = 512, 2
R = CELL * SCALE
OUT = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path(__file__).resolve().parent.parent / 'assets/surface'
LOBES = [(0, 1), (35, .92), (-35, .92), (73, .73), (-73, .73), (116, .40), (-116, .40)]   # 裂片の角度（度）と長さ
TINTS = ['even', 'tips', 'veins', 'withered']   # 一様に赤い、先が黄色い、葉脈に黄緑が残る、縁が枯れる


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def cells(rng, size):
    """不ぞろいな網目の線（0〜1）。size は目の大きさ"""
    n = int(1.7 * 1.4 / size ** 2 * 1.3)
    tree = cKDTree(rng.random((n, 2)) * R)
    y, x = np.mgrid[0:R, 0:R]
    d = tree.query(np.stack([x.ravel(), y.ravel()], 1).astype(np.float32), k=2, workers=-1)[0]
    gap = (d[:, 1] - d[:, 0]).reshape(R, R) / (size * R / 1.7)
    return np.exp(-(gap / .13) ** 2).astype(np.float32)


def leaf(seed):
    """葉1枚の、脈・面のふくらみ・むらと、裂片の中の位置（tip：付け根0〜先1、edge：中央0〜縁1、out：葉の外なら1）を返す"""
    rng = np.random.default_rng(seed)
    axis = (np.arange(R, dtype=np.float32) + .5) / R
    x, y = np.meshgrid((axis - .5) * 1.7, (1 - axis) * 1.4 - .28)
    soft = lambda size: gaussian_filter(rng.standard_normal((R, R)).astype(np.float32), size) * size * 3.5
    wander = soft(40)
    zero = lambda v=0: np.full((R, R), v, np.float32)
    best, vein, side, puff, tip, edge, out, lobe = zero(-9), zero(), zero(), zero(), zero(), zero(), zero(), zero()
    for k, (angle, length) in enumerate(LOBES):
        a = np.radians(angle)
        t, s = x * np.sin(a) + y * np.cos(a), x * np.cos(a) - y * np.sin(a)          # 裂片に沿う向き、横の向き
        s = s + .008 * np.sin(5 * t + seed + k)
        owner = np.cos(np.arctan2(s, t))                                             # この裂片に属するか
        width = .0062 * (1.1 - np.clip(t / length, 0, 1)) + .0016
        main = np.exp(-(s / width) ** 2) * step(-.02, .02, t) * (1 - step(length * .98, length * 1.05, t))
        # 側脈：主脈から斜めに出て、先へ向かって弓なりに曲がる。左右で互い違い、間隔は不ぞろい
        gap, r = .062 * length + .026, np.abs(s)
        phase = (t - .70 * r - 1.7 * r * r + .012 * wander) / gap + .4 * (s > 0)
        away = np.abs(phase - np.round(phase)) * gap
        rib = np.exp(-(away / (.0034 - .009 * np.clip(r, 0, .2))) ** 2) * step(.05, .22, t / length) * (1 - .6 * step(.02, .16, r))
        # 110 の mapleLeaf と同じ裂片の幅
        u = np.clip((t - .34 * length) / (.594 * length), 0, 1)
        half = .150 * length ** .5 * np.sin(np.pi * np.minimum(1, .30 + .70 * u)) ** .9 * (1 - .25 * u) + .012
        mine = owner > best
        side = np.where(mine, rib, side)
        puff = np.where(mine, -.5 * np.cos(2 * np.pi * phase) * step(.1, .3, t / length), puff)
        tip = np.where(mine, np.clip(t / length, 0, 1), tip)
        edge = np.where(mine, np.clip(r / half, 0, 1.3) * step(.25, .45, t / length), edge)
        out = np.where(mine, np.maximum(step(1.05, 1.22, r / half), step(1.01, 1.07, t / length)), out)
        lobe = np.where(mine, k, lobe)
        best = np.maximum(best, owner)
        vein = np.maximum(vein, main)
    return dict(vein=vein, side=side, puff=puff, tip=tip, edge=edge, out=out, lobe=lobe, net=cells(rng, .034), fine=cells(rng, .013),
                grit=soft(1.6), mid=soft(13), broad=soft(46), blot=soft(24))


def tint(kind, q):
    """葉の中の色づきのずれ（-1：赤い〜1：黄色い）と、枯れた所（0〜1）"""
    mottle = .16 * q['mid'] + .14 * q['blot']
    end = step(.90, 1.0, q['tip'])
    line = np.maximum(q['vein'], .7 * q['side'])
    glow = gaussian_filter(line, 7) * 2.4                                             # 脈のまわりににじむ
    dead = np.zeros_like(end)
    if kind == 'even':
        s = -.36 + .5 * mottle + .9 * end - .25 * line
    elif kind == 'tips':
        outer = gaussian_filter(np.array([0, .05, .05, .25, .25, .35, .35], np.float32)[q['lobe'].astype(int)], 40)
        s = -.42 + 1.20 * step(.30, 1.05, q['tip'] + .12 * q['edge'] + .05 * q['blot'] + outer) + .55 * mottle - .45 * line
    elif kind == 'veins':
        low = gaussian_filter(np.where(q['lobe'] >= 5, .55, 0).astype(np.float32), 40)
        s = -.62 + 1.0 * np.clip(glow, 0, 1) + .55 * q['net'] * step(-.6, .5, q['mid']) + .5 * line + low + .40 * mottle + .5 * end
    else:
        s = -.02 + .50 * np.clip(glow, 0, 1) + .38 * mottle + .25 * step(.4, .9, q['tip'])
        dead = step(.86, 1.08, .52 * q['edge'] + .50 * q['tip'] + .16 * q['mid'] + .10 * q['blot']) * step(.35, .6, q['tip'])
    # 遠目の粗い葉は、輪郭の外の画像まで使う。外側を葉の中の平均にそろえ、遠くで黄や茶が増えて見えないようにする
    s, inside = np.clip(s, -1, 1), 1 - q['out']
    even = lambda a: a * inside + (a * inside).sum() / inside.sum() * q['out']
    return even(s), even(dead)


def main():
    colors, normals, looks = [], [], []
    for k, kind in enumerate(TINTS):
        q = leaf(31 + 17 * k)
        vein, side, puff, net, fine = (q[n] for n in ('vein', 'side', 'puff', 'net', 'fine'))
        shift, dead = tint(kind, q)
        halo = np.clip(gaussian_filter(vein, 5) * 1.8 - vein, 0, 1)                    # 主脈の両脇は少し明るい
        value = .90 + .035 * q['broad'] + .025 * q['mid'] + .012 * q['grit'] + .030 * puff
        value = value * (1 - .34 * vein) * (1 - .20 * side) * (1 - .085 * net) * (1 - .05 * fine) * (1 + .05 * halo) * (1 - .30 * dead)
        color = np.repeat(value[..., None], 3, -1)
        height = -.45 * vein - .30 * side + .30 * puff + .02 * q['grit'] - .11 * net - .05 * fine + .10 * q['mid'] - .5 * dead
        height = gaussian_filter(height, 1.5)
        dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * 5.5
        dy = (np.roll(height, 1, 0) - np.roll(height, -1, 0)) * 5.5
        normal = np.stack([-dx, -dy, np.ones_like(dx)], -1)
        rough = .72 + .05 * q['mid'] + .03 * q['grit'] + .06 * vein + .05 * net + .25 * dead
        look = np.stack([.5 + .5 * shift, rough, dead], -1)
        if k == 0:
            n = int(R * .15)
            color[:n, :n] = (.62, .50, .44)
            normal[:n, :n] = (0, 0, 1)
            look[:n, :n] = (.25, .6, 0)
        colors.append(color); normals.append(normal); looks.append(look)
    sheet = lambda c: np.concatenate([np.concatenate(c[:2], 1), np.concatenate(c[2:], 1)], 0)
    shrink = lambda a, by: a.reshape(a.shape[0] // by, by, a.shape[1] // by, by, -1).mean((1, 3))
    to8 = lambda a: Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8), 'RGB')
    OUT.mkdir(parents=True, exist_ok=True)
    normal = shrink(sheet(normals), SCALE)
    normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
    to8(shrink(sheet(colors), SCALE)).save(OUT / 'momiji-leaf.jpg', quality=86)
    to8(normal * .5 + .5).save(OUT / 'momiji-leaf-normal.jpg', quality=85, subsampling=0)
    to8(shrink(sheet(looks), SCALE)).save(OUT / 'momiji-leaf-rough.jpg', quality=84, subsampling=0)


main()
