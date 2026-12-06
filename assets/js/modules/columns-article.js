/* ==========================================================================
   GLEAM · 专栏正文
   --------------------------------------------------------------------------
   职责：
     · 读取 ?slug=，从 content/columns.json 找到已发布文章；
     · 拉取 content/columns/<slug>.md，用极简渲染器转成正文；
     · 填充标题、导语、元信息（作者 / 日期 / 声明编号 / 字数）；
     · 计算上一篇 / 下一篇（上一篇 = 更早，下一篇 = 更新）。

   设计依据：docs/COLUMNS_DESIGN.md §4。
   本模块只在带有 [data-article] 的页面启动。
   ========================================================================== */

import { renderMarkdown } from './markdown.js';

const SITE_ROOT = new URL('../../../', import.meta.url);
const INDEX_URL = new URL('content/columns.json', SITE_ROOT);
const CONTENT_ROOT = new URL('content/columns/', SITE_ROOT);

export function initColumnsArticle() {
  const root = document.querySelector('[data-article]');
  if (!root) return;

  const categoryEl = root.querySelector('[data-article-category]');
  const titleEl = root.querySelector('[data-article-title]');
  const leadEl = root.querySelector('[data-article-lead]');
  const metaEl = root.querySelector('[data-article-meta]');
  const coverEl = root.querySelector('[data-article-cover]');
  const coverImg = root.querySelector('[data-article-cover-img]');
  const loadingEl = root.querySelector('[data-article-loading]');
  const bodyEl = root.querySelector('[data-article-body]');
  const errorEl = root.querySelector('[data-article-error]');
  const pagerEl = root.querySelector('[data-article-pager]');
  const prevLink = root.querySelector('[data-pager-prev]');
  const prevTitle = root.querySelector('[data-pager-prev-title]');
  const nextLink = root.querySelector('[data-pager-next]');
  const nextTitle = root.querySelector('[data-pager-next-title]');

  if (!titleEl || !loadingEl || !bodyEl || !errorEl) return;

  const slug = new URLSearchParams(window.location.search).get('slug') || '';

  /* ------------------------------------------------------------ 工具 -- */

  function resolveAsset(value) {
    const raw = String(value == null ? '' : value).trim();
    if (!raw) return '';
    if (/^https?:\/\//i.test(raw)) return raw;
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return '';
    return new URL(raw.replace(/^\/+/, ''), SITE_ROOT).href;
  }

  function resolveHref(value) {
    const raw = String(value == null ? '' : value).trim();
    if (!raw) return '';
    if (/^(https?:|mailto:|tel:)/i.test(raw)) return raw;
    if (raw.charAt(0) === '#') return raw;
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return '';
    return new URL(raw.replace(/^\/+/, ''), SITE_ROOT).href;
  }

  function formatDate(value) {
    const raw = String(value == null ? '' : value);
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
    return match ? match[1] + '.' + match[2] + '.' + match[3] : raw;
  }

  function setDescription(text) {
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute('content', String(text || ''));
  }

  function fail(message, keepHeading) {
    loadingEl.hidden = true;
    errorEl.hidden = false;
    errorEl.textContent = message;
    bodyEl.textContent = '';
    if (pagerEl) pagerEl.hidden = true;

    if (keepHeading) {
      /* 文章本身存在、只是正文没取到：保留已经渲染好的标题与元信息，
         不要把页面改成「没有找到这篇文章」。 */
      return;
    }

    titleEl.textContent = '没有找到这篇文章';
    if (categoryEl) categoryEl.textContent = '';
    if (leadEl) leadEl.hidden = true;
    if (metaEl) metaEl.hidden = true;
    if (coverEl) coverEl.hidden = true;
    document.title = '文章不存在 · 恒熠聚声 GLEAM';
    setDescription('这篇专栏文章不存在或尚未发布。');
  }

  function appendSeparator() {
    const separator = document.createElement('span');
    separator.setAttribute('aria-hidden', 'true');
    separator.textContent = '·';
    metaEl.append(separator);
  }

  function renderMeta(item) {
    if (!metaEl) return;

    const parts = [];

    if (item.author) {
      const author = document.createElement('span');
      author.className = 'article__author';
      author.textContent = item.author;
      parts.push(author);
    }

    if (item.date) {
      const time = document.createElement('time');
      time.className = 'article__date';
      if (/^\d{4}-\d{2}-\d{2}$/.test(String(item.date))) time.dateTime = item.date;
      time.textContent = formatDate(item.date);
      parts.push(time);
    }

    if (item.declaration) {
      const link = document.createElement('a');
      link.className = 'article__declaration';
      link.href = '../help/declarations.html?code=' + encodeURIComponent(item.declaration);
      link.textContent = item.declaration + ' 声明';
      link.title = '查看 ' + item.declaration + ' 声明';
      link.setAttribute('aria-label', '查看 ' + item.declaration + ' 声明');
      parts.push(link);
    }

    metaEl.textContent = '';
    if (!parts.length) {
      metaEl.hidden = true;
      return;
    }

    parts.forEach((part, index) => {
      if (index) appendSeparator();
      metaEl.append(part);
    });
    metaEl.hidden = false;
  }

  function renderHeader(item, categories) {
    const found = categories.find((entry) => entry.id === item.category);
    if (categoryEl) categoryEl.textContent = found ? found.label : String(item.category || '');

    titleEl.textContent = item.title;

    if (leadEl) {
      if (item.summary) {
        leadEl.textContent = item.summary;
        leadEl.hidden = false;
      } else {
        leadEl.hidden = true;
      }
    }

    document.title = item.title + ' · 恒熠聚声 GLEAM';
    setDescription(item.summary || item.title);

    if (coverEl && coverImg) {
      const src = resolveAsset(item.cover);
      if (src) {
        coverImg.src = src;
        coverImg.alt = item.coverAlt || item.title;
        coverEl.hidden = false;
      } else {
        coverEl.hidden = true;
      }
    }
  }

  function renderPager(list, current) {
    if (!pagerEl || !prevLink || !nextLink) return;

    const index = list.findIndex((entry) => entry.slug === current.slug);

    /* 列表是按日期倒序的：index + 1 更早，index - 1 更新。
       按用户确认的语义，上一篇 = 更早，下一篇 = 更新。 */
    const previous = index >= 0 ? list[index + 1] : null;
    const next = index > 0 ? list[index - 1] : null;

    if (previous) {
      prevLink.href = 'article.html?slug=' + encodeURIComponent(previous.slug);
      if (prevTitle) prevTitle.textContent = previous.title;
      prevLink.hidden = false;
    } else {
      prevLink.hidden = true;
    }

    if (next) {
      nextLink.href = 'article.html?slug=' + encodeURIComponent(next.slug);
      if (nextTitle) nextTitle.textContent = next.title;
      nextLink.hidden = false;
    } else {
      nextLink.hidden = true;
    }

    pagerEl.hidden = !previous && !next;
  }

  /* ------------------------------------------------------------ 载入 -- */

  if (!/^[a-z0-9][a-z0-9-]*$/i.test(slug)) {
    fail('没有找到这篇文章');
    return;
  }

  let headingReady = false;

  fetch(INDEX_URL, { cache: 'no-cache' })
    .then((response) => {
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return response.json();
    })
    .then((payload) => {
      const categories = Array.isArray(payload.categories) ? payload.categories : [];
      const items = (Array.isArray(payload.items) ? payload.items : [])
        .filter((item) => item && item.slug && item.title && item.status === 'published')
        .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

      const item = items.find((entry) => entry.slug === slug);
      if (!item) {
        fail('没有找到这篇文章');
        return null;
      }

      renderHeader(item, categories);
      headingReady = true;

      return fetch(new URL(encodeURIComponent(slug) + '.md', CONTENT_ROOT), { cache: 'no-cache' })
        .then((response) => {
          if (!response.ok) throw new Error('HTTP ' + response.status);
          return response.text();
        })
        .then((markdown) => {
          if (!markdown.trim()) {
            fail('这篇文章还没有正文', true);
            return;
          }

          bodyEl.innerHTML = renderMarkdown(markdown, {
            resolveHref,
            resolveSrc: resolveAsset
          });

          loadingEl.hidden = true;
          errorEl.hidden = true;
          renderMeta(item);
          renderPager(items, item);
        });
    })
    .catch((error) => {
      if (window.console && console.warn) {
        console.warn('[GLEAM] 专栏正文加载失败：', error);
      }
      fail('这篇文章暂时没有加载出来', headingReady);
    });
}
