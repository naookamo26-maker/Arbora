#!/usr/bin/env python3
"""モミジの老木の樹皮画像（assets/bark/momiji-basecolor.jpg・momiji-normal.jpg・momiji-orm.jpg）を計算で描く。

  pip install numpy scipy pillow
  python3 tools/make-momiji-bark.py [出力先]

1枚は実寸 0.8m 四方で、上下左右がつながる。横が幹の周方向、縦が成長方向（画像の上が枝先側）。
淡い灰褐色の樹皮で、なめらかな帯と、縦に浅く割れた帯が幹に沿って並ぶ。割れた帯には細かな縦じわが寄り、
割れ目は細く浅く、底に明るい黄土色の新しい樹皮が見える。所々に、横へ走る短い節の輪（古い芽の跡）、点の皮目、灰白の地衣類が付く。
色・法線・遮蔽・粗さを同じ高さから作る。若い樹皮は、この画像をもとに 099-young-bark.js がアプリの中で作る。
"""
import pathlib, sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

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


def cells(u, v, columns, rows, seed, uneven):
    """縦に長い面の並び（周期つきのボロノイ）。いちばん近い境までの距離（列の幅が1）と、面・隣の面ごとの乱数3つを返す"""
    seeds = np.random.default_rng(seed).random((rows, columns, 6)).astype(np.float32)
    x, y = u * columns, v * rows
    i, j = np.floor(x).astype(np.int32), np.floor(y).astype(np.int32)
    first, second = np.full_like(u, 9), np.full_like(u, 9)
    own, other = np.zeros(u.shape + (3,), np.float32), np.zeros(u.shape + (3,), np.float32)
    for dj in (-2, -1, 0, 1, 2):
        for di in (-1, 0, 1):
            q = seeds[(j + dj) % rows, (i + di) % columns]
            d = np.hypot(x - i - di - q[..., 0], y - j - dj - q[..., 1]) - uneven * q[..., 2]
            near = d < first
            next_ = ~near & (d < second)
            other = np.where(near[..., None], own, np.where(next_[..., None], q[..., 3:], other))
            second = np.where(near, first, np.where(next_, d, second))
            own, first = np.where(near[..., None], q[..., 3:], own), np.where(near, d, first)
    return (second - first) * .5, own, other


def upright(gap):
    """面の境のうち、縦に走る所だけを1にする。横に渡る境まで割れ目にすると、網目に見える"""
    dx = gaussian_filter(np.roll(gap, -2, 1) - np.roll(gap, 2, 1), 5, mode='wrap')
    dy = gaussian_filter(np.roll(gap, -2, 0) - np.roll(gap, 2, 0), 5, mode='wrap')
    side = gaussian_filter(np.abs(dx), 6, mode='wrap')
    across = gaussian_filter(np.abs(dy), 6, mode='wrap')
    return step(.80, .96, side / (np.hypot(side, across) + 1e-9))


def rings(count, seed, wave):
    """節の輪：横に走る、ふちの立った短いしわ。二重の盛り上がりと、間の溝の濃さを返す"""
    rng = np.random.default_rng(seed)
    ridge, groove = np.zeros((R, R), np.float32), np.zeros((R, R), np.float32)
    pixel = METRES / R
    for cx, cy, size, bend, thick, power in rng.random((count, 6)):
        half, t = .014 + .046 * size ** 1.5, .0020 + .0013 * thick
        w, h = int(half * 1.3 / pixel) + 2, int(.022 / pixel)
        x, y = np.meshgrid(np.arange(-w, w + 1), np.arange(-h, h + 1))
        at = np.ix_((int(cy * R) + y[:, 0]) % R, (int(cx * R) + x[0]) % R)
        s = x * pixel / half
        d = y * pixel + .0032 * wave[at] + .012 * (bend - .5) * s * s
        body = (1 - step(.60, 1.15, np.abs(s) + .15 * wave[at])) * (.4 + .6 * power)
        lips = np.maximum(np.exp(-((d - t) / (.62 * t)) ** 2), .75 * np.exp(-((d + t) / (.70 * t)) ** 2))
        ridge[at] = np.maximum(ridge[at], body * lips)
        groove[at] = np.maximum(groove[at], body * np.exp(-(d / (.42 * t)) ** 2))
    return ridge, groove


def lenticels(count, seed):
    """点のような小さな皮目。盛り上がりの量を返す（端はつながる）"""
    rng, out = np.random.default_rng(seed), np.zeros((R, R), np.float32)
    pixel = METRES / R
    for cx, cy, size, tall, power in rng.random((count, 5)):
        a, b = (.0012 + .0018 * size ** 2) / pixel, (.0013 + .0014 * tall) / pixel
        w, h = int(a * 1.4) + 2, int(b * 1.4) + 2
        x, y = np.meshgrid(np.arange(-w, w + 1), np.arange(-h, h + 1))
        dot = (1 - step(.45, 1.25, (x / a) ** 2 + (y / b) ** 2)) * (.5 + .5 * power)
        at = np.ix_((int(cy * R) + y[:, 0]) % R, (int(cx * R) + x[0]) % R)
        out[at] = np.maximum(out[at], dot)
    return out


def lichen(u, v, count, seed, size=1):
    """灰白の地衣類。大小の丸い斑が寄り集まり、縁は細かくほつれる。濃さ（0〜1）を返す"""
    rng, out = np.random.default_rng(seed), np.zeros((R, R), np.float32)
    pixel, cx, cy = METRES / R, 0, 0
    fray = noise(u, v, 60, 60, seed + 1) + .7 * noise(u, v, 150, 150, seed + 2)
    for k in range(count):
        if k % 7 == 0:
            cx, cy = rng.random(2)                                         # 群れの中心
        a = size * (.0035 + .017 * rng.random() ** 3) / pixel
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
    wu = u + .010 * n(7, 5, 1) + .0042 * n(24, 14, 2) + .0016 * n(70, 48, 3) + .0006 * n(190, 150, 4)
    wv = v + .016 * n(6, 6, 5) + .0040 * n(26, 24, 6)
    big, mid, fine = n(2, 2, 21), n(12, 9, 22), n(38, 26, 23)
    grit = n(150, 130, 25) + .7 * n(256, 256, 26)
    streak, fibre = n(96, 13, 27), n(256, 42, 28)                                # 縦のすじと、細かな縦じわ
    # 割れた帯（1）と、なめらかな帯（0）。帯は幹に沿って縦に長い
    rough_ = step(.16, .78, .52 + .95 * n(6, 1, 31) + .34 * n(15, 3, 32))
    # 縦の割れ目は、細長い面の境に入る。所々で途切れる
    gap, face, beside = cells(wu + .0035 * streak, wv, 22, 3, 11, .5)
    gap *= METRES / 22
    broken = (face[..., 0] * 17.3 + beside[..., 0] * 31.7) % 1
    open_ = upright(gap) * step(.18, .66, .5 * broken + .6 * rough_ + .45 * n(19, 11, 33) - .14)
    width = .0006 + .0009 * open_ * (.5 + face[..., 1])
    deep = (1 - step(.15, 1, (gap + .0005 * fine) / width)) * open_
    gap, scale, _ = cells(wu, wv, 58, 13, 12, .55)
    thin = upright(gap) * (1 - step(.0001, .0013, gap * METRES / 58 + .0002 * grit)) * step(.10, .75, rough_ + .5 * (scale[..., 2] - .4))
    ridge, groove = rings(26, 13, n(40, 6, 34) + .4 * fine)
    dots = lenticels(700, 41) * (1 - deep) * (1 - .6 * rough_)
    crust = np.maximum(lichen(u, v, 60, 51), lichen(u, v, 16, 57, 2.1)) * .85

    # 高さ（m）
    plate = (scale[..., 0] - .5) * rough_                                        # 小さな面ごとの、わずかな段差
    height = -.0019 * deep - .0012 * thin + .0012 * plate * (1 - deep)
    height += .0019 * streak * (.30 + .70 * rough_) + .0012 * fibre * (.28 + .72 * rough_) + .0009 * fine * (.4 + .6 * rough_) + .00040 * grit
    height = height * (1 - .5 * ridge) + .0018 * ridge - .0010 * groove
    height += .0028 * n(5, 3, 35) + .0012 * mid + .0008 * dots + .0005 * crust * (1 + .8 * grit)
    blur = lambda a, metres: gaussian_filter(a, metres / METRES * R, mode='wrap')

    # 色（sRGB 0〜1）
    t = np.clip(.52 + .10 * big + .15 * mid + .16 * streak + .16 * fibre * (.4 + .6 * rough_) + .06 * grit + .05 * fine + .12 * plate, 0, 1)[..., None]
    color = np.array([.335, .298, .252], np.float32) + np.array([.262, .246, .222], np.float32) * t
    sunk = np.clip((blur(height, .006) - height) / .0035, 0, 1)
    for amount, tone in [
            (.42 * (1 - rough_) * (.7 + .5 * mid), (.505, .452, .382)),           # なめらかな帯は淡い
            (.36 * step(.05, .55, n(4, 2, 36) + .3 * mid), (.435, .424, .388)),   # 灰白の斑
            (.55 * dots, (.505, .435, .350)), (.32 * ridge, (.505, .445, .370)), (.8 * crust, (.690, .695, .650)),
            (np.maximum(.22 * thin, .28 * groove) + .16 * sunk * (1 - deep), (.135, .104, .079)),
            (.62 * step(.35, 1, deep) * (1 - crust), (.560, .455, .335))]:   # 割れ目の底は、新しい樹皮の明るい黄土色
        color = color + (np.asarray(tone, np.float32) - color) * np.clip(amount, 0, 1)[..., None]

    ao = np.clip(1 - .3 * sunk - .15 * deep - .14 * thin - .3 * groove, .2, 1)
    rough = np.clip(.80 + .05 * grit + .10 * deep + .06 * crust, 0, 1)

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
    to8(shrink(color)).save(OUT / 'momiji-basecolor.jpg', quality=90, subsampling=0)
    to8(normal * .5 + .5).save(OUT / 'momiji-normal.jpg', quality=90, subsampling=0)
    to8(shrink(np.stack([ao, rough, np.zeros_like(ao)], -1))).save(OUT / 'momiji-orm.jpg', quality=88, subsampling=0)
    print('平均色', (color.mean((0, 1)) * 255).round())


main()
