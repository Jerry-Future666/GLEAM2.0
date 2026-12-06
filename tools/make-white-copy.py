# -*- coding: utf-8 -*-
"""GLEAM · 生成「纯白版」Logo / 文字素材（第 22 批 · 手机端不绘制的修复）

    为什么需要它
    ------------------------------------------------------------------------
    开场动画里白色的 Logo / 文字是「墨迹图反相」得来的。原来的做法是在
    `<svg><image style="filter: invert(1)">` 上套 CSS filter —— 桌面端正常，
    但**手机浏览器（WebKit）对 SVG `<image>` 上的 CSS filter 支持不可靠**：
    实测用户手机上白色图形整块不出现（黑底黑图），只剩图标与文字后续动画正常。

    既然只是「黑 → 白」的一步颜色转换，没必要依赖 filter：
    直接生成一份 RGB=255、alpha 不变的 PNG，让所有浏览器都只是"画一张图"。

    做法：读墨迹版（`*-ink.png`，纯黑 + alpha），把 RGB 全置 255，alpha 原样保留。
    不改原图、不改墨迹版，只是多一份输出（与线稿版 / 墨迹版并存的既有约定一致）。

    用法：
      python tools/make-white-copy.py
      python tools/make-white-copy.py --check   # 只核对，不写文件
"""

import os
import sys

from PIL import Image

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
BRAND = os.path.join(ROOT, "assets", "images", "brand")

PAIRS = [
    ("gleam-logo-mark-ink.png", "gleam-logo-mark-white.png"),
    ("gleam-wordmark-zh-ink.png", "gleam-wordmark-zh-white.png"),
]


def make_white(src, dst, write=True):
    im = Image.open(src).convert("RGBA")
    r, g, b, a = im.split()
    white = Image.new("RGBA", im.size, (255, 255, 255, 255))
    white.putalpha(a)
    if write:
        white.save(dst, optimize=True)
    return im.size, os.path.getsize(dst) if write and os.path.exists(dst) else 0


def main():
    check = "--check" in sys.argv
    ok = True
    for src_name, dst_name in PAIRS:
        src = os.path.join(BRAND, src_name)
        dst = os.path.join(BRAND, dst_name)
        if not os.path.isfile(src):
            sys.exit("找不到墨迹版素材：%s（先运行 tools/prepare-logo.py）" % src)
        if check:
            if not os.path.isfile(dst):
                print("缺失：%s" % dst_name)
                ok = False
                continue
            a = Image.open(src).convert("RGBA")
            b = Image.open(dst).convert("RGBA")
            same_alpha = a.split()[3].tobytes() == b.split()[3].tobytes()
            all_white = b.split()[0].getextrema() == (255, 255)
            print("%-32s alpha 与墨迹版一致=%s  RGB 全白=%s  %.1f KB"
                  % (dst_name, same_alpha, all_white, os.path.getsize(dst) / 1024.0))
            ok = ok and same_alpha and all_white
            continue
        size, bytes_ = make_white(src, dst)
        print("%-32s ← %s  %dx%d  %.1f KB"
              % (dst_name, src_name, size[0], size[1], bytes_ / 1024.0))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
