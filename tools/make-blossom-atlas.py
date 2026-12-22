#!/usr/bin/env python3
"""桜の花の画像（assets/surface/cherry-blossom.jpg、768x256、アルファなし）の左の列を描き直す。

  pip install numpy pillow
  python3 tools/make-blossom-atlas.py

左の列（256px）の上端は、小枝・花柄・がく・つぼみの無地の色見本。その下は、花1輪を1〜3面で表す段（110-leaf-shapes.js の段2）用に、
花弁の画像を5枚並べて描いた花。面の角には隣の花の一部を描くので、透過なしでも花びらの重なりに見える。
中央（花弁）と右（雄しべ）の列は変えない。何度実行しても同じ結果になる。
"""
import pathlib
import numpy as np
from PIL import Image

PATH = pathlib.Path(__file__).resolve().parent.parent / 'assets/surface/cherry-blossom.jpg'
W, TOP = 256, 24                      # 列の幅、色見本の高さ
CENTRE, RADIUS = (128, 24 + 144), 88   # 花の中心と半径（画素）。110-leaf-shapes.js の FLOWER_UV と合わせる


def main():
    atlas = np.asarray(Image.open(PATH).convert('RGB'), np.float32) / 255
    petal = atlas[:, W:2 * W]
    scale = 4
    y, x = np.mgrid[0:(W - TOP) * scale, 0:W * scale].astype(np.float32)
    x, y = (x + .5) / scale, (y + .5) / scale + TOP
    image = np.empty((*x.shape, 3), np.float32)
    image[:] = (.80, .66, .69)         # 花の間に見える奥の花の影

    def flower(cx, cy, turn, shade):
        dx, dy = (x - cx) / RADIUS, (cy - y) / RADIUS
        for k in (0, 2, 4, 1, 3):
            a = turn + k * 2 * np.pi / 5
            along, across = dx * np.cos(a) + dy * np.sin(a), -dx * np.sin(a) + dy * np.cos(a)
            t = np.clip(along, 0, 1)
            half = .44 * np.sin(np.pi * np.clip(t, 0, 1) ** .82 * .93) ** .72
            notch = 1 - .10 * np.exp(-(across / .055) ** 2)
            edge = np.minimum(half - np.abs(across), (notch - along) * .8)
            inside = np.clip(edge * RADIUS * 1.6 + .5, 0, 1) * (along > 0)
            u = np.clip(.5 + 1.05 * across, .02, .98)
            v = np.clip(.055 + .90 * t, .02, .98)
            colour = petal[((1 - v) * (W - 1)).astype(int), (u * (W - 1)).astype(int)]
            # 花弁の縁の下に薄い影を落とし、重なりを見せる
            under = np.clip(1 - np.maximum(-edge, 0) * 14, 0, 1) * (along > -.05) * (1 - inside)
            image[:] *= (1 - .16 * under[..., None] * np.array([.55, 1, .85], np.float32))
            tone = shade * (.93 + .07 * np.clip(edge * 9, 0, 1)) * (.97 + .03 * np.cos(k * 2.4))
            image[:] += (colour * tone[..., None] - image) * inside[..., None]
        r = np.hypot(dx, dy)
        image[:] += (np.array([.86, .52, .60]) - image) * (np.clip(1 - r / .17, 0, 1) * .75)[..., None]
        rng = np.random.default_rng(int(turn * 100) + 9)
        for i in range(16):
            a, length = i * 2 * np.pi / 16 + rng.uniform(-.15, .15), rng.uniform(.17, .30)
            px, py = length * np.cos(a), length * np.sin(a)
            image[:] += (np.array([.93, .76, .36]) - image) * (np.clip((.030 - np.hypot(dx - px, dy - py)) * RADIUS + .5, 0, 1))[..., None]

    for k in range(3):                 # 正三角形の角に来る隣の花
        a = np.pi / 2 + k * 2 * np.pi / 3
        flower(CENTRE[0] + 1.62 * RADIUS * np.cos(a), CENTRE[1] - 1.62 * RADIUS * np.sin(a), a + 2.9, .90)
        flower(CENTRE[0] - 1.75 * RADIUS * np.cos(a), CENTRE[1] + 1.75 * RADIUS * np.sin(a), a + .4, .86)
    flower(*CENTRE, np.pi / 2, 1.0)

    small = image.reshape(W - TOP, scale, W, scale, 3).mean((1, 3))
    atlas = atlas.copy()
    atlas[TOP:, :W] = small
    swatches = [(.30, .22, .19), (.46, .42, .22), (.50, .23, .20), (.89, .64, .70)]   # 小枝、花柄、がく、つぼみ
    for k, tone in enumerate(swatches):
        atlas[:TOP, k * 64:(k + 1) * 64] = tone
    # JPEG の圧縮を重ねないよう、中央と右の列は元の値のまま高い品質で保存する
    Image.fromarray((np.clip(atlas, 0, 1) * 255 + .5).astype(np.uint8)).save(PATH, quality=95, subsampling=0)


main()
