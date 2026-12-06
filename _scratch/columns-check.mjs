/* 专栏页面的机器断言（不随站点提交）
   运行：node _scratch/columns-check.mjs */

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderMarkdown, countWords } from '../assets/js/modules/markdown.js';
import { parseDeclarationCode } from '../assets/js/modules/declarations.js';

const ROOT = new URL('../', import.meta.url);
const read = (path) => fs.readFileSync(new URL(path, ROOT), 'utf8');
const exists = (path) => fs.existsSync(fileURLToPath(new URL(path, ROOT)));

let pass = 0;
const failures = [];

function check(name, condition, detail = '') {
  if (condition) pass += 1;
  else failures.push(name + (detail ? ' — ' + detail : ''));
}

/* ------------------------------------------------------------ Markdown -- */

{
  const html = renderMarkdown('## 小标题\n\n这是**加粗**和*斜体*。');
  check('Markdown: h2', html.includes('<h2>小标题</h2>'));
  check('Markdown: strong', html.includes('<strong>加粗</strong>'));
  check('Markdown: em', html.includes('<em>斜体</em>'));
}

{
  const html = renderMarkdown('`a*b` 与 `x`');
  check('Markdown: code', html.includes('<code>a*b</code>') && html.includes('<code>x</code>'));
  check('Markdown: code 内不解析强调', !html.includes('<em>'));
}

{
  const html = renderMarkdown('[站内](book/)', {
    resolveHref: (value) => 'https://example.com/root/' + value
  });
  check('Markdown: 站内链接解析', html.includes('href="https://example.com/root/book/"'));
  check('Markdown: 站内链接不加 target', !html.includes('target="_blank"'));
}

{
  const html = renderMarkdown('[外链](https://example.com)');
  check('Markdown: 外链 target', html.includes('target="_blank"'));
  check('Markdown: 外链 rel', html.includes('rel="noopener noreferrer"'));
}

{
  const html = renderMarkdown('[坏](javascript:alert(1))');
  check('Markdown: 拒绝 javascript 链接', !html.includes('<a'));
  check('Markdown: 坏链接保留文字', html.includes('坏'));
}

{
  const html = renderMarkdown('![说明](assets/images/x.png)', {
    resolveSrc: (value) => 'https://example.com/root/' + value
  });
  check('Markdown: 图片', html.includes('<img src="https://example.com/root/assets/images/x.png"'));
  check('Markdown: 图片 alt', html.includes('alt="说明"'));
  check('Markdown: 图片懒加载', html.includes('loading="lazy"'));
}

{
  const html = renderMarkdown('<script>alert(1)</script>');
  check('Markdown: 原始 HTML 被转义', !html.includes('<script>') && html.includes('&lt;script&gt;'));
}

{
  const quote = renderMarkdown('> 引用一行');
  check('Markdown: 引用', quote.includes('<blockquote><p>引用一行</p></blockquote>'));

  const ul = renderMarkdown('- 甲\n- 乙');
  check('Markdown: 无序列表', ul.includes('<ul><li>甲</li><li>乙</li></ul>'));

  const ol = renderMarkdown('1. 甲\n2. 乙');
  check('Markdown: 有序列表', ol.includes('<ol><li>甲</li><li>乙</li></ol>'));

  const hr = renderMarkdown('---');
  check('Markdown: 分隔线', hr.includes('<hr>'));
}

{
  const html = renderMarkdown('第一行\n第二行');
  check('Markdown: 段内换行保留', html.includes('第一行<br>第二行'));
}

{
  const figure = renderMarkdown('![图注](assets/images/x.png)', {
    resolveSrc: (value) => 'https://example.com/' + value
  });
  check('Markdown: 独占一行图片生成 figure', figure.includes('<figure>') && figure.includes('<figcaption>图注</figcaption>'));
}

/* --------------------------------------------------------------- 字数 -- */

check('字数: 中文按字计', countWords('你好，世界') === 4, String(countWords('你好，世界')));
check('字数: 英文按词计', countWords('hello world') === 2, String(countWords('hello world')));
check('字数: 中英混合', countWords('你好 GLEAM 2026') === 4, String(countWords('你好 GLEAM 2026')));
check('字数: 空文本为 0', countWords('') === 0);

/* --------------------------------------------------------- 声明编号 -- */

{
  const parsed = parseDeclarationCode('a12');
  check('声明编号: 小写转大写', parsed && parsed.code === 'A12');
  check('声明编号: 数字拆分', parsed && parsed.digits.join(',') === '1,2');

  const long = parseDeclarationCode('A1254');
  check('声明编号: 多位拆分', long && long.digits.join(',') === '1,2,5,4');

  check('声明编号: 拒绝分隔符', parseDeclarationCode('A1-2') === null);
  check('声明编号: 拒绝 0', parseDeclarationCode('A0') === null);
  check('声明编号: 拒绝纯字母', parseDeclarationCode('A') === null);
}

/* ----------------------------------------------------------- 数据一致性 -- */

const columns = JSON.parse(read('content/columns.json'));
const declarations = JSON.parse(read('content/declarations.json'));
const categories = new Set(columns.categories.map((entry) => entry.id));
const published = columns.items.filter((item) => item.status === 'published');

check('数据: 分类为四类', columns.categories.length === 4);
check('数据: 首批三篇示例', published.length === 3 && published.every((item) => item.sample === true));

for (const item of columns.items) {
  check('数据: 分类 id 合法 (' + item.slug + ')', categories.has(item.category), item.category);
  check('数据: slug 与 md 文件一致 (' + item.slug + ')', exists('content/columns/' + item.slug + '.md'));

  if (item.declaration) {
    const parsed = parseDeclarationCode(item.declaration);
    check('数据: 声明编号格式 (' + item.slug + ')', Boolean(parsed), item.declaration);
    if (parsed) {
      const group = declarations.classes[parsed.letter];
      check('数据: 声明集合存在 (' + item.declaration + ')', Boolean(group));
      if (group) {
        for (const digit of parsed.digits) {
          check('数据: 声明条目存在 (' + item.declaration + ' -> ' + digit + ')',
            Boolean(group.statements[String(digit)]));
        }
      }
    }
  }
}

check('数据: 声明查询页数据为占位文本', String(declarations._status || '').includes('占位'));

/* --------------------------------------------------------------- 页面 -- */

{
  const listPage = read('columns/index.html');
  check('页面: 列表页挂载点', listPage.includes('data-columns') && listPage.includes('data-columns-list'));
  check('页面: 列表页样式', listPage.includes('assets/css/pages/columns.css'));
  check('页面: 列表页脚本', listPage.includes('assets/js/site.js'));

  const articlePage = read('columns/article.html');
  check('页面: 正文页挂载点', articlePage.includes('data-article') && articlePage.includes('data-article-body'));
  check('页面: 正文页样式', articlePage.includes('assets/css/pages/article.css'));
  check('页面: 正文页返回链接', articlePage.includes('href="./"'));

  const declarationPage = read('help/declarations.html');
  check('页面: 声明查询挂载点', declarationPage.includes('data-declarations') && declarationPage.includes('data-declarations-form'));
  check('页面: 声明查询样式', declarationPage.includes('assets/css/pages/declarations.css'));

  const helpPage = read('help/index.html');
  check('页面: 帮助页有声明查询入口', helpPage.includes('declarations.html'));
}

/* --------------------------------------------------------------- 接线 -- */

{
  const site = read('assets/js/site.js');
  check('接线: 引入列表模块', site.includes("initColumnsList"));
  check('接线: 引入正文模块', site.includes("initColumnsArticle"));
  check('接线: 引入声明模块', site.includes("initDeclarations"));

  const articleCss = read('assets/css/pages/article.css');
  check('CSS: 正文宽度已铺开', articleCss.includes('max-width: 54rem') && articleCss.includes('max-width: 100%'));

  const columnsCss = read('assets/css/pages/columns.css');
  check('CSS: 列表使用行距变量', columnsCss.includes('var(--columns-row-gap)'));

  const tokens = read('assets/css/tokens.css');
  check('CSS: 新变量已登记', tokens.includes('--article-measure') && tokens.includes('--columns-row-gap') &&
    tokens.includes('--c-fill-subtle'));
}

/* --------------------------------------------------------------- 汇总 -- */

if (failures.length) {
  console.error('\n失败 ' + failures.length + ' 项：');
  failures.forEach((failure) => console.error('  ✗ ' + failure));
  console.error('\n通过 ' + pass + ' 项，失败 ' + failures.length + ' 项。');
  process.exit(1);
}

console.log('专栏断言全部通过：' + pass + ' 项。');
