# -*- coding: utf-8 -*-
"""
產生 PWA 圖示。

設計刻意與網頁 favicon 一致:深藍底 + 綠色勾。
勾代表「完成」,與這個 App 的核心動作相同,不用另外發明符號。
"""
import os

from PIL import Image, ImageDraw

OUT = os.path.join('src', 'icons')
os.makedirs(OUT, exist_ok=True)

BG = (0x2d, 0x37, 0x48, 255)
FG = (0x68, 0xd3, 0x91, 255)


def draw_icon(size, maskable=False):
    """maskable 版本要留安全區:Android 會裁成圓形/圓角,內容得縮進中央 80%。"""
    image = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)

    # 一般圖示自己畫圓角方塊;maskable 版本填滿整個畫布,由系統裁切
    if maskable:
        draw.rectangle([0, 0, size, size], fill=BG)
        scale = 0.62
    else:
        radius = int(size * 0.22)
        draw.rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=BG)
        scale = 0.72

    # 勾的三個端點,以畫布比例表示(與 favicon 的 32x32 viewBox 對應)
    cx = size / 2
    cy = size / 2
    span = size * scale

    def pt(fx, fy):
        # fx/fy 是 -0.5..0.5 的相對座標
        return (cx + fx * span, cy + fy * span)

    points = [pt(-0.30, 0.02), pt(-0.08, 0.24), pt(0.32, -0.24)]
    width = max(2, int(size * 0.085))
    draw.line(points, fill=FG, width=width, joint='curve')

    # 線的兩端補圓頭,免得太尖
    r = width / 2.0
    for x, y in (points[0], points[-1]):
        draw.ellipse([x - r, y - r, x + r, y + r], fill=FG)

    return image


for size in (192, 512):
    path = os.path.join(OUT, 'icon-%d.png' % size)
    draw_icon(size).save(path)
    print('wrote %s (%d bytes)' % (path, os.path.getsize(path)))

maskable_path = os.path.join(OUT, 'icon-maskable-512.png')
draw_icon(512, maskable=True).save(maskable_path)
print('wrote %s (%d bytes)' % (maskable_path, os.path.getsize(maskable_path)))
