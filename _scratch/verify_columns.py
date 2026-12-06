# 专栏页面结构与接线检查（不随站点提交）
# 运行：python _scratch/verify_columns.py
import json
import re
import sys
from pathlib import Path

from lxml import html as lxml_html

sys.stdout.reconfigure(encoding="utf-8")

ROOT = Path(__file__).resolve().parent.parent
errors = []
checks = 0


def check(name, condition, detail=""):
    global checks
    checks += 1
    if not condition:
        errors.append(f"{name}" + (f" — {detail}" if detail else ""))


def read(path):
    return (ROOT / path).read_text(encoding="utf-8")


def resolve_link(page_path, href):
    """把页面里的相对 href 解析成项目内的实际文件；外链 / 锚点返回 None。"""
    href = href.strip()
    if not href or href.startswith("#") or re.match(r"^(?:https?:|mailto:|tel:)", href, re.I):
        return None
    href = href.split("#", 1)[0].split("?", 1)[0]
    if href.startswith("/"):
        errors.append(f"页面 {page_path} 出现根路径链接：{href}")
        return None
    target = (ROOT / page_path).parent.joinpath(href).resolve()
    if target.is_dir():
        target = target / "index.html"
    return target


def verify_page(page_path, required_xpath):
    text = read(page_path)
    doc = lxml_html.fromstring(text)

    check(f"{page_path}: 只有一个小标题 h1", len(doc.xpath("//h1")) == 1)
    for label, xpath in required_xpath:
        check(f"{page_path}: 缺少 {label}", len(doc.xpath(xpath)) > 0)

    for href in doc.xpath("//a/@href"):
        target = resolve_link(page_path, href)
        if target is not None:
            check(f"{page_path}: 链接目标不存在 {href}", target.exists())

    for href in doc.xpath("//link[@rel='stylesheet']/@href | //script[@src]/@src"):
        target = resolve_link(page_path, href)
        if target is not None:
            check(f"{page_path}: 资源不存在 {href}", target.exists())

    for attr in doc.xpath("//@src | //@href"):
        check(f"{page_path}: 硬编码根路径 {attr}", not attr.startswith("/"))

    return doc


print("== 页面结构 ==")
verify_page("columns/index.html", [
    ("列表挂载点", "//*[@data-columns]"),
    ("列表容器", "//*[@data-columns-list]"),
    ("筛选容器", "//*[@data-columns-filters]"),
    ("状态容器", "//*[@data-columns-status]"),
    ("空态容器", "//*[@data-columns-empty]"),
    ("列表样式", "//link[contains(@href,'pages/columns.css')]"),
])
verify_page("columns/article.html", [
    ("正文挂载点", "//*[@data-article]"),
    ("正文容器", "//*[@data-article-body]"),
    ("元信息容器", "//*[@data-article-meta]"),
    ("上下篇容器", "//*[@data-article-pager]"),
    ("正文样式", "//link[contains(@href,'pages/article.css')]"),
])
verify_page("help/declarations.html", [
    ("查询挂载点", "//*[@data-declarations]"),
    ("查询表单", "//*[@data-declarations-form]"),
    ("编号输入", "//*[@data-declarations-input]"),
    ("结果容器", "//*[@data-declarations-result]"),
    ("查询样式", "//link[contains(@href,'pages/declarations.css')]"),
])

print("== 数据 ==")
columns = json.loads(read("content/columns.json"))
declarations = json.loads(read("content/declarations.json"))
category_ids = {entry["id"] for entry in columns["categories"]}
check("分类为四类", len(columns["categories"]) == 4)
check("示例为三篇", len(columns["items"]) == 3)
check("声明数据为占位", "占位" in declarations.get("_status", ""))

for item in columns["items"]:
    slug = item["slug"]
    check(f"{slug}: 分类合法", item["category"] in category_ids)
    check(f"{slug}: md 存在", (ROOT / "content/columns" / f"{slug}.md").exists())
    check(f"{slug}: 状态 published", item["status"] == "published")
    code = item.get("declaration", "")
    match = re.fullmatch(r"([A-Z])([1-9]{1,9})", code)
    check(f"{slug}: 声明编号格式", bool(match), code)
    if match:
        group = declarations["classes"].get(match.group(1))
        check(f"{slug}: 声明集合存在", bool(group), code)
        if group:
            for digit in match.group(2):
                check(f"{slug}: 声明 {digit} 存在", digit in group["statements"], code)

print("== 正文 ==")
for item in columns["items"]:
    md = read(f"content/columns/{item['slug']}.md")
    check(f"{item['slug']}: 正文不写一级标题", not re.search(r"^#\s+", md, re.M))
    check(f"{item['slug']}: 没有根路径链接", not re.search(r"\]\(/", md))
    check(f"{item['slug']}: 字数不少于 500", len(re.findall(r"[\u4e00-\u9fff]", md)) >= 500,
          str(len(re.findall(r"[\u4e00-\u9fff]", md))))

print("== CSS ==")
for css_path in [
    "assets/css/pages/columns.css",
    "assets/css/pages/article.css",
    "assets/css/pages/declarations.css",
    "assets/css/pages/inner.css",
]:
    css = read(css_path).replace("/*", "").replace("*/", "")
    check(f"{css_path}: 花括号平衡", css.count("{") == css.count("}"))
    check(f"{css_path}: 无硬编码十六进制色值", not re.search(r"#[0-9a-fA-F]{3,8}\b", css))

tokens = read("assets/css/tokens.css")
for variable in ["--c-fill-subtle", "--article-measure", "--columns-row-gap"]:
    check(f"tokens.css: 缺少 {variable}", variable in tokens)

print("== 接线 ==")
site = read("assets/js/site.js")
for import_name in ["initColumnsList", "initColumnsArticle", "initDeclarations"]:
    check(f"site.js: 未装配 {import_name}", import_name in site)

for module_path in [
    "assets/js/modules/markdown.js",
    "assets/js/modules/columns-list.js",
    "assets/js/modules/columns-article.js",
    "assets/js/modules/declarations.js",
]:
    check(f"{module_path}: 存在", (ROOT / module_path).exists())

help_page = read("help/index.html")
check("帮助页: 有声明查询入口", "declarations.html" in help_page)

serve = read("tools/serve.mjs")
check("LAN guard: 放行专栏正文", "PUBLIC_COLUMN_MD" in serve and "PUBLIC_COLUMN_MD.test" in serve)
check("LAN guard: 仍拦截项目 Markdown", "LOCAL_ONLY_PATH" in serve and r"\.md$" in serve)

readme = read("README.md")
check("README: 说明专栏正文例外", "content/columns/<slug>.md" in readme and "专栏正文是例外" in readme)

print()
if errors:
    print(f"失败 {len(errors)} 项：")
    for error in errors:
        print("  ✗", error)
    print(f"\n通过 {checks - len(errors)} 项，失败 {len(errors)} 项。")
    sys.exit(1)

print(f"专栏结构与接线检查全部通过：{checks} 项。")
