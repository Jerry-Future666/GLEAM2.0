#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
GLEAM · 首屏开场勾勒线生成器
==========================================================================
用途：
  从 `assets/images/brand/` 的**墨迹版**素材（`*-ink.png`，由
  tools/prepare-logo.py 生成）反推出开场动画需要的「额外勾勒层」路径，
  输出 `assets/js/generated/hero-intro-art.js`。

为什么必须从位图反推、而不是手写几何：
  项目书 §2.1 明确「主 Logo 必须以现有原图为准确依据」「不得根据文字描述
  重新设计 Logo」。手画的近似轮廓必然偏离原图，因此这里对原图的 alpha
  通道做形态学处理，让路径从真实像素边缘长出来。

为什么是「先膨胀、再描边」：
  项目书要求额外勾勒线相对于真实图形**向外偏移**并留出间隙，且
  「不得与真实图形的边缘相交、交叉或重叠」。做法是把墨迹掩膜按圆盘
  膨胀 gap 像素，再追踪膨胀后的边界 —— 这样边界上的每一个点与真实墨迹
  的距离都 **≥ gap**，间隙是构造上保证的，不依赖逐路径手工检查。
  另外，膨胀半径小于「最窄的真实空隙 ÷ 2」时，原图里的缝隙不会被填死：
  中央镂空槽宽 19px（gap 需 < 9.5），火焰环与三角块最近 15.81px
  （gap 需 < 7.9，否则火焰会并入三角，"火焰独立闭合"就做不到了）。

为什么每条轮廓切成两段：
  浏览器的 stroke-dashoffset 只能沿路径正方向推进。要让「缝隙两侧同时
  向下」「两条腰线同时向上、在顶点汇合」，就把同一条闭合轮廓在
  「起点」与「汇合点」两处切开，两段都从起点出发、朝相反方向走；
  两条 dash 动画同时播放即天然对称，不需要两条曲线在时间上互相追赶。
  两段长度不等时，前台按长度比例分配时长，保证同时到达汇合点。

安全性：
  · 只读取素材，绝不修改原图或任何既有品牌图；
  · 生成物带「请勿手改」头注释，可重复生成，结果一致；
  · --check 做几何断言（路径点不得落入真实墨迹、四段 Logo 结构必须齐全）。

用法：
  python tools/trace-intro.py                   # 生成
  python tools/trace-intro.py --dump            # 只分析：打印轮廓结构
  python tools/trace-intro.py --check           # 生成 + 几何断言
  python tools/trace-intro.py --gap 6 --tol 0.7
  python tools/trace-intro.py --debug-png _scratch/intro-paths-debug.png
"""

import argparse
import json
import math
import os
import re
import sys

try:
    import numpy as np
    from PIL import Image, ImageDraw
except ImportError as exc:  # pragma: no cover
    sys.exit('需要 numpy 与 Pillow：%s' % exc)

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..'))
BRAND = os.path.join(ROOT, 'assets', 'images', 'brand')

LOGO_SRC = os.path.join(BRAND, 'gleam-logo-mark-ink.png')
WORD_SRC = os.path.join(BRAND, 'gleam-wordmark-zh-ink.png')
OUT_JS = os.path.join(ROOT, 'assets', 'js', 'generated', 'hero-intro-art.js')

# 默认参数（改这里等于改开场动画的几何，改完重新生成即可）
#
# 两套间隙不同，是因为素材本身的空隙尺度差很多（都是实测值）：
#   Logo  最窄处是火焰环与三角块之间的 15.81px，中央镂空槽宽 19px
#         → 间隙上限 7.9px，取 5.5px（中央槽里还给两侧各留 4px 通透）
#   文字  相邻两个字最近只有 10.00px（「聚」与「聲」）
#         → 间隙必须 < 5px，否则两个字的勾勒线会并成一条
# 两者在 280px 显示宽度下分别是 2.47 / 1.39 CSS px，肉眼几乎看不出差别。
#
# 〔第 18 批〕文字间隙从 4.0 收到 3.2：用户指出「聚」「熠」的**内部笔画**没被勾勒。
# 原因是这两字笔画密、字内细缝只有 6–8px，膨胀 4px（两侧共 8px）会把细缝直接填死，
# 填充后就不再产生独立轮廓。收到 3.2 后 6.5px 以上的细缝能活下来，内部笔画才有线可走。
GAP_LOGO = 5.5
GAP_WORD = 3.2
TOL = 0.7         # 折线简化容差（源图像素）；0.7 在 280px 显示宽度下约 0.31 CSS px
# 噪点过滤：顶点数少于此值的闭合回路丢弃。
# 〔第 18 批〕24 → 12：汉字内部的「口」「日」这类小镂空，追踪出来只有十几到二十几个顶点，
# 原来被当成噪点整条删掉 —— 这正是「内部笔画没勾勒」的另一半原因（实测 聚 因此少了 3 条轮廓）。
MIN_LOOP = 5
# 面积过滤：间隙收到 0.5px 后，抗锯齿边缘会留下 1~2px 的孤立小回路（实测有 (387,95)-(388,100)
# 这种 1x5 像素的碎块），它会被当成「轮廓」画出来，看着像脏点。按包围盒面积丢。
MIN_AREA = 25
INK_THRESHOLD = 0.5


# ---------------------------------------------------------------- 基础工具 --

def ink_alpha(path):
    """读入一张品牌图的 alpha 通道（0..1）。墨迹版本身就是「黑墨覆盖率」。"""
    im = Image.open(path).convert('RGBA')
    return np.asarray(im, dtype=np.float32)[..., 3] / 255.0


def dilate_disk(mask, radius):
    """圆盘膨胀：OR 掉所有落在半径内的位移。

    两个容易踩的坑，这里都避开了：
      · 不用「反复 8 邻域膨胀」——那种做法在对角方向的实际半径是 r·√2，
        会把间隙悄悄放大 41%，于是火焰环与三角块被并成一块、中央槽被填死；
      · 位移按「像素方块之间的距离」而不是「像素中心之间的距离」判定。
        只按中心判定的话，圆盘在对角方向会留下小洞，边界上会出现离墨迹
        只有 0.7·r 的点（实测 2.83px），间隙就名不副实了。
    """
    r2 = radius * radius
    out = np.zeros_like(mask)
    rr = int(math.floor(radius)) + 1
    for dy in range(-rr, rr + 1):
        ey = max(abs(dy) - 0.5, 0.0)
        for dx in range(-rr, rr + 1):
            ex = max(abs(dx) - 0.5, 0.0)
            if ex * ex + ey * ey > r2:
                continue
            ys0, ys1 = max(0, dy), mask.shape[0] + min(0, dy)
            xs0, xs1 = max(0, dx), mask.shape[1] + min(0, dx)
            if ys0 >= ys1 or xs0 >= xs1:
                continue
            out[ys0:ys1, xs0:xs1] |= mask[ys0 - dy:ys1 - dy, xs0 - dx:xs1 - dx]
    return out


def trace_loops(mask):
    """追踪二值掩膜的所有闭合边界（沿像素格点走，墨迹始终在右手侧）。"""
    h, w = mask.shape
    M = np.zeros((h + 2, w + 2), bool)
    M[1:-1, 1:-1] = mask

    edges = {}

    def add(a, b):
        edges.setdefault(a, []).append(b)

    ys, xs = np.nonzero(M)
    for y, x in zip(ys.tolist(), xs.tolist()):
        if not M[y - 1, x]:
            add((x, y), (x + 1, y))
        if not M[y, x + 1]:
            add((x + 1, y), (x + 1, y + 1))
        if not M[y + 1, x]:
            add((x + 1, y + 1), (x, y + 1))
        if not M[y, x - 1]:
            add((x, y + 1), (x, y))

    loops = []
    while edges:
        start = next(iter(edges))
        loop = [start]
        cur = start
        while True:
            outs = edges.get(cur)
            if not outs:
                break
            nxt = outs.pop(0)
            if not outs:
                del edges[cur]
            cur = nxt
            if cur == start:
                break
            loop.append(cur)
        if len(loop) >= MIN_LOOP:
            pts = np.asarray(loop, dtype=np.float64) - 1.0          # 去掉 padding
            if abs(polygon_area(pts)) < MIN_AREA:
                continue                                            # 抗锯齿碎块，不是轮廓
            loops.append(pts)
    return loops


def rdp(pts, tol):
    """闭合折线的 Ramer–Douglas–Peucker 简化（尖角会被保留）。"""
    n = len(pts)
    if n < 4:
        return pts
    d2 = ((pts - pts[0]) ** 2).sum(1)
    i1 = int(d2.argmax())
    keep = np.zeros(n, bool)
    keep[0] = keep[i1] = True
    stack = [(0, i1), (i1, n)]
    while stack:
        a, b = stack.pop()
        if b - a < 2:
            continue
        seg = np.vstack([pts[a:], pts[:1]]) if b >= n else pts[a:b + 1]
        p0, p1 = seg[0], seg[-1]
        v = p1 - p0
        L = float(np.hypot(*v))
        rel = seg - p0
        if L == 0:
            dist = np.hypot(rel[:, 0], rel[:, 1])
        else:
            dist = np.abs(v[0] * rel[:, 1] - v[1] * rel[:, 0]) / L
        k = int(dist.argmax())
        if dist[k] > tol:
            idx = (a + k) % n
            keep[idx] = True
            stack.append((a, idx))
            stack.append((idx, b))
    return pts[keep]


def polygon_area(pts):
    x = pts[:, 0]
    y = pts[:, 1]
    return 0.5 * float(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1)))


def poly_len(pts):
    if len(pts) < 2:
        return 0.0
    return float(np.hypot(*np.diff(pts, axis=0).T).sum())


def nearest_index(pts, xy):
    d = ((pts - np.asarray(xy, float)) ** 2).sum(1)
    return int(d.argmin())


def locate(pts, target):
    """在闭合折线上找到离 target 最近的位置（含线段内部，不只是顶点）。

    必须做到线段内部：简化之后的底边就是两个端点之间的一整条直线，
    若只在顶点里找，底边中点永远找不到，起点会跑到角上去。
    """
    n = len(pts)
    t = np.asarray(target, float)
    best = (float('inf'), 0, 0.0)
    for i in range(n):
        a = pts[i]
        b = pts[(i + 1) % n]
        v = b - a
        L2 = float(v @ v)
        u = 0.0 if L2 <= 0 else float((t - a) @ v) / L2
        u = min(max(u, 0.0), 1.0)
        p = a + v * u
        d = float((p - t) @ (p - t))
        if d < best[0]:
            best = (d, i, u)
    return best[1], best[2]


def insert_target(pts, target):
    """把 target 在轮廓上的最近点插成一个顶点，返回 (新点列, 顶点下标)。"""
    seg, u = locate(pts, target)
    n = len(pts)
    if u <= 1e-6:
        return pts, seg
    if u >= 1 - 1e-6:
        return pts, (seg + 1) % n
    a = pts[seg]
    b = pts[(seg + 1) % n]
    p = a + (b - a) * u
    return np.insert(pts, seg + 1, p, axis=0), seg + 1


def arc_forward(pts, ia, ib):
    """闭合折线从 ia 正向走到 ib（含两端点）。"""
    n = len(pts)
    if ib >= ia:
        return np.vstack([pts[ia:ib + 1]])
    return np.vstack([pts[ia:], pts[:ib + 1]])


def cut_contour(pts, targets, converge):
    """在若干指定点处切开闭合轮廓，返回每一段的绘制点列与所属阶段。

    targets   [(阶段名, 目标坐标), ...]：这些点会被插成顶点并沿轮廓排序
    converge  哪些阶段名的点是「汇合点」；每一段的绘制方向都朝着汇合点，
              于是同一个阶段的几段就是「同时从各自起点出发、一起抵达汇合点」

    以中央缝隙为例：切点依次是 缝左壁、缝底、缝右壁、内顶点，
    四段自然形成「左壁→缝底」「右壁→缝底」和「右壁→顶点」「左壁→顶点」，
    前两段同时向下、后两段同时向上 —— 正是项目书要求的顺序。
    """
    # 先把所有切点都插成顶点，再统一取下标 —— 每插一个点都会让后面的下标位移，
    # 边插边记会得到错位的下标（曾导致「入缝」那一段绕了整个内三角一圈）。
    for _stage, tgt in targets:
        pts, _ = insert_target(pts, tgt)
    marks = []
    for stage, tgt in targets:
        seg, u = locate(pts, tgt)
        idx = seg if u <= 0.5 else (seg + 1) % len(pts)
        marks.append((stage, idx))
    marks.sort(key=lambda m: m[1])

    n = len(pts)
    arcs = []
    for k in range(len(marks)):
        stage_a, i_a = marks[k]
        stage_b, i_b = marks[(k + 1) % len(marks)]
        # 相邻两个切点之间的那一段（不含绕回去的补集）
        seg = arc_forward(pts, i_a, i_b)
        if stage_b in converge:
            # 正序即「朝汇合点走」
            end_stage = stage_b
        else:
            # 反序：改成从另一头出发，终点仍是身后的那个汇合点
            seg = seg[::-1]
            end_stage = stage_a if stage_a in converge else stage_b
        arcs.append((end_stage, seg))
    return arcs


def fmt(v):
    s = ('%.1f' % v).rstrip('0').rstrip('.')
    return '0' if s in ('-0', '') else s


def to_d(pts, closed=False):
    if len(pts) == 0:
        return ''
    head = 'M%s %s' % (fmt(pts[0][0]), fmt(pts[0][1]))
    body = ' '.join('L%s %s' % (fmt(p[0]), fmt(p[1])) for p in pts[1:])
    return head + (' ' + body if body else '') + ('Z' if closed else '')


# ---------------------------------------------------------------- 语义分组 --

def group_logo(loops):
    """把 Logo 的 4 条闭合回路分到「三角+菱形」与「火焰环」两个连通块。

    火焰环是包住整个 Logo 的外圈，它的包围盒最大；每个连通块面积最大的
    那条是外轮廓，其余是内孔。这条路子不依赖手写坐标，换素材也能用。
    """
    items = []
    for lp in loops:
        x0, y0 = lp.min(0)
        x1, y1 = lp.max(0)
        items.append(dict(pts=lp, area=abs(polygon_area(lp)),
                          bbox=(x0, y0, x1, y1), w=x1 - x0, h=y1 - y0))
    if len(items) != 4:
        raise SystemExit('Logo 应有 4 条闭合轮廓（core 外/内 + flame 外/内），'
                         '实得 %d 条：%s'
                         % (len(items), [(round(i['area']), i['bbox']) for i in items]))

    for it in items:
        it['_b'] = it['w'] * it['h']
    items.sort(key=lambda it: -it['_b'])
    flame, core = items[:2], items[2:]

    def name(block, prefix):
        block.sort(key=lambda it: -it['area'])
        for i, it in enumerate(block):
            it['group'] = prefix + ('-outer' if i == 0 else '-inner')
        return block

    return name(core, 'core') + name(flame, 'flame')


def glyph_cuts(loops):
    """按列投影找字间空白：4 个字应分在 4 个等宽的列带里，所以在
    每个 1/4 分界附近 ±10% 宽度内找最宽的一段空白作为切分线。

    为什么不直接取「最宽的 3 段空白」：汉字内部也常有很宽的横向空白
    （「聚」上下两半之间就有一条），那样会把一个字劈成两半。
    """
    allx = np.concatenate([lp[:, 0] for lp in loops])
    xs, xe = float(allx.min()), float(allx.max())
    span = xe - xs
    w = int(math.ceil(span)) + 1
    col = np.zeros(w, bool)
    for lp in loops:
        idx = np.clip((lp[:, 0] - xs).astype(int), 0, w - 1)
        col[idx] = True

    runs = []
    i = 0
    while i < w:
        if not col[i]:
            j = i
            while j < w and not col[j]:
                j += 1
            if i > 0 and j < w:
                runs.append((j - i, i, j))
            i = j
        else:
            i += 1

    cuts = []
    for k in (1, 2, 3):
        target = xs + span * k / 4.0
        lo, hi = target - span * 0.10, target + span * 0.10
        cand = [r for r in runs if lo - xs <= (r[1] + r[2]) * 0.5 <= hi - xs]
        if not cand:
            raise SystemExit('第 %d 条字间空白没找到（搜索窗口 %.1f–%.1f）：%s'
                             % (k, lo, hi, [(w2, a, b) for w2, a, b in runs]))
        widest, a, b = max(cand)
        cuts.append((a + b) * 0.5 + xs)
    return cuts, runs


def group_wordmark(loops):
    cuts, runs = glyph_cuts(loops)

    buckets = {}
    for lp in loops:
        cx = float(lp[:, 0].mean())
        k = sum(1 for c in cuts if cx > c)
        buckets.setdefault(k, []).append(lp)

    if len(buckets) != 4:
        raise SystemExit('文字分组应得到 4 个字，实得 %d 个（切分线 %s）'
                         % (len(buckets), [round(c, 1) for c in cuts]))

    out = []
    for k in sorted(buckets):
        items = buckets[k]
        items.sort(key=lambda lp: (float(lp[:, 1].min()), float(lp[:, 0].min())))
        for i, lp in enumerate(items):
            x0, y0 = lp.min(0)
            x1, y1 = lp.max(0)
            out.append(dict(pts=lp, glyph=k, index=i,
                            area=abs(polygon_area(lp)),
                            bbox=(x0, y0, x1, y1),
                            group='word-g%d' % k))
    if len(buckets) != 4:
        raise SystemExit('文字分组应得到 4 个字，实得 %d 个（切分线 %s）'
                         % (len(buckets), [round(c, 1) for c in cuts]))
    return out, cuts


# ------------------------------------------------------------------- 主流程 --

def build(gap_logo, gap_word, tol):
    logo_a = ink_alpha(LOGO_SRC)
    word_a = ink_alpha(WORD_SRC)
    lh, lw = logo_a.shape
    wh, ww = word_a.shape

    def outline_loops(alpha, gap):
        """膨胀 → 追踪 → 简化；坐标换算回原始图像素空间（扣掉 padding）。

        padding 是必需的：素材的墨迹可能一直贴到画布边缘（火焰环就是），
        没有余量时膨胀会在画布边界被硬裁成一条直线。
        """
        pad = int(math.ceil(gap)) + 2
        mask = alpha >= INK_THRESHOLD
        padded = np.zeros((mask.shape[0] + pad * 2, mask.shape[1] + pad * 2), bool)
        padded[pad:pad + mask.shape[0], pad:pad + mask.shape[1]] = mask
        dil = dilate_disk(padded, gap)
        loops = [rdp(lp, tol) for lp in trace_loops(dil)]
        return [lp - pad for lp in loops]

    records = []
    stats = {}

    # ---------- Logo ----------
    # 每条闭合轮廓的切点与「汇合点」：
    #   core-outer  底边中点 + 外顶点      → 两段沿底边向两侧、再上两条腰抵达顶点
    #   core-inner  缝左壁 + 缝底 + 缝右壁 + 内顶点
    #               → 两段同时向缝底下行；另两段分别绕行、上两条内腰抵达内顶点
    #   flame-*     底部 + 顶部            → 两段同时上行、在火焰顶部汇合
    l_loops = outline_loops(logo_a, gap_logo)
    logo_items = group_logo(l_loops)
    cx = lw / 2.0

    # 阶段名归一：缝隙两壁（slitL / slitR）在个别间隙取值下会成为某一段的终点，
    # 但它们和 slitBottom 属于同一段「入缝」笔画，因此统一归到 slitBottom，
    # 前台只需要认 slitBottom / apex / top 三个名字（见 hero-intro.js 的 planOf）。
    STAGE_ALIAS = {'slitL': 'slitBottom', 'slitR': 'slitBottom'}
    STAGE_ORDER = {'slitBottom': 1, 'apex': 2, 'top': 4}

    def logo_cuts(it):
        pts = it['pts']
        top = (cx, float(pts[:, 1].min()))
        bottom = (cx, float(pts[:, 1].max()))
        g = it['group']
        if g == 'core-outer':
            return [('apex', top), ('start', bottom)], {'apex'}
        if g == 'core-inner':
            # 槽的两壁：取缝隙内、槽口稍下方的一点，最近点自然落在壁上
            # 缝隙内取点：槽宽 19px（两壁在 cx±9.5），所以 ±4 一定落在槽内，
            # 最近点必然落在壁上。刻意**不依赖 gap** —— 间隙调到 0.5px 时
            # 「cx − gap − 1」会贴着中线，最近点可能跳到槽底。
            wall_l = (cx - 4.0, 398.0)
            wall_r = (cx + 4.0, 398.0)
            slit_bottom = (cx, bottom[1] + 8.0)
            return [('slitBottom', slit_bottom), ('apex', top),
                    ('slitL', wall_l), ('slitR', wall_r)], {'slitBottom', 'apex'}
        return [('top', top), ('start', bottom)], {'top'}

    for it in logo_items:
        targets, converge = logo_cuts(it)
        arcs = cut_contour(it['pts'], targets, converge)
        kept = 0
        for stage, seg in arcs:
            stage = STAGE_ALIAS.get(stage, stage)
            # 间隙很小时，两个切点可能落在同一处，切出一段零长度的弧。
            # 这种段没有笔可走，直接丢掉（否则前台会分到 0ms 的动画，
            # 而 _symmetry 统计里还会出现除零）。
            if len(seg) < 2 or poly_len(seg) < 1.5:
                continue
            records.append(dict(
                id='%s-%d' % (it['group'], kept),
                group=it['group'],
                stage=stage,
                order=STAGE_ORDER[stage] if it['group'] != 'flame-inner' else 5,
                d=to_d(seg),
                length=round(poly_len(seg), 2),
                start=[round(float(seg[0][0]), 2), round(float(seg[0][1]), 2)],
                meet=[round(float(seg[-1][0]), 2), round(float(seg[-1][1]), 2)],
                src='logo',
                points=int(len(seg)),
            ))
            kept += 1
    stats['logo_loops'] = len(l_loops)
    stats['logo_sym'] = _symmetry(records, 'logo')

    # ---------- 文字 ----------
    w_loops = outline_loops(word_a, gap_word)
    word_items, cuts = group_wordmark(w_loops)
    stats['word_loops'] = len(w_loops)
    stats['cuts'] = [round(c, 1) for c in cuts]

    for it in word_items:
        pts = it['pts']
        si = int(np.argmin(pts[:, 1] + np.abs(pts[:, 0] - float(pts[:, 0].mean())) * 0.01))
        closed = np.vstack([pts[si:], pts[:si], pts[:1]])
        records.append(dict(
            id='%s-%d' % (it['group'], it['index']),
            group=it['group'],
            order=10 + it['glyph'],
            d=to_d(closed, closed=True),
            length=round(poly_len(closed), 2),
            start=[round(float(closed[0][0]), 2), round(float(closed[0][1]), 2)],
            src='word',
            glyph=it['glyph'],
            points=int(len(closed)),
        ))
    stats['word_per_glyph'] = {k: sum(1 for r in records
                                      if r['src'] == 'word' and r.get('glyph') == k)
                               for k in range(4)}

    return records, stats, (lw, lh, ww, wh)


def _symmetry(records, src):
    """同一 (group, stage) 内最长/最短段之比 —— 越接近 1 越说明两侧对称、速度一致。"""
    out = {}
    buckets = {}
    for rec in records:
        if rec['src'] != src:
            continue
        buckets.setdefault((rec['group'], rec['stage']), []).append(rec['length'])
    for (g, st), lens in buckets.items():
        lens = [v for v in lens if v > 0]
        if len(lens) >= 2:
            out['%s/%s' % (g, st)] = round(max(lens) / min(lens), 3)
    return out


def viewbox(records, src, dims):
    """按某组路径的实际范围给出 viewBox（含 1px 余量），保证边缘不被裁。"""
    w, h = (dims[0], dims[1]) if src == 'logo' else (dims[2], dims[3])
    xs, ys = [], []
    for rec in records:
        if rec['src'] != src:
            continue
        for x, y in parse_d(rec['d']):
            xs.append(x)
            ys.append(y)
    if not xs:
        return [0, 0, w, h]
    x0, x1 = max(-w, min(xs) - 1), min(w * 2, max(xs) + 1)
    y0, y1 = max(-h, min(ys) - 1), min(h * 2, max(ys) + 1)
    return [round(x0, 1), round(y0, 1), round(x1 - x0, 2), round(y1 - y0, 2)]


def parse_d(d):
    return [(float(m.group(1)), float(m.group(2)))
            for m in re.finditer(r'[ML]([-\d.]+)\s+([-\d.]+)', d)]


# ------------------------------------------------------------------ 断言 --

def check(records, gap_logo, gap_word):
    """几何断言：路径点离真实墨迹必须至少 gap − 1.5 px。

    留 1.5px 余量是两处必然误差之和：
      · 圆盘膨胀是整数位移近似，边界离墨迹最远可比标称半径少约 0.7px；
      · 折线简化（TOL=0.7）会把顶点向内拉最多 0.7px。
    两者相加约 1.4px，取 1.5px 作上限。真正的保证是「不相交」——
    这个断言就是守住它，同时把实测最小值打出来，便于判断间隙还够不够。
    """
    masks = {'logo': ink_alpha(LOGO_SRC) >= INK_THRESHOLD,
             'word': ink_alpha(WORD_SRC) >= INK_THRESHOLD}
    gaps = {'logo': gap_logo, 'word': gap_word}
    stats = {}

    for rec in records:
        m = masks[rec['src']]
        limit = gaps[rec['src']] - 1.5
        R = int(math.ceil(gaps[rec['src']])) + 2
        best = 1e9
        for x, y in parse_d(rec['d']):
            xi, yi = int(round(x)), int(round(y))
            d = 1e9
            for dy in range(-R, R + 1):
                yy = yi + dy
                if yy < 0 or yy >= m.shape[0]:
                    continue
                row = m[yy]
                for dx in range(-R, R + 1):
                    xx = xi + dx
                    if xx < 0 or xx >= m.shape[1] or not row[xx]:
                        continue
                    v = math.hypot(dx, dy)
                    if v < d:
                        d = v
            if d < best:
                best = d
            if d < limit:
                raise SystemExit('几何断言失败：%s 的路径点 (%s, %s) 离真实墨迹只有 %.2fpx'
                                 '（要求 ≥ %.2f）' % (rec['id'], fmt(x), fmt(y), d, limit))
        stats[rec['id']] = round(best, 2)

    for need in ('core-outer', 'core-inner', 'flame-outer', 'flame-inner'):
        if not any(r['src'] == 'logo' and r['group'] == need for r in records):
            raise SystemExit('结构断言失败：缺少 %s' % need)
    for need in ('apex', 'slitBottom', 'top'):
        if not any(r['stage'] == need for r in records):
            raise SystemExit('结构断言失败：缺少汇合阶段 %s' % need)
    if sum(1 for r in records if r['src'] == 'logo' and r['group'] == 'core-inner') != 4:
        raise SystemExit('结构断言失败：core-inner 应切成 4 段（两段入缝 + 两段上腰）')
    glyphs = sorted({r['glyph'] for r in records if r['src'] == 'word'})
    if glyphs != [0, 1, 2, 3]:
        raise SystemExit('结构断言失败：文字应分到 4 个字，实得 %s' % glyphs)
    return stats


# ------------------------------------------------------------------ 输出 --

JS_HEADER = '''/* ==========================================================================
   GLEAM · 首屏开场勾勒线数据（**生成物，请勿手改**）
   --------------------------------------------------------------------------
   由 tools/trace-intro.py 从 assets/images/brand/ 的墨迹版素材反推生成：
     源图  gleam-logo-mark-ink.png / gleam-wordmark-zh-ink.png
     方法  墨迹掩膜 → 圆盘膨胀 → 追踪闭合轮廓 → 折线简化（容差 %s px）
     间隙  Logo %s px / 文字 %s px（膨胀半径就是间隙）
     切段  Logo 的每条轮廓在「起点 / 汇合点」处切成 a、b 两段，
           两段都从同一起点出发、朝相反方向推进；
           a、b 弧长不等时，前台按长度比例分配时长，因此同时到达汇合点
    为什么坐标这样写  仍用源图像素坐标，因此与真实 Logo/文字图片同尺度、
                      天然对齐，不需要任何手工定位

   字段：
     id      段标识（group + a/b）
     group  core-inner / core-outer / flame-outer / flame-inner / word-gN
     order  绘制分组顺序（越小越早）
     d      路径数据（源图像素坐标）
     length 该段弧长（源图像素）
     start  起点（源图像素）；同一 group 的 a、b 共用同一个 start
     meet   a、b 的汇合点
   重新生成：python tools/trace-intro.py
   ========================================================================== */

export const ART = %s;
'''


def emit(records, dims, out_path, gap_logo, gap_word, tol):
    lw, lh, ww, wh = dims
    payload = {
        'gap': {'logo': gap_logo, 'word': gap_word},
        'logo': {'w': lw, 'h': lh, 'viewBox': viewbox(records, 'logo', dims)},
        'word': {'w': ww, 'h': wh, 'viewBox': viewbox(records, 'word', dims)},
        'paths': records,
    }
    body = json.dumps(payload, ensure_ascii=False, indent=0, separators=(',', ':'))
    body = body.replace('},{', '},\n{').replace('"paths":[', '"paths":[\n')
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, 'w', encoding='utf-8', newline='\n') as f:
        f.write(JS_HEADER % (('%.2f' % tol).rstrip('0').rstrip('.'),
                             fmt(gap_logo), fmt(gap_word), body))
    return os.path.getsize(out_path)


def dump(records, stats, dims, gap_logo, gap_word):
    print('=' * 74)
    print('轮廓结构（间隙：Logo %s px / 文字 %s px）' % (fmt(gap_logo), fmt(gap_word)))
    print('=' * 74)
    print('Logo：闭合轮廓 %d 条 → 切成 %d 段'
          % (stats['logo_loops'], sum(1 for r in records if r['src'] == 'logo')))
    for rec in records:
        if rec['src'] != 'logo':
            continue
        print('  %-13s %-10s 弧长 %7.1f  点数 %4d  起点 (%6s,%6s)  汇合 (%6s,%6s)'
              % (rec['group'], rec['stage'], rec['length'], rec['points'],
                 fmt(rec['start'][0]), fmt(rec['start'][1]),
                 fmt(rec['meet'][0]), fmt(rec['meet'][1])))
    print('  同阶段最长/最短比（接近 1 = 两侧速度一致）：%s' % stats['logo_sym'])
    print('文字：闭合轮廓 %d 条 → 4 个字（切分线 %s，每字段数 %s）'
          % (stats['word_loops'], stats['cuts'], stats['word_per_glyph']))
    for rec in records:
        if rec['src'] != 'word':
            continue
        print('  %-14s 弧长 %7.1f  点数 %4d  起点 (%6s,%6s)'
              % (rec['id'], rec['length'], rec['points'],
                 fmt(rec['start'][0]), fmt(rec['start'][1])))
    print('合计顶点 %d 个' % sum(r['points'] for r in records))


def debug_png(records, dims, gap_logo, path):
    """把真实图形与生成的路径画在一张图上，用于人工核对起点与走向。"""
    lw, lh, ww, wh = dims
    pad = int(math.ceil(gap_logo)) + 12
    cw = max(lw, ww) + pad * 2
    ch = lh + wh + pad * 3 + 24
    img = Image.new('RGB', (cw, ch), (18, 18, 20))
    dr = ImageDraw.Draw(img)

    def paste_ink(alpha, ox, oy):
        a = (np.clip(alpha, 0, 1) * 255).astype(np.uint8)
        layer = Image.new('RGBA', (alpha.shape[1], alpha.shape[0]), (74, 74, 82, 0))
        layer.putalpha(Image.fromarray(a))
        box = img.crop((ox, oy, ox + alpha.shape[1], oy + alpha.shape[0])).convert('RGBA')
        img.paste(Image.alpha_composite(box, layer).convert('RGB'), (ox, oy))

    paste_ink(ink_alpha(LOGO_SRC), pad, pad)
    paste_ink(ink_alpha(WORD_SRC), pad, pad + lh + 24)

    colors = {'core-inner': (255, 92, 92), 'core-outer': (255, 196, 64),
              'flame-outer': (96, 206, 255), 'flame-inner': (168, 132, 255)}
    for rec in records:
        off = pad if rec['src'] == 'logo' else pad + lh + 24
        pts = [(x + pad, y + off) for x, y in parse_d(rec['d'])]
        if len(pts) < 2:
            continue
        col = colors.get(rec['group'], (120, 232, 160))
        dr.line(pts, fill=col, width=1)
        sx, sy = pts[0]
        dr.ellipse([sx - 3, sy - 3, sx + 3, sy + 3], outline=(0, 255, 80))
        ex, ey = pts[-1]
        dr.ellipse([ex - 2, ey - 2, ex + 2, ey + 2], outline=(255, 0, 255))

    img = img.resize((img.width * 2, img.height * 2), Image.LANCZOS)
    img.save(path)
    print('调试图：%s（绿圈=起点，紫圈=汇合点）' % os.path.relpath(path, ROOT))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--gap-logo', type=float, default=GAP_LOGO)
    ap.add_argument('--gap-word', type=float, default=GAP_WORD)
    ap.add_argument('--tol', type=float, default=TOL)
    ap.add_argument('--out', default=OUT_JS)
    ap.add_argument('--dump', action='store_true', help='只分析，不写文件')
    ap.add_argument('--check', action='store_true', help='生成后做几何断言')
    ap.add_argument('--debug-png', default='')
    args = ap.parse_args()

    for p in (LOGO_SRC, WORD_SRC):
        if not os.path.isfile(p):
            sys.exit('找不到素材：%s（先运行 tools/prepare-logo.py）' % p)

    records, stats, dims = build(args.gap_logo, args.gap_word, args.tol)
    dump(records, stats, dims, args.gap_logo, args.gap_word)

    if args.debug_png:
        debug_png(records, dims, args.gap_logo, os.path.join(ROOT, args.debug_png))

    if args.dump:
        return

    if args.check:
        stats = check(records, args.gap_logo, args.gap_word)
        lo = min(stats.values())
        print('几何断言通过：路径点离真实墨迹最近 %.2fpx（间隙 Logo %s / 文字 %s px）'
              % (lo, fmt(args.gap_logo), fmt(args.gap_word)))

    size = emit(records, dims, args.out, args.gap_logo, args.gap_word, args.tol)
    print('已生成 %s（%.1f KB）' % (os.path.relpath(args.out, ROOT), size / 1024.0))


if __name__ == '__main__':
    main()
