#!/usr/bin/env python3
"""モミジの葉の画像（assets/surface/momiji-leaf.jpg・momiji-leaf-normal.jpg・momiji-leaf-rough.jpg）を計算で描く。

  pip install numpy scipy pillow
  python3 tools/make-momiji-leaf.py [出力先]

1枚に葉を4つ（2×2）並べる。どれも真上から見た葉で、葉柄の付く点から裂片の先へ主脈が掌状に走る。
色は白に近い灰色で、葉の色は小枝ごとに 112-leaf-lod.js が掛ける。4つは色味が少しずつ違い、同じ小枝の中でも葉ごとに黄みや赤みが変わる。
輪郭と鋸歯はメッシュで表す（アルファなし）。裂片の角度・長さと画像の範囲は 110-leaf-shapes.js の MAPLE・mapleUV と合わせる。
左上の葉の、左上の角は葉柄と小枝の色見本。
"""
import pathlib, sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

CELL, SCALE = 512, 2
R = CELL * SCALE
OUT = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path(__file__).resolve().parent.parent / 'assets/surface'
LOBES = [(0, 1), (35, .92), (-35, .92), (73, .73), (-73, .73), (116, .40), (-116, .40)]   # 裂片の角度（度）と長さ
TONES = [(1, 1, 1), (1, .90, .84), (.95, 1, .92), (.90, .85, .92)]                             # 葉ごとの色味


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def leaf(seed):
    """葉1枚の、脈の濃さと高さ、面のむらを返す"""
    rng = np.random.default_rng(seed)
    axis = (np.arange(R, dtype=np.float32) + .5) / R
    x, y = np.meshgrid((axis - .5) * 1.7, (1 - axis) * 1.4 - .28)
    soft = lambda size: gaussian_filter(rng.standard_normal((R, R)).astype(np.float32), size) * size * 3.5
    best, vein, side = np.full((R, R), -9, np.float32), np.zeros((R, R), np.float32), np.zeros((R, R), np.float32)
    puff = np.zeros((R, R), np.float32)
    for angle, length in LOBES:
        a = np.radians(angle)
        t, s = x * np.sin(a) + y * np.cos(a), x * np.cos(a) - y * np.sin(a)          # 裂片に沿う向き、横の向き
        s = s + .010 * np.sin(5 * t + seed)
        owner = np.cos(np.arctan2(s, t))                                             # この裂片に属するか
        width = .0085 * (1.12 - np.clip(t / length, 0, 1)) + .0016
        main = np.exp(-(s / width) ** 2) * step(-.02, .02, t) * (1 - step(length * .98, length * 1.05, t))
        # 側脈：主脈から前へ斜めに出て、鋸歯へ向かう
        phase = (t - .62 * np.abs(s) - .012 * np.sign(s)) / (.075 * length + .040)
        away = np.abs(phase - np.round(phase)) * (.075 * length + .040)
        rib = np.exp(-(away / .0042) ** 2) * step(.14, .3, t / length) * (1 - step(.10, .24, np.abs(s)))
        ripple = np.cos(2 * np.pi * phase)                                           # 側脈の間がふくらむ
        mine = owner > best
        side, puff = np.where(mine, rib, side), np.where(mine, -.5 * ripple * step(.1, .3, t / length), puff)
        best = np.maximum(best, owner)
        vein = np.maximum(vein, main)
    net = np.abs(soft(5)) ; net = np.exp(-(net / .16) ** 2)                            # 細かな網目
    return vein, side, puff, net, soft(2), soft(46), soft(13)


def main():
    colors, normals, roughs = [], [], []
    for k, tone in enumerate(TONES):
        vein, side, puff, net, grit, broad, mid = leaf(31 + 17 * k)
        value = .885 + .018 * broad + .012 * mid + .006 * grit + .025 * puff - .025 * net * (1 - vein)
        value = value * (1 - .10 * side) + (.98 - value) * .62 * vein
        color = value[..., None] * np.array(tone, np.float32)
        # 縁や所々が先に色づく：わずかな色のずれ
        color = color * (1 + np.array([.012, -.022, -.014], np.float32) * np.clip(broad + .6 * mid, -1, 1)[..., None])
        height = -.55 * vein - .30 * side + .34 * puff + .02 * grit - .04 * net + .10 * mid
        height = gaussian_filter(height, 1.6)
        dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * 5.5
        dy = (np.roll(height, 1, 0) - np.roll(height, -1, 0)) * 5.5
        normal = np.stack([-dx, -dy, np.ones_like(dx)], -1)
        rough = .55 + .05 * mid + .03 * grit + .06 * vein + .05 * net
        if k == 0:
            n = int(R * .15)
            color[:n, :n] = (.62, .50, .44)
            normal[:n, :n] = (0, 0, 1)
            rough[:n, :n] = .6
        colors.append(color); normals.append(normal); roughs.append(np.repeat(rough[..., None], 3, -1))
    sheet = lambda c: np.concatenate([np.concatenate(c[:2], 1), np.concatenate(c[2:], 1)], 0)
    shrink = lambda a, by: a.reshape(a.shape[0] // by, by, a.shape[1] // by, by, -1).mean((1, 3))
    to8 = lambda a: Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8), 'RGB')
    OUT.mkdir(parents=True, exist_ok=True)
    normal = shrink(sheet(normals), SCALE)
    normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
    to8(shrink(sheet(colors), SCALE)).save(OUT / 'momiji-leaf.jpg', quality=88, subsampling=0)
    to8(normal * .5 + .5).save(OUT / 'momiji-leaf-normal.jpg', quality=88, subsampling=0)
    to8(shrink(sheet(roughs), SCALE * 2)).save(OUT / 'momiji-leaf-rough.jpg', quality=85)


main()
