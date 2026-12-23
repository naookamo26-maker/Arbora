#!/usr/bin/env python3
"""スギの老木の樹皮画像（assets/bark/sugi-basecolor.jpg・sugi-normal.png・sugi-orm.png）を計算で描く。
同じ高さを粗くした表を src/js/086-bark-pattern.js の CEDAR_HEIGHT へ書き込み、幹の面の凹凸を画像の帯に合わせる。

  pip install numpy scipy pillow
  python3 tools/make-cedar-bark.py [出力先]

1枚は実寸 0.9m 四方で、上下左右がつながる。横が幹の周方向、縦が成長方向（画像の上が梢側）。
縦に長い薄い帯が何枚も重なる。帯の上の端は幹に付いたまま、下の端は細くなって浮く。帯の間には赤褐色の新しい層が見える。
マツのような横の割れや板は作らない。色・法線・遮蔽・粗さは同じ高さから作る。
若い樹皮は、この画像をもとに 099-young-bark.js がアプリの中で作るので、ここには描かない。
"""
import base64, pathlib, re, sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

SIZE, SCALE, METRES = 1024, 2, .9
R = SIZE * SCALE
STRIPS = 760        # 帯の枚数
GROOVES = 105       # 縦に走る深い裂け目の数
LAYERS = 2600       # 地の層の細いささくれの数
ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets/bark'
GRID = 96, 64       # 幹の面の凹凸に使う高さの表（横、縦）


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


def scatter(count, aspect, seed):
    """縦を縮めた空間で互いに離れた点。候補から一番遠いものを選ぶ"""
    rng, chosen = np.random.default_rng(seed), []
    for _ in range(count):
        p = rng.random((12, 2))
        if chosen:
            d = np.abs(p[:, None] - np.array(chosen)[None])
            d = np.minimum(d, 1 - d)
            p = p[np.argmax(((d * [1, 1 / aspect]) ** 2).sum(-1).min(1))]
        else:
            p = p[0]
        chosen.append(p)
    return np.array(chosen), rng.random((count, 6))


def main():
    axis = (np.arange(R, dtype=np.float32) + .5) / R
    u, v = np.meshgrid(axis, axis)
    n = lambda fu, fv, seed: noise(u, v, fu, fv, seed)
    sway = (.010 * n(7, 3, 1) + .0035 * n(30, 12, 2)) * METRES      # 筋のゆるい蛇行（m）
    ragged = .0016 * n(70, 34, 3) + .0009 * n(170, 90, 4)            # 縁の欠け（m）
    fibre = n(210, 9, 5) + .65 * n(430, 17, 6)
    big, mid = n(3, 1, 7), n(14, 5, 8)
    pixel = METRES / R

    height = np.full((R, R), -1., np.float32)
    owner = np.full((R, R), -1, np.int32)
    inside = np.zeros((R, R), np.float32)
    along = np.zeros((R, R), np.float32)
    side = np.zeros((R, R), np.float32)

    def paint(centre, half_length, half_width, thick, tilt, bow, key):
        """帯を1枚描く。t は下の端 0 から上の端 1"""
        rows = np.arange(int((centre[1] * METRES - half_length) / pixel) - 6, int((centre[1] * METRES + half_length) / pixel) + 6)
        reach = half_width + .014
        cols = np.arange(int((centre[0] * METRES - reach) / pixel), int((centre[0] * METRES + reach) / pixel) + 1)
        at = np.ix_(rows % R, cols % R)
        t = .5 - ((rows + .5) * pixel - centre[1] * METRES)[:, None] / (2 * half_length)
        b = ((cols + .5) * pixel - centre[0] * METRES)[None] + sway[at] + bow * half_width * np.sin((2 * t - 1) * 2.3 + key)
        low = np.maximum(0, t + .02 * np.sin(b / half_width * 5 + key * 7))
        width = half_width * np.minimum(1, low / .15) ** .55 * (1 - .30 * t) + ragged[at]
        edge = np.where((t > 0) & (t < 1), width - np.abs(b), -1)
        lift = thick * (1 - step(.55, 1., t)) + .0075 * (1 - np.clip(t, 0, 1)) ** 5 + .0020 * (1 - np.clip(b / np.maximum(width, 1e-4), -1, 1) ** 2) + tilt * b
        h = lift * step(0, .0022, edge)
        top = (edge > 0) & (h > height[at])
        for a, x in ((height, h), (owner, np.full_like(h, key)), (inside, edge), (along, np.broadcast_to(t, h.shape)), (side, b)):
            a[at] = np.where(top, x, a[at])

    # 地の層：細いささくれ
    spots, dice = scatter(700, 6, 11)
    rng = np.random.default_rng(12)
    spots = np.r_[spots, rng.random((LAYERS - 700, 2))]
    dice = np.r_[dice, rng.random((LAYERS - 700, 6))]
    for k in range(LAYERS):
        d = dice[k]
        paint(spots[k], .035 + .055 * d[0], .0045 + .0060 * d[1], .0006 + .0026 * d[2] - .0042, .0, .3, k)
    base, base_owner, base_edge = height.copy(), owner.copy(), inside.copy()
    base = np.maximum(base, -.004)
    height[:] = np.maximum(height, -.004)
    # 上の帯
    spots, wide = scatter(STRIPS, 14, 21)
    for k in np.argsort(wide[:, 2]):
        d = wide[k]
        paint(spots[k], .17 + .25 * d[1], .0070 + .0105 * d[0], .0035 + .0085 * d[2], .05 * (d[4] - .5), .22, LAYERS + k)
    strip = owner >= LAYERS
    pick = np.where(strip, owner - LAYERS, 0)
    s = wide[pick].astype(np.float32)
    g = dice[np.maximum(base_owner, 0)].astype(np.float32)

    # 帯の中の縦の裂け目と、縦に続く太い筋
    slit = step(.42, .66, noise(u + s[..., 5] * .37, v + s[..., 3] * .61, 74, 5, 31)) * strip
    rib = n(13, 1, 33) + .5 * n(24, 2, 34)
    # 幹を縦に走る深い裂け目。1本ずつ、両端を細くして描く
    groove = np.zeros((R, R), np.float32)
    spots, dice = scatter(GROOVES, 9, 41)
    for k in range(GROOVES):
        d = dice[k]
        half, width, reach = .10 + .26 * d[0] ** 1.5, .0012 + .0046 * d[1] ** 1.6, .024
        rows = np.arange(int((spots[k, 1] * METRES - half) / pixel), int((spots[k, 1] * METRES + half) / pixel))
        cols = np.arange(int((spots[k, 0] * METRES - reach) / pixel), int((spots[k, 0] * METRES + reach) / pixel) + 1)
        at = np.ix_(rows % R, cols % R)
        t = (((rows + .5) * pixel - spots[k, 1] * METRES) / half)[:, None]
        bend = .0035 * np.sin(4.2 * t + 6.3 * d[2]) + .0016 * np.sin(11 * t + 6.3 * d[3])
        b = np.abs(((cols + .5) * pixel - spots[k, 0] * METRES)[None] + sway[at] + bend) + .45 * ragged[at]
        w = width * np.clip(1 - np.abs(t), 0, 1) ** .55
        groove[at] = np.maximum(groove[at], (1 - step(.25, 1.25, b / np.maximum(w, 1e-5))) * (.55 + .45 * d[4]) * step(0, .3, 1 - np.abs(t)))
    height += .0009 * fibre + .0042 * rib - .0034 * slit - .0105 * groove

    # 色（sRGB 0〜1）：地は赤褐色、帯は風化した灰褐色。若い帯ほど赤みが残る
    t = np.clip(.50 + .35 * (g[..., 1] - .5) + .22 * mid + .20 * big + .14 * fibre, 0, 1)
    red = np.stack([.330 + .235 * t, .188 + .152 * t, .128 + .102 * t], -1)
    red *= (1 - .32 * (1 - step(0, .0018, base_edge)))[..., None]
    t = np.clip(.46 + .55 * (s[..., 3] - .5) + .22 * big + .15 * mid + .22 * fibre + .10 * (1 - step(0, .35, along)), 0, 1)
    color = np.stack([.250 + .265 * t, .212 + .240 * t, .180 + .212 * t], -1)
    fresh = (1 - step(.10, .85, .55 * s[..., 2] + .45 * s[..., 3] + .30 * mid)) * .62
    rust = np.stack([.300 + .215 * t, .190 + .170 * t, .137 + .130 * t], -1)
    color += (rust - color) * fresh[..., None]
    lip = 1 - step(.0005, .0034, inside)
    for amount, tone in ((.30 * lip, (.58, .49, .41)), (.60 * slit, (.215, .132, .094)), (.62 * groove, (.235, .128, .086))):
        color += (np.array(tone, np.float32) - color) * amount[..., None]
    color = np.where(strip[..., None], color, red)

    blur = lambda a, metres: gaussian_filter(a, metres / METRES * R, mode='wrap')
    sunk = np.clip((blur(height, .0035) - height) / .0040, 0, 1) * .62 + np.clip((blur(height, .011) - height) / .0085, 0, 1) * .55
    ao = np.clip(1 - .72 * sunk, .22, 1)
    color *= 1.10 * (.60 + .40 * ao)[..., None]
    rough = np.clip(.88 + .05 * fibre * .5 + .06 * slit - .05 * lip, 0, 1)

    # 法線（OpenGL 形式）。画像の上が +V
    pitch = 2 * METRES / R
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / pitch
    dy = (np.roll(height, 1, 0) - np.roll(height, -1, 0)) / pitch
    normal = np.stack([-dx, -dy, np.ones_like(dx) * 1.1], -1)
    normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
    shrink = lambda a: a.reshape(SIZE, SCALE, SIZE, SCALE, -1).mean((1, 3))
    normal = shrink(normal)
    normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
    to8 = lambda a: Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8))
    OUT.mkdir(parents=True, exist_ok=True)
    to8(shrink(color)).save(OUT / 'sugi-basecolor.jpg', quality=92, subsampling=0)
    to8(normal * .5 + .5).save(OUT / 'sugi-normal.png', optimize=True)
    to8(shrink(np.stack([ao, rough, np.zeros_like(ao)], -1))).save(OUT / 'sugi-orm.png', optimize=True)

    # 帯の中の細かな繊維は画像に任せ、帯そのものの高低差だけを表にする
    w, h = GRID
    coarse = gaussian_filter(height, (R / h * .45, R / w * .45), mode='wrap')
    rows, cols = [((np.arange(k) + .5) * R / k).astype(int) for k in (h, w)]
    coarse = coarse[np.ix_(rows, cols)]
    lo, hi = np.percentile(coarse, [.5, 99.5])
    table = base64.b64encode(np.uint8(np.clip((coarse - lo) / (hi - lo), 0, 1) * 255 + .5).tobytes()).decode()
    if len(sys.argv) < 2:
        path = ROOT / 'src/js/086-bark-pattern.js'
        text, count = re.subn(r"(const CEDAR_HEIGHT = \{ w: )\d+, h: \d+, data: '[^']*'", rf"\g<1>{w}, h: {h}, data: '{table}'", path.read_text())
        assert count == 1
        path.write_text(text)


main()
