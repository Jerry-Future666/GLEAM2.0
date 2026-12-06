# -*- coding: utf-8 -*-
"""GLEAM · 首页七个版块的图案生成器（第 20 批）

   为什么是脚本而不是手写 path：
     七个图案里有大量圆弧、三次贝塞尔（书页）、按包络算出来的频谱柱 ——
     手写坐标改一次要算一晚上。这里把几何写成参数，跑一次直接生成
     内联 SVG 并写回 index.html，想调弧长 / 柱子密度 / 书页弧度只改下面的数。

   产出形态（刻意选择）：
     · **内联**在 index.html 里，不用 <img>、不用运行时 JS —— 首屏就有、零额外请求；
     · 颜色全部走 CSS（`currentColor` 与 `var(--c-cta)`），因此不违背
       「颜色只由设计变量定义」这条产品决定；
     · 线宽不给在这里：由 home.css 的三个类 `a-line / a-mid / a-hair` 统一控制，
       单位是 SVG 用户单位（因此「滚入自绘」的 pathLength + dasharray 才成立）；
     · 需要「自绘」的笔划带 `pathLength="1" data-draw`，由 home.css 用
       stroke-dashoffset 过渡完成，JS 只管加 class（复用 reveal.js）。

   用法：
     python tools/region-art.py            # 生成并写回 index.html
     python tools/region-art.py --check    # 只检查，不写文件
     python tools/region-art.py --print    # 只打印生成的片段
"""
from __future__ import annotations

import argparse
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INDEX = ROOT / "index.html"

# ------------------------------------------------------------------ 画板参数 --
# 设计空间与 SVG 的 viewBox 完全一致；页面上按 .region__art 的 16:9 缩放。
ART_W, ART_H = 800, 450
BASE_Y = 372                      # 七块共用的基准线（"地平线"）
BASE_X0, BASE_X1 = 150, 650

# 线宽不在这里：由 home.css 的三个类给出（CSS px），见文件头的说明。

# 两枚图标（GLEAM BOOK / 帮助）的造型取自用户 2026-10-25 提供的图标代码
# （180×135 视图，线宽 2.2，圆头圆角）。这里只借用**形状**，按下面两个倍率
# 线性放大到本画板，因此曲率、比例与参考图完全一致。
BOOK_SCALE = 3.2     # 书本：参考 112×80 → 画板 358×256
HELP_SCALE = 4.8     # 问号：参考 34×53 → 画板 163×255（与其他六块同一高度量级）


# --------------------------------------------------------------- 小工具 ------

def n(v: float) -> str:
    """坐标格式化：去掉多余小数，保持 SVG 体积小、diff 干净。"""
    if abs(v - round(v)) < 0.05:
        return str(int(round(v)))
    return f"{v:.1f}"


def attrs(cls: str, opacity: float | None = None, draw: bool = False,
          delay: float | None = None) -> str:
    parts = [f'class="{cls}"']
    if opacity is not None:
        parts.append(f'stroke-opacity="{opacity:g}"')
    if draw:
        parts.append('pathLength="1" data-draw=""')
        if delay:
            parts.append(f'style="--d:{delay:.3f}s"')
    return " ".join(parts)


def line(x1, y1, x2, y2, cls="a-hair", opacity=None, draw=False, delay=None) -> str:
    """直线。需要自绘时必须走 <path>：pathLength 只在 path 上保证有效。"""
    if draw:
        return (f'<path {attrs(cls, opacity, True, delay)} '
                f'd="M{n(x1)} {n(y1)}L{n(x2)} {n(y2)}"/>')
    return (f'<line {attrs(cls, opacity)} '
            f'x1="{n(x1)}" y1="{n(y1)}" x2="{n(x2)}" y2="{n(y2)}"/>')


def path(d, cls="a-line", opacity=None, draw=False, delay=None) -> str:
    return f'<path {attrs(cls, opacity, draw, delay)} d="{d}"/>'


def rect(x, y, w, h, cls="a-line", opacity=None, draw=False, delay=None) -> str:
    """矩形。要自绘时同样改走 <path>：矩形上的 pathLength 在部分浏览器不生效，
       而 path 上是有保证的 —— 宁可多输出一点路径，也不要「有的框会画、有的不会」。"""
    if draw:
        d = f"M{n(x)} {n(y)}H{n(x + w)}V{n(y + h)}H{n(x)}Z"
        return path(d, cls, opacity, True, delay)
    return (f'<rect {attrs(cls, opacity)} '
            f'x="{n(x)}" y="{n(y)}" width="{n(w)}" height="{n(h)}"/>')


def dot(cx, cy, r) -> str:
    """蓝记号。每块只有一个（作品集里那个蓝环也算一个）。"""
    return f'<circle class="a-blue a-dot" cx="{n(cx)}" cy="{n(cy)}" r="{n(r)}"/>'


def ink_dot(cx, cy, r) -> str:
    """黑色实心点（只在「关于我们」的三个支点里用到）。"""
    return f'<circle class="a-dot a-dot--ink" cx="{n(cx)}" cy="{n(cy)}" r="{n(r)}"/>'


def ring(cx, cy, r, cls="a-mid a-blue", opacity=None) -> str:
    return f'<circle {attrs(cls, opacity)} cx="{n(cx)}" cy="{n(cy)}" r="{n(r)}" fill="none"/>'


def arc(cx, cy, r, a0, a1, cls="a-line", opacity=None, draw=False, delay=None) -> str:
    """按「钟面角度」画圆弧：0° 在 3 点方向，顺时针为正（与 SVG 的 y 轴向下一致）。"""
    p0 = (cx + r * math.cos(math.radians(a0)), cy + r * math.sin(math.radians(a0)))
    p1 = (cx + r * math.cos(math.radians(a1)), cy + r * math.sin(math.radians(a1)))
    large = 1 if abs(a1 - a0) > 180 else 0
    d = f"M{n(p0[0])} {n(p0[1])}A{n(r)} {n(r)} 0 {large} 1 {n(p1[0])} {n(p1[1])}"
    return path(d, cls, opacity, draw, delay)


def cubic(p0, p1, p2, p3, cls="a-line", opacity=None, draw=False, delay=None) -> str:
    d = (f"M{n(p0[0])} {n(p0[1])}C{n(p1[0])} {n(p1[1])} "
         f"{n(p2[0])} {n(p2[1])} {n(p3[0])} {n(p3[1])}")
    return path(d, cls, opacity, draw, delay)


def poly(pts, cls="a-line", opacity=None, draw=False, delay=None, close=True) -> str:
    d = "M" + " L".join(f"{n(x)} {n(y)}" for x, y in pts) + ("Z" if close else "")
    return path(d, cls, opacity, draw, delay)


def baseline() -> str:
    """统一基准线 + 两端 6px 竖刻度。七块共用，读起来是同一条地平线。"""
    out = [line(BASE_X0, BASE_Y, BASE_X1, BASE_Y, "a-hair", 0.22)]
    for x in (BASE_X0, BASE_X1):
        out.append(line(x, BASE_Y - 6, x, BASE_Y, "a-hair", 0.22))
    return "".join(out)


# --------------------------------------------------------------- 七块图案 -----

def plate_news() -> str:
    """资讯：三条同心弧从基准线**中点**向上展开，像一圈信号从同一点扩散。

    〔第 22 批〕用户要求「资讯图案做视觉对齐」。
    原来的构图把信号源放在 (215, 372)、弧朝右上角散开，整块的视觉重心压在左下，
    和另外六块（都以 x=400 为中轴、坐落在同一条基准线上）并排时明显歪向一边。
    现在把源点搬到中轴上的 (400, 372)，三条弧以 270°（正上方）为中心对称展开，
    包围盒 x 157–643、y 122–372 —— 与 GLEAM BOOK（221–579 / 116–372）、关于我们
    （210–590 / 105–372）同一量级，七块排在一起时视觉重心与高度终于对齐了。
    母题没变：还是「同心弧 + 一枚蓝点」，只是摆正了。"""
    o = (400, BASE_Y)
    out = []
    for i, (r, a0, a1) in enumerate([(110, 198, 342), (180, 196, 344), (250, 194, 346)]):
        out.append(arc(o[0], o[1], r, a0, a1, "a-line",
                       opacity=1.0 - i * 0.24, draw=True, delay=i * 0.10))
    out.append(dot(*o, 7.5))
    out.append(baseline())
    return "".join(out)


def plate_columns() -> str:
    """专栏：三条分栏 + 栏间细线 + 长短不一的正文行；第一栏第一行是蓝的。"""
    col_w, gap = 104, 60
    x0 = 400 - (col_w * 3 + gap * 2) / 2
    total = col_w * 3 + gap * 2
    out = [line(x0, 156, x0 + total, 156, "a-hair", 0.22, draw=True, delay=0.0)]
    for i in (1, 2):
        sx = x0 + i * (col_w + gap) - gap / 2
        out.append(line(sx, 156, sx, BASE_Y, "a-hair", 0.12, draw=True, delay=0.06 * i))
    cols = [(x0, [104, 84, 104, 66, 94, 52]),
            (x0 + col_w + gap, [96, 104, 58, 104, 78]),
            (x0 + (col_w + gap) * 2, [104, 76, 90])]
    for ci, (cx, widths) in enumerate(cols):
        y = 180
        for wi, w in enumerate(widths):
            hot = (ci == 0 and wi == 0)
            cls = "a-line a-blue" if hot else "a-mid"
            out.append(line(cx, y, cx + w, y, cls, None if hot else 0.46 - wi * 0.03))
            y += 30
    out.append(baseline())
    return "".join(out)


def plate_works() -> str:
    """作品集：三只底边对齐的画框（高度不同 → 节奏），框内各放一枚品牌母题。"""
    frames = [(150, 232, 140, 140), (312, 162, 170, 210), (504, 242, 145, 130)]
    out = []
    for i, (x, y, w, h) in enumerate(frames):
        out.append(rect(x, y, w, h, "a-line", 0.90, draw=True, delay=i * 0.10))
    # 框 1：空心三角（Logo 母题）
    out.append(poly([(220, 268), (178, 348), (262, 348)], "a-mid", 0.55))
    # 框 2：圆环，整块唯一的蓝
    out.append(ring(397, 267, 54, cls="a-line a-blue"))
    # 框 3：定位十字（制图里的 registration mark，不与专栏的"长短行"撞语言）
    out.append(line(576.5 - 26, 306, 576.5 + 26, 306, "a-mid", 0.42))
    out.append(line(576.5, 306 - 26, 576.5, 306 + 26, "a-mid", 0.42))
    out.append(baseline())
    return "".join(out)


def plate_book() -> str:
    """GLEAM BOOK：展开的书本。

    〔第 22 批〕用户指定「换成下面这个代码里的那个长得像书的图标」，
    并已把一段 SVG 图标集发来。那枚图标是 180×135 视图里的「展开的书本」：
    左右两页各一条「上缘弧 + 外缘竖线 + 下缘弧」，中间一条书脊，每页两条内页线。

    这里**按参考造型重画**，但搬进本页的绘图语言 —— 原因是七块必须统一：
      · 坐标仍是 800×450 画板、坐落在共用基准线 y=372 上；
      · 仍然只有三档线宽（a-line 主笔 / a-hair 细线），颜色仍走 CSS 变量；
      · 仍然只有一枚蓝记号，并且只画主笔。
    参考坐标 → 画板的映射是一条纯线性变换（下面 X / Y 两个函数），
    所以形状比例、曲率与人给的图标完全一致，改大改小只动 BOOK_SCALE。
    映射后包围盒 x 221–579、y 116–372，与另外六块同一量级。"""
    k = BOOK_SCALE

    def X(x: float) -> float:
        return 400 + (x - 90) * k

    def Y(y: float) -> float:
        return BASE_Y - (105 - y) * k

    out = []
    # 左页 / 右页：上缘弧 → 外缘竖线 → 下缘弧，两页在底部中点收拢
    for sign, d in ((1, 0.0), (-1, 0.10)):
        x_out = 34 if sign == 1 else 146
        cx1 = 75 if sign == 1 else 105
        cx2 = 48 if sign == 1 else 132
        cx3 = 51 if sign == 1 else 129
        cx4 = 74 if sign == 1 else 106
        out.append(path(
            f"M{n(X(90))} {n(Y(43))}"
            f"C{n(X(cx1))} {n(Y(32))} {n(X(cx2))} {n(Y(25))} {n(X(x_out))} {n(Y(36))}"
            f"L{n(X(x_out))} {n(Y(89))}"
            f"C{n(X(cx3))} {n(Y(80))} {n(X(cx4))} {n(Y(89))} {n(X(90))} {n(Y(105))}",
            "a-line", 0.90, draw=True, delay=d))
        # 内页两条细线：贴着页缘走，交代「这是一本书」而不是一张纸
        out.append(cubic((X(41 if sign == 1 else 139), Y(44)),
                         (X(57 if sign == 1 else 123), Y(39)),
                         (X(73 if sign == 1 else 107), Y(45)),
                         (X(83 if sign == 1 else 97), Y(52)), "a-hair", 0.26))
        out.append(cubic((X(41 if sign == 1 else 139), Y(54)),
                         (X(57 if sign == 1 else 123), Y(50)),
                         (X(72 if sign == 1 else 108), Y(56)),
                         (X(83 if sign == 1 else 97), Y(63)), "a-hair", 0.26))
    # 书脊：两页的公共内缘，从页顶中点一直到基准线
    out.append(path(f"M{n(X(90))} {n(Y(43))}L{n(X(90))} {n(Y(105))}",
                    "a-line", 0.90, draw=True, delay=0.20))
    # 唯一的蓝记号：书脊底端收拢处，正好落在基准线上（与资讯、帮助的蓝点同一处语言）
    out.append(dot(X(90), Y(105), 7.5))
    out.append(baseline())
    return "".join(out)


def plate_music() -> str:
    """盛世：频谱从基准线向上生长，最中间那根（峰值）是蓝的。"""
    out = []
    for level in (64, 128, 192):
        out.append(line(200, BASE_Y - level, 600, BASE_Y - level, "a-hair", 0.055))
    count = 27
    heights = []
    for i in range(count):
        t = i / (count - 1)
        env = math.sin(math.pi * t) ** 0.8
        detail = 0.56 + 0.44 * math.sin(2 * math.pi * 3 * t - 0.7)
        heights.append(192 * env * detail + 7)
    peak = max(heights)
    for i, h in enumerate(heights):
        x = 200 + i * (400 / (count - 1))
        if i == count // 2:
            out.append(line(x, BASE_Y, x, BASE_Y - peak, "a-line a-blue",
                            draw=True, delay=i * 0.012))
        else:
            out.append(line(x, BASE_Y, x, BASE_Y - h, "a-line", 0.54, draw=True, delay=i * 0.012))
    out.append(baseline())
    return "".join(out)


def plate_about() -> str:
    """关于我们：三角的底边落在基准线上，三个顶点各一个点，顶点那个是蓝的。"""
    apex, bl, br = (400, 105), (210, BASE_Y), (590, BASE_Y)
    out = [poly([apex, bl, br], "a-line", 0.90, draw=True)]
    out.append(line(322, 322, 478, 322, "a-mid", 0.18))
    out.append(ink_dot(*bl, 6.2))
    out.append(ink_dot(*br, 6.2))
    out.append(dot(*apex, 7.5))
    out.append(baseline())
    return "".join(out)


def plate_help() -> str:
    """帮助：一条流畅的单线问号。

    〔第 22 批〕用户要求「问号重新画一个线条流畅的，参考下面代码里最后一个图标里的
    问号，但不要那个聊天气泡」。参考图标的问号是 `M76 53 C76 43 84 38 93 38
    C103 38 110 44 110 53 C110 61 104 65 97 70 C92 74 91 77 91 82` 加一个点，
    这里照这个造型重画（同一条连续曲线，四段三次贝塞尔），只去掉外面的气泡轮廓：
      · 曲线从左侧起笔，绕过顶部、沿右侧下来，再向内收到竖直的短柄；
      · 底下的圆点取蓝（全图唯一的蓝记号），并落在共用基准线上；
      · 曲线本身只有一笔，因此它在滚入时是「一笔画出问号」，不是三段拼接。
    映射与书本同一套：参考坐标 → 画板的纯线性变换，改大改小只动 HELP_SCALE。"""
    k = HELP_SCALE

    def X(x: float) -> float:
        return 400 + (x - 91) * k

    def Y(y: float) -> float:
        return BASE_Y - (91 - y) * k

    d = (f"M{n(X(76))} {n(Y(53))}"
         f"C{n(X(76))} {n(Y(43))} {n(X(84))} {n(Y(38))} {n(X(93))} {n(Y(38))}"
         f"C{n(X(103))} {n(Y(38))} {n(X(110))} {n(Y(44))} {n(X(110))} {n(Y(53))}"
         f"C{n(X(110))} {n(Y(61))} {n(X(104))} {n(Y(65))} {n(X(97))} {n(Y(70))}"
         f"C{n(X(92))} {n(Y(74))} {n(X(91))} {n(Y(77))} {n(X(91))} {n(Y(82))}")
    out = [path(d, "a-line", 0.90, draw=True), dot(X(91), Y(91), 7.5), baseline()]
    return "".join(out)


PLATES = [
    ("news", "资讯", "三条同心弧从基准线中点向上展开，起点是一枚蓝色小点"),
    ("columns", "专栏", "三条分栏与长短不一的正文行，第一栏第一行是蓝色"),
    ("works", "作品集", "三只底边对齐的画框，框内分别是三角、圆环与定位十字"),
    ("book", "GLEAM BOOK", "一本摊开的书：左右两页、中央书脊与页内细线，书脊底端是一枚蓝色小点"),
    ("music", "盛世", "从基准线向上的频谱，最中间一根是蓝色的峰值"),
    ("about", "关于我们", "一枚大三角，三个顶点各一个点，顶点那枚是蓝色"),
    ("help", "帮助", "一条流畅的单线问号，点落在基准线上"),
]

BUILDERS = {
    "news": plate_news,
    "columns": plate_columns,
    "works": plate_works,
    "book": plate_book,
    "music": plate_music,
    "about": plate_about,
    "help": plate_help,
}


def block(slug: str, name: str, aria: str) -> str:
    """生成一段内联 SVG。每行一个元素：这些图形以后大概率还要手调一两个坐标，
       排成一行会让人不敢改，也会让 diff 变成"整行替换"。"""
    body = BUILDERS[slug]()
    # 用 "</" 之外的自然断点切：每个元素都从 < 开始
    parts = re.findall(r'<(?:path|line|rect|circle)[^>]*/>', body)
    joined = "\n          ".join(parts)
    return (
        f'        <!-- region-art:{slug} · 由 tools/region-art.py 生成，请勿手改 -->\n'
        f'        <div class="region__art">\n'
        f'          <svg class="region__art-svg" viewBox="0 0 {ART_W} {ART_H}"\n'
        f'               role="img" aria-label="{name}版块图案：{aria}" focusable="false">\n'
        f'            {joined}\n'
        f'          </svg>\n'
        f'        </div>\n'
        f'        <!-- /region-art:{slug} -->'
    )


# ------------------------------------------------------------------ 写回 ------

def inject(text: str, slug: str, new_block: str) -> tuple[str, bool]:
    marker = re.compile(
        r'[ \t]*<!-- region-art:%s [^>]*-->.*?<!-- /region-art:%s -->' % (slug, slug),
        re.S)
    if marker.search(text):
        return marker.sub(lambda _m: new_block, text), True

    sec = re.compile(r'(<section class="region" id="%s"[^>]*>)(.*?)(\s*</section>)' % slug, re.S)
    m = sec.search(text)
    if not m:
        raise SystemExit(f"找不到 id={slug} 的版块，index.html 结构可能变了")
    body, changed = re.subn(r'<div class="region__visual"[^>]*>.*?</div>', new_block,
                            m.group(2), count=1, flags=re.S)
    if not changed:
        raise SystemExit(f"id={slug} 的版块里既没有生成标记，也没有 .region__visual 占位")
    return text[:m.start(2)] + body + text[m.end(2):], False


def main() -> int:
    ap = argparse.ArgumentParser(description="生成首页七个版块的图案并写回 index.html")
    ap.add_argument("--check", action="store_true", help="只检查，不写文件")
    ap.add_argument("--print", dest="do_print", action="store_true", help="只打印生成的片段")
    args = ap.parse_args()

    blocks = {slug: block(slug, name, aria) for slug, name, aria in PLATES}

    if args.do_print:
        for slug in blocks:
            print(blocks[slug])
            print()
        return 0

    text = INDEX.read_text(encoding="utf-8")
    used_markers = 0
    for slug, name, aria in PLATES:
        text, via_marker = inject(text, slug, blocks[slug])
        used_markers += 1 if via_marker else 0

    if args.check:
        missing = [f'region-art:{s}' for s, _n, _a in PLATES if f'region-art:{s}' not in text]
        print(f"标记 {used_markers}/7，缺失 {missing or '无'}")
        print(f"index.html 中 .region__art 出现 {text.count('class=\"region__art\"')} 次，"
              f".region__visual 残留 {text.count('region__visual')} 次")
        print(f"每块元素数："
              + "，".join(f"{s}={blocks[s].count('<') - 2}" for s, _n, _a in PLATES))
        return 0 if not missing else 1

    INDEX.write_text(text, encoding="utf-8")
    print(f"已写回 index.html（标记命中 {used_markers}/7）："
          + "、".join(s for s, _n, _a in PLATES))
    return 0


if __name__ == "__main__":
    sys.exit(main())

