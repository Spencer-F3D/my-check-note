#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
make-icons.py — 用程式碼產生傳統點陣啟動圖示(不需要任何影像編輯器)。

自適應圖示(mipmap-anydpi-v26/ic_launcher.xml)只涵蓋 API 26+。
API 24/25 沒有 adaptive-icon 這種資源型別,一定要有點陣 PNG,
否則那些裝置的桌面會顯示空白圖示(甚至在某些啟動器上直接顯示系統預設圖)。

這裡用 Pillow 以 4 倍超取樣畫出路徑,再縮回目標尺寸,得到邊緣乾淨的 PNG。
形狀/顏色與 drawable/ic_launcher_foreground.xml 完全一致:
深藍灰圓角方底(#2D3748)+ 綠色圓頭勾勾(#68D391)。

用法(由 android/build-apk.sh 自動呼叫,通常不需要手動跑):
    python android/make-icons.py
"""

import os
import sys

try:
    from PIL import Image, ImageDraw
except ImportError:
    sys.stderr.write("make-icons.py: 需要 Pillow (pip install pillow);已跳過點陣圖示產生\n")
    raise SystemExit(0)

HERE = os.path.dirname(os.path.abspath(__file__))
RES = os.path.join(HERE, "res")

BG = (0x2D, 0x37, 0x48, 255)   # ic_launcher_background
FG = (0x68, 0xD3, 0x91, 255)   # 勾勾綠

# 標準啟動圖示尺寸 (px)。mdpi=48 為基準,其餘為整數倍。
DENSITIES = [
    ("mipmap-mdpi", 48),
    ("mipmap-hdpi", 72),
    ("mipmap-xhdpi", 96),
    ("mipmap-xxhdpi", 144),
    ("mipmap-xxxhdpi", 192),
]

SS = 4  # 超取樣倍率


def draw_icon(size_px):
    """在 size_px x size_px 的畫布上畫一個圖示,回傳 RGBA Image。"""
    n = size_px * SS
    img = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # 圓角方底,圓角半徑約 22%(接近 Android 啟動器的視覺重量)
    radius = n * 0.22
    d.rounded_rectangle([0, 0, n - 1, n - 1], radius=radius, fill=BG)

    # 勾勾:座標直接取自 web 版 favicon 的 path,在 32x32 的空間裡定義
    #   M9 16.5 L13.5 21 L23 11.5   stroke-width 3.2, round cap/join
    # 再按比例換算到 n,與 drawable/ic_launcher_foreground.xml 完全對應。
    def P(x, y):
        return (n * x / 32.0, n * y / 32.0)

    p0, p1, p2 = P(9, 16.5), P(13.5, 21), P(23, 11.5)
    w = max(1, int(round(n * 3.2 / 32.0)))
    d.line([p0, p1, p2], fill=FG, width=w, joint="curve")

    # 圓頭:兩端各補一個圓,模擬 strokeLineCap="round"
    r = w / 2.0
    for (cx, cy) in (p0, p2):
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=FG)

    return img.resize((size_px, size_px), Image.LANCZOS)


def main():
    written = []
    for folder, px in DENSITIES:
        out_dir = os.path.join(RES, folder)
        os.makedirs(out_dir, exist_ok=True)
        out = os.path.join(out_dir, "ic_launcher.png")
        draw_icon(px).save(out, "PNG", optimize=True)
        written.append((out, px))
    for out, px in written:
        print("  %-46s %dx%d" % (os.path.relpath(out, HERE), px, px))
    print("make-icons.py: 產生 %d 個點陣圖示" % len(written))


if __name__ == "__main__":
    main()
