#!/usr/bin/env python3
"""モミジの老木の樹皮画像（assets/bark/momiji-basecolor.jpg・momiji-normal.jpg・momiji-orm.jpg）を計算で描く。

  pip install numpy scipy pillow
  python3 tools/make-momiji-bark.py [出力先]

1枚は実寸 0.8m 四方で、上下左右がつながる。横が幹の周方向、縦が成長方向（画像の上が枝先側）。
淡い灰褐色のなめらかな樹皮に、浅く短い縦の裂け目が並ぶ。裂け目の間は低くうねり、所々に横のしわと、灰白色の地衣類が付く。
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


def cracks(u, v, columns, rows, seed, share):
    """縦に短く続く裂け目。列ごとに位置をずらし、途切れ途切れに並べる。溝の深さ（0〜1）と、両脇の盛り上がりを返す"""
    rng = np.random.default_rng(seed)
    offset, jitter = rng.random((columns, 1)), rng.random((columns, rows, 5)).astype(np.float32)
    depth, lip = np.zeros_like(u), np.zeros_like(u)
    x = u * columns
    for near in (-1, 0, 1):
        c = (np.floor(x).astype(np.int32) + near)
        y = v * rows + offset[c % columns, 0]
        for down in (-1, 0, 1):
            r = np.floor(y).astype(np.int32) + down
            q = jitter[c % columns, r % rows]
            t = (y - r - .5 - .5 * (q[..., 1] - .5)) / (.34 + .5 * q[..., 2])                    # 長さの向き（-1〜1）
            d = (x - c - .5 - .8 * (q[..., 0] - .5) - .10 * np.sin(3 * t + 9 * q[..., 3])) / columns * METRES
            body = np.clip(1 - t * t, 0, 1) * (q[..., 4] < share)
            width = .0007 + .0016 * q[..., 3] * body
            depth = np.maximum(depth, np.exp(-(d / width) ** 2) * np.sqrt(body) * (.35 + .65 * q[..., 3]))
            lip = np.maximum(lip, np.exp(-((np.abs(d) - 2.1 * width) / (1.5 * width)) ** 2) * body * q[..., 3])
    return depth.astype(np.float32), lip.astype(np.float32)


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
    wu = u + .010 * n(7, 5, 1) + .0042 * n(24, 14, 2) + .0016 * n(70, 48, 3) + .0006 * n(190, 150, 4)
    wv = v + .016 * n(6, 6, 5) + .0040 * n(26, 24, 6)
    big, mid, fine = n(3, 2, 21), n(12, 7, 22), n(34, 22, 23)
    grit = n(150, 130, 25) + .7 * n(256, 256, 26)
    fibre = .6 * n(150, 14, 27) + .5 * n(256, 30, 28)                            # 縦のすじ
    fold = n(10, 90, 29) * step(-.1, .5, n(4, 9, 30))                            # 横のしわ
    # 縦の裂け目は、多い所と少ない所がある
    deep, rim = cracks(wu, wv, 46, 11, 11, .62)
    thin, edge = cracks(wu + .31, wv + .17, 104, 17, 12, .55)
    dense = step(-.45, .35, n(5, 3, 33))
    deep, rim, thin = deep * (.45 + .55 * dense), rim * (.45 + .55 * dense), thin * (.35 + .5 * dense)
    crust = lichen(u, v, 70, 51) * (1 - deep) * .8
    dots = lenticels(420, 41) * (1 - deep) * .6

    # 高さ（m）
    height = .0050 * n(8, 4, 34) + .0016 * mid + .0011 * n(24, 9, 35) + .0010 * fold + .0009 * rim - .0030 * deep - .0011 * thin + .0004 * edge
    height += .00030 * fibre + .00020 * grit + .0006 * dots + .0004 * crust * (1 + .8 * grit)
    blur = lambda a, metres: gaussian_filter(a, metres / METRES * R, mode='wrap')

    # 色（sRGB 0〜1）
    t = np.clip(.52 + .24 * big + .22 * mid + .12 * fine + .12 * fibre + .12 * grit + .10 * fold, 0, 1)[..., None]
    color = np.array([.430, .392, .342], np.float32) + np.array([.225, .212, .190], np.float32) * t
    sunk = np.clip((blur(height, .007) - height) / .004, 0, 1)
    for amount, tone in [
            (.30 * step(.0, .8, n(5, 4, 36) + .4 * fine), (.60, .485, .375)),      # 赤みのある褐色の帯
            (.26 * step(.1, .9, n(6, 5, 37) - .3 * fine), (.44, .455, .385)),      # 日陰側の緑がかったくすみ
            (.50 * crust, (.690, .690, .630)), (.45 * dots, (.590, .500, .410)),
            (.62 * deep + .30 * thin + .25 * sunk, (.215, .180, .150))]:
        color = color + (np.asarray(tone, np.float32) - color) * np.clip(amount, 0, 1)[..., None]

    ao = np.clip(1 - .55 * sunk - .45 * deep - .15 * thin, .2, 1)
    rough = np.clip(.78 + .05 * grit + .12 * deep + .05 * crust, 0, 1)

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
