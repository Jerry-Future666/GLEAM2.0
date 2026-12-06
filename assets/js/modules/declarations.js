/* ==========================================================================
   GLEAM · 声明查询
   --------------------------------------------------------------------------
   编号规则（用户 2026-11-21 确认）：
     A12 = A 集 1 号 + 2 号；字母与文章分类解耦，A 先作为通用声明集。
     每条声明 1–9 号；重复序号只展示一次；缺号要明确提示。

   行为：
     · 打开 help/declarations.html?code=A12 时自动填入并查询；
     · 手动提交后更新地址栏，便于分享与后退；
     · 编号格式错误 / 集合不存在 / 单条声明缺失都有明确提示。

   设计依据：docs/COLUMNS_DESIGN.md §5。
   ========================================================================== */

import { escapeHtml, renderInline } from './markdown.js';

const SITE_ROOT = new URL('../../../', import.meta.url);
const DATA_URL = new URL('content/declarations.json', SITE_ROOT);
const CIRCLED = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨'];

/* 查询中至少展示这么久：本地 JSON 往往几十毫秒就回来，转圈一闪而过反而更像卡住。 */
const BUSY_MIN_MS = 1200;

/* 每次查询递增；晚到的旧结果不覆盖新结果。 */
let requestId = 0;

/* 编号是纯字符串规则，单独导出便于 _scratch/columns-check.mjs 做断言。
   返回 null 表示格式不合法；合法时把每个数字拆成单条声明序号。 */
export function parseDeclarationCode(raw) {
  const text = String(raw == null ? '' : raw).trim().toUpperCase();
  const match = /^([A-Z])([1-9]{1,9})$/.exec(text);
  if (!match) return null;
  return {
    code: match[0],
    letter: match[1],
    digits: match[2].split('').map(Number)
  };
}

export function initDeclarations() {
  const root = document.querySelector('[data-declarations]');
  if (!root) return;

  const form = root.querySelector('[data-declarations-form]');
  const input = root.querySelector('[data-declarations-input]');
  const result = root.querySelector('[data-declarations-result]');
  if (!form || !input || !result) return;

  let dataPromise = null;

  /* ------------------------------------------------------------ 工具 -- */

  function resolveHref(value) {
    const raw = String(value == null ? '' : value).trim();
    if (!raw) return '';
    if (/^(https?:|mailto:|tel:)/i.test(raw)) return raw;
    if (raw.charAt(0) === '#') return raw;
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return '';
    return new URL(raw.replace(/^\/+/, ''), SITE_ROOT).href;
  }

  function loadData() {
    if (!dataPromise) {
      dataPromise = fetch(DATA_URL, { cache: 'no-cache' })
        .then((response) => {
          if (!response.ok) throw new Error('HTTP ' + response.status);
          return response.json();
        })
        .catch((error) => {
          /* 失败后清掉缓存，下一次点「查询」可以重试 */
          dataPromise = null;
          throw error;
        });
    }
    return dataPromise;
  }

  function updateQuery(code) {
    const url = new URL(window.location.href);
    if (code) url.searchParams.set('code', code);
    else url.searchParams.delete('code');
    if (url.href !== window.location.href) {
      window.history.pushState({ code }, '', url.href);
    }
  }

  function setBusy() {
    result.setAttribute('aria-busy', 'true');
    result.innerHTML = '<div class="declarations__loading" role="status">' +
      '<span class="declarations__spinner" aria-hidden="true"></span>' +
      '<span>查询中</span></div>';
  }

  function setMessage(message) {
    result.removeAttribute('aria-busy');
    result.innerHTML = '<p class="declarations__message">' + escapeHtml(message) + '</p>';
  }

  function renderBody(body) {
    const paragraphs = Array.isArray(body) ? body : [body];
    return paragraphs
      .filter((paragraph) => String(paragraph == null ? '' : paragraph).trim())
      .map((paragraph) => '<p>' + renderInline(paragraph, { resolveHref }) + '</p>')
      .join('');
  }

  function renderGroup(parsed, group, found, missing) {
    const label = escapeHtml(group.label || (parsed.letter + ' 组'));
    const html = found.map(({ digit, statement }) => {
      const number = CIRCLED[digit - 1] || String(digit);
      const title = escapeHtml(statement.title || ('第 ' + digit + ' 条声明'));
      const body = renderBody(statement.body);
      return '' +
        '<article class="declaration">' +
          '<div class="declaration__head">' +
            '<span class="declaration__num" aria-hidden="true">' + number + '</span>' +
            '<h2 class="declaration__title">' + title + '</h2>' +
          '</div>' +
          '<div class="declaration__body">' + (body || '<p>（这条声明还没有正文）</p>') + '</div>' +
        '</article>';
    }).join('');

    const warning = missing.length
      ? '<p class="declarations__warning">编号中的 ' + escapeHtml(missing.join('、')) +
        ' 号暂时没有对应声明，已展示其余条目</p>'
      : '';

    return '<p class="declarations__group">' + escapeHtml(parsed.letter) + ' 组 · ' + label + '</p>' +
      html + warning;
  }

  /* ------------------------------------------------------------ 查询 -- */

  function run(rawCode, options = {}) {
    const parsed = parseDeclarationCode(rawCode);

    if (!parsed) {
      requestId += 1;
      setMessage('编号格式错误');
      return;
    }

    input.value = parsed.code;
    if (options.updateUrl) updateQuery(parsed.code);

    const startedAt = Date.now();
    const currentRequest = ++requestId;
    setBusy();

    loadData()
      .then((payload) => {
        const classes = payload && payload.classes ? payload.classes : {};
        const group = classes[parsed.letter];

        if (!group) {
          return { message: '没有找到 ' + parsed.letter + ' 组声明，请检查编号中的字母' };
        }

        const statements = group.statements || {};
        const found = [];
        const missing = [];
        const seen = new Set();

        for (const digit of parsed.digits) {
          if (seen.has(digit)) continue;
          seen.add(digit);
          const statement = statements[String(digit)];
          if (statement) found.push({ digit, statement });
          else missing.push(digit);
        }

        if (!found.length) {
          return { message: '没有找到 ' + parsed.code + ' 对应的声明' };
        }

        return { html: renderGroup(parsed, group, found, missing) };
      })
      .catch((error) => {
        if (window.console && console.warn) {
          console.warn('[GLEAM] 声明数据加载失败：', error);
        }
        return { message: '声明数据暂时没有加载出来，请稍后再试' };
      })
      .then((outcome) => {
        if (currentRequest !== requestId) return;
        const wait = Math.max(0, BUSY_MIN_MS - (Date.now() - startedAt));
        window.setTimeout(() => {
          if (currentRequest !== requestId) return;
          if (outcome.html) {
            result.removeAttribute('aria-busy');
            result.innerHTML = outcome.html;
          } else {
            setMessage(outcome.message || '查询失败');
          }
        }, wait);
      });
  }

  /* ------------------------------------------------------------ 接线 -- */

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    run(input.value, { updateUrl: true });
  });

  window.addEventListener('popstate', () => {
    const code = new URLSearchParams(window.location.search).get('code') || '';
    if (code) {
      input.value = code;
      run(code, { updateUrl: false });
    } else {
      requestId += 1;
      input.value = '';
      result.textContent = '';
      result.removeAttribute('aria-busy');
    }
  });

  const initial = new URLSearchParams(window.location.search).get('code') || '';
  if (initial) {
    input.value = initial;
    run(initial, { updateUrl: false });
  }
}
