# -*- coding: utf-8 -*-
"""GLEAM · 首页展示字体子集化（第 22 批）

    为什么需要它
    ------------------------------------------------------------------------
    用户要求「首页的版块标题用思源黑体 CN Bold，说明小字用思源黑体 Medium
    （1.8 倍行距）」。全站字体栈里已经写了 Source Han Sans / Noto Sans SC，
    但**不能指望访客机器上装了它** —— iPhone 上会回落到苹方，视觉就不受控了。

    思源黑体全字库 17MB，绝不能直接当 Web 字体加载（D23 早就记过这一点）。
    正确做法是「按站内实际用字子集化」：
      · 只扫描**首页**（index.html）里出现的字符；
      · 从本机已装的 Noto Sans SC 可变字体（思源黑体同源字形）切出这些字形；
      · 保留 wght 轴，因此一个文件同时提供 Medium(500) 与 Bold(700)；
      · 输出 woff2，预计几十 KB。

    只作用于 .region__title 与 .region__lead 两个选择器（见 home.css），
    其余页面、其余文字完全不受影响 —— 这也是为什么它不写成全站字体。

    用法：
      python tools/subset-font.py            # 生成 assets/fonts/gleam-sans-sc-home.woff2
      python tools/subset-font.py --report   # 只报告字符数与预估体积，不写文件
      python tools/subset-font.py --text "恒熠聚声"   # 换一组字符（调试用）

    依赖：fontTools + brotli（本项目已装，见 D23 / Q6m）。
"""

from __future__ import annotations

import argparse
import os
import re
import sys

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
INDEX = os.path.join(ROOT, "index.html")
OUT_DIR = os.path.join(ROOT, "assets", "fonts")
OUT_NAME = "gleam-sans-sc-home.woff2"

# 本机可用的思源黑体同源字体（按优先级）。Noto Sans SC 与 Source Han Sans 是
# 同一套字形的两个名字（Google / Adobe 双品牌发行），因此子集出来的字形就是思源黑体。
FONT_CANDIDATES = [
    os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Fonts", "NotoSansSC-VF.ttf"),
    os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Fonts", "SourceHanSansCN-VF.ttf"),
    os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Fonts", "NotoSansSC-Regular.otf"),
]

# 除了首页正文，再补一组「以后大概率会用到」的字符：
# 数字、英文、常用标点、以及版块名称本身（改文案时不至于立刻掉字）。
EXTRA = (
    "恒熠聚声GLEAMgleam"
    "0123456789"
    "，。、：；！？（）《》〈〉“”‘’·—…–％"
    "资讯专栏作品集盛世关于我们帮助首页"
    "了解更多"
)


def home_chars() -> str:
    """抓 index.html 里所有可见文字（去掉标签、注释与脚本）。"""
    html = open(INDEX, encoding="utf-8").read()
    html = re.sub(r"<!--.*?-->", " ", html, flags=re.S)
    html = re.sub(r"<(script|style)\b.*?</\1>", " ", html, flags=re.S)
    text = re.sub(r"<[^>]+>", " ", html)
    text = text.replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
    return text


def build_charset(text: str | None) -> str:
    raw = (text if text is not None else home_chars()) + EXTRA
    keep = []
    seen = set()
    for ch in raw:
        if ch in seen:
            continue
        seen.add(ch)
        # 空白与不可见字符不需要字形
        if ch.isspace() and ch != " ":
            continue
        keep.append(ch)
    return "".join(keep)


def pick_font(explicit: str | None) -> str:
    if explicit:
        if not os.path.isfile(explicit):
            sys.exit("找不到字体文件：%s" % explicit)
        return explicit
    for path in FONT_CANDIDATES:
        if os.path.isfile(path):
            return path
    sys.exit("没有找到可用的思源黑体/Noto Sans SC：\n  " + "\n  ".join(FONT_CANDIDATES))


def subset(font_path: str, chars: str, out_path: str) -> tuple[int, int]:
    from fontTools import subset as ftsubset
    from fontTools.ttLib import TTFont

    font = TTFont(font_path)
    if "fvar" not in font:
        print("⚠️ 这不是可变字体，输出的只有单一字重")

    # 选项刻意保持**默认**，只打开两件事：
    #   · notdef_outline —— 保留 .notdef 的轮廓（否则缺字时什么都没有）
    #   · glyph_names = False —— 不写 glyph 名，体积更小
    # 曾经的坑：手工把 layout_features 设成 ["*"]（保留全部特性）会让特性表里
    # 引用的、但没被字符集保留下来的字形（例如 exclam）在生成 glyf 时 KeyError。
    # 默认的「按保留字形裁剪特性表」才是对的。
    # 可变字体的 fvar / gvar / HVAR / avar 等轴表默认就会被保留 —— 这是关键：
    # 轴表一丢，Medium 与 Bold 都会塌成默认字重（实测 500 / 700 的轮廓确实不同）。
    options = ftsubset.Options()
    options.notdef_outline = True
    options.glyph_names = False

    subsetter = ftsubset.Subsetter(options)
    subsetter.populate(text=chars)
    subsetter.subset(font)

    font.flavor = "woff2"
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    font.save(out_path)
    return len(font.getGlyphOrder()), os.path.getsize(out_path)


def main() -> int:
    ap = argparse.ArgumentParser(description="首页展示字体子集化")
    ap.add_argument("--font", default=None, help="指定源字体（默认自动查找思源黑体/Noto Sans SC）")
    ap.add_argument("--text", default=None, help="只保留这些字符（默认扫描首页 + 常用补充）")
    ap.add_argument("--report", action="store_true", help="只报告，不写文件")
    ap.add_argument("--out", default=os.path.join(OUT_DIR, OUT_NAME))
    args = ap.parse_args()

    chars = build_charset(args.text)
    font_path = pick_font(args.font)
    print("源字体：%s" % font_path)
    print("字符数：%d" % len(chars))
    print("字符集：%s" % chars)

    if args.report:
        tmp = os.path.join(ROOT, "_scratch", "_font-report.woff2")
        glyphs, size = subset(font_path, chars, tmp)
        os.remove(tmp)
        print("预估：%d 个字形 → %.1f KB" % (glyphs, size / 1024.0))
        return 0

    glyphs, size = subset(font_path, chars, args.out)
    print("已生成 %s（%d 个字形，%.1f KB）"
          % (os.path.relpath(args.out, ROOT), glyphs, size / 1024.0))
    return 0


if __name__ == "__main__":
    sys.exit(main())
