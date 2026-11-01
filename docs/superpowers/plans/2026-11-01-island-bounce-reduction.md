# 灵动岛回弹削弱 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将灵动岛展开/收回动画的过冲从约 10% 降到约 2.6%（保留极轻微回弹），时长不变，JS 零改动。

**Architecture:** 纯 CSS 修改。岛身尺寸过渡（width/height/border-radius/padding）与折叠态文字脉冲动画共用弹簧曲线 `cubic-bezier(0.34, 1.56, 0.64, 1)`；把弹簧力度 1.56 → 1.28（峰值 y≈1.026），并把文字关键帧的硬编码过冲 `scale(1.03)` → `scale(1.005)`。

**Tech Stack:** 纯 CSS（无构建步骤，浏览器直接加载）。

**Spec:** `Harmonia/docs/superpowers/specs/2026-11-01-island-bounce-reduction-design.md`

## Global Constraints

- 仓库根：`E:\DeepseekHarness`（git 仓库）；所有路径相对仓库根。
- 只改 `Harmonia/css/base.css` 和 `Harmonia/css/responsive.css` 两个文件。JS、HTML、其他 CSS 一律不动。
- 动画时长全部保持 `0.55s` 不变（JS 的 550ms 类名清理与 600ms 跑马灯量宽定时依赖它）。
- 新曲线统一为 `cubic-bezier(0.34,1.28,0.64,1)`；新文字过冲统一为 `scale(1.005)`。
- `css/share.css:61` 的同款 1.56 曲线属分享卡片，**不改动**。
- `responsive.css` 里 `breathOut` 关键帧（toast 文本淡出）也有 `scale(1.03)`，**不改动**。
- 移动端展开态覆盖（`0.32,0.72,0,1 !important`）**不改动**。
- 提交信息风格沿用仓库惯例：`fix(css): 中文描述`（见 git log：`fix(css): 修三处渲染缺陷…`）。
- 工作区已有其他未提交改动（variables.css、main.js 等）：提交时**只 add 本计划涉及的两个文件**，不得 `git add -A`。

---

### Task 1: base.css 岛身过渡曲线削弱

**Files:**
- Modify: `Harmonia/css/base.css`（单行压缩文件；`.dynamic-island` 与 `.dynamic-island.expanded` 两条 transition，共 8 处 `cubic-bezier(0.34,1.56,0.64,1)`）

**Interfaces:**
- Consumes: 无（独立 CSS 改动）
- Produces: 岛身尺寸动画弹簧力度 1.28；Task 2 的静态验证会 grep 此文件的预期计数

- [ ] **Step 1: 全量替换过渡曲线（8 处一次性完成）**

用 `edit` 工具对 `Harmonia/css/base.css` 做 `replace_all` 替换：

- old_string: `cubic-bezier(0.34,1.56,0.64,1)`
- new_string: `cubic-bezier(0.34,1.28,0.64,1)`
- replace_all: `true`

（base.css 内该曲线恰好 8 处、全部属于灵动岛两条 transition，已核实，无其他元素使用。）

- [ ] **Step 2: 静态验证替换计数**

Run: `pwsh -Command "$b = Get-Content 'E:\DeepseekHarness\Harmonia\css\base.css' -Raw; ('old=' + ([regex]::Matches($b, '0\.34,1\.56,0\.64,1')).Count + ' new=' + ([regex]::Matches($b, '0\.34,1\.28,0\.64,1')).Count)"`
Expected: `old=0 new=8`

- [ ] **Step 3: Commit**

```bash
git add Harmonia/css/base.css
git commit -m "fix(css): 灵动岛展开/收回过冲 10%→2.6%（弹簧力度 1.56→1.28）"
```

---

### Task 2: responsive.css 文字脉冲过冲削弱

**Files:**
- Modify: `Harmonia/css/responsive.css`（`@keyframes islandTextExpand` 的 60% 帧、`@keyframes islandTextCollapse` 的 40% 帧、`.collapsed-text.island-expand` 与 `.collapsed-text.island-collapse` 两条 animation 的曲线）

**Interfaces:**
- Consumes: 无
- Produces: 文字脉冲过冲 1.03 → 1.005；文字动画曲线与 Task 1 一致（1.28）

- [ ] **Step 1: 削弱两条关键帧的过冲（精确锚定，勿碰 breathOut）**

用 `edit` 工具做两次**精确**替换（不用 replace_all —— 文件里还有第 3 处 `scale(1.03)` 属于 `@keyframes breathOut`，绝不能改）：

替换 1：
- old_string: `@keyframes islandTextExpand{0%{transform:scale(0.92)}60%{transform:scale(1.03)}100%{transform:scale(1)}}`
- new_string: `@keyframes islandTextExpand{0%{transform:scale(0.92)}60%{transform:scale(1.005)}100%{transform:scale(1)}}`

替换 2：
- old_string: `@keyframes islandTextCollapse{0%{transform:scale(1)}40%{transform:scale(1.03)}100%{transform:scale(0.92)}}`
- new_string: `@keyframes islandTextCollapse{0%{transform:scale(1)}40%{transform:scale(1.005)}100%{transform:scale(0.92)}}`

- [ ] **Step 2: 替换文字动画曲线（2 处）**

用 `edit` 工具对 `Harmonia/css/responsive.css` 做 `replace_all` 替换（responsive.css 内该曲线恰好 2 处、均为 `.collapsed-text.island-expand` / `.island-collapse` 两条 animation，已核实）：

- old_string: `cubic-bezier(0.34,1.56,0.64,1)`
- new_string: `cubic-bezier(0.34,1.28,0.64,1)`
- replace_all: `true`

- [ ] **Step 3: 静态验证**

Run: `pwsh -Command "$r = Get-Content 'E:\DeepseekHarness\Harmonia\css\responsive.css' -Raw; ('islandExpand-1.03=' + ([regex]::Matches($r, 'islandTextExpand\{[^}]*1\.03')).Count + ' islandCollapse-1.03=' + ([regex]::Matches($r, 'islandTextCollapse\{[^}]*1\.03')).Count + ' breathOut-1.03-kept=' + ([regex]::Matches($r, 'breathOut[^}]*1\.03')).Count + ' old-curve=' + ([regex]::Matches($r, '0\.34,1\.56,0\.64,1')).Count + ' new-curve=' + ([regex]::Matches($r, '0\.34,1\.28,0\.64,1')).Count)"`
Expected: `islandExpand-1.03=0 islandCollapse-1.03=0 breathOut-1.03-kept=1 old-curve=0 new-curve=2`

- [ ] **Step 4: Commit**

```bash
git add Harmonia/css/responsive.css
git commit -m "fix(css): 灵动岛文字脉冲过冲 scale 1.03→1.005，曲线同步 1.28"
```

---

### Task 3: 整体验证（浏览器手感 + 规格核对）

**Files:**
- 无新增修改；本任务是验证门禁

**Interfaces:**
- Consumes: Task 1、Task 2 的已提交改动
- Produces: 验证结论

- [ ] **Step 1: 规格核对（spec 验证第 1 条）**

Run: `pwsh -Command "Get-ChildItem 'E:\DeepseekHarness\Harmonia\css' -Filter '*.css' | ForEach-Object { $c = Get-Content $_.FullName -Raw; $m = [regex]::Matches($c, '0\.34,1\.56,0\.64,1'); if ($m.Count -gt 0) { Write-Output ($_.Name + ' -> ' + $m.Count) } }"`
Expected: 仅输出 `share.css -> 1`（灵动岛相关文件清零；share.css 属分享卡片，按规格排除）。

- [ ] **Step 2: 浏览器手感验证（spec 验证第 2 条）**

启动本地静态服务并人工检查：

Run: `pwsh -Command "Start-Process 'http://127.0.0.1:8123/main.html'"`（服务若未起：`pwsh -Command "python -m http.server 8123 --directory 'E:\DeepseekHarness\Harmonia'"` 后台运行）

人工检查项（无法自动化，作为最终视觉门禁）：
1. 点按灵动岛展开：岛身仍能感知到轻微冲过头再回落的弹性，但幅度明显小于改动前；时长仍是约 0.55s。
2. 收回灵动岛：同样只剩极轻微回弹，无夸张"啵"一下。
3. 折叠态文字（如"正在播放"）在展开/收回时只有极轻微的缩放脉动，不再明显跳动。
4. 打开一次设置面板并关闭，确认灵动岛层级/位置无异常（本改动不涉及层级，回归确认即可）。

- [ ] **Step 3: 汇报结果**

汇报静态验证输出与手感验证结论；若手感仍嫌过弹，回调方案：曲线第二控制点 1.28 → 1.24（过冲约 2%）再验，或 1.28 → 1.32（过冲约 3.5%）回调，单变量微调。
