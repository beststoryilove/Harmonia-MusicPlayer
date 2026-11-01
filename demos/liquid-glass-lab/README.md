# 液态玻璃对照墙（Liquid Glass Lab）

把 Harmonia 网页端现有的两代液态玻璃**原样复刻**进来，与一个基于 WebGL2 的优化版并排对比，
用来定夺最终采用哪一种。

```bash
node serve.mjs --open          # 或 npm start
```

必须经 http 打开（ES module 在 `file://` 下会被 CORS 拦截）。默认地址 http://127.0.0.1:8795/ 。

---

## 0. 选型结论（2026-10-17）

**采用 SVG 路线**：项目现役的 `Harmonia/js/liquid-glass-v2.js` + `css/liquid-glass-v2.css`
（`feDisplacementMap` 方案）。第三列 WebGL2 优化版**不作为采用方案**，保留在此仅供对照与备查。

### 为什么 SVG 是对的：WebGL 有一个绕不过去的架构约束

WebGL 玻璃**只能折射「自己渲染成纹理的内容」**。本 Demo 的背景之所以是一张 canvas，
正是为了让玻璃能把它 `texImage2D` 成纹理——在 Demo 里这没问题，但在真实应用里绕不过去：

真实 Harmonia 界面中，玻璃背后是**活的 DOM**：滚动歌词、列表、专辑封面、图片、video。
要让 WebGL 玻璃折射这些内容，唯一办法是对 DOM 做快照，而这正是本项目在
`docs/superpowers/specs/2026-08-19-webgl-liquid-glass-slice-design.md` 第 7 节里
**已经明确否决**的路线（"技术切片不使用 html2canvas 全页快照"）。

`backdrop-filter: url()` 没有这个约束：它折射的是浏览器合成后的真实背景，任何 DOM 都能穿透。
所以选 SVG 不是"哪个更好看"的取舍，而是**唯一能用在真实界面上的方案**。

代价是平台支持：`backdrop-filter: url()` 目前仅桌面 Chromium 生效，
Safari / Firefox / 移动端 WebView 会退到 CSS 材质——这一点在 Demo 第三列上方已如实标注。

---

## 1. 三列是什么

| 列 | 来源 | 技术 | 平台 |
|---|---|---|---|
| **旧液态玻璃** `classic` | 直接引用 `Harmonia/css/variables.css` 的真实令牌 | `backdrop-filter: blur(42px) saturate(140%) contrast(105%)` + 白 tint 8.5% + 渐变描边环 | 全平台 |
| **新液态玻璃（现状）** `refraction` | 直接加载 `Harmonia/js/liquid-glass-v2.js` + `css/liquid-glass-v2.css` | Canvas 逐像素位移图 → `feImage` → `feDisplacementMap` → `backdrop-filter: url()` | **仅桌面 Chromium** |
| **优化版** `optimized` | 本 Demo 的 `src/shaders.js` | 圆角矩形 SDF + 解析法线 + mipmap 磨砂 + 色散 + Fresnel 高光 + 中心放大 | WebGL2 全平台 |

### 基线为什么是「原样」而不是「重新实现一遍」

- `classic` 列用的是项目 `variables.css` 里的**真实变量**（`--liquid-blur`、`--liquid-saturate`、
  `--glass-highlight`、`--glass-inner-glow` …），不是抄写数值。
- `refraction` 列的样张刻意沿用 `liquid-glass-v2.js` 里 `TARGETS` 表的**选择器原名**
  （`.settings-container`、`.dynamic-island`、`.poster-modal-content`、`.discovery-modal`），
  于是加载真实引擎后它会**自动注册**这些元素 —— 引擎一行代码都不用改。

唯一的一处适配：项目里 `.liquid-glass` 的 `position` / `overflow` / `border-radius`
来自 `base.css`，而 `base.css` 会带入整套应用样式，因此本页没有引用它，
改由 `styles.css` 的 `.gl` 规则补齐同样三条声明。

---

## 2. 两个让对比成立的前提

### 2.1 背景单一数据源

背景是一张**确定性的 Canvas2D 场景**，而且是页面上的**真实 canvas 元素**：

- 它既被浏览器显示（`#bgImage`，z-index 0），
- 又被直接 `texImage2D` 上传成 WebGL 纹理（零编码、零额外拷贝）。

所以玻璃内外的画面是同一份像素，不存在「纹理和 DOM 长得像但不是一回事」。

### 2.2 背景水平周期 = 列间距

三列横坐标不同。若背景是任意图案，每列看到的画面就不同，对比就不公平。
因此背景所有内容都以**实际列间距**为水平周期重复，并且每处横向间距都整除该周期。
`src/scene.js` 里每个场景的注释都写了这条约束。

> 这两条由 `tests/screenshot.mjs` 的**断言 F** 守卫：调参不得改变任何面板的布局位置。
> 背景是 `position: fixed`，面板一旦位移，整幅画面就会相干平移，
> 边缘/中心的像素差异就不再反映折射 —— 没有这条守卫，其它断言可能是假象。

---

## 3. 优化版改了什么

逐条对应 `liquid-glass-v2.js` 实测暴露的缺陷（用 Chrome 无头隔离验证过，见设计文档第 3 节）：

| v2 的缺陷 | 优化版的处理 |
|---|---|
| 内部几乎无磨砂（`feGaussianBlur` 在 `SourceGraphic` 上、位移采样后被稀释） | `textureLod` 直接采样 mip 层，磨砂与折射一次完成 |
| 位移图受 18 万像素上限约束 → 左上角矩形接缝伪影 | 不做位移图，形状在片元里解析求出，无接缝来源 |
| 描边是均匀 1.2px 亮框，与光线方向无关 | 伪 3D 法线 + Fresnel 高光，方向随面板形状变化 |
| 无中心放大，缺少玻璃厚度 | `uMagnification` 只作用平面区，随 bevel 权重衰减到 0 |
| 折射带极窄，观感像「描了亮边的模糊层」 | bevel 带宽可调、曲线平滑，折射贯穿整条带 |

另外两条实现上的取舍：

- **磨砂随 bevel 减弱**（边缘 `LOD × 0.25`）。边缘的玻璃更「薄」，
  是折射透镜而非散射体 —— 这一条同时满足「中心背景被糊开、前景文字可读」
  与「被折射的背景仍然清晰、弯折肉眼可见」两个对立诉求。
- **单画布、单 WebGL 上下文**。浏览器对同时存活的上下文数量有上限（常见 8~16），
  每块玻璃一个 context 会很快耗尽。这里用一块全屏画布，每帧对每个面板发一次 draw call。

### 数值等价性

`src/geometry.js` 与 `src/shaders.js` 是同一套数学的两份实现：

- JS 侧由 `tests/geometry.test.js` 锁定数值（SDF、解析法线、bevel 权重、参数钳制）；
- GLSL 侧由 `tests/screenshot.mjs` 的像素断言反向验证两者一致。

---

## 4. 参数

面板里的滑杆实时改优化版，满意后「复制参数 JSON」把数值带回主项目。

| 参数 | 范围 | 含义 |
|---|---:|---|
| `bevelWidth` | 0–30 CSS px | 从外轮廓向内的边缘影响距离 |
| `bevelDepth` | 0–1.5 | bevel 曲线深度乘数 |
| `refractionStrength` | 0–24 px | 最大法线方向采样偏移 |
| `magnification` | 0–0.015 | 中心 UV 缩放比例 |
| `aberration` | 0–2 px | R/B 相对 G 的额外偏移 |
| `specularStrength` | 0–1.5 | 边缘高光强度 |
| `tintOpacity` | 0–0.30 | 材质 tint 不透明度 |
| `blurLevel` | 0–6 | 磨砂强度（约 `2^(L-1)` CSS 像素），进着色器前按背景纹理倍率归一化 |
| `shadowStrength` | 0–0.6 | 边缘暗化与外投影 |

三档预设：`Apple 近似`（默认）、`强化折射`、`极简`。

背景三档：`彩色 + 细线`、`黑白条纹（光学测试）`、`专辑色块（接近真实界面）`。

---

## 5. 测试

```bash
node --test tests/geometry.test.js   # 33 项纯函数单测，零依赖
node tests/screenshot.mjs            # 无头浏览器真实渲染 + 像素断言 + 截图
node --test tests/geometry.test.js && node tests/screenshot.mjs   # 全部
```

### 像素断言清单（`tests/screenshot.mjs`，11 项）

| 断言 | 内容 |
|---|---|
| A | 三列两两之间观感确实不同（差异像素占比 > 3%） |
| B | 边缘平均差 > 1.5，且 ≥ 中心的 5 倍 —— 折射只发生在边缘 |
| C | 中心平均差 < 1.0 —— 中心是平面，不随折射参数抖动 |
| D | WebGL2 可用、draw call 数等于面板数 |
| E | 控制台零错误 |
| F | 调参不改变布局（面板相对 fixed 背景零位移） |

截图产物在 `tests/out/`，包含整墙、三列 1:1 面板、三列 6 倍角部放大、
以及折射开/关的 A/B 对照。`tests/diff-map.mjs` 可把任意两张截图的空间差异打成 ASCII 热力图：

```bash
node tests/diff-map.mjs tests/out/30-optimized-refraction-off.png tests/out/31-optimized-refraction-on.png
```

---

## 6. 文件

```
index.html              页面结构；引用项目真实的 variables.css 与 liquid-glass-v2.*
styles.css              布局、classic 材质、优化版降级态；不承载优化版主折射
src/scene.js            确定性背景场景（周期 = 列间距）
src/samples.js          4 样张 × 3 变体的 DOM 生成
src/geometry.js         SDF / 解析法线 / bevel / 参数钳制 —— 数学单一事实源
src/shaders.js          GLSL ES 3.00 顶点与片元着色器
src/glass-renderer.js   WebGL2 生命周期、纹理、uniform、绘制
src/controls.js         参数面板、预设、导出
src/main.js             模块组装、布局测量、漂移、降级
serve.mjs               零依赖静态服务器（回落到主项目 css/js）
tests/geometry.test.js  纯函数单测
tests/screenshot.mjs    无头浏览器像素验收
tests/png.mjs           零依赖 PNG 解码（只支持 Chrome 截图的实际子集）
tests/diff-map.mjs      空间差异热力图
tests/debug-page.mjs    页面诊断（控制台 / 异常 / 404）
```

---

## 7. 已知边界

- 优化版依赖 WebGL2。不可用时该列显示明确提示并退回 CSS 材质，
  **不伪装成已启用**（`document.documentElement.dataset.gl = "off"`）。
- 基线 `refraction` 列受 `liquid-glass-v2.js` 自身限制：仅桌面 Chromium，
  且视口宽度跨过 768px 断点时会拆除折射 —— 这是项目现状，本 Demo 原样保留。
- 本 Demo 不涉及滚动内容经过固定玻璃条的场景，也未做玻璃嵌套/融合/形变。
- 效果是 Web 平台对 Apple Liquid Glass 的近似，不宣称与系统实现像素级一致。
- 不修改主项目任何文件；`serve.mjs` 只对 `css/`、`js/` 两个目录做只读回落。
