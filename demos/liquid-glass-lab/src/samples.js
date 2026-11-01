/**
 * 对照墙的内容定义：4 个样张 × 3 个玻璃变体。
 *
 * 核心约束：**同一行里的三列必须是逐像素相同的内容与几何**，只有玻璃材质不同。
 * 因此 DOM 由本模块统一生成，变的只是外壳的 class 与材质。
 *
 * 折射列刻意沿用主项目 `Harmonia/js/liquid-glass-v2.js` 的 `TARGETS` 选择器原名
 * （`.settings-container` / `.dynamic-island` / `.poster-modal-content` / `.discovery-modal`），
 * 这样加载真实引擎后它会**自动注册**这些元素，无需改动引擎一行代码——
 * 这是"基线必须忠实"的最强保证。因此其余两列绝不能使用这些类名。
 */

/**
 * 变体定义。`attrs` 是该列外壳要带的属性（折射列需要 `data-glass-style` 才会命中真实 CSS）。
 */
export const VARIANTS = Object.freeze([
  {
    id: 'classic',
    label: '旧液态玻璃',
    tag: 'classic',
    tech: 'backdrop-filter: blur(42px) saturate(140%) contrast(105%)',
    detail: '纯 CSS 模糊 + 白 tint 8.5% + 渐变描边环',
    platform: '全平台',
    accent: '#8e8e93',
  },
  {
    id: 'refraction',
    label: '新液态玻璃（现状）',
    tag: 'v2',
    tech: 'SVG feDisplacementMap → backdrop-filter: url()',
    detail: 'Canvas 逐像素位移图，固化参数 160 / 25 / 60（2026-10-25 模糊 15→25）',
    platform: '仅桌面 Chromium',
    accent: '#ff2d55',
  },
  {
    id: 'optimized',
    label: '优化版',
    tag: 'WebGL2',
    tech: 'SDF + 解析法线 + mipmap 磨砂 + 色散 + Fresnel',
    detail: '单画布、一次 draw call、无位移图、无主线程像素循环',
    platform: 'WebGL2 全平台',
    accent: '#30d158',
  },
]);

/**
 * 四个样张。尺寸取自主项目真实界面：
 * - 设置卡：`.settings-container` 量级
 * - 胶囊：`.dynamic-island` 收起态 180×40、圆角 50
 * - 搜索框与圆形按钮：播放页控件量级
 */
export const SAMPLES = Object.freeze([
  {
    id: 'settings',
    label: '设置卡',
    size: { w: 340, h: 220, radius: 32 },
    /** 折射列的类名必须与真实引擎 TARGETS 一致 */
    targetClass: 'settings-container liquid-glass',
    body: `
      <div class="fc fc--card">
        <div class="fc__title">歌词显示</div>
        <div class="fc__row">
          <div class="fc__rowmain">
            <strong>歌词显示模式</strong>
            <small>AMLL 逐字动画</small>
          </div>
          <span class="fc__switch" data-on="1"><i></i></span>
        </div>
        <div class="fc__row">
          <div class="fc__rowmain">
            <strong>TTML 歌词来源</strong>
            <small>镜像站（Bikono）</small>
          </div>
          <span class="fc__switch"><i></i></span>
        </div>
        <p class="fc__caption">TTML 支持对唱、背景人声等高级歌词效果。</p>
      </div>`,
  },
  {
    id: 'island',
    label: '灵动岛胶囊',
    size: { w: 180, h: 40, radius: 50 },
    targetClass: 'dynamic-island',
    body: `
      <div class="fc fc--island">
        <span class="fc__dot"></span>
        <span class="fc__brand">Harmonia</span>
      </div>`,
  },
  {
    id: 'search',
    label: '搜索框',
    size: { w: 300, h: 44, radius: 22 },
    targetClass: 'poster-modal-content liquid-glass',
    body: `
      <div class="fc fc--search">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>
        <span class="fc__ph">搜索当前列表…</span>
        <svg class="fc__x" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>
      </div>`,
  },
  {
    id: 'circle',
    label: '圆形控制钮',
    size: { w: 56, h: 56, radius: 28 },
    targetClass: 'discovery-modal',
    body: `
      <div class="fc fc--circle">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 7h16M4 12h16M4 17h16"/>
        </svg>
      </div>`,
  },
]);

/** 该变体下某个样张的外壳 class。 */
export function shellClass(variantId, sample) {
  if (variantId === 'refraction') return `gl gl--v2 ${sample.targetClass}`;
  if (variantId === 'classic') return 'gl gl--classic';
  return 'gl gl--optimized';
}

/**
 * 生成单列（一个变体）的完整 HTML。
 *
 * @param {{id:string}} variant
 * @returns {string}
 */
export function renderColumn(variant) {
  const attrs = variant.id === 'refraction' ? ' data-glass-style="refraction"' : '';
  const header = `
    <header class="col__head">
      <div class="col__titlerow">
        <h2 class="col__title">${variant.label}</h2>
        <span class="col__tag" style="--tag-color:${variant.accent}">${variant.tag}</span>
      </div>
      <p class="col__tech">${variant.tech}</p>
      <p class="col__detail">${variant.detail}</p>
      <p class="col__platform">
        <span class="col__platformdot" aria-hidden="true"></span>${variant.platform}
      </p>
    </header>`;

  const samples = SAMPLES.map((s) => {
    const cls = shellClass(variant.id, s);
    return `
      <figure class="sample" data-sample="${s.id}">
        <div class="sample__stage" style="--sw:${s.size.w}px;--sh:${s.size.h}px">
          <div class="${cls}"
               data-glass-panel
               data-sample-id="${s.id}"
               style="--r:${s.size.radius}px;width:${s.size.w}px;height:${s.size.h}px">
            ${s.body}
          </div>
        </div>
        <figcaption class="sample__cap">${s.label} · ${s.size.w}×${s.size.h} · r${s.size.radius}</figcaption>
      </figure>`;
  }).join('');

  return `
    <section class="col col--${variant.id}" data-variant="${variant.id}"${attrs}>
      ${header}
      <div class="col__samples">${samples}</div>
    </section>`;
}
