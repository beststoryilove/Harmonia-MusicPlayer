# 协议同意弹窗（Consent Gate）设计

- 日期：2026-10-06
- 状态：已经用户口头确认（聊天中 "OK"）
- 范围：仅 Web 播放器页 `main.html`；落地页 `index.html` 不拦截

## 目标

用户进入播放器网页时，弹窗提醒《用户隐私协议》与《用户协议》已更新，提示
"请您在仔细阅读之后再使用本项目"。用户勾选
"我已详细阅读了用户隐私协议和用户协议，并同意以上协议" 后方可进入使用；
同意状态按协议版本持久化，下一次访问不再弹出。协议内容再次更新时，只需递增
版本常量，所有老用户自动重新看到弹窗。

## 非目标

- 不改动 `privacy.html` / `agreement.html` 协议页面本身。
- 不拦截落地页 `index.html`。
- 不引入任何框架或构建步骤（项目为纯静态 HTML/CSS/JS）。

## 架构

新增 3 个文件，修改 1 个文件：

| 文件 | 作用 |
| --- | --- |
| `js/consent.js`（新增） | 弹窗全部逻辑，IIFE + 纯函数，`defer` 加载 |
| `css/consent.css`（新增） | 弹窗样式，深色玻璃质感，与播放器视觉一致 |
| `main.html`（修改） | `<body>` 末尾追加弹窗 DOM + 引入 css/js（共约 3 行增量） |
| `tests/js/consent.test.js`（新增） | node:test 单元测试，覆盖纯逻辑 |

### 数据流

1. DOMContentLoaded 后 `resolveConsentState(storage, CONSENT_VERSION)` 判定：
   - `storage.harmoniaConsent` 解析失败 / 缺失 / `agreedVersion !== CONSENT_VERSION`
     → `{ show: true }`；
   - 版本一致 → `{ show: false }`。
2. `show: true` → 移除 `hidden`、锁定 `documentElement` 滚动，弹窗以淡入呈现。
3. 用户勾选复选框 → 启用 "同意并进入" 按钮。
4. 点击按钮 → `saveConsent(storage, version)` 写入
   `{"agreedVersion": "...", "agreedAt": "ISO8601"}` → 弹窗淡出移除、解锁滚动。
5. `saveConsent` 全程 try/catch：写入失败（隐私模式等）时降级为
   `sessionStorage` 键 `harmoniaConsentSession`；两者都失败则降级为
   "本次页面生命周期内不再弹"（内存标记）。任何降级都不阻塞用户进入。
6. `resolveConsentState` 依次检查 localStorage、sessionStorage、内存标记：
   任一位置存在当前版本的有效同意记录即判定 `{ show: false }`——因此
   localStorage 写入失败但 sessionStorage 成功时，同标签页刷新也不重弹。

### 存储键与版本

- localStorage 键：`harmoniaConsent`。
- 版本常量：`CONSENT_VERSION = '2026-10-06'`，位于 `consent.js` 顶部，
  带注释说明 "协议内容更新时递增此版本号"。
- 已有其他 key（如 `harmoniaStats`）不受影响。

## UI 设计

- 遮罩：`rgba(0,0,0,0.6)` + `backdrop-filter: blur`，fixed 全屏，
  `z-index: 99998`（低于 splash 的 99999，开屏动画淡出后弹窗自然可见）。
- 卡片：深色玻璃（`rgba(28,28,30,0.92)`，即现有 `--card-bg-dark` 一族）、
  圆角 20px、最大宽 440px、居中。
- 内容结构：
  - 标题 "用户协议与隐私政策更新"
  - 提示语（含要求的原文）："我们更新了《用户协议》与《隐私政策》，请您在
    仔细阅读之后再使用本项目。"
  - 摘要要点 3 条（本地存储说明 / 第三方接口与媒体 CDN 披露 / 自建代理日志，
    与 privacy.html 描述一致）
  - 两个链接：《用户协议》→ `agreement.html`，《隐私政策》→ `privacy.html`，
    `target="_blank" rel="noopener noreferrer"` 新标签页打开
  - 复选框：文案 "我已详细阅读了用户隐私协议和用户协议，并同意以上协议"
  - 主按钮 "同意并进入"（品牌渐变 `#ff2d55 → #ff375f`），未勾选时 disabled
- 强制交互：无关闭按钮，不响应 Esc / 点击遮罩关闭，必须勾选并同意。
- 无障碍：`role="dialog" aria-modal="true" aria-labelledby`，初始焦点落在
  卡片标题（tabindex="-1"）；checkbox 可键盘操作。
- 移动端：宽度自适应（`calc(100vw - 32px)`）、按钮/字号降级。

## 错误处理

- localStorage 读取抛异常（部分浏览器的隐私模式允许读不允许写或都抛）：
  视为未同意，正常弹出；保存走降级链。
- 存储值被篡改 / JSON 非法：同缺失处理。
- consent.js 加载失败：不阻塞播放器初始化（脚本独立，无副作用），只是本次
  不弹窗。

## 测试

`tests/js/consent.test.js`（node:test，跟随现有 `npm test` 运行）：

1. 从未同意 → show: true。
2. 已同意且版本一致 → show: false。
3. 已同意但版本较旧 → show: true。
4. 存储值非法 JSON → show: true（不抛异常）。
5. saveConsent 正常写入 agreedVersion 与 agreedAt。
6. localStorage.setItem 抛异常时降级 sessionStorage（键 `harmoniaConsentSession`）。
7. 两者都抛异常时不抛出（返回降级标记）。
8. resolveConsentState 在 sessionStorage 存在有效同意时返回 show: false。

浏览器端验证（手动 / headless Chrome 截图）：首访弹出、勾选前按钮禁用、
同意后刷新不再弹出、移动端视口布局正常。

## 权衡与备选

- 版本常量写死在 consent.js vs 由服务端下发：项目为静态托管，无构建/
  服务端逻辑，常量最简且满足需求。
- 弹窗 DOM 静态写在 main.html vs JS 动态创建：静态 DOM 无闪烁、无 CSP
  inline-script 顾虑（CSP 允许 inline 但项目惯例避免），JS 只负责行为。
- sessionStorage 兜底 vs 纯内存：sessionStorage 能覆盖同标签页刷新，
  成本为零，值得保留。
