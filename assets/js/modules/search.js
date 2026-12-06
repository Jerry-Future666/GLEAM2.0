/* ==========================================================================
   GLEAM · 全屏搜索
   --------------------------------------------------------------------------
   〔第 22 批·用户要求「大改搜索逻辑」〕改动后的行为：
     ① 去掉「搜索结果建议」整个板块 —— 全站只有**一个**结果列表；
     ② 去掉「链接建议」那行标题 —— 每行只留前面的小灰色箭头；
     ③ 「暂未找到相关内容」居中、灰色小字；
     ④ 电脑端「放大镜 + 搜索」不再与菜单字号同级（尺寸在 tokens.css）；
     ⑤ **实时搜索**：边打边出结果（≈110ms 防抖，中文输入法在组字期间不搜）。

   仍然保留的规范条款：
     §9.5 / 产品决定 5·6 原为「禁止实时搜索，只由键盘触发」—— 已被用户第 22 批
          指令覆盖，此处按最新指令执行；回车仍然是「立即出结果 + 收起键盘」。
     §9.12 / 产品决定 9  英文不区分大小写
     §9.13 / 产品决定 10 标题中匹配的文字加粗；仅正文匹配时标题不加粗
     §9.14 / 产品决定 8  没命中时只显示一句「暂未找到相关内容」，不显示两个空态
     §9.11               关键词命中区域后，结果建议不得重复该区域本身

   索引来源：content/search-index.json
     · regions —— 区域级的「链接建议」（输入「音乐」→ 《盛世》）
     · entries —— 具体内容（作品、文章、曲目…）
   两者现在合并进同一个列表：区域在前、内容在后，按 target 去重。
   ========================================================================== */

/* 站点根目录：由模块自身位置推导，不写死绝对路径，
   保证在 GitHub Pages 子路径（/仓库名/）下同样正确。 */
const SITE_ROOT = new URL('../../../', import.meta.url);
const INDEX_URL = new URL('content/search-index.json', SITE_ROOT);

const EMPTY_ALL_TEXT = '暂未找到相关内容';

/* 实时搜索的防抖时长。
   太短会在中文输入法的每个候选字上抖一次，太长会显得「打字没反应」。
   110ms 左右在两者之间：手写输入时第一个字落下就已经出结果。 */
const TYPEAHEAD_MS = 110;

export function initSearch({ overlay } = {}) {
  const form = document.getElementById('search-form');
  const field = document.getElementById('search-field');
  const input = document.getElementById('search-input');
  const prompt = document.getElementById('search-prompt');
  const clearBtn = document.getElementById('search-clear');

  /* 第 22 批：只剩一个结果列表（没有标题行） */
  const resultsBlock = document.getElementById('search-results');
  const resultsList = document.getElementById('search-results-list');
  const emptyAll = document.getElementById('search-empty');

  if (!form || !input) return { refresh() {} };

  let index = { regions: [], entries: [] };
  let indexPromise = null;

  /* ------------------------------------------------------------ 索引 -- */

  function loadIndex() {
    if (!indexPromise) {
      indexPromise = fetch(INDEX_URL, { cache: 'no-cache' })
        .then((res) => (res.ok ? res.json() : { regions: [], entries: [] }))
        .then((data) => {
          index = {
            regions: Array.isArray(data.regions) ? data.regions : [],
            entries: Array.isArray(data.entries) ? data.entries : []
          };
          return index;
        })
        .catch(() => {
          /* 索引缺失时搜索应静默降级为空结果，而不是报错 */
          index = { regions: [], entries: [] };
          return index;
        });
    }
    return indexPromise;
  }

  /* -------------------------------------------------------- 匹配工具 -- */

  function normalize(value) {
    return String(value == null ? '' : value).toLowerCase().replace(/\s+/g, ' ').trim();
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  /* 规范 §9.13：标题包含搜索词才加粗；仅正文命中时标题保持原样 */
  function highlightTitle(title, query) {
    const q = String(query == null ? '' : query).trim();
    if (!q) return escapeHtml(title);

    const idx = title.toLowerCase().indexOf(q.toLowerCase());
    if (idx === -1) return escapeHtml(title);

    return escapeHtml(title.slice(0, idx)) +
      '<strong>' + escapeHtml(title.slice(idx, idx + q.length)) + '</strong>' +
      escapeHtml(title.slice(idx + q.length));
  }

  /* 规范 §9.8 / §9.10：把「描述」类输入（如「音乐」）映射到所在区域，
     同时支持关键词的完整与不完整写法（如 gleam → GLEAM BOOK）。

     返回值额外带上 highlight：区域名里**实际出现**的那段文字，
     供结果行加粗命中部分。若命中来自关键词、而该关键词并未出现在区域名中，
     highlight 为空 —— 此时区域名里确实没有可加粗的片段。 */
  function matchRegions(query) {
    const q = normalize(query);
    if (!q) return [];

    const hits = [];
    for (const region of index.regions) {
      const label = normalize(region.label);

      /* 直接命中区域名：用输入原文加粗（保留用户输入的大小写） */
      if (label.includes(q)) {
        hits.push({ region, highlight: query.trim() });
        continue;
      }

      const keywords = (region.keywords || []).map(normalize);
      const hit = keywords.find((k) => {
        if (!k) return false;
        if (k.includes(q)) return true;
        /* 允许用关键词的一部分去命中，但过短的词容易误匹配 */
        return k.length >= 2 && q.includes(k);
      });

      if (hit) {
        hits.push({ region, highlight: label.includes(hit) ? hit : '' });
      }
    }

    return hits;
  }

  /* 规范 §9.9：定位「具体内容」，不返回句子、段落或大区域 */
  function matchEntries(query) {
    const q = normalize(query);
    if (!q) return [];

    const hits = [];
    for (const entry of index.entries) {
      const inTitle = normalize(entry.title).includes(q);
      const inText = normalize(entry.text || entry.summary || '').includes(q);
      if (!inTitle && !inText) continue;
      hits.push({ entry, inTitle });
    }

    /* 标题命中优先，其次保持原顺序 */
    return hits.sort((a, b) => Number(b.inTitle) - Number(a.inTitle)).map((h) => h.entry);
  }

  /* ---------------------------------------------------------- 渲染 -- */

  /* 索引里的 target 与菜单一样写成「相对站点根」的形式，这里补全为可用的 href；
     同时把原始值写进 data-target，交给 overlay.goTo 统一处理跳转。 */
  function resolveHref(target) {
    const t = String(target == null ? '' : target);
    if (!t) return '#';
    if (t.charAt(0) === '#') return t;
    if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return t;
    return new URL(t, SITE_ROOT).href;
  }

  function renderList(items) {
    resultsList.innerHTML = items.map((item) => '' +
      '<li class="search-list__item">' +
        '<a class="search-link" href="' + escapeHtml(resolveHref(item.target)) + '"' +
          ' data-target="' + escapeHtml(item.target || '') + '">' +
          '<span class="search-link__arrow" aria-hidden="true">\u2192</span>' +
          '<span class="search-link__text">' + item.html + '</span>' +
        '</a>' +
      '</li>'
    ).join('');
  }

  /* 〔第 22 批〕没有「快速链接」了：空输入时搜索页只留「放大镜 + 搜索」这一行 */
  function hideResults() {
    resultsBlock.hidden = true;
    emptyAll.hidden = true;
  }

  function runSearch(rawQuery) {
    const query = String(rawQuery || '').trim();

    if (!query) {
      hideResults();
      return;
    }

    /* 合并成一个列表：区域在前，内容在后。

       去重按「目标 + 标题」这一对，而不是只按目标。
       原因是索引里的 entries 本来就可能指向同一个区域页（例如几篇专栏都指向
       columns/），只按目标去重会把真实内容整条吞掉。
       规范 §9.11 要求的「不得重复该区域本身」由这一对键自然满足：
       区域行与发展项即使目标相同，标题也不同，因此两者都保留；
       真的出现完全相同的一行时才会被去掉。 */
    const items = [];
    const seen = new Set();

    function pushRow(target, plain, html) {
      const key = target + '\u0000' + plain;
      if (seen.has(key)) return;
      seen.add(key);
      items.push({ target, html });
    }

    for (const hit of matchRegions(query)) {
      const label = hit.region.label;
      pushRow(hit.region.target || '#', label, highlightTitle(label, hit.highlight));
    }

    for (const entry of matchEntries(query)) {
      pushRow(entry.target || '#', entry.title, highlightTitle(entry.title, query));
    }

    if (!items.length) {
      resultsBlock.hidden = true;
      emptyAll.hidden = false;
      emptyAll.textContent = EMPTY_ALL_TEXT;
      return;
    }

    emptyAll.hidden = true;
    resultsBlock.hidden = false;
    renderList(items);
  }

  /* ------------------------------------------------------ 输入状态 -- */

  function setEditing(editing) {
    form.classList.toggle('is-editing', editing);
    if (prompt) prompt.hidden = editing;
  }

  function syncClearButton() {
    if (!clearBtn) return;
    clearBtn.hidden = input.value.length === 0;
  }

  /* ---------------------------------------------------- 实时搜索 -- */

  let typeTimer = 0;
  /* 中文输入法组字期间不搜：拼音字母会先落进 input，
     那一刻搜出来的一定是空结果，视觉上就是「一边打字一边闪空态」。 */
  let composing = false;

  function searchNow() {
    window.clearTimeout(typeTimer);
    typeTimer = 0;
    runSearch(input.value);
  }

  function scheduleSearch() {
    if (composing) return;
    window.clearTimeout(typeTimer);
    typeTimer = window.setTimeout(() => {
      typeTimer = 0;
      runSearch(input.value);
    }, TYPEAHEAD_MS);
  }

  /* 规范 §9.4：点击放大镜区域或「搜索」区域都进入输入状态。
     聚焦必须发生在用户手势的调用栈内，iPhone 才会唤起键盘。 */
  field.addEventListener('click', (event) => {
    if (event.target.closest('#search-clear')) return;
    setEditing(true);
    input.focus({ preventScroll: true });
  });

  input.addEventListener('input', () => {
    syncClearButton();
    scheduleSearch();
  });

  input.addEventListener('compositionstart', () => { composing = true; });
  input.addEventListener('compositionend', () => {
    composing = false;
    scheduleSearch();
  });

  input.addEventListener('focus', () => {
    setEditing(true);
    /* 实时搜索下，重新聚焦时如果框里还有上次输入的内容，
       结果应当立刻回来，而不是只留着一行输入框（第 22 批）。 */
    if (input.value.trim()) searchNow();
  });

  input.addEventListener('blur', () => {
    /* 失焦但有内容时保持展开，避免结果被收起 */
    if (!input.value) setEditing(false);
  });

  /* 回车：立即出结果并收起键盘（不再等防抖）。
     提交后**保留输入框里的文字与输入态**（用户 2026-09-26 要求：
     回车确认后文字不应消失）。 */
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    input.blur();
    searchNow();
  });

  /* 规范 §9.5：清除按钮一键清空 */
  if (clearBtn) {
    clearBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      input.value = '';
      window.clearTimeout(typeTimer);
      typeTimer = 0;
      syncClearButton();
      hideResults();
      input.focus({ preventScroll: true });
    });
  }

  /* 打开搜索界面时回到初始态（快速链接），并保证不是输入态 */
  function reset() {
    setEditing(false);
    syncClearButton();
    window.clearTimeout(typeTimer);
    typeTimer = 0;
    hideResults();
  }

  loadIndex();
  reset();

  return {
    reset,
    refresh: loadIndex
  };
}
