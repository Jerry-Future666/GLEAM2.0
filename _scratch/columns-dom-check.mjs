/* 专栏页面的最小 DOM 运行时断言（不随站点提交）
   运行：node _scratch/columns-dom-check.mjs

   说明：本机没有可用浏览器（headless Edge 被沙箱拦截），因此用最小 DOM 桩
   实际执行三个新模块：列表渲染 / 筛选、正文渲染 / 上下篇、声明查询。
   桩只实现模块真正用到的 DOM 子集，不追求完整。 */

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

/* ------------------------------------------------------------ 最小 DOM -- */

class TextNode {
  constructor(text) {
    this.nodeType = 3;
    this.nodeValue = String(text);
    this.parentNode = null;
  }
  get textContent() { return this.nodeValue; }
  set textContent(value) { this.nodeValue = String(value); }
}

class ClassList {
  constructor() { this.values = new Set(); }
  add(...names) { names.forEach((name) => this.values.add(name)); }
  remove(...names) { names.forEach((name) => this.values.delete(name)); }
  contains(name) { return this.values.has(name); }
}

class Element {
  constructor(tagName) {
    this.nodeType = 1;
    this.tagName = String(tagName).toUpperCase();
    this.attributes = {};
    this.childNodes = [];
    this.parentNode = null;
    this.classList = new ClassList();
    this.dataset = {};
    this.listeners = {};
    this.hidden = false;
    this.value = '';
    this.href = '';
    this.src = '';
    this.alt = '';
    this.title = '';
    this.type = '';
    this.loading = '';
    this.decoding = '';
    this.dateTime = '';
    this._innerHTML = '';
    this.offsetWidth = 0;
  }

  setAttribute(name, value) { this.attributes[String(name)] = String(value); }
  getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null; }
  removeAttribute(name) { delete this.attributes[name]; }

  get className() { return Array.from(this.classList.values).join(' '); }
  set className(value) {
    this.classList = new ClassList();
    String(value || '').split(/\s+/).filter(Boolean).forEach((name) => this.classList.add(name));
  }

  append(...nodes) {
    for (const node of nodes) {
      if (node == null) continue;
      if (typeof node === 'string') {
        this.appendChild(new TextNode(node));
      } else if (Array.isArray(node)) {
        this.append(...node);
      } else if (node.nodeType === 11) {
        for (const child of node.childNodes.slice()) this.appendChild(child);
      } else {
        this.appendChild(node);
      }
    }
  }

  appendChild(node) {
    if (node.parentNode) node.parentNode.childNodes = node.parentNode.childNodes.filter((child) => child !== node);
    node.parentNode = this;
    this.childNodes.push(node);
    return node;
  }

  get textContent() {
    return this.childNodes.map((child) => child.textContent).join('');
  }
  set textContent(value) {
    this.childNodes = [];
    this._innerHTML = '';
    if (value !== '' && value != null) this.appendChild(new TextNode(value));
  }

  get innerHTML() { return this._innerHTML; }
  set innerHTML(value) {
    this.childNodes = [];
    this._innerHTML = String(value == null ? '' : value);
  }

  addEventListener(type, handler) {
    (this.listeners[type] || (this.listeners[type] = [])).push(handler);
  }

  dispatch(type, event = {}) {
    const handlers = this.listeners[type] || [];
    for (const handler of handlers) handler({ preventDefault() {}, target: this, ...event });
  }

  matches(selector) {
    selector = String(selector).trim();

    const attr = /^([a-z0-9-]*)\[([a-z0-9-]+)(?:="([^"]*)")?\]$/i.exec(selector);
    if (attr) {
      const tagOk = !attr[1] || this.tagName === attr[1].toUpperCase();
      const hasAttr = Object.prototype.hasOwnProperty.call(this.attributes, attr[2]) ||
        (attr[2] === 'class' && this.classList.values.size > 0);
      const valueOk = attr[3] === undefined || this.attributes[attr[2]] === attr[3];
      return tagOk && hasAttr && valueOk;
    }

    if (selector.startsWith('#')) return this.attributes.id === selector.slice(1);
    if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
    return this.tagName === selector.toUpperCase();
  }

  querySelector(selector) {
    for (const child of this.childNodes) {
      if (child.nodeType !== 1) continue;
      if (child.matches(selector)) return child;
      const nested = child.querySelector(selector);
      if (nested) return nested;
    }
    return null;
  }

  querySelectorAll(selector) {
    const found = [];
    const visit = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType !== 1) continue;
        if (child.matches(selector)) found.push(child);
        visit(child);
      }
    };
    visit(this);
    return found;
  }
}

class Document {
  constructor() {
    this.documentElement = new Element('html');
    this.body = new Element('body');
    this.documentElement.appendChild(this.body);
    this.title = '';
  }
  createElement(tag) { return new Element(tag); }
  createTextNode(text) { return new TextNode(text); }
  createDocumentFragment() {
    const fragment = new Element('#fragment');
    fragment.nodeType = 11;
    return fragment;
  }
  querySelector(selector) {
    if (this.documentElement.matches(selector)) return this.documentElement;
    return this.documentElement.querySelector(selector);
  }
  querySelectorAll(selector) { return this.documentElement.querySelectorAll(selector); }
  getElementById(id) { return this.querySelector('#' + id); }
}

/* ------------------------------------------------------------ 页面构造 -- */

function attrs(map) {
  return map || {};
}

function make(tag, map, children = []) {
  const element = new Element(tag);
  for (const [key, value] of Object.entries(attrs(map))) {
    if (key === 'id') element.attributes.id = value;
    else element.setAttribute(key, value);
  }
  if (map && map.class) {
    String(map.class).split(/\s+/).filter(Boolean).forEach((name) => element.classList.add(name));
  }
  if (map && map.hidden) element.hidden = true;
  for (const child of children) element.append(child);
  return element;
}

function text(tag, value, map) {
  const element = make(tag, map);
  element.textContent = value;
  return element;
}

function buildListDocument() {
  const doc = new Document();
  const section = make('section', { 'data-columns': '', 'data-theme': 'light' });
  section.append(
    make('header', {}, [text('h1', '专栏')]),
    make('nav', { 'data-columns-filters': '' }),
    text('p', '', { 'data-columns-status': '', hidden: true }),
    make('ol', { 'data-columns-list': '' }),
    make('div', { 'data-columns-empty': '', hidden: true }, [
      text('p', '这个分类还没有文章。'),
      make('button', { 'data-columns-reset': '' })
    ])
  );
  doc.body.appendChild(section);
  return doc;
}

function buildArticleDocument() {
  const doc = new Document();
  const article = make('article', { 'data-article': '', 'data-theme': 'light' });
  article.append(
    make('a', { href: './' }),
    make('header', {}, [
      text('p', '', { 'data-article-category': '' }),
      text('h1', '专栏文章', { 'data-article-title': '' }),
      text('p', '', { 'data-article-lead': '', hidden: true }),
      make('div', { 'data-article-meta': '', hidden: true })
    ]),
    make('figure', { 'data-article-cover': '', hidden: true }, [
      make('img', { 'data-article-cover-img': '' })
    ]),
    text('p', '正在加载正文…', { 'data-article-loading': '' }),
    make('div', { 'data-article-body': '' }),
    text('p', '', { 'data-article-error': '', hidden: true }),
    make('nav', { 'data-article-pager': '', hidden: true }, [
      make('a', { 'data-pager-prev': '', hidden: true }, [
        text('span', '上一篇'),
        text('span', '', { 'data-pager-prev-title': '' })
      ]),
      make('a', { 'data-pager-next': '', hidden: true }, [
        text('span', '下一篇'),
        text('span', '', { 'data-pager-next-title': '' })
      ])
    ])
  );
  doc.body.appendChild(article);
  doc.body.appendChild(make('meta', { name: 'description', content: '' }));
  return doc;
}

function buildDeclarationsDocument() {
  const doc = new Document();
  const section = make('section', { 'data-declarations': '', 'data-theme': 'light' });
  const form = make('form', { 'data-declarations-form': '' });
  const input = make('input', { 'data-declarations-input': '', id: 'declarations-code' });
  const result = make('div', { 'data-declarations-result': '', 'aria-live': 'polite' });
  form.append(input, make('button', { type: 'submit' }));
  section.append(form, result);
  doc.body.appendChild(section);
  return { doc, form, input, result };
}

/* ------------------------------------------------------------ 环境挂载 -- */

const locationState = {
  url: new URL('http://localhost:4173/columns/')
};

const locationObject = {
  get href() { return locationState.url.href; },
  set href(value) { locationState.url = new URL(value); },
  get search() { return locationState.url.search; },
  get pathname() { return locationState.url.pathname; },
  get origin() { return locationState.url.origin; }
};

const windowObject = {
  location: locationObject,
  history: {
    pushState(state, title, url) {
      if (url) locationState.url = new URL(url);
    },
    replaceState(state, title, url) {
      if (url) locationState.url = new URL(url);
    }
  },
  listeners: {},
  addEventListener(type, handler) { (this.listeners[type] || (this.listeners[type] = [])).push(handler); },
  setTimeout(handler, delay) { return setTimeout(handler, delay); },
  clearTimeout(id) { return clearTimeout(id); },
  matchMedia() { return { matches: false }; }
};

globalThis.window = windowObject;
globalThis.location = locationObject;
globalThis.history = windowObject.history;
globalThis.document = new Document();

/* 模块里的 SITE_ROOT 是 file:// URL；把 fetch 映射到本地文件。 */
globalThis.fetch = async (url) => {
  const href = String(url);
  if (!href.startsWith('file:')) throw new Error('unexpected fetch: ' + href);
  const path = fileURLToPath(href);
  const content = fs.readFileSync(path, 'utf8');
  return {
    ok: true,
    status: 200,
    async text() { return content; },
    async json() { return JSON.parse(content); }
  };
};

const tick = () => new Promise((resolve) => setTimeout(resolve, 30));
/* 声明查询有 1.2 秒的最短「查询中」时长，等它走完 */
const busyTick = () => new Promise((resolve) => setTimeout(resolve, 1400));

let pass = 0;
const failures = [];
function check(name, condition, detail = '') {
  if (condition) pass += 1;
  else failures.push(name + (detail ? ' — ' + detail : ''));
}

/* --------------------------------------------------------------- 列表 -- */

async function testList() {
  const { initColumnsList } = await import('../assets/js/modules/columns-list.js');

  locationState.url = new URL('http://localhost:4173/columns/?category=experience');
  const doc = buildListDocument();
  globalThis.document = doc;

  initColumnsList();
  await tick();

  const section = doc.querySelector('[data-columns]');
  const filters = section.querySelector('[data-columns-filters]');
  const list = section.querySelector('[data-columns-list]');
  const empty = section.querySelector('[data-columns-empty]');
  const status = section.querySelector('[data-columns-status]');

  check('列表: 五个筛选', filters.childNodes.length === 5, String(filters.childNodes.length));
  check('列表: 默认读到 experience', filters.querySelectorAll('[aria-pressed="true"]').length === 1);
  check('列表: experience 只有 1 篇', list.childNodes.length === 1, String(list.childNodes.length));
  check('列表: 标题正确', list.querySelector('h2').textContent === '我们怎样把一个想法做成能点的东西',
    list.querySelector('h2').textContent);
  check('列表: 链接指向正文', String(list.querySelector('a').href).includes('article.html?slug=turning-an-idea-into-something-clickable'));
  check('列表: 加载状态已收起', status.hidden === true);
  check('列表: 空态默认隐藏', empty.hidden === true);

  const allButton = filters.childNodes[0];
  allButton.dispatch('click');
  check('列表: 切到全部后 3 篇', list.childNodes.length === 3, String(list.childNodes.length));
  check('列表: 全部按钮 aria-pressed', allButton.getAttribute('aria-pressed') === 'true');

  const experimentButton = filters.childNodes[4];
  experimentButton.dispatch('click');
  check('列表: 空分类显示空态', empty.hidden === false && list.hidden === true);

  const resetButton = empty.querySelector('[data-columns-reset]');
  resetButton.dispatch('click');
  check('列表: 空态重置回全部', list.hidden === false && list.childNodes.length === 3);
}

/* --------------------------------------------------------------- 正文 -- */

async function testArticle() {
  const { initColumnsArticle } = await import('../assets/js/modules/columns-article.js');

  locationState.url = new URL('http://localhost:4173/columns/article.html?slug=turning-an-idea-into-something-clickable');
  const doc = buildArticleDocument();
  globalThis.document = doc;

  initColumnsArticle();
  await tick();

  const article = doc.querySelector('[data-article]');
  const title = article.querySelector('[data-article-title]');
  const meta = article.querySelector('[data-article-meta]');
  const body = article.querySelector('[data-article-body]');
  const loading = article.querySelector('[data-article-loading]');
  const pager = article.querySelector('[data-article-pager]');
  const prev = article.querySelector('[data-pager-prev]');
  const next = article.querySelector('[data-pager-next]');

  check('正文: 标题', title.textContent === '我们怎样把一个想法做成能点的东西', title.textContent);
  check('正文: document.title', doc.title === '我们怎样把一个想法做成能点的东西 · 恒熠聚声 GLEAM', doc.title);
  check('正文: 导语可见', article.querySelector('[data-article-lead]').hidden === false);
  check('正文: 元信息可见', meta.hidden === false);
  check('正文: 元信息含作者', meta.textContent.includes('GLEAM 编辑部'), meta.textContent);
  check('正文: 元信息含声明', meta.textContent.includes('A12 声明'), meta.textContent);
  check('正文: 元信息不含字数', !/约 [\d,]+ 字/.test(meta.textContent), meta.textContent);
  check('正文: 声明链接', meta.querySelector('a').href.includes('../help/declarations.html?code=A12'),
    meta.querySelector('a').href);
  check('正文: 正文已渲染', body.innerHTML.includes('<h2>') && body.innerHTML.includes('<strong>'));
  check('正文: 加载提示收起', loading.hidden === true);
  check('正文: 上下篇可见', pager.hidden === false);
  check('正文: 上一篇是更早的弃置稿件', prev.querySelector('[data-pager-prev-title]').textContent === '被删掉的那一版开场',
    prev.querySelector('[data-pager-prev-title]').textContent);
  check('正文: 下一篇是更新的创作故事', next.querySelector('[data-pager-next-title]').textContent === '一次没有台词的十分钟',
    next.querySelector('[data-pager-next-title]').textContent);
  check('正文: 上一篇链接', prev.href.includes('the-opening-we-deleted'));
}

async function testArticleMissing() {
  const { initColumnsArticle } = await import('../assets/js/modules/columns-article.js');

  locationState.url = new URL('http://localhost:4173/columns/article.html?slug=not-exist');
  const doc = buildArticleDocument();
  globalThis.document = doc;

  initColumnsArticle();
  await tick();

  const title = doc.querySelector('[data-article-title]');
  const error = doc.querySelector('[data-article-error]');
  check('正文: 无效 slug 有错误态', title.textContent === '没有找到这篇文章' && error.hidden === false,
    title.textContent);
  check('正文: 无效 slug 的 document.title', doc.title === '文章不存在 · 恒熠聚声 GLEAM', doc.title);
}

/* ----------------------------------------------------------- 声明查询 -- */

async function testDeclarations() {
  const { initDeclarations } = await import('../assets/js/modules/declarations.js');

  locationState.url = new URL('http://localhost:4173/help/declarations.html?code=A12');
  const { doc, form, input, result } = buildDeclarationsDocument();
  globalThis.document = doc;
  globalThis.window.listeners = {};

  initDeclarations();
  check('声明: 查询中显示转圈与「查询中」',
    result.innerHTML.includes('declarations__spinner') && result.innerHTML.includes('查询中'));
  await busyTick();

  check('声明: ?code= 自动填入', input.value === 'A12');
  check('声明: A12 显示 A 组', result.innerHTML.includes('A 组 · 通用声明'));
  check('声明: A12 含 1 号', result.innerHTML.includes('外部链接声明'));
  check('声明: A12 含 2 号', result.innerHTML.includes('原创内容声明'));
  check('声明: A12 不含 3 号', !result.innerHTML.includes('素材使用声明'));

  input.value = 'A23';
  form.dispatch('submit');
  await busyTick();
  check('声明: A23 含 2 号', result.innerHTML.includes('原创内容声明'));
  check('声明: A23 含 3 号', result.innerHTML.includes('素材使用声明'));
  check('声明: A23 不含 1 号', !result.innerHTML.includes('外部链接声明'));
  check('声明: 提交后地址栏带 code', locationObject.search.includes('code=A23'), locationObject.search);

  input.value = 'A1-2';
  form.dispatch('submit');
  check('声明: 非法格式提示', result.innerHTML.includes('编号格式错误'), result.innerHTML);

  input.value = 'A1';
  form.dispatch('submit');
  await busyTick();
  check('声明: 合法编号可查询', result.innerHTML.includes('外部链接声明'));

  input.value = 'A19';
  form.dispatch('submit');
  await busyTick();
  check('声明: 缺号提示', result.innerHTML.includes('9 号暂时没有对应声明'), result.innerHTML);

  input.value = 'B1';
  form.dispatch('submit');
  await busyTick();
  check('声明: 不存在的集合提示', result.innerHTML.includes('没有找到 B 组声明'), result.innerHTML);
}

/* --------------------------------------------------------------- 汇总 -- */

(async () => {
  await testList();
  await testArticle();
  await testArticleMissing();
  await testDeclarations();

  if (failures.length) {
    console.error('\n失败 ' + failures.length + ' 项：');
    failures.forEach((failure) => console.error('  ✗ ' + failure));
    console.error('\n通过 ' + pass + ' 项，失败 ' + failures.length + ' 项。');
    process.exit(1);
  }

  console.log('专栏 DOM 运行时断言全部通过：' + pass + ' 项。');
})();
