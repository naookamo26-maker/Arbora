#!/usr/bin/env python3
"""ケヤキの老木の樹皮画像（assets/bark/keyaki-basecolor.jpg・keyaki-normal.png・keyaki-orm.png）を計算で描く。

  pip install numpy scipy pillow
  python3 tools/make-keyaki-bark.py [出力先]

1枚は実寸 0.8m 四方で、上下左右がつながる。横が幹の周方向、縦が成長方向（画像の上が枝先側）。
灰褐色の薄い鱗片（2〜5cm）が全面に重なり、縁がわずかに浮く。所々で片がはがれ、下の層が見える。
はがれたばかりの所は明るい橙褐色で小さく散らばり、時間がたつほど灰色へ戻る。灰白色の地衣類が薄く付く。色・法線・遮蔽・粗さを同じ高さから作る。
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
    # 成木の樹皮は、2〜5cmの薄い鱗片が全面に重なる。はがれたばかりの所は小さく散らばる
    wu, wv = wu + .0022 * n(46, 40, 61) + .0009 * n(130, 120, 62), wv + .0026 * n(44, 40, 63) + .0010 * n(130, 120, 64)
    edge, mine, other, dice = flakes(wu, wv, .030, 1.25, (6, 5), 11, .55)      # 外側の片
    seam, below, beside, bits = flakes(wu + .3, wv + .4, .015, 1.15, (8, 6), 31)   # 片の中の細かな割れ
    big, mid = n(3, 2, 21), n(13, 10, 22)
    wrinkle = (n(16, 120, 23) + .6 * n(40, 220, 24)) * .55 + .7 * n(60, 90, 32)
    grit = n(118, 118, 25) + .7 * n(256, 256, 26)

    peeled, peer = mine > .962, other > .962                              # 外側の片がはがれた所
    worn = (mine > .72) & ~peeled                                          # はがれて時間がたち、灰色へ戻った所
    deep = peeled & (dice[..., 0] > .35)
    level = mine * .0012 + dice[..., 2] * .0026                            # 片ごとの高さの違い
    lip = np.exp(-edge / .0032) * (.35 + .9 * dice[..., 1])                 # 縁は浮いて反る
    gap = np.exp(-(edge / .0011) ** 2) * (.12 + .88 * step(-.3, .4, n(18, 15, 27)))
    fine = np.exp(-(seam / .0008) ** 2) * step(.05, .55, n(11, 9, 28)) * (1 - gap)
    rim = np.where(~peeled, np.exp(-((edge - .0022) / .0013) ** 2), 0) * (.3 + .7 * dice[..., 1])
    shade = np.where(peeled & ~peer, np.exp(-edge / .0022), 0)             # 残った片の下の影
    groove = np.maximum(shade, .85 * gap + .4 * fine)
    crust = lichen(u, v, 110, 51) * (1 - groove) * np.where(peeled, .1, .8)
    dots = lenticels(1500, 41) * (1 - groove) * np.where(peeled, 0, .7)

    # 高さ（m）
    height = np.where(peeled, -.0030 - .0008 * dice[..., 2], level - .0009 * worn)
    height = height + np.where(peeled, 0, lip * .0021) - .0019 * gap - .0006 * fine + .0008 * dots
    height += np.where(peeled, .5, 1) * (.00042 * wrinkle + .00026 * grit) + .0014 * n(24, 20, 28) + .0050 * n(9, 6, 33) + .0005 * crust * (1 + .8 * grit)

    blur = lambda a, metres: gaussian_filter(a, metres / METRES * R, mode='wrap')

    # 色（sRGB 0〜1）
    t = np.clip(.52 + .27 * (dice[..., 2] - .5) + .20 * big + .22 * mid + .18 * wrinkle + .16 * grit, 0, 1)[..., None]
    color = np.array([.372, .350, .322], np.float32) + np.array([.245, .232, .214], np.float32) * t
    age = step(.2, 1, dice[..., 1])                                        # はがれてからの時間
    fresh = np.where(deep, .95 - .5 * age, np.where(peeled, .5, np.where(worn, .16, 0))) * np.clip(.9 + .25 * mid + .12 * grit, 0, 1.1)
    warm = .5 + .5 * mid + .3 * grit
    layers = [(fresh, np.stack([.600 + .07 * warm, .425 + .07 * warm, .290 + .05 * warm], -1)),
              (.6 * dots, (.560, .450, .345)), (.5 * crust, (.620, .630, .575)),
              (.34 * rim * (1 - groove), (.66, .63, .58)), (.27 * groove + .42 * np.clip((blur(height, .008) - height) / .005, 0, 1), (.205, .175, .148)),
              (.10 * step(0, .8, -big - .5 * n(6, 3, 29)), (.17, .17, .15))]
    for amount, tone in layers:
        color = color + (np.asarray(tone, np.float32) - color) * amount[..., None]

    sunk = np.clip((blur(height, .006) - height) / .006, 0, 1) * .6 + np.clip((blur(height, .020) - height) / .012, 0, 1) * .4
    ao = np.clip(1 - .85 * sunk - .30 * groove, .18, 1)
    rough = np.clip(.80 + .05 * grit + .10 * groove - .06 * peeled + .05 * dots, 0, 1)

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
