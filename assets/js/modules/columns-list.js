/* ==========================================================================
   GLEAM · 专栏列表
   --------------------------------------------------------------------------
   职责：
     · 读取 content/columns.json，只显示 status === 'published' 的文章；
     · 按日期倒序渲染「编辑目录式」列表；
     · 顶部四类筛选 +「全部」，切换时更新 ?category=，支持前进 / 后退；
     · 空分类、加载失败、加载中都有可读状态。

   设计依据：docs/COLUMNS_DESIGN.md §3。
   本模块只在带有 [data-columns] 的页面启动，不影响其余页面。
   ========================================================================== */

/* 站点根目录由模块自身位置推导，兼容 GitHub Pages 子路径（D40）。 */
const SITE_ROOT = new URL('../../../', import.meta.url);
const INDEX_URL = new URL('content/columns.json', SITE_ROOT);

const DEFAULT_CATEGORIES = [
  { id: 'story', label: '创作故事' },
  { id: 'discarded', label: '弃置稿件' },
  { id: 'experience', label: '经验分享' },
  { id: 'experiment', label: '实验' }
];

/* 行尾箭头用描边 SVG 而不是字符「→」：字符箭头在不同字体下粗细不一，
   这里是固定 1.6 描边，跟全站细线同一档。 */
const ARROW_SVG = '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">' +
  '<path d="M3 10h13M11 5l5 5-5 5" fill="none" stroke="currentColor" ' +
  'stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export function initColumnsList() {
  const root = document.querySelector('[data-columns]');
  if (!root) return;

  const filtersEl = root.querySelector('[data-columns-filters]');
  const listEl = root.querySelector('[data-columns-list]');
  const statusEl = root.querySelector('[data-columns-status]');
  const emptyEl = root.querySelector('[data-columns-empty]');
  const resetBtn = root.querySelector('[data-columns-reset]');

  if (!filtersEl || !listEl || !statusEl || !emptyEl) return;

  let categories = DEFAULT_CATEGORIES.slice();
  let items = [];
  let category = 'all';
  let dataLoaded = false;

  /* ------------------------------------------------------------ 工具 -- */

  /* JSON 里的路径写成「相对站点根目录」，这里统一补全；
     拒绝 javascript: 等协议，也把误写的根路径 /assets/... 掰回站点根。 */
  function resolveAsset(path) {
    const value = String(path == null ? '' : path).trim();
    if (!value) return '';
    if (/^(https?:)?\/\//i.test(value)) return value;
    if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return '';
    return new URL(value.replace(/^\/+/, ''), SITE_ROOT).href;
  }

  function formatDate(value) {
    const raw = String(value == null ? '' : value);
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
    return match ? match[1] + '.' + match[2] + '.' + match[3] : raw;
  }

  function categoryLabel(id) {
    const found = categories.find((entry) => entry.id === id);
    return found ? found.label : String(id || '');
  }

  function readCategoryFromUrl() {
    const raw = new URLSearchParams(window.location.search).get('category');
    if (!raw) return 'all';
    return categories.some((entry) => entry.id === raw) ? raw : 'all';
  }

  function writeCategoryToUrl() {
    const url = new URL(window.location.href);
    if (category === 'all') url.searchParams.delete('category');
    else url.searchParams.set('category', category);
    if (url.href !== window.location.href) {
      window.history.pushState({ category }, '', url.href);
    }
  }

  function showStatus(message, retry) {
    statusEl.textContent = '';
    statusEl.hidden = false;
    statusEl.append(document.createTextNode(message));
    if (retry) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = '重新加载';
      button.addEventListener('click', load, { once: true });
      statusEl.append(document.createTextNode(' '), button);
    }
  }

  function clearStatus() {
    statusEl.hidden = true;
    statusEl.textContent = '';
  }

  /* ------------------------------------------------------------ 渲染 -- */

  function renderFilters() {
    /* 数据未到之前不建筛选条：否则用户快速按浏览器后退时，
       会先按默认分类建出 0 条计数的按钮，数据到达后又被当成「已建过」。 */
    if (!dataLoaded) return;

    /* 第一次渲染时创建按钮；之后只更新 aria-pressed。
       不在每次筛选时重建 DOM —— 否则被点中的按钮会被替换掉，键盘焦点随之丢失。 */
    if (!filtersEl.querySelector('.columns__filter')) {
      const entries = [{ id: 'all', label: '全部' }].concat(categories);
      for (const entry of entries) {
        const count = entry.id === 'all'
          ? items.length
          : items.filter((item) => item.category === entry.id).length;

        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'columns__filter';
        button.dataset.filter = entry.id;
        button.setAttribute('aria-pressed', String(entry.id === category));
        button.append(document.createTextNode(entry.label));

        const badge = document.createElement('span');
        badge.className = 'columns__filter-count';
        badge.textContent = String(count);
        button.append(badge);

        button.addEventListener('click', () => selectCategory(entry.id));
        filtersEl.append(button);
      }
    } else {
      for (const button of filtersEl.querySelectorAll('.columns__filter')) {
        button.setAttribute('aria-pressed', String(button.dataset.filter === category));
      }
    }
  }

  function buildRow(item, index) {
    const li = document.createElement('li');
    li.className = 'column-row';
    li.dataset.category = item.category;
    li.dataset.slug = item.slug;

    const link = document.createElement('a');
    link.className = 'column-row__link';
    link.href = 'article.html?slug=' + encodeURIComponent(item.slug);

    const number = document.createElement('span');
    number.className = 'column-row__index';
    number.setAttribute('aria-hidden', 'true');
    number.textContent = String(index + 1).padStart(2, '0');

    const body = document.createElement('div');
    body.className = 'column-row__body';

    const meta = document.createElement('div');
    meta.className = 'column-row__meta';

    const cat = document.createElement('span');
    cat.className = 'column-row__category';
    cat.textContent = categoryLabel(item.category);
    meta.append(cat);

    const dateLabel = formatDate(item.date);
    if (dateLabel) {
      const dot = document.createElement('span');
      dot.setAttribute('aria-hidden', 'true');
      dot.textContent = '·';
      meta.append(dot);

      const time = document.createElement('time');
      time.className = 'column-row__date';
      if (/^\d{4}-\d{2}-\d{2}$/.test(String(item.date || ''))) time.dateTime = item.date;
      time.textContent = dateLabel;
      meta.append(time);
    }

    const title = document.createElement('h2');
    title.className = 'column-row__title';
    title.textContent = item.title;

    body.append(meta, title);

    if (item.summary) {
      const summary = document.createElement('p');
      summary.className = 'column-row__summary';
      summary.textContent = item.summary;
      body.append(summary);
    }

    const aside = document.createElement('div');
    aside.className = 'column-row__aside';

    const cover = resolveAsset(item.cover);
    if (cover) {
      const image = document.createElement('img');
      image.className = 'column-row__cover';
      image.src = cover;
      image.alt = item.coverAlt || item.title;
      image.loading = 'lazy';
      image.decoding = 'async';
      aside.append(image);
    }

    const arrow = document.createElement('span');
    arrow.className = 'column-row__arrow';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.innerHTML = ARROW_SVG;
    aside.append(arrow);

    link.append(number, body, aside);
    li.append(link);
    return li;
  }

  function renderList(animate) {
    const visible = category === 'all'
      ? items
      : items.filter((item) => item.category === category);

    listEl.textContent = '';

    if (!visible.length) {
      listEl.hidden = true;
      emptyEl.hidden = false;
      return;
    }

    listEl.hidden = false;
    emptyEl.hidden = true;

    const fragment = document.createDocumentFragment();
    visible.forEach((item, index) => fragment.append(buildRow(item, index)));
    listEl.append(fragment);

    if (animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      listEl.classList.remove('is-refreshing');
      void listEl.offsetWidth;
      listEl.classList.add('is-refreshing');
    }
  }

  function selectCategory(next) {
    if (next === category) return;
    category = next;
    writeCategoryToUrl();
    renderFilters();
    renderList(true);
  }

  /* ------------------------------------------------------------ 载入 -- */

  function load() {
    clearStatus();
    showStatus('正在加载…');
    listEl.hidden = true;
    emptyEl.hidden = true;

    fetch(INDEX_URL, { cache: 'no-cache' })
      .then((response) => {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.json();
      })
      .then((payload) => {
        categories = Array.isArray(payload.categories) && payload.categories.length
          ? payload.categories.filter((entry) => entry && entry.id).map((entry) => ({
            id: String(entry.id),
            label: String(entry.label || entry.id)
          }))
          : DEFAULT_CATEGORIES.slice();

        items = (Array.isArray(payload.items) ? payload.items : [])
          .filter((item) => item && item.slug && item.title && item.status === 'published')
          .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

        category = readCategoryFromUrl();
        dataLoaded = true;
        clearStatus();
        renderFilters();
        renderList(false);
      })
      .catch((error) => {
        if (window.console && console.warn) {
          console.warn('[GLEAM] 专栏索引加载失败：', error);
        }
        showStatus('专栏暂时没有加载出来', true);
      });
  }

  resetBtn?.addEventListener('click', () => selectCategory('all'));

  window.addEventListener('popstate', () => {
    category = readCategoryFromUrl();
    renderFilters();
    renderList(false);
  });

  load();
}
