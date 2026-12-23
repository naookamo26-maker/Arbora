#!/usr/bin/env python3
"""ケヤキの老木の樹皮画像（assets/bark/keyaki-basecolor.jpg・keyaki-normal.png・keyaki-orm.png）を計算で描く。

  pip install numpy scipy pillow
  python3 tools/make-keyaki-bark.py [出力先]

1枚は実寸 0.8m 四方で、上下左右がつながる。横が幹の周方向、縦が成長方向（画像の上が枝先側）。
なめらかな灰色の地に、横に長い小さな皮目が並ぶ。外側の薄い片が不規則にはがれ、下の層が見える。
はがれる所は何か所かに寄り、間には広いなめらかな面が残る。はがれたばかりの所は橙褐色で、時間がたつほど灰色へ戻り、
縁の段も目立たなくなる。灰白色の地衣類が薄く付く。色・法線・遮蔽・粗さを同じ高さから作る。
若い樹皮は、この画像をもとに 099-young-bark.js がアプリの中で作る。
"""
import pathlib, sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree

SIZE, SCALE, METRES = 1024, 2, .8
R = SIZE * SCALE
OUT = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path(__file__).resolve().parent.parent / 'assets/bark'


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


def flakes(u, v, spacing, aspect, patch, seed, loose=.75):
    """不規則な片。境目までの距離（m）と、一番近い片・2番目の片の、はがれやすさ（0〜1。順位でそろえる）と乱数を返す。
    loose が小さいほど、はがれる片が一か所にまとまる"""
    rng = np.random.default_rng(seed)
    columns, rows = round(METRES / spacing), round(METRES / spacing / aspect)
    x, y = np.meshgrid(np.arange(columns), np.arange(rows))
    px = ((x + (y % 2) * .5 + rng.random(x.shape)) / columns % 1).ravel()
    py = ((y + rng.random(x.shape)) / rows % 1).ravel()
    dice = rng.random((px.size, 3)).astype(np.float32)
    # 近くの片は、まとまってはがれる
    score = loose * dice[:, 0] + noise(px, py, *patch, seed + 1)
    shed = (np.argsort(np.argsort(score)) / score.size).astype(np.float32)
    tree = cKDTree(np.c_[px * METRES, py * METRES / aspect], boxsize=[METRES, METRES / aspect])
    where = np.c_[(u % 1).ravel(), (v % 1).ravel()] * (1 - 1e-7) * [METRES, METRES / aspect]
    dist, ids = tree.query(where, k=7, workers=-1)
    dist = dist - spacing * .55 * dice[ids, 1]
    order = np.argsort(dist, axis=1)[:, :2]
    pair, near = np.take_along_axis(dist, order, 1), np.take_along_axis(ids, order, 1)
    shape = u.shape
    return ((pair[:, 1] - pair[:, 0]) * .5).reshape(shape).astype(np.float32), \
        shed[near[:, 0]].reshape(shape), shed[near[:, 1]].reshape(shape), dice[near[:, 0]].reshape(*shape, 3)


def lenticels(count, seed):
    """横に長い小さな皮目。盛り上がりの量を返す（端はつながる）"""
    rng, out = np.random.default_rng(seed), np.zeros((R, R), np.float32)
    pixel = METRES / R
    for cx, cy, size, tall, power in rng.random((count, 5)):
        a, b = (.0022 + .0060 * size ** 2.6) / pixel, (.0013 + .0009 * tall) / pixel
        w, h = int(a * 1.4) + 2, int(b * 1.4) + 2
        x, y = np.meshgrid(np.arange(-w, w + 1), np.arange(-h, h + 1))
        dot = (1 - step(.45, 1.25, (x / a) ** 2 + (y / b) ** 2)) * (.5 + .5 * power)
        at = np.ix_((int(cy * R) + y[:, 0]) % R, (int(cx * R) + x[0]) % R)
        out[at] = np.maximum(out[at], dot)
    return out


def lichen(u, v, count, seed):
    """灰白色の地衣類。大小の丸い斑が寄り集まり、縁は細かくほつれる。濃さ（0〜1）を返す"""
    rng, out = np.random.default_rng(seed), np.zeros((R, R), np.float32)
    pixel, cx, cy = METRES / R, 0, 0
    fray = noise(u, v, 60, 60, seed + 1) + .7 * noise(u, v, 150, 150, seed + 2)
    for k in range(count):
        if k % 7 == 0:
            cx, cy = rng.random(2)                                         # 群れの中心
        a = (.0035 + .017 * rng.random() ** 3) / pixel
        x0, y0 = int((cx + .035 * rng.normal()) * R), int((cy + .05 * rng.normal()) * R)
        w = int(a * 1.6) + 2
        x, y = np.meshgrid(np.arange(-w, w + 1), np.arange(-w, w + 1))
        at = np.ix_((y0 + y[:, 0]) % R, (x0 + x[0]) % R)
        d = np.hypot(x, y * .9) / a + .30 * fray[at]
        out[at] = np.maximum(out[at], (1 - step(.72, 1.0, d)) * (.55 + .45 * step(.2, .8, d)) * (.5 + .5 * rng.random()))
    return out


def main():
    axis = (np.arange(R, dtype=np.float32) + .5) / R
    u, v = np.meshgrid(axis, axis)
    n = lambda fu, fv, seed: noise(u, v, fu, fv, seed)
    wu = u + .021 * n(9, 7, 1) + .0080 * n(30, 24, 2) + .0030 * n(84, 70, 3) + .0010 * n(220, 200, 4)
    wv = v + .024 * n(8, 7, 5) + .0090 * n(30, 24, 6) + .0032 * n(90, 74, 7) + .0010 * n(220, 200, 8)
    edge, mine, other, dice = flakes(wu, wv, .040, 1.7, (3, 2), 11, .16)       # 外側の片
    seam, below, beside, bits = flakes(wu + .3, wv + .4, .030, 1.3, (8, 6), 31)   # 下の層の小さな片
    big, mid = n(3, 2, 21), n(13, 10, 22)
    wrinkle = (n(16, 170, 23) + .6 * n(40, 300, 24)) * (.35 + .9 * step(-.4, .5, n(9, 7, 30))) + .5 * n(60, 110, 32)
    grit = n(118, 118, 25) + .7 * n(256, 256, 26)

    peeled, peer = mine > .765, other > .765                               # 外側の片がはがれた所
    deep, deeper = peeled & (below > .62), beside > .62                    # 下の層もはがれた所
    heal = np.where(peeled, .35 + .65 * dice[..., 0], 1)                   # 古いはがれ跡ほど、縁の段が低い
    curl = np.where(~peeled & peer, np.exp(-edge / .010), 0)               # 残った片の縁は浮いて反り、厚みが見える
    rim = np.where(~peeled & peer, np.exp(-edge / .0018), 0) + np.where(peeled & ~deep & deeper, .5 * np.exp(-seam / .0016), 0)
    crack = np.where(~peeled & ~peer, (1 - step(.0002, .0016, edge)) * step(.0, .5, n(7, 6, 27)), 0)
    shade = np.where(peeled & ~peer, heal * np.exp(-edge / .0026), 0)      # 浮いた片の下の影。縁から奥へ薄れる
    shade = np.maximum(shade, np.where(deep & ~deeper, .6 * (1 - step(0, .0024, seam)), 0))
    groove = np.maximum(shade, .6 * crack)
    crust = lichen(u, v, 150, 51) * (1 - groove) * np.where(peeled, .15, 1)
    dots = lenticels(4600, 41) * (1 - groove) * np.where(deep, .15, np.where(peeled, .6, 1))

    # 高さ（m）
    height = np.where(peeled, heal * (-.0050 - .0030 * dice[..., 2]), 0) - .0030 * deep - .0026 * crack
    height = height + curl * .0052 * (.3 + 1.1 * dice[..., 2]) + .0015 * dots
    height += np.where(deep, .5, 1) * (.00040 * wrinkle + .00022 * grit) + .0016 * n(24, 20, 28) + .0050 * n(9, 6, 33) + .0006 * crust * (1 + .8 * grit)

    blur = lambda a, metres: gaussian_filter(a, metres / METRES * R, mode='wrap')

    # 色（sRGB 0〜1）
    t = np.clip(.50 + .16 * (dice[..., 2] - .5) + .20 * big + .20 * mid + .14 * wrinkle + .12 * grit, 0, 1)[..., None]
    color = np.array([.392, .374, .345], np.float32) + np.array([.225, .214, .200], np.float32) * t
    age = step(.35, 1, bits[..., 2])                                       # はがれてからの時間
    fresh = np.where(deep, .84 - .52 * age, np.where(peeled, .40 - .30 * age, 0)) * np.clip(.88 + .3 * mid + .1 * grit, 0, 1.15)
    warm = .5 + .5 * mid + .2 * grit
    layers = [(fresh, np.stack([.505 + .07 * warm, .360 + .06 * warm, .248 + .05 * warm], -1)),
              (.85 * dots, (.590, .455, .330)), (.62 * crust, (.640, .655, .590)),
              (.40 * rim * (1 - groove), (.60, .56, .50)), (.46 * groove + .30 * np.clip((blur(height, .012) - height) / .008, 0, 1), (.205, .170, .140)),
              (.10 * step(0, .8, -big - .5 * n(6, 3, 29)), (.17, .17, .15))]
    for amount, tone in layers:
        color = color + (np.asarray(tone, np.float32) - color) * amount[..., None]

    sunk = np.clip((blur(height, .006) - height) / .006, 0, 1) * .6 + np.clip((blur(height, .020) - height) / .012, 0, 1) * .4
    ao = np.clip(1 - .85 * sunk - .30 * groove, .18, 1)
    rough = np.clip(.80 + .05 * grit + .10 * groove - .07 * deep + .05 * dots, 0, 1)

    # 法線（OpenGL 形式）。画像の上が +V
    pitch = 2 * METRES / R
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / pitch
    dy = (np.roll(height, 1, 0) - np.roll(height, -1, 0)) / pitch
    normal = np.stack([-dx, -dy, np.ones_like(dx) * .85], -1)
    normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
    shrink = lambda a: a.reshape(SIZE, SCALE, SIZE, SCALE, -1).mean((1, 3))
    normal = shrink(normal)
    normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
    to8 = lambda a: Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8), 'RGB')
    OUT.mkdir(parents=True, exist_ok=True)
    to8(shrink(color)).save(OUT / 'keyaki-basecolor.jpg', quality=92, subsampling=0)
    to8(normal * .5 + .5).save(OUT / 'keyaki-normal.png')
    to8(shrink(np.stack([ao, rough, np.zeros_like(ao)], -1))).save(OUT / 'keyaki-orm.png')
    print('はがれた面', round(float(peeled.mean()), 3), '橙褐色の面', round(float(deep.mean()), 3), '平均色', (color.mean((0, 1)) * 255).round())


main()
