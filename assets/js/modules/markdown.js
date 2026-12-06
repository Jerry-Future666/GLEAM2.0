/* ==========================================================================
   GLEAM · 极简 Markdown 渲染器
   --------------------------------------------------------------------------
   只实现 content/columns/_TEMPLATE.md 里写明的子集，不引第三方库：
     ## / ### 标题、段落、**加粗**、*斜体*、`行内代码`、
     > 引用、- 无序列表、1. 有序列表、[链接](url)、![图](src)、--- 分隔线

   安全策略：
     · 所有正文文本先做 HTML 转义，再生成标签；
     · 不执行原始 HTML；
     · 链接 / 图片只允许 http(s)、mailto、tel 与相对路径，
       javascript: / data: / vbscript: 一律丢弃；
     · 外链加 rel="noopener noreferrer"。

   设计取舍：
     · 不做完整 CommonMark，不处理表格、脚注、代码块、嵌套列表；
     · 未知语法保持为普通文本，不报错、不吞内容；
     · 单换行保留为 <br>，方便写诗性短句。
   ========================================================================== */

/* 行内 token 的占位符使用 Unicode 私用区字符，正常文本几乎不可能出现。
   先用占位符保护代码 / 链接 / 图片，再对其余文本做转义与强调处理。 */
const TOKEN_OPEN = '\uE000';
const TOKEN_CLOSE = '\uE001';

export function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

/* 只放行明确安全的协议；相对路径保持原样，交给调用方的 resolve 处理。 */
function isSafeUrl(url) {
  const value = String(url || '').trim();
  if (!value) return false;
  if (/^(https?:|mailto:|tel:)/i.test(value)) return true;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return false;
  return true;
}

function isExternal(url) {
  return /^https?:/i.test(String(url || '').trim());
}

/* 图片只接受 http(s) 与相对路径；mailto / tel / data 等一律不放进 <img src>。 */
function isSafeImageUrl(url) {
  const value = String(url || '').trim();
  if (!value) return false;
  if (/^https?:/i.test(value)) return true;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return false;
  return true;
}

function attr(value) {
  return escapeHtml(value).replace(/\n/g, ' ');
}

function makeImage(url, alt, resolveSrc) {
  if (!isSafeImageUrl(url)) return escapeHtml(alt || '');
  const src = resolveSrc ? resolveSrc(url) : url;
  if (!src) return escapeHtml(alt || '');
  return '<img src="' + attr(src) + '" alt="' + attr(alt || '') +
    '" loading="lazy" decoding="async">';
}

function makeLink(url, label, resolveHref, inline) {
  if (!isSafeUrl(url)) return inline(label);
  const href = resolveHref ? resolveHref(url) : url;
  if (!href) return inline(label);
  /* 是否新窗口打开取决于**原文**是否为绝对外链，
     而不是解析后的 href —— 站内相对路径解析后也会带 http(s) 协议。 */
  const external = isExternal(url);
  return '<a href="' + attr(href) + '"' +
    (external ? ' target="_blank" rel="noopener noreferrer"' : '') +
    '>' + inline(label) + '</a>';
}

/* ------------------------------------------------------------ 行内渲染 -- */

export function renderInline(text, options = {}) {
  const resolveHref = options.resolveHref || null;
  const resolveSrc = options.resolveSrc || null;
  const stashed = [];

  function stash(html) {
    stashed.push(html);
    return TOKEN_OPEN + (stashed.length - 1) + TOKEN_CLOSE;
  }

  let source = String(text == null ? '' : text);

  /* 1. 行内代码优先级最高：里面的星号、方括号都按字面显示 */
  source = source.replace(/`([^`\n]+)`/g, (_, code) => (
    stash('<code>' + escapeHtml(code) + '</code>')
  ));

  /* 2. 图片先于链接处理，避免 ![alt](src) 被链接规则吃掉一部分 */
  source = source.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)/g,
    (_, alt, url) => stash(makeImage(url, alt, resolveSrc)));

  /* 3. 链接 */
  source = source.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)/g,
    (_, label, url) => stash(makeLink(url, label, resolveHref, (value) => escapeHtml(value))));

  /* 4. 其余文本统一转义，再做强调 —— 此时不可能再拼出标签 */
  source = escapeHtml(source);
  source = source.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  source = source.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');

  /* 5. 还原受保护的 token。token 里只可能是本模块生成的标签。 */
  return source.replace(/\uE000(\d+)\uE001/g, (_, index) => stashed[Number(index)] || '');
}

/* ------------------------------------------------------------ 块级渲染 -- */

const RE_HEADING = /^(#{2,3})\s+(.+?)\s*$/;
const RE_HR = /^\s*---+\s*$/;
const RE_QUOTE = /^\s*>\s?(.*)$/;
const RE_UL = /^\s*[-*]\s+(.+)$/;
const RE_OL = /^\s*\d+\.\s+(.+)$/;
const RE_IMAGE_ONLY = /^\s*!\[([^\]]*)\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)\s*$/;

function isBlockStart(line) {
  return RE_HEADING.test(line) || RE_HR.test(line) || RE_QUOTE.test(line) ||
    RE_UL.test(line) || RE_OL.test(line) || RE_IMAGE_ONLY.test(line);
}

export function renderMarkdown(source, options = {}) {
  const text = String(source == null ? '' : source).replace(/\r\n?/g, '\n');
  if (!text.trim()) return '';

  const lines = text.split('\n');
  const output = [];
  let i = 0;

  function inline(value) {
    return renderInline(value, options);
  }

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) { i += 1; continue; }

    if (RE_HR.test(line)) { output.push('<hr>'); i += 1; continue; }

    const heading = RE_HEADING.exec(line);
    if (heading) {
      const level = heading[1].length;
      output.push('<h' + level + '>' + inline(heading[2]) + '</h' + level + '>');
      i += 1;
      continue;
    }

    const imageOnly = RE_IMAGE_ONLY.exec(line);
    if (imageOnly) {
      const alt = imageOnly[1];
      const src = options.resolveSrc ? options.resolveSrc(imageOnly[2]) : imageOnly[2];
      if (isSafeImageUrl(imageOnly[2]) && src) {
        output.push('<figure><img src="' + attr(src) + '" alt="' + attr(alt) +
          '" loading="lazy" decoding="async">' +
          (alt ? '<figcaption>' + escapeHtml(alt) + '</figcaption>' : '') +
          '</figure>');
      }
      i += 1;
      continue;
    }

    /* 引用：收集连续的 > 行，内部按块级规则再渲染一次 */
    if (RE_QUOTE.test(line)) {
      const inner = [];
      while (i < lines.length && (RE_QUOTE.test(lines[i]) || !lines[i].trim())) {
        const match = RE_QUOTE.exec(lines[i]);
        inner.push(match ? match[1] : '');
        i += 1;
      }
      output.push('<blockquote>' + renderMarkdown(inner.join('\n'), options) + '</blockquote>');
      continue;
    }

    /* 无序列表：每项一行；缩进的续行并入上一项 */
    if (RE_UL.test(line)) {
      const items = [];
      while (i < lines.length && RE_UL.test(lines[i])) {
        let item = RE_UL.exec(lines[i])[1];
        i += 1;
        while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i]) &&
               /^\s+/.test(lines[i])) {
          item += ' ' + lines[i].trim();
          i += 1;
        }
        items.push('<li>' + inline(item) + '</li>');
      }
      output.push('<ul>' + items.join('') + '</ul>');
      continue;
    }

    /* 有序列表 */
    if (RE_OL.test(line)) {
      const items = [];
      while (i < lines.length && RE_OL.test(lines[i])) {
        let item = RE_OL.exec(lines[i])[1];
        i += 1;
        while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i]) &&
               /^\s+/.test(lines[i])) {
          item += ' ' + lines[i].trim();
          i += 1;
        }
        items.push('<li>' + inline(item) + '</li>');
      }
      output.push('<ol>' + items.join('') + '</ol>');
      continue;
    }

    /* 普通段落：收集到空行或下一个块级语法为止 */
    const paragraph = [line];
    i += 1;
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) {
      paragraph.push(lines[i]);
      i += 1;
    }
    output.push('<p>' + inline(paragraph.join('\n')).replace(/\n/g, '<br>') + '</p>');
  }

  return output.join('\n');
}

/* -------------------------------------------------------------- 字数 -- */

function stripMarkdown(source) {
  return String(source == null ? '' : source)
    .replace(/\r\n?/g, '\n')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*(?:[-*]|\d+\.)\s+/gm, '')
    .replace(/^\s*---+\s*$/gm, '')
    .replace(/\*\*([^*]*)\*\*/g, '$1')
    .replace(/\*([^*]*)\*/g, '$1')
    .replace(/<[^>]*>/g, '');
}

/* 汉字逐字计，连续的拉丁字母 / 数字按 1 个词计；标点与空白不计。 */
export function countWords(source) {
  const text = stripMarkdown(source);
  const cjk = text.match(/[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/g);
  const latin = text.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g);
  return (cjk ? cjk.length : 0) + (latin ? latin.length : 0);
}

export { stripMarkdown };
