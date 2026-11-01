# 无损音源尾段解码修复设计（FLAC 容器头拼接）

- 日期：2026-08-24
- 状态：已批准（对话内方案 A 确认）
- 影响文件：`Harmonia/js/main.js`（仅 `stRunSongAnalysis` 尾部解码分支 + 新增纯函数）

## 背景与根因

智能过渡的分析管线对歌曲头/尾各拉一个 Range 片段独立解码。无损音质（网易云 br=999）返回 FLAC：
头部片段带 `fLaC` 容器头可正常解码；**尾部片段是裸 FLAC 帧，缺容器头，`decodeAudioData` 直接拒绝**
（日志证据：`尾部片段解码失败(983040字节已正常拉取)`）。后果：`tailOk=false` → 结尾形态未知
→ 策略恒为 `fade` 降级，`bassSwap`/`echoOut` 在无损音源下永久不可用。

前置修复已完成（不属本设计）：入库门槛放宽、负缓存修正、头片段自适应扩拉（BPM 已恢复）。

## 目标

- 无损（FLAC）音源的尾片段可解码 → `tailOk=true`，结尾静音/淡出分析恢复
- 解锁 `stChooseEffect` 的完整分支：淡出结尾→bassSwap、骤然结尾→echoOut
- 失败无害：任何一步不成功即回到现状 fade 降级，行为不会比现在更差

## 非目标

- M4A/AAC 容器的尾段修复（需 remux stco/stsc 表，工程量与收益不成比例；保持诚实降级）
- 酷狗等无 CORS 音源（已被 CORS 探测挡在门外）
- BPM 置信度算法调优
- `[ST诊断]` 日志清理（验证通过后另行处理）

## 方案：合成最小 FLAC 头拼接尾段

FLAC 流容器头极小且位置规范强制：`fLaC` 魔数(4B) + 首元数据块头(4B) + STREAMINFO(34B) = **42 字节**。
解码失败的唯一原因是尾段缺这 42 字节。

### 构造步骤（最终落地：连续流修复）

> 初版设计为「42B 合成头」`[合成STREAMINFO]+[尾段]`，实测该浏览器解码器在拼接点
> 无法从残缺中段帧入场而整段拒绝（`修复缓冲二次解码仍未有有效音频`）。改为**连续流修复**后通过：
> 把**整段头部原始字节**（含真实 STREAMINFO + 若干真实音频帧）与尾段拼接成一个连续 FLAC 流，
> 解码器先锁流再生续到尾部帧。

1. **STREAMINFO 定位**：`stFindFlacStreaminfoOffset` 在头部原始字节全量范围内找 `fLaC` +
   首块类型=0(STREAMINFO) 的合法位置（跳过封面二进制里的巧合 "fLaC"，容忍大 ID3v2 前缀）。
2. **连续流拼接**：`[整段头部原始字节][尾段全部字节]` 组成新 ArrayBuffer；仅当确认头部为 FLAC 时。
3. **二次解码**：送 `decodeAudioData`。FLAC 帧自带同步码（0xFFF8/0xFFF9），头尾均在帧界续接。
4. **结果校验**：解码成功且 PCM 时长 > 1s 才采纳；否则回落（WAV 走 44B 合成头兜底，其余降级淡化）。
5. **兜底**：非 FLAC（如 PCM WAV）走 `stTryRepairWaveTail` 的 44B RIFF 头；m4a 等不修复。

### 关键时序约束（detach 陷阱——本次实际踩了 3 次）

`decodeAudioData` 会 detach 传入缓冲。凡**解码后仍需读取的原始字节，必须在解码前拷贝**：

```js
let _headRaw = headBuf ? headBuf.slice(0) : null;      // 整头副本（连续流修复用）
let _headPrefix = headBuf ? new Uint8Array(headBuf.slice(0, 128)) : null; // 嗅探前缀
let _tailCopy = tailBufRaw ? tailBufRaw.slice(0) : null; // 尾段副本（解码丢失尾部同理）
```

真实踩过的 detach 坑：①负缓存诊断的"字节=0"、②扩拉量恒等于首拉量=640KB、③修复分支拿到 byteLength=0
的空缓冲导致「未识别到容器头」——都是解码后读原始字节所致。本设计的拷贝时序是硬性要求。

### 数据流与模块

```
stRunSongAnalysis:
  headBuf 拉取后立即 _headRaw=copy(整头) + _headPrefix(前128B)   ← 解码前拷贝
  ...自适应扩拉（不足 12s 按实测码率补拉至 30s）后刷新 _headRaw...
  tailBufRaw 拉取后立即 _tailCopy = copy   ← 解码前拷贝
  tail = decode(tailBufRaw)
  if (tail 失败 && stTryRepairTail && (_headRaw||_headPrefix)):
      repaired = stTryRepairTail(_tailCopy, _headRaw, _headPrefix)   ← FLAC 连续流 || WAV 44B
      tail = repaired || null
  下游 stMeasureTail / tailOk / stSliceTailForEcho 零改动
```

纯函数模块 `js/stFlacRepair.js`（Node 可测）：`stFindFlacStreaminfoOffset`、`stSniffContainer`、
`stBuildFlacContinuationTail`、`stTryRepairWaveTail`、`stTryRepairTail`。只做字节操作，解码交给调用方。

## 错误处理矩阵

| 情形 | 行为 |
|---|---|
| 尾段本就可解码（mp3 等） | 不进修复分支，现状不变 |
| 头部前缀无 `fLaC` 魔数（m4a/未知格式） | 跳过修复，维持 fade 降级 |
| STREAMINFO 假设不成立（异常文件） | 二次解码大概率失败 → 校验拦截 → 降级 |
| 修复解码成功但时长 ≤1s（解码器拒绝重同步等） | 视为失败，降级 |
| 修复解码抛异常 | try/catch 吞掉并记日志，降级 |

## 测试与验收

本项目无自动化测试设施，采用浏览器实测 + `[ST诊断]` 日志判定：

1. 清除 `localStorage.stAnalysisCache2`，播放无损音质的网易云歌至过渡窗口；
2. 预期不再出现 `尾部片段解码失败...属已知限制` 的终态日志，取而代之为修复尝试的成功日志；
3. 验收标准 A：该歌出现 `tailOk=true` 相关表现——控制台 `当前歌尾部: 静音 X.Xs 淡出结尾/非淡出`
   （不再是"未解析"文案）；
4. 验收标准 B：淡出结尾的歌在 EQ 图可用时策略变为 `overlap`（bassSwap），骤然结尾触发 `abruptMix`/`echoOut`，
   过渡启动行不再恒为 `(fade)`；
5. 回归确认：320k mp3 歌行为与修复前一致。

## 风险与缓解

| 风险 | 缓解 |
|---|---|
| 浏览器解码器不在拼接点重同步（首帧残缺导致整段拒绝） | 结果校验兜底降级；若实测失败率高，备选升级为"真头部+尾段"拼接（拉头部若干 KB 音频一并拼入），接口不变 |
| totalSamples 与实际不符 | 主流解码器解码期不校验 MD5/总数，低风险；校验步骤兜底 |
| netease 个别曲目非 FLAC 无损（如 HI-Res 为 m4a） | 魔数门控自动跳过，诚实降级 |
