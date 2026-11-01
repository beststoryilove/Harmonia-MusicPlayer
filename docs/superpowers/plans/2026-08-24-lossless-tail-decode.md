# 无损音源尾段解码修复实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 通过合成最小 FLAC 容器头拼接尾段，使无损音源的尾片段可被 `decodeAudioData` 解码，解锁智能过渡的 bassSwap/echoOut 完整链路。

**Architecture:** 新建纯字节操作模块 `js/stFlacRepair.js`（Node 可测），`main.js` 在头片段解码前拷贝前 64 字节作为前缀来源；尾段原生解码失败且前缀含 `fLaC` 魔数时，用 `[42B 合成头][尾段字节]` 二次解码。任何失败回到现状 fade 降级。

**Tech Stack:** 原生 JS（ES2017 风格与现仓库一致）、Node 内置 `assert`（测试）、Web Audio API（运行时）。

## Global Constraints

- 零新增依赖、零构建步骤（浏览器直接 `<script>` 加载）
- 失败无害：修复路径任何失败不得影响现有降级行为
- `decodeAudioData` 会 detach 缓冲——任何需要事后读取的缓冲必须先 `slice()` 拷贝（规格硬性要求）
- 不改动 mp3 音源路径的行为
- 提交信息用中文，格式 `feat:`/`test:`/`docs:`

---

### Task 1: FLAC 修复纯函数模块 + Node 单元测试

**Files:**
- Create: `Harmonia/js/stFlacRepair.js`
- Create: `Harmonia/tests/flac-repair.test.mjs`

**Interfaces:**
- Consumes: 无（自包含纯函数）
- Produces: `stTryRepairFlacTail(tailRaw: ArrayBuffer, prefix: Uint8Array|ArrayBuffer): ArrayBuffer|null`；
  `stFindFlacMagicOffset(bytes: Uint8Array): number`（-1 表示未找到）。Task 2 的 main.js 以
  `window.stTryRepairFlacTail` 消费前者。

- [ ] **Step 1: 写失败测试** 创建 `Harmonia/tests/flac-repair.test.mjs`：

```js
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require2 = createRequire(import.meta.url);
const { stTryRepairFlacTail, stFindFlacMagicOffset } = require2('../js/stFlacRepair.js');

// 规范 FLAC 头：fLaC + 块头(last=0,type=0,长度34) + STREAMINFO 占位34B
const hdr = new Uint8Array(64);
hdr.set([0x66, 0x4C, 0x61, 0x43], 0);
hdr[7] = 34; // 块长度 BE 低字节
for (let i = 8; i < 42; i++) hdr[i] = i & 0xFF; // STREAMINFO 特征值

// 1) 规范文件：魔数在 0，修复输出 = 置位末块标志的头 + 尾段
{
  const tail = new Uint8Array([0xAA, 0xBB, 0xCC]);
  const out = new Uint8Array(stTryRepairFlacTail(tail.buffer, hdr));
  assert.equal(out.length, 45);
  assert.equal(stFindFlacMagicOffset(hdr), 0);
  assert.equal(out[4] & 0x80, 0x80, '末块标志必须置位');
  assert.deepEqual([...out.subarray(42)], [0xAA, 0xBB, 0xCC]);
  assert.deepEqual([...out.subarray(8, 12)], [hdr[8], hdr[9], hdr[10], hdr[11]], 'STREAMINFO 必须原样保留');
}
// 2) ID3 前缀：魔数在偏移 10
{
  const p = new Uint8Array(64); p.set([0x49, 0x44, 0x33], 0); p.set([0x66, 0x4C, 0x61, 0x43], 10);
  assert.equal(stFindFlacMagicOffset(p), 10);
  const out = new Uint8Array(stTryRepairFlacTail(new Uint8Array(4).fill(9).buffer, p));
  assert.equal(out.length, 46);
  assert.deepEqual([...out.subarray(0, 4)], [0x66, 0x4C, 0x61, 0x43]);
}
// 3) 非 FLAC（m4a ftyp）→ null
{
  const p = new Uint8Array(64); p.set([0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70], 0);
  assert.equal(stFindFlacMagicOffset(p), -1);
  assert.equal(stTryRepairFlacTail(new Uint8Array(8).buffer, p), null);
}
// 4) 魔数存在但 42B 头不完整 → null
{
  const p = new Uint8Array(64); p.set([0x66, 0x4C, 0x61, 0x43], 40); // 40+42 > 64
  assert.equal(stFindFlacMagicOffset(p), -1);
}
// 5) 非法输入 → null
assert.equal(stTryRepairFlacTail(null, hdr), null);
assert.equal(stTryRepairFlacTail(new Uint8Array(8).buffer, null), null);

console.log('flac-repair: 全部断言通过');
```

- [ ] **Step 2: 运行确认失败**

Run: `node Harmonia/tests/flac-repair.test.mjs`
Expected: FAIL —— `Cannot find module '../js/stFlacRepair.js'`

- [ ] **Step 3: 写最小实现** 创建 `Harmonia/js/stFlacRepair.js`：

```js
/* FLAC 尾段容器头修复（智能过渡无损音源支持）
   纯字节操作，无 DOM/Web Audio 依赖；经 Node 导出守卫支持单元测试。
   设计文档：docs/superpowers/specs/2026-08-24-lossless-tail-decode-design.md */
(function (global) {
'use strict';
const MAGIC = [0x66, 0x4C, 0x61, 0x43]; // "fLaC"
function stFindFlacMagicOffset(bytes) {
/* 在前 64 字节内找 fLaC 魔数偏移，要求其后 42 字节（块头+STREAMINFO）完整可读；未找到返回 -1 */
try {
if (!bytes || bytes.length < 42) return -1;
const limit = Math.min(bytes.length - 42, 64);
for (let i = 0; i <= limit; i++) {
if (bytes[i] === MAGIC[0] && bytes[i + 1] === MAGIC[1] && bytes[i + 2] === MAGIC[2] && bytes[i + 3] === MAGIC[3]) return i;
}
return -1;
} catch (_) { return -1; }
}
function stTryRepairFlacTail(tailRaw, prefix) {
/* 输入尾段原始 ArrayBuffer 与头部原始前缀，输出 [42B 合成头][尾段全部字节] 的 ArrayBuffer；
   无法修复返回 null。只做字节操作，不做解码（解码由调用方统一处理）。 */
try {
if (!tailRaw || !(tailRaw.byteLength > 0) || !prefix) return null;
const p = prefix instanceof Uint8Array ? prefix : new Uint8Array(prefix);
const k = stFindFlacMagicOffset(p);
if (k < 0) return null;
const head42 = new Uint8Array(42);
head42.set(p.subarray(k, k + 42));
head42[4] |= 0x80; /* 块头首字节最高位 = 最后一个元数据块标志 */
const tail = new Uint8Array(tailRaw);
const out = new Uint8Array(head42.length + tail.length);
out.set(head42, 0);
out.set(tail, head42.length);
return out.buffer;
} catch (_) { return null; }
}
global.stFindFlacMagicOffset = stFindFlacMagicOffset;
global.stTryRepairFlacTail = stTryRepairFlacTail;
if (typeof module !== 'undefined' && module.exports) module.exports = { stFindFlacMagicOffset, stTryRepairFlacTail };
})(typeof window !== 'undefined' ? window : globalThis);
```

- [ ] **Step 4: 运行确认通过**

Run: `node Harmonia/tests/flac-repair.test.mjs`
Expected: `flac-repair: 全部断言通过`

- [ ] **Step 5: 提交**

```bash
git -C E:\DeepseekHarness add Harmonia/js/stFlacRepair.js Harmonia/tests/flac-repair.test.mjs
git -C E:\DeepseekHarness commit -m "feat: FLAC 尾段容器头修复纯函数（含 Node 单测）" -- Harmonia/js/stFlacRepair.js Harmonia/tests/flac-repair.test.mjs
```

---

### Task 2: 接入 main.js 分析管线 + main.html 加载

**Files:**
- Modify: `Harmonia/js/main.js`（`stRunSongAnalysis` 内三处）
- Modify: `Harmonia/main.html`（脚本加载）

**Interfaces:**
- Consumes: `window.stTryRepairFlacTail(ArrayBuffer, Uint8Array): ArrayBuffer|null`（Task 1）
- Produces: 无新接口（下游 stMeasureTail/tailOk/stSliceTailForEcho 不变）

- [ ] **Step 1: 头部前缀拷贝（首次拉取后、解码前）** 定位 `stRunSongAnalysis` 中：

```js
const _headBytes = headBuf ? headBuf.byteLength : 0; // decodeAudioData 会 detach 缓冲：码率换算必须用解码前的字节数
let head = headBuf ? await stDecodeToMono(headBuf) : null;
```

改为（中间插入一行拷贝）：

```js
const _headBytes = headBuf ? headBuf.byteLength : 0; // decodeAudioData 会 detach 缓冲：码率换算必须用解码前的字节数
let _flacPrefix = headBuf ? new Uint8Array(headBuf.slice(0, 64)) : null; // detach 前拷贝前缀：供 FLAC 尾段容器头修复用
let head = headBuf ? await stDecodeToMono(headBuf) : null;
```

- [ ] **Step 2: 扩拉分支同步更新前缀** 将自适应扩拉的取用逻辑：

```js
const bigBuf = await stFetchRangeBuffer(url, 'bytes=0-' + (need - 1));
const bigHead = bigBuf ? await stDecodeToMono(bigBuf) : null;
if (bigHead && bigHead.mono.length > head.mono.length) { headBuf = bigBuf; head = bigHead; }
```

改为（拷贝同样必须在 decode 之前）：

```js
const bigBuf = await stFetchRangeBuffer(url, 'bytes=0-' + (need - 1));
if (bigBuf) {
const bigPrefix = new Uint8Array(bigBuf.slice(0, 64)); // decode 前拷贝（detach 规避，同上）
const bigHead = await stDecodeToMono(bigBuf);
if (bigHead && bigHead.mono.length > head.mono.length) { headBuf = bigBuf; head = bigHead; _flacPrefix = bigPrefix; }
}
```

- [ ] **Step 3: 尾段解码失败的修复分支** 将：

```js
const tail = tailBufRaw ? await stDecodeToMono(tailBufRaw) : null;
if (tailBufRaw && !tail) console.warn('[ST诊断] 尾部片段解码失败(' + _tailBytes + '字节已正常拉取；FLAC/M4A 容器音源的裸尾段缺容器头不可独立解码，属已知限制)');
```

改为（`const tail`→`let tail`，先尝试修复，终态告警移到修复尝试之后）：

```js
let tail = tailBufRaw ? await stDecodeToMono(tailBufRaw) : null;
if (tailBufRaw && !tail && typeof stTryRepairFlacTail === 'function' && _flacPrefix) {
const repairedBuf = stTryRepairFlacTail(tailBufRaw, _flacPrefix);
if (repairedBuf) {
const repaired = await stDecodeToMono(repairedBuf);
if (repaired && repaired.mono.length / repaired.sampleRate > 1) {
tail = repaired;
console.info('[ST诊断] FLAC 尾段容器头修复成功，解出 ' + (Math.round(repaired.mono.length / repaired.sampleRate * 10) / 10) + 's');
} else console.info('[ST诊断] FLAC 尾段修复缓冲二次解码仍未产出有效音频 → 维持降级');
} else console.info('[ST诊断] 头部前缀无 fLaC 魔数，跳过尾段修复(m4a 等)');
}
if (tailBufRaw && !tail) console.warn('[ST诊断] 尾部片段解码失败(' + _tailBytes + '字节已正常拉取；FLAC/M4A 容器音源修复未成功，维持淡化降级)');
```

- [ ] **Step 4: main.html 加载新脚本** 在 `main.html` 中定位 `<script src="js/main.js">` 行，
  在其**之前**插入一行：

```html
<script src="js/stFlacRepair.js"></script>
```

- [ ] **Step 5: 验证**

Run: `node --check Harmonia/js/main.js`
Expected: 无输出（exit 0）
Run: `node Harmonia/tests/flac-repair.test.mjs`
Expected: `flac-repair: 全部断言通过`

- [ ] **Step 6: 提交**

```bash
git -C E:\DeepseekHarness add Harmonia/js/main.js Harmonia/main.html
git -C E:\DeepseekHarness commit -m "feat: 智能过渡接入 FLAC 尾段修复，解锁无损音源完整链路" -- Harmonia/js/main.js Harmonia/main.html
```

---

### Task 3: 浏览器实测验收（人工，按设计文档标准）

**Files:** 无代码改动

- [ ] 清除缓存：控制台执行 `localStorage.removeItem('stAnalysisCache2')` 后刷新页面
- [ ] 播放无损音质网易云歌至结尾前 40s：预期日志出现
  `FLAC 尾段容器头修复成功，解出 X.Xs`，且随后 `当前歌尾部: 静音 X.Xs 淡出结尾/非淡出`（不再是"未解析"文案）
- [ ] 淡出结尾 + EQ 开启 → 过渡启动 `(overlap)`；骤然结尾 → `(abruptMix)`/echoOut；不再恒为 `(fade)`
- [ ] 回归：切 320k 音质播放 mp3 歌，确认过渡行为与修复前一致、无新增报错
