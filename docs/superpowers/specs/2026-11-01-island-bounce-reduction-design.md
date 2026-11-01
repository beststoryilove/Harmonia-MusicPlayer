# 灵动岛回弹削弱 — 设计

日期：2026-11-01
状态：已获用户批准（方案 A：保留极轻微回弹，过冲 10% → 约 2.6%）

## 背景

灵动岛展开/收回动画"太用力"：岛身尺寸过渡用弹簧曲线
`cubic-bezier(0.34, 1.56, 0.64, 1)`，第二控制点 y=1.56 使曲线峰值约 y≈1.10，
即**过冲量约为属性变化增量的 10%**——展开时宽度 180→540px（增量 360px），
实际会冲到约 576px 再弹回；高度 40→480px（增量 440px）会冲到约 524px。
配套的折叠态文字脉冲（`islandTextExpand`/`islandTextCollapse`）还有硬编码的
`scale(1.03)` 过冲，文字会明显"啵"地跳一下。

## 决策记录

| # | 问题 | 决策 |
|---|------|------|
| D1 | 目标手感 | **保留极轻微回弹**：过冲约 2~3%（现约 10%），仍有可感知但不夸张的弹性 |
| D2 | 修改范围 | **只改主项目** `Harmonia/`；HarmoniaApp 打包副本、repos 备份不同步 |
| D3 | 动画时长 | **保持 0.55s 不变**，JS 定时（550ms 类名清理 / 600ms 量宽）零改动 |
| D4 | JS 改动 | 无 |

## 方案对比

- **方案 A（采纳）：换曲线 + 削文字过冲。** 岛身曲线弹簧力度 1.56 → 1.28
  （峰值 y≈1.026，过冲 10% → 约 2.6%）；文字关键帧 `scale(1.03)` → `scale(1.005)`，
  文字曲线同步 1.28。只动 2 个 CSS 文件，风险最低。
- 方案 B（否）：iOS 原生同款 `cubic-bezier(0.32, 0.72, 0, 1)` 无过冲纯减速。
  与 D1"保留极轻微"不符。
- 方案 C（否）：抽 `--island-spring` CSS 变量集中管理。responsive.css 的
  `!important` 展开态覆盖仍需单独处理，收益小、增加无关重构（YAGNI）。

## 改动明细

| 文件 | 位置 | 改动 |
|------|------|------|
| `css/base.css` | `.dynamic-island` 与 `.dynamic-island.expanded` 各一条 `transition`（width/height/border-radius/padding 共 8 个曲线值） | `cubic-bezier(0.34, 1.56, 0.64, 1)` → `cubic-bezier(0.34, 1.28, 0.64, 1)` |
| `css/responsive.css` | `@keyframes islandTextExpand` 60% 帧、`@keyframes islandTextCollapse` 40% 帧 | `scale(1.03)` → `scale(1.005)` |
| `css/responsive.css` | `.collapsed-text.island-expand` / `.collapsed-text.island-collapse` 两条 `animation` | `cubic-bezier(0.34, 1.56, 0.64, 1)` → `cubic-bezier(0.34, 1.28, 0.64, 1)` |

### 曲线依据

`cubic-bezier(0.34, k, 0.64, 1)` 的峰值 y 随 k 近似线性：k=1.56 → y≈1.098（≈10%）；
k=1.28 → y≈1.026（≈2.6%）。落在"极轻微、可感知但不夸张"的目标区间。
保持 x 控制点（0.34, 0.64）不变，节奏感（先快后缓）与现有一致。

## 明确排除（不动的部分）

- **时长**：全部保持 0.55s。JS 中 `setTimeout(..., 550)` 文字类名清理
  （main.js:3054/3992/4012/4046）与 `ISLAND_WIDTH_TRANSITION_MS = 600`
  跑马灯量宽余量（main.js:8482）不受影响。
- **收回方向**：base.css 的 transition 为展开/收回共用一条，换曲线后两方向
  同时削弱；移动端（≤768px）收回原本也走这条。
- **移动端展开态覆盖**（responsive.css 内 `0.32, 0.72, 0, 1 !important`）：
  保持原样，其本身无过冲。
- `css/share.css:61` 的同款曲线属分享卡片动画，与灵动岛无关，不动。
- `liquid-glass-v2.js` 的防抖参数引用"0.55s 展开动画"时长，时长不变故不受影响。

## 验证

1. 静态：grep 确认 `Harmonia/` 内灵动岛相关的 `1.56` 与 `scale(1.03)` 清零
   （share.css 的 1.56 除外）。
2. 手感：浏览器打开 `main.html`，展开/收回灵动岛，确认冲过头幅度明显变小、
   文字不再明显跳动、时长感知不变。
