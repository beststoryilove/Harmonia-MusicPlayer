/**
 * 对照墙的场景内容与背景绘制。
 *
 * 这里有两个必须遵守的约定，破坏任一条「并排对比」就不再成立：
 *
 * 1) **单一数据源**：`drawScene()` 画出的同一张画布，既被 `toDataURL()` 用作页面背景层，
 *    又被直接上传成 WebGL 纹理。因此玻璃内外永远是同一份像素，不存在"纹理和 DOM
 *    长得像但不是一回事"的漂移。
 *
 * 2) **水平周期 = 列间距**：三列面板横坐标不同，若背景是任意图案，每列看到的画面就不同，
 *    对比就不公平。故背景所有内容都以 `tileWidth`（列间距，由 main.js 按实际布局量出）
 *    为周期水平重复，并且**每一处横向间距都整除 tileWidth**（细线间距取 tile/round(tile/目标间距)）。
 *    这样三列看到的是逐像素相同的内容，漂移也不会破坏这一点。
 *
 * 绘制是确定性的：不使用 Math.random，需要"随机感"的地方用固定种子的哈希。
 */

/* 取自 Harmonia/css/variables.css 的真实设计令牌 */
const C = {
  primary: '#ff2d55',
  secondary: '#5856d6',
  accent: '#007aff',
  success: '#30d158',
  bg: '#05060a',
  text: '#ffffff',
};

/** 固定种子的伪随机，保证每次绘制结果一致。 */
function hash01(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * 场景定义。
 *
 * 每个场景的 `draw` 负责铺满 `[0, tile)` 的横向周期；`w` 可能远大于 `tile`，
 * 由调用方决定重复次数。纵向内容直接按整幅高度绘制（三列共享同一 y 区间，无需周期）。
 */
export const SCENES = {
  /** 彩色渐变 + 细密竖线：最能暴露"边缘是否真的弯曲了背景" */
  colorLines: {
    label: '彩色 + 细线',
    description: '彩色渐变打底，叠加 1px 竖线。玻璃边缘的弯折最能被看清。',
    draw(ctx, { tile, h, dpr }) {
      /* 底色 */
      const base = ctx.createLinearGradient(0, 0, tile, h);
      base.addColorStop(0, '#0b0b16');
      base.addColorStop(0.5, '#05060a');
      base.addColorStop(1, '#0a0812');
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, tile, h);

      /* 彩色光斑：位置以 tile 的比例给出，保证周期内自足 */
      const blobs = [
        { fx: 0.18, fy: 0.22, r: 0.55, color: C.primary, alpha: 0.85 },
        { fx: 0.78, fy: 0.34, r: 0.48, color: C.secondary, alpha: 0.8 },
        { fx: 0.42, fy: 0.76, r: 0.62, color: C.accent, alpha: 0.62 },
        { fx: 0.92, fy: 0.88, r: 0.44, color: C.success, alpha: 0.45 },
      ];
      ctx.globalCompositeOperation = 'lighter';
      for (const b of blobs) {
        const g = ctx.createRadialGradient(
          b.fx * tile, b.fy * h, 0,
          b.fx * tile, b.fy * h, b.r * tile
        );
        g.addColorStop(0, hexA(b.color, b.alpha));
        g.addColorStop(0.45, hexA(b.color, b.alpha * 0.28));
        g.addColorStop(1, hexA(b.color, 0));
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, tile, h);
      }
      ctx.globalCompositeOperation = 'source-over';

      /* 细密竖线：间距整除 tile */
      const n = Math.max(1, Math.round(tile / 13));
      const step = tile / n;
      ctx.lineWidth = Math.max(1, dpr * 0.75);
      for (let i = 0; i < n; i += 1) {
        const x = i * step + step / 2;
        ctx.strokeStyle = i % 4 === 0 ? 'rgba(255,255,255,0.36)' : 'rgba(255,255,255,0.14)';
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }

      /* 横向细线：三列共享同一 y 区间，无需周期 */
      ctx.lineWidth = Math.max(1, dpr * 0.5);
      ctx.strokeStyle = 'rgba(255,255,255,0.07)';
      for (let y = 0; y < h; y += 18) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(tile, y);
        ctx.stroke();
      }

      /* 文字：跨越玻璃边缘时才能看出弯折 */
      drawText(ctx, tile, h, dpr);
    },
  },

  /** 黑白条纹 + 文字：光学验收用的高对比度测试图 */
  opticalTest: {
    label: '黑白条纹（光学测试）',
    description: '1–2px 黑白竖条与中英文混排。按项目既有验收标准：细线经过边缘应弯折一次、中心不抖动。',
    draw(ctx, { tile, h, dpr }) {
      ctx.fillStyle = '#08080c';
      ctx.fillRect(0, 0, tile, h);

      /* 条纹周期必须整除 tile */
      const period = tile / Math.max(1, Math.round(tile / 9));
      for (let x = 0; x < tile; x += period) {
        ctx.fillStyle = 'rgba(255,255,255,0.92)';
        ctx.fillRect(x, 0, Math.max(1, period * 0.28), h);
      }
      /* 中段铺一条彩色渐变带，用来观察色散 */
      const band = ctx.createLinearGradient(0, h * 0.42, tile, h * 0.58);
      band.addColorStop(0, C.primary);
      band.addColorStop(0.33, C.success);
      band.addColorStop(0.66, C.accent);
      band.addColorStop(1, C.secondary);
      ctx.fillStyle = band;
      ctx.fillRect(0, h * 0.44, tile, h * 0.12);

      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = Math.max(1, dpr);
      for (let y = 0; y < h; y += 22) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(tile, y);
        ctx.stroke();
      }

      drawText(ctx, tile, h, dpr);
    },
  },

  /** 专辑色块：接近播放器真实观感（封面、歌词、控制条） */
  album: {
    label: '专辑色块（接近真实界面）',
    description: '大块封面色 + 歌词排版 + 控制条，判断玻璃在真实内容上是否影响可读性。',
    draw(ctx, { tile, h, dpr }) {
      ctx.fillStyle = '#04040a';
      ctx.fillRect(0, 0, tile, h);

      const cards = [
        { fx: 0.5, fy: 0.18, s: 0.62, c1: C.primary, c2: C.secondary },
        { fx: 0.5, fy: 0.56, s: 0.62, c1: C.accent, c2: C.success },
        { fx: 0.5, fy: 0.88, s: 0.5, c1: C.secondary, c2: C.primary },
      ];
      for (const c of cards) {
        const w = c.s * tile;
        const x = c.fx * tile - w / 2;
        const y = c.fy * h - w / 2;
        const g = ctx.createLinearGradient(x, y, x + w, y + w);
        g.addColorStop(0, c.c1);
        g.addColorStop(1, c.c2);
        ctx.fillStyle = g;
        roundRect(ctx, x, y, w, w, w * 0.12);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.2)';
        ctx.lineWidth = Math.max(1, dpr);
        ctx.stroke();
      }

      /* 歌词排版的示意线（避免用假文字，真实文字在 DOM 前景层） */
      ctx.fillStyle = 'rgba(255,255,255,0.26)';
      for (let i = 0; i < 3; i += 1) {
        const y = h * 0.33 + i * h * 0.026;
        ctx.fillRect(tile * 0.2, y, tile * (0.5 - i * 0.08), Math.max(2, h * 0.006));
      }
      for (let i = 0; i < 3; i += 1) {
        const y = h * 0.71 + i * h * 0.026;
        ctx.fillRect(tile * 0.24, y, tile * (0.46 - i * 0.08), Math.max(2, h * 0.006));
      }
    },
  },
};

export const DEFAULT_SCENE = 'colorLines';
export const SCENE_IDS = Object.freeze(Object.keys(SCENES));

/** 页面背景层的放大倍率：漂移时不会把画面边缘拽进视野。 */
export const BG_OVERSCAN = 1.08;

/**
 * 绘制整幅背景（按 tile 周期水平重复，铺满 width）。
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{width:number, height:number, tile:number, dpr:number, sceneId:string}} opts
 */
export function drawScene(ctx, opts) {
  const { width, height, dpr, sceneId } = opts;
  const scene = SCENES[sceneId] || SCENES[DEFAULT_SCENE];
  const tile = Math.max(40, opts.tile);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  ctx.scale(dpr, dpr);

  const repeats = Math.max(1, Math.ceil(width / dpr / tile) + 1);
  const sub = { tile, h: height / dpr, dpr };
  for (let i = 0; i < repeats; i += 1) {
    ctx.save();
    ctx.translate(i * tile, 0);
    ctx.beginPath();
    ctx.rect(0, 0, tile, sub.h);
    ctx.clip();
    scene.draw(ctx, sub);
    ctx.restore();
  }

  ctx.restore();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/**
 * 生成背景画布并返回，供 `toDataURL`（DOM 层）与 `texImage2D`（WebGL 层）共用。
 *
 * @param {{width:number, height:number, tile:number, dpr:number, sceneId:string, canvas?:HTMLCanvasElement}} opts
 * @returns {HTMLCanvasElement}
 */
export function renderSceneCanvas(opts) {
  const dpr = Math.max(1, Math.min(4, opts.dpr || 1));
  const width = Math.max(2, Math.round(opts.width * dpr));
  const height = Math.max(2, Math.round(opts.height * dpr));
  const canvas = opts.canvas instanceof HTMLCanvasElement
    ? opts.canvas
    : document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法获取 2D 上下文，背景绘制失败');
  drawScene(ctx, { width, height, tile: opts.tile, dpr, sceneId: opts.sceneId });
  return canvas;
}

/* ============================================================
   内部工具
   ============================================================ */

function hexA(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r},${g},${b},${alpha})`;
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/**
 * 大号中英文文字。
 *
 * 文字刻意做得很大、且横向**居中于周期内**：玻璃边缘切过笔画时，
 * 弯折与色散最容易看出来；若文字跨界，就会破坏背景的横向周期，
 * 三列看到的内容也就不再一致了。
 */
function drawText(ctx, tile, h, dpr) {
  const items = [
    { text: 'Harmonia', fy: 0.115, size: 0.135, weight: 600, alpha: 0.92, latin: true },
    { text: '正在播放', fy: 0.285, size: 0.115, weight: 500, alpha: 0.78, latin: false },
    { text: 'Liquid Glass', fy: 0.615, size: 0.105, weight: 600, alpha: 0.86, latin: true },
    { text: '液态玻璃 · 对照', fy: 0.80, size: 0.082, weight: 500, alpha: 0.72, latin: false },
    { text: 'AMLL', fy: 0.935, size: 0.07, weight: 600, alpha: 0.6, latin: true },
  ];

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (const it of items) {
    const wanted = Math.max(11, tile * it.size);
    const family = it.latin
      ? '"SFPro-Semibold", "SFPro-Regular", -apple-system, "Segoe UI", sans-serif'
      : '"PingFangSC-Semibold", "PingFangSC-Regular", "Microsoft YaHei", sans-serif';
    ctx.font = `${it.weight} ${wanted}px ${family}`;

    /* 保证不越出周期：超宽就等比缩小（宁可小，也不破坏周期） */
    const measured = ctx.measureText(it.text).width || 1;
    const fit = Math.min(1, (tile * 0.86) / measured);
    const size = wanted * fit;

    ctx.save();
    ctx.translate(tile / 2, it.fy * h);
    ctx.scale(fit, fit);
    /* 轻微描边让文字在彩色底上仍有对比度，接近真实界面里的文字阴影 */
    ctx.fillStyle = `rgba(255,255,255,${it.alpha})`;
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = Math.max(2, size * 0.18);
    ctx.fillText(it.text, 0, 0);
    ctx.restore();
  }

  ctx.restore();
}
