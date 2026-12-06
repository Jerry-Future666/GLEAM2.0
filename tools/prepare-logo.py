#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
GLEAM · Logo 素材预处理
==========================================================================
用途：
  1. 分析 assets/images/brand/ 下的 Logo 图片
  2. 输出**两个版本**，各有各的用处（原文件一律不动，只读取）：

     ① 「保留白色内芯」版  gleam-logo-mark.png / gleam-wordmark-zh.png
        只去掉**轮廓之外**的白底，保留轮廓内部的白色填充。
        用于**浅色底**（导航条）：深色底上它也是完整图形而不是空壳。

     ② 「墨迹」版  gleam-logo-mark-ink.png / gleam-wordmark-zh-ink.png
        **所有**白色区域（含轮廓内部）全部透明，只留黑色笔画，
        用于**压在视频/背景素材上**的首页进入区域 ——
        用户 2026-10-06 要求「只抠出黑色部分，中间白色区域透明，可见后面的背景素材」。

为什么 ① 不能用「亮度反相」做透明（重要）：
  GLEAM 的 Logo 是**线稿式**图形：黑色轮廓 + 轮廓内部的白色填充。
  若按亮度直接反相成 Alpha，轮廓内部的白色也会被判定为背景而被扣掉，
  深色底上就会变成一个空壳，Logo 的白色内芯消失。

正确做法（①）：
  从图像四边出发做**连通区域泛洪**（flood fill），只把与画布边缘相连的
  白色背景区域变透明。被轮廓包围的内部白色与外部不连通，因此会被完整保留。

正确做法（②）：
  直接用**黑墨覆盖率**做 Alpha：alpha = 255 − 亮度，RGB 归黑。
  这恰好是「黑墨叠在白纸上」的正确反预乘 —— 亮度 128 的灰边像素变成
  alpha 128 的纯黑，叠在白底上显示为灰、叠在视频上则让背景透出 50%，
  任何底色下都不会出现白色硬边，抗锯齿也完整保留。

安全性：
  · 只读取原图，绝不覆盖或删除原文件
  · 可重复运行，结果一致

用法：
  python tools/prepare-logo.py
  python tools/prepare-logo.py --analyze-only
  python tools/prepare-logo.py --min-pad 6      # 裁剪时保留的透明边距
"""

import argparse
import os
import sys
from collections import deque

try:
    import numpy as np
    from PIL import Image
except ImportError as exc:
    sys.exit('需要 numpy 与 Pillow：%s' % exc)

BRAND_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                         '..', 'assets', 'images', 'brand')

OUT_LOGO_MARK = 'gleam-logo-mark.png'
OUT_WORDMARK = 'gleam-wordmark-zh.png'

# 「墨迹」版的输出名（由上面的基础名派生，一处定义避免拼错）
INK_OUTPUT = {
    OUT_LOGO_MARK: 'gleam-logo-mark-ink.png',
    OUT_WORDMARK: 'gleam-wordmark-zh-ink.png',
}

# 词标文件名里必定出现的字；用这几个字而不是「文字」，避免误判 logo图.png
WORDMARK_CHARS = ('恒', '熠', '聚', '声')

# 「类背景」判定：三通道都不低于此值才算候选背景
BG_MIN = 235

# 轮廓处过渡带宽度（像素）
EDGE_BAND = 2

# 「墨迹」版：亮度不低于此值的像素视为白纸 → 完全透明。
# 取 245 而不是 255，是为了把扫描/压缩留下的近白噪点一并去掉，
# 否则视频上会浮起一层几乎看不见、但确实存在的薄雾。
INK_WHITE_FLOOR = 245


def classify(name):
    if any(ch in name for ch in WORDMARK_CHARS):
        return OUT_WORDMARK
    if 'logo' in name.lower():
        return OUT_LOGO_MARK
    return None


def flood_exterior(bg_like):
    """从画布四边泛洪，返回与边缘连通的背景掩码。"""
    h, w = bg_like.shape
    exterior = np.zeros((h, w), dtype=bool)
    queue = deque()

    def seed(x, y):
        if bg_like[y, x] and not exterior[y, x]:
            exterior[y, x] = True
            queue.append((x, y))

    for x in range(w):
        seed(x, 0)
        seed(x, h - 1)
    for y in range(h):
        seed(0, y)
        seed(w - 1, y)

    while queue:
        x, y = queue.popleft()
        if x + 1 < w:
            seed(x + 1, y)
        if x > 0:
            seed(x - 1, y)
        if y + 1 < h:
            seed(x, y + 1)
        if y > 0:
            seed(x, y - 1)

    return exterior


def dilate(mask, iterations=1):
    out = mask.copy()
    for _ in range(iterations):
        p = np.pad(out, 1, constant_values=False)
        out = (p[1:-1, 1:-1] | p[:-2, 1:-1] | p[2:, 1:-1]
               | p[1:-1, :-2] | p[1:-1, 2:])
    return out


def analyze(path):
    arr = np.asarray(Image.open(path).convert('RGBA')).astype(np.int16)
    h, w = arr.shape[:2]
    rgb = arr[..., :3]
    alpha = arr[..., 3]
    maxc = rgb.max(axis=2)

    has_alpha = bool((alpha < 250).any())
    ink = alpha >= 200
    ink = ink & (maxc < 200)

    chroma = (maxc - rgb.min(axis=2))[ink]
    info = {
        'size': (w, h),
        'has_alpha': has_alpha,
        'ink_ratio': float(ink.sum()) / float(w * h),
        'chroma_max': int(chroma.max()) if chroma.size else 0,
        'chroma_ratio': float((chroma > 12).sum()) / float(chroma.size) if chroma.size else 0.0,
        'is_gray': True,
    }
    if chroma.size:
        info['is_gray'] = info['chroma_ratio'] <= 0.005
        ys, xs = np.nonzero(ink)
        info['bbox'] = (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)
    return info


def remove_background(src, dst, min_pad=2):
    """去掉轮廓之外的白底，保留内部白色；返回 (宽, 高, 字节数, 外部透明占比)。"""
    im = Image.open(src).convert('RGBA')
    arr = np.asarray(im).astype(np.int16)
    h, w = arr.shape[:2]
    rgb = arr[..., :3]
    src_alpha = arr[..., 3]

    bg_like = (rgb >= BG_MIN).all(axis=2) & (src_alpha >= 250)
    exterior = flood_exterior(bg_like)

    # 轮廓过渡带：紧贴外部背景、但本身不属于背景的像素
    band = dilate(exterior, EDGE_BAND) & ~exterior

    luma = rgb.max(axis=2)
    out = np.zeros((h, w, 4), dtype=np.uint8)
    out[..., :3] = np.clip(rgb, 0, 255).astype(np.uint8)
    out[..., 3] = 255

    # 轮廓外：全透明
    out[exterior, 3] = 0

    # 过渡带：按黑墨覆盖率给 Alpha，RGB 归黑（黑墨叠白底的正确反预乘）
    coverage = np.clip(255 - luma, 0, 255).astype(np.uint8)
    out[band, 3] = coverage[band]
    out[band, :3] = 0

    # 原图若本来就带透明通道，与之相乘
    if (src_alpha < 250).any():
        out[..., 3] = (out[..., 3].astype(np.float32) * (src_alpha / 255.0)).astype(np.uint8)

    # 裁到实际图形范围，四周保留 min_pad 透明边距
    ys, xs = np.nonzero(out[..., 3] > 0)
    if len(xs):
        x0 = max(0, int(xs.min()) - min_pad)
        y0 = max(0, int(ys.min()) - min_pad)
        x1 = min(w, int(xs.max()) + 1 + min_pad)
        y1 = min(h, int(ys.max()) + 1 + min_pad)
        out = out[y0:y1, x0:x1]

    Image.fromarray(out, 'RGBA').save(dst, 'PNG', optimize=True)
    return out.shape[1], out.shape[0], os.path.getsize(dst), float(exterior.mean())


def to_ink(src, dst, min_pad=2, floor=INK_WHITE_FLOOR):
    """输出「只留黑色笔画」的版本；返回 (宽, 高, 字节数, 全透明像素占比)。

    与 remove_background() 的区别（两者都要，别合并）：
      · remove_background() 只去掉**轮廓之外**的白底，
                                 保留轮廓内部的白色填充；
      · to_ink()            把**所有**白色（含轮廓内部）都变透明，
                                 只留黑色笔画，好让背景素材透出来。
    """
    im = Image.open(src).convert('RGBA')
    arr = np.asarray(im).astype(np.int16)
    h, w = arr.shape[:2]
    rgb = arr[..., :3]
    src_alpha = arr[..., 3]

    # 黑墨覆盖率：RGB 归黑后，用亮度反推这一像素上有多少黑墨。
    # 这是「黑墨叠在白纸上」的正确反预乘，抗锯齿灰边会被完整保留。
    luma = 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]
    coverage = np.clip(255.0 - luma, 0, 255)
    coverage[luma >= floor] = 0          # 白纸 → 完全透明

    out = np.zeros((h, w, 4), dtype=np.uint8)
    out[..., 3] = coverage.astype(np.uint8)   # RGB 保持 0：纯黑墨

    # 原图若本来就带透明通道，与之相乘
    if (src_alpha < 250).any():
        out[..., 3] = (out[..., 3].astype(np.float32) * (src_alpha / 255.0)).astype(np.uint8)

    # 裁到实际墨迹范围，四周保留 min_pad 透明边距
    ys, xs = np.nonzero(out[..., 3] > 0)
    if len(xs):
        x0 = max(0, int(xs.min()) - min_pad)
        y0 = max(0, int(ys.min()) - min_pad)
        x1 = min(w, int(xs.max()) + 1 + min_pad)
        y1 = min(h, int(ys.max()) + 1 + min_pad)
        out = out[y0:y1, x0:x1]

    Image.fromarray(out, 'RGBA').save(dst, 'PNG', optimize=True)
    return out.shape[1], out.shape[0], os.path.getsize(dst), float((out[..., 3] == 0).mean())


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--analyze-only', action='store_true')
    parser.add_argument('--min-pad', type=int, default=2,
                        help='裁剪后四周保留的透明边距像素（默认 2）')
    args = parser.parse_args()

    brand = os.path.normpath(BRAND_DIR)
    if not os.path.isdir(brand):
        sys.exit('找不到目录：%s' % brand)

    files = sorted(
        f for f in os.listdir(brand)
        if f.lower().endswith('.png') and not f.startswith('gleam-')
    )

    if not files:
        print('assets/images/brand/ 下没有待处理的原始 PNG。')
        return

    print('=' * 72)
    print('Logo 素材分析')
    print('=' * 72)

    targets = {}
    for name in files:
        info = analyze(os.path.join(brand, name))
        targets[name] = classify(name)
        print('')
        print('文件名    : %s' % name)
        print('尺寸      : %d x %d' % info['size'])
        print('透明通道  : %s' % ('有' if info['has_alpha'] else '无（白底）'))
        print('墨色占比  : %.1f%%' % (info['ink_ratio'] * 100))
        if info.get('bbox'):
            x0, y0, x1, y1 = info['bbox']
            print('图形外接框: %d,%d → %d,%d  (%dx%d)' % (x0, y0, x1, y1, x1 - x0, y1 - y0))
        print('灰度判定  : 最大色度 %d，高色度占比 %.4f%% → %s' % (
            info['chroma_max'], info['chroma_ratio'] * 100,
            '灰度线稿（保留原色即可，无需着色）' if info['is_gray'] else '含彩色元素'))
        print('输出为    : %s' % (targets[name] or '（未识别，跳过）'))

    if args.analyze_only:
        return

    print('')
    print('=' * 72)
    print('① 保留白色内芯：只去掉轮廓之外的白底（原文件不动）')
    print('=' * 72)

    for name, out_name in targets.items():
        if not out_name:
            print('  跳过 %s（文件名无法识别）' % name)
            continue
        w, h, size, ext_ratio = remove_background(
            os.path.join(brand, name), os.path.join(brand, out_name), min_pad=args.min_pad)
        print('  %s' % name)
        print('    → %s   %dx%d   %.1f KB   轮廓外透明占比 %.1f%%'
              % (out_name, w, h, size / 1024.0, ext_ratio * 100))

    print('')
    print('=' * 72)
    print('② 墨迹版：所有白色（含笔画内部）透明，只留黑色笔画')
    print('=' * 72)

    for name, out_name in targets.items():
        if not out_name:
            continue
        ink_name = INK_OUTPUT[out_name]
        w, h, size, clear_ratio = to_ink(
            os.path.join(brand, name), os.path.join(brand, ink_name), min_pad=args.min_pad)
        print('  %s' % name)
        print('    → %s   %dx%d   %.1f KB   全透明占比 %.1f%%'
              % (ink_name, w, h, size / 1024.0, clear_ratio * 100))

    print('')
    print('完成。原文件保持不变；两种版本同时存在，按用途选用。')


if __name__ == '__main__':
    main()
