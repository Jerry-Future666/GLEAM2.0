/* ==========================================================================
   GLEAM · 首屏沉浸：导航让位
   --------------------------------------------------------------------------
   需求（用户 2026-10-06）：
     · 打开首页时上方导航栏是**消失**的，页面一打开就保持消失；
     · 向下滑动、离开 Logo 首屏的过程中，导航栏才**慢慢出现**。

   做法：
     把滚动进度写成 CSS 自定义属性 --nav-reveal（0→1），由 CSS 决定导航的
     透明度。因此出现的过程与手指的滚动**严格同步**，而不是一段固定时长的
     动画：滑到哪，就透出到哪。

     进度定义：首屏已被滑走的高度 ÷（首屏高度 × REVEAL_RATIO）。
     取首屏高度的 55% 作为「导航完全就位」的位置 —— 走到那儿时，
     首屏已经让出大半，导航出现得正好，不会抢在 Logo 还没走时就冒出来。

   为什么只做透明度、不做位移：
     导航是 fixed 元素，其内部还有正在做「聚拢 → 转 X」的菜单图标。
     D67 记录过一次真实故障：iOS 会按旧位置绘制被提升的子图层，
     而让祖先带上**变化的 transform** 正是那个坑的成因。
     透明度不引入任何几何变换，从结构上避开。

   为什么隐藏时要 inert：
     不透明度为 0 的按钮仍可被 Tab 聚焦、也仍能被点到，
     那是键盘用户撞上「看不见的控件」。inert 把它整体移出交互与无障碍树。
     （刻意**不**加 aria-hidden：读屏用户能念到导航比念不到更有用，
       而 inert 已经处理了「看不见却可聚焦」这个真正的问题。）

   生效范围与兜底：
     · 只在写了 data-nav-away 的页面生效（当前仅首页 index.html）。
       该标记是写在 HTML 上的，因此**首帧就是隐藏的**，不会先闪出来再消失。
     · CSS 里的取值写成 var(--nav-reveal, 0)：本模块尚未执行时也是隐藏态。
     · chrome.js 有安全网：1.5 秒后若本模块没有写下 data-nav-reveal-ready，
       就撤掉 data-nav-away —— 宁可没有「导航让位」，也不能让访客找不到导航。
   ========================================================================== */

/* 首屏滑走多少比例时，导航完全就位 */
const REVEAL_RATIO = 0.55;

/* 低于这个进度就彻底算「隐藏」：不接受点击、不进 Tab 顺序 */
const HIDDEN_BELOW = 0.02;

export function initNavReveal({ root = document.documentElement } = {}) {
  const nav = document.getElementById('site-nav');
  const hero = document.querySelector('.hero');

  /* 没有标记（其余页面）或没有首屏：什么都不做，导航照常常驻。
     注意这里**不能**先写 data-nav-reveal-ready ——
     只有真正接管了才写，否则安全网会以为一切正常而不再兜底。 */
  if (!nav || !hero || !root.hasAttribute('data-nav-away')) return () => {};

  let frame = 0;
  let value = -1;

  function apply() {
    frame = 0;

    const rect = hero.getBoundingClientRect();
    const span = rect.height * REVEAL_RATIO;
    let progress = span > 0 ? -rect.top / span : 1;
    progress = Math.min(Math.max(progress, 0), 1);

    /* 覆盖层（菜单 / 搜索）打开时导航必须完全可见可用：
       它是关闭覆盖层的唯一入口。滚动此时已被锁定，正常情况下进度本来就是 1，
       这里只是不依赖那个前提。 */
    if (root.classList.contains('is-overlay-open')) progress = 1;

    if (progress === value) return;
    value = progress;

    nav.style.setProperty('--nav-reveal', progress.toFixed(3));

    const hidden = progress < HIDDEN_BELOW;
    if (nav.hasAttribute('inert') !== hidden) nav.toggleAttribute('inert', hidden);
  }

  function schedule() {
    if (frame) return;
    frame = requestAnimationFrame(apply);
  }

  /* 告诉 chrome.js 的安全网「已接管」 */
  root.setAttribute('data-nav-reveal-ready', '');
  apply();

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });
  window.addEventListener('orientationchange', schedule, { passive: true });

  return function destroy() {
    if (frame) cancelAnimationFrame(frame);
    window.removeEventListener('scroll', schedule);
    window.removeEventListener('resize', schedule);
    window.removeEventListener('orientationchange', schedule);
    nav.style.removeProperty('--nav-reveal');
    nav.removeAttribute('inert');
    root.removeAttribute('data-nav-reveal-ready');
  };
}
