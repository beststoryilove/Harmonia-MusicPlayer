/**
 * 优化版液态玻璃的 GLSL ES 3.00 着色器。
 *
 * 与 `src/geometry.js` 是同一套数学的两份实现：JS 侧被单测锁定数值，
 * GLSL 侧由 `tests/screenshot.mjs` 的像素断言反向验证两者一致。
 *
 * 逐条对应主项目 v2 实现（`Harmonia/js/liquid-glass-v2.js`）实测暴露的缺陷：
 *
 * | v2 的缺陷 | 本实现的处理 |
 * |---|---|
 * | 内部几乎无磨砂（先模糊再位移，效果被稀释） | `textureLod` 直接采样 mip 层，模糊与折射一次完成 |
 * | 位移图分辨率受限 → 左上角矩形接缝伪影 | 不做位移图，形状在片元里解析求出，无接缝来源 |
 * | 描边是均匀 1.2px 亮框，与光线无关 | Fresnel + 方向性高光的伪 3D 法线，边缘两端亮暗不同 |
 * | 无中心放大，缺少玻璃厚度 | `uMagnification` 只作用平面区，随 bevel 权重衰减到 0 |
 * | 折射带极窄，观感像"描了亮边的模糊层" | bevel 区宽度可调（默认 15px）且曲线平滑，折射贯穿整条带 |
 *
 * 刻意的约束（测试会静态检查）：
 * - **不出现噪声函数**（noise / random / hash）：玻璃不应"呼吸"或蠕动，否则无法用于对比判断。
 * - **不出现模糊循环**：磨砂一律走 mipmap，避免每像素多次采样。
 * - 光源方向固定，不随时间变化。
 */

export const VERTEX_SHADER = `#version 300 es
precision highp float;

/* 单位四边形 (0,0)~(1,1)，用 TRIANGLE_STRIP 绘制 */
in vec2 aUnit;

uniform vec2 uRectMin;    /* 面板外扩矩形的左上角，framebuffer 像素 */
uniform vec2 uRectMax;    /* 右下角 */
uniform vec2 uViewport;   /* 画布尺寸，framebuffer 像素 */

out vec2 vPos;

void main() {
  vec2 px = mix(uRectMin, uRectMax, aUnit);
  vPos = px;

  vec2 ndc = (px / uViewport) * 2.0 - 1.0;
  /* 画布 y 轴向下，NDC y 轴向上，故翻转 */
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
}
`;

export const FRAGMENT_SHADER = `#version 300 es
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

in vec2 vPos;
out vec4 outColor;

uniform sampler2D uScene;

uniform vec2  uViewport;        /* framebuffer 像素 */
uniform vec2  uCenter;          /* 面板中心，framebuffer 像素 */
uniform vec2  uHalf;            /* 半尺寸 */
uniform float uRadius;          /* 圆角半径 */

uniform float uBevelWidth;      /* bevel 区宽度，framebuffer 像素 */
uniform float uBevelDepth;      /* bevel 曲线深度乘数 */
uniform float uRefraction;      /* 最大法线方向采样偏移，framebuffer 像素 */
uniform float uMagnification;   /* 中心放大比例 */
uniform float uAberration;      /* 色散幅度，framebuffer 像素 */
uniform float uSpecular;        /* 边缘高光强度 */
uniform float uTint;            /* 材质 tint 不透明度 */
uniform vec3  uTintColor;
uniform float uBlurLod;         /* mipmap 磨砂强度（LOD） */
uniform float uShadow;          /* 边缘暗化与投影强度 */

/* 背景层与 WebGL 层的对齐参数 */
uniform vec2  uDrift;           /* CSS 漂移的平移量，已换算为 framebuffer 像素 */
uniform float uDriftScale;      /* 漂移的缩放 */
uniform float uOverscan;        /* 背景图相对视口的放大倍率 */

/* ---------- 圆角矩形 SDF：内部为负 ---------- */
float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

/* ---------- 解析法线（与 geometry.js 的 roundedRectNormal 同构） ----------
   圆角区取「圆心→片元」方向，直边区取轴向。两者在切点处数值连续，
   因此边缘高光不会在圆角与直边的交界处出现方向抖动。 */
vec2 roundedNormal(vec2 p, vec2 b, float r) {
  vec2 d = abs(p);
  vec2 o = d - (b - r);

  vec2 n;
  if (o.x > 0.0 && o.y > 0.0) {
    n = o;
  } else if (o.x > o.y) {
    n = vec2(1.0, 0.0);
  } else {
    n = vec2(0.0, 1.0);
  }
  n = n / max(length(n), 1e-6);

  /* 还原象限符号（用三元而非 sign()，避免 p 分量为 0 时得到零向量） */
  vec2 s = vec2(p.x < 0.0 ? -1.0 : 1.0, p.y < 0.0 ? -1.0 : 1.0);
  return n * s;
}

/* ---------- bevel 权重：边缘 1，向内 uBevelWidth 平滑降到 0 ---------- */
float bevelWeight(float dIn, float bw, float depth) {
  if (bw <= 0.0) return 0.0;
  if (dIn >= bw) return 0.0;
  float t = clamp(1.0 - max(dIn, 0.0) / bw, 0.0, 1.0);
  float shaped = pow(t, max(depth, 0.0));
  return shaped * shaped * (3.0 - 2.0 * shaped);
}

/* ---------- 屏幕像素 → 背景纹理 UV ----------
   背景层是一张 **overscan 倍视口尺寸** 的画布（DOM 里 left/top 负 4%、宽高 108%），
   它同时充当页面背景与这里的纹理，所以纹理 UV 就是「元素内比例」。

   元素用 CSS transform 漂移（原点在元素中心，而该中心与视口中心重合），
   这里用其**逆变换**把屏幕像素映射回元素局部坐标，因此纹理只需上传一次，
   玻璃内外看到的永远是同一帧画面。

   注意两个坐标系不能混：元素局部中心是 over*V/2，屏幕中心是 V/2。
   推导（s=1、t=0 时校验）：
     屏幕中心 V/2   → u = 0.5              ✓
     屏幕左缘 0     → u = (over-1)/(2*over) ✓（正是 overscan 让出的边距） */
vec2 bgUv(vec2 p) {
  float over = max(uOverscan, 1e-3);
  vec2 centerLocal = uViewport * (over * 0.5);
  vec2 centerScreen = uViewport * 0.5;
  vec2 q = centerLocal + (p - centerScreen - uDrift) / max(uDriftScale, 1e-3);
  return q / (uViewport * over);
}

vec3 sampleBg(vec2 p, float lod) {
  return textureLod(uScene, clamp(bgUv(p), vec2(0.0), vec2(1.0)), lod).rgb;
}

void main() {
  vec2 p = vPos;
  vec2 d = p - uCenter;

  float sd = sdRoundBox(d, uHalf, uRadius);
  float dIn = -sd;

  /* 投影：形状下移一点再做同一 SDF，得到柔和外阴影 */
  float sdShadow = sdRoundBox(d - vec2(0.0, uHalf.y * 0.10), uHalf, uRadius);
  float outside = step(0.0, sd);
  float shadowA = outside * (1.0 - smoothstep(0.0, max(uHalf.y * 0.35, 1.0), max(sdShadow, 0.0))) * uShadow * 0.55;

  float insideA = 1.0 - smoothstep(-1.0, 1.0, sd);
  float alpha = max(insideA, shadowA);
  if (alpha <= 0.0015) discard;

  vec3 col = vec3(0.0);

  if (insideA > 0.0015) {
    float bw = bevelWeight(dIn, uBevelWidth, uBevelDepth);
    vec2 n = roundedNormal(d, uHalf, uRadius);

    /* 折射：沿法线向外采样（凸面边缘把外侧内容折进来） */
    vec2 offset = n * (bw * uRefraction);
    /* 中心放大：仅作用平面区，进入 bevel 后衰减到 0，避免与折射叠加 */
    vec2 mag = -d * (uMagnification * (1.0 - bw));
    vec2 base = p + offset + mag;

    /* 色散：R/B 沿折射向量分别偏移，幅度随 bw → 中心自动为零 */
    float ab = bw * uAberration;

    /* 磨砂随 bevel 减弱：边缘的玻璃更"薄"，是折射透镜而非散射体。
       这一条同时解决两个对立的诉求 ——
         中心：LOD 足量 → 背景被糊开，前景文字可读；
         边缘：LOD 降到近 0 → 被折射的背景仍然清晰，弯折肉眼可见。
       v2 做不到这件事：它整块玻璃一个模糊量，于是「要么中心穿透、要么边缘糊成描边」。 */
    float lod = mix(uBlurLod, uBlurLod * 0.25, bw);

    vec3 s;
    s.r = sampleBg(base + n * ab, lod).r;
    s.g = sampleBg(base, lod).g;
    s.b = sampleBg(base - n * ab, lod).b;

    /* 玻璃会略微提升色彩浓度（与项目 v2 的 saturate 1.7 同向，量级收敛） */
    float luma = dot(s, vec3(0.2126, 0.7152, 0.0722));
    s = mix(vec3(luma), s, 1.0 + 0.55 * bw + 0.15);

    col = mix(s, uTintColor, uTint);

    /* 伪 3D 法线：把平面内的法线按 bevel 抬成曲面法线 */
    float slope = clamp(bw * uBevelDepth, 0.0, 0.985);
    vec3 N = normalize(vec3(n * slope, sqrt(max(0.0, 1.0 - slope * slope))));
    vec3 V = vec3(0.0, 0.0, 1.0);
    vec3 L = normalize(vec3(-0.42, -0.78, 0.46));   /* 固定光源：左上偏上 */

    float ndl = clamp(dot(N, L), 0.0, 1.0);
    float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);
    vec3 H = normalize(L + V);
    float spec = pow(clamp(dot(N, H), 0.0, 1.0), 48.0);

    /* 关键：高光乘 bw 的存在性门限。中心 bw=0 时严格无高光，
       这正是 v2「均匀描边亮框」与本实现的区别来源。 */
    float rim = (fres * 0.75 + spec * 1.15) * uSpecular * smoothstep(0.0, 0.05, bw);
    col += rim * vec3(1.0, 0.99, 0.97);

    /* 背光侧内阴影，给出玻璃厚度 */
    col *= 1.0 - uShadow * bw * (1.0 - ndl) * 0.65;
  }

  /* 阴影处为黑，玻璃处为彩色；用 insideA/alpha 做权重 */
  vec3 rgb = mix(vec3(0.0), col, insideA / max(alpha, 1e-4));
  outColor = vec4(rgb, alpha);
}
`;
