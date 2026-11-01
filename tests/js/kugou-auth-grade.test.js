/* 酷狗登录态分级 + VIP 当日额度补偿 + 配置迁移白名单对齐
 *
 * 三条修复的回归护栏（网页版 Harmonia/ 移植自客户端 HarmoniaApp/网页源码/，双源同步）：
 *   1) 鉴权错误分级：不再把瞬时 152 / dfid 不匹配当作「凭证失效」并删除本地凭证
 *   2) VIP 当日自动领取：只有确证「今天已领/次数用完」才烧额度，其余失败补偿重试 ≤3 次
 *   3) HARMONIA_MIGRATION_GROUPS 双源白名单对齐（含修正过期键名 stAnalysisCache → stAnalysisCache5）
 *
 * 运行：cd Harmonia && npm run test:js
 * 依赖：零依赖。vm 静态抽取 js/main.js 里的纯函数执行，不加载整个页面。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const mainSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'main.js'), 'utf8');
/* 客户端源：仅用于白名单对齐断言。独立检出（无 HarmoniaApp/）时跳过该组断言。 */
const APP_MAIN = path.join(__dirname, '..', '..', '..', 'HarmoniaApp', '网页源码', 'js', 'main.js');
const appSrc = fs.existsSync(APP_MAIN) ? fs.readFileSync(APP_MAIN, 'utf8') : null;

/* ── 源码静态抽取 ── */
function extractFunction(source, name) {
  /* 锚点必须带 '('：否则 `function wrappedFetch` 会前缀命中 wrappedFetchWithRetry */
  const mark = 'function ' + name + '('; const start = source.indexOf(mark); if (start < 0) return null;
  let i = start + mark.length - 1;
  let paren = 0; let inStr0 = null;
  for (; i < source.length; i++) {
    const ch = source[i];
    if (inStr0) { if (ch === '\\') { i++; continue; } if (ch === inStr0) inStr0 = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { inStr0 = ch; continue; }
    if (ch === '(') paren++;
    else if (ch === ')') { paren--; if (paren === 0) { i++; break; } }
  }
  while (i < source.length && source[i] !== '{') i++;
  if (source[i] !== '{') return null;
  let depth = 0; let inStr = null;
  for (; i < source.length; i++) {
    const ch = source[i];
    if (inStr) { if (ch === '\\') { i++; continue; } if (ch === inStr) inStr = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { inStr = ch; continue; }
    if (ch === '{') depth++; else if (ch === '}') { depth--; if (depth === 0) break; }
  }
  return depth === 0 ? source.slice(start, i + 1) : null;
}
function extractConst(source, name) {
  const mark = 'const ' + name + ' = '; const start = source.indexOf(mark); if (start < 0) return null;
  let i = start + mark.length; let depth = 0; let inStr = null;
  for (; i < source.length; i++) {
    const ch = source[i];
    if (inStr) { if (ch === '\\') { i++; continue; } if (ch === inStr) inStr = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { inStr = ch; continue; }
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    else if (ch === ';' && depth === 0) break;
  }
  return depth === 0 ? source.slice(start, i + 1) : null;
}
function requireSrc(src, label) {
  if (!src) throw new Error(`RED: js/main.js 中缺少 ${label}（修复尚未落地？）`);
  return src;
}

/* ── 组装被测沙箱 ── */
const KINDS = ['KUGOU_AUTH_KIND_TEMP', 'KUGOU_AUTH_KIND_EXPIRED', 'KUGOU_AUTH_KIND_DFID_MISMATCH',
  'KUGOU_AUTH_KIND_NETWORK', 'KUGOU_AUTH_KIND_UNKNOWN'];
const sandbox = { console };
vm.createContext(sandbox);
for (const k of KINDS) vm.runInContext(requireSrc(extractConst(mainSrc, k), k), sandbox);
for (const fn of ['isNetworkError', 'kugouAuthErrorMessage', 'classifyKugouAuthError',
  'classifyKugouRequestError', 'makeKugouAuthError', 'shouldMarkKugouVipDayAttempted']) {
  vm.runInContext(requireSrc(extractFunction(mainSrc, fn), fn), sandbox);
}
const K = vm.runInContext('({ TEMP: KUGOU_AUTH_KIND_TEMP, EXPIRED: KUGOU_AUTH_KIND_EXPIRED, DFID: KUGOU_AUTH_KIND_DFID_MISMATCH, NETWORK: KUGOU_AUTH_KIND_NETWORK, UNKNOWN: KUGOU_AUTH_KIND_UNKNOWN })', sandbox);
const { classifyKugouAuthError, classifyKugouRequestError, kugouAuthErrorMessage, makeKugouAuthError, shouldMarkKugouVipDayAttempted } = sandbox;

/* ── 1. classifyKugouAuthError ── */
test('classifyKugouAuthError: 瞬时 152 / 「未登录」→ temp（不再当失效）', () => {
  for (const p of [{ status: 152 }, { code: 152 }, { error_code: 152 }, { msg: '未登录' },
    { error_msg: '未获服务端认可' }]) {
    assert.equal(classifyKugouAuthError(p), K.TEMP, JSON.stringify(p));
  }
});

test('classifyKugouAuthError: 明确的失效信号 → expired', () => {
  for (const p of [{ status: 1901 }, { status: 401 }, { status: 403 }, { msg: 'token expired' },
    { msg: '凭证已失效' }, { msg: 'unauthorized' }, { msg: 'invalid token' }]) {
    assert.equal(classifyKugouAuthError(p), K.EXPIRED, JSON.stringify(p));
  }
});

test('classifyKugouAuthError: 设备标识不匹配 → dfid_mismatch', () => {
  for (const p of [{ status: 1902 }, { msg: 'dfid invalid' }, { msg: '设备已变更' }, { msg: 'device changed' }]) {
    assert.equal(classifyKugouAuthError(p), K.DFID, JSON.stringify(p));
  }
});

test('classifyKugouAuthError: dfid 优先于 expired（"device changed, dfid invalid"）', () => {
  /* 该文案同时含 invalid（expired 规则）与 dfid（dfid 规则），必须按设备问题处理 */
  assert.equal(classifyKugouAuthError({ msg: 'device changed, dfid invalid' }), K.DFID);
  assert.equal(classifyKugouAuthError({ status: 1902, msg: 'token expired' }), K.DFID);
});

test('classifyKugouAuthError: 无法归类 / 空输入 → unknown 且不抛错', () => {
  assert.equal(classifyKugouAuthError({}), K.UNKNOWN);
  assert.equal(classifyKugouAuthError(null), K.UNKNOWN);
  assert.equal(classifyKugouAuthError(undefined), K.UNKNOWN);
  assert.equal(classifyKugouAuthError('纯字符串'), K.UNKNOWN);
  assert.equal(classifyKugouAuthError({ status: 0, msg: '服务器开小差了' }), K.UNKNOWN);
  /* 与客户端行为一致：「请先登录」不含「未登录」子串，归为 unknown（不额外猜测） */
  assert.equal(classifyKugouAuthError({ msg: '请先登录' }), K.UNKNOWN);
});

/* ── 2. classifyKugouRequestError ── */
test('classifyKugouRequestError: 已带 kind 的鉴权错误直接透传', () => {
  const e = makeKugouAuthError(K.DFID);
  assert.equal(classifyKugouRequestError(e, null), K.DFID);
});

test('classifyKugouRequestError: 网络错误优先归为 network（不吃 payload）', () => {
  const netErr = new TypeError('Failed to fetch');
  assert.equal(classifyKugouRequestError(netErr, { status: 152 }), K.NETWORK);
  const abortErr = new Error('aborted'); abortErr.name = 'AbortError';
  assert.equal(classifyKugouRequestError(abortErr, null), K.NETWORK);
  /* 非网络错误则退回 payload 分类 */
  assert.equal(classifyKugouRequestError(new Error('业务失败'), { status: 401 }), K.EXPIRED);
});

/* ── 3. makeKugouAuthError / kugouAuthErrorMessage ── */
test('makeKugouAuthError: 携带 kind / isKugouAuthError / payload', () => {
  const payload = { status: 152, msg: '未登录' };
  const e = makeKugouAuthError(K.TEMP, '', payload);
  assert.equal(e.kind, K.TEMP);
  assert.equal(e.isKugouAuthError, true);
  assert.equal(e.payload, payload);
  assert.equal(e.message, kugouAuthErrorMessage(K.TEMP));
  /* 跨 vm realm：沙箱内 new Error() 不是本 realm 的实例，只能用 toString 判定 */
  assert.equal(Object.prototype.toString.call(e), '[object Error]');
});

test('kugouAuthErrorMessage: 五种 kind 都有非空且互不相同的文案', () => {
  const msgs = [K.TEMP, K.EXPIRED, K.DFID, K.NETWORK, K.UNKNOWN].map(kugouAuthErrorMessage);
  for (const m of msgs) assert.ok(typeof m === 'string' && m.length > 0, String(m));
  assert.equal(new Set(msgs).size, msgs.length, '文案应互不相同');
});

/* ── 4. shouldMarkKugouVipDayAttempted ── */
test('shouldMarkKugouVipDayAttempted: 瞬时失败一律不烧当天额度', () => {
  assert.equal(shouldMarkKugouVipDayAttempted(makeKugouAuthError(K.TEMP), null), false, 'temp');
  assert.equal(shouldMarkKugouVipDayAttempted(makeKugouAuthError(K.EXPIRED), null), false, 'expired');
  assert.equal(shouldMarkKugouVipDayAttempted(makeKugouAuthError(K.DFID), null), false, 'dfid');
  assert.equal(shouldMarkKugouVipDayAttempted(makeKugouAuthError(K.NETWORK), null), false, 'network');
  assert.equal(shouldMarkKugouVipDayAttempted(new TypeError('Failed to fetch'), null), false, '裸网络错误');
  assert.equal(shouldMarkKugouVipDayAttempted(new Error('服务端 500'), { status: 500 }), false, 'unknown 且无额度文案');
});

test('shouldMarkKugouVipDayAttempted: 确证「次数用完 / 今天已领」才烧额度', () => {
  assert.equal(shouldMarkKugouVipDayAttempted(new Error('今天领取次数已用完'), null), true, '次数+用完');
  assert.equal(shouldMarkKugouVipDayAttempted(new Error('今日已领完'), null), true, '领完');
  assert.equal(shouldMarkKugouVipDayAttempted(null, { msg: '次数已用完，明天再来' }), true, 'payload 次数+明天');
  assert.equal(shouldMarkKugouVipDayAttempted(null, { error_msg: '已领完' }), true, 'payload 领完');
});

test('shouldMarkKugouVipDayAttempted: 无 error 视为需记账（保守）', () => {
  assert.equal(shouldMarkKugouVipDayAttempted(null, null), true);
  assert.equal(shouldMarkKugouVipDayAttempted(undefined, undefined), true);
});

test('shouldMarkKugouVipDayAttempted: unknown 的错误类型不得误烧额度', () => {
  const e = makeKugouAuthError(K.UNKNOWN, '酷狗服务异常，请稍后重试');
  assert.equal(shouldMarkKugouVipDayAttempted(e, null), true, 'UNKNOWN 的鉴权错误按需记账');
  /* 但 UNKNOWN 且带「次数」语义时才是真的用完 */
  assert.equal(shouldMarkKugouVipDayAttempted({ isKugouAuthError: true, kind: K.UNKNOWN, message: '今天次数已用完' }, null), true);
});

/* ── 5. 静态契约：wrappedFetch 不再清凭证 ── */
test('wrappedFetch: 分类后抛鉴权错误，且体内不再调用 triggerKugouReLogin', () => {
  const body = requireSrc(extractFunction(mainSrc, 'wrappedFetch'), 'wrappedFetch');
  assert.ok(body.includes('classifyKugouAuthError'), '未接入鉴权分类');
  assert.ok(body.includes('makeKugouAuthError'), '未抛出携带 kind 的鉴权错误');
  assert.ok(!body.includes('triggerKugouReLogin'),
    'wrappedFetch 仍在调用 triggerKugouReLogin（会误清本地凭证）');
  assert.ok(!/data\.status === 152/.test(body), '仍存在按 152 直接判失效的旧逻辑');
});

test('wrappedFetch: 滑动续期写回 kugouTokenLastValidAt', () => {
  const body = requireSrc(extractFunction(mainSrc, 'wrappedFetch'), 'wrappedFetch');
  assert.ok(body.includes("localStorage.setItem('kugouTokenLastValidAt'"),
    '缺少滑动续期写回');
  assert.ok(body.includes('kugouAuthLastValidAt'), '未使用滑动续期时间戳');
});

test('30 天硬 TTL 判死已移除：isKugouTokenExpired 仅剩定义、无调用点', () => {
  const refs = mainSrc.match(/\bisKugouTokenExpired\b/g) || [];
  assert.equal(refs.length, 1, `isKugouTokenExpired 应只在定义处出现 1 次，实际 ${refs.length} 次`);
  assert.ok(mainSrc.includes('function isKugouTokenExpired()'), '定义应保留（客户端同样保留定义）');
});

/* ── 6. 静态契约：非破坏性重登 + 启动分级校验 ── */
test('promptKugouRelogin: 只提示不删凭证', () => {
  const body = requireSrc(extractFunction(mainSrc, 'promptKugouRelogin'), 'promptKugouRelogin');
  assert.ok(body.includes('showError'), '未提示用户');
  assert.ok(!body.includes('triggerKugouReLogin'), 'promptKugouRelogin 不得删除凭证');
  assert.ok(!/removeItem/.test(body), 'promptKugouRelogin 不得 removeItem');
});

test('ensureKugouAuthOnBoot: 24h 内会话未恢复则保留 + 30s 重试，确证失效才提示重登', () => {
  const body = requireSrc(extractFunction(mainSrc, 'ensureKugouAuthOnBoot'), 'ensureKugouAuthOnBoot');
  assert.ok(body.includes('freshSessionArtifact'), '缺少「会话未恢复」降级判定');
  assert.ok(body.includes('24 * 60 * 60 * 1000'), '缺少 24h 新鲜度窗口');
  assert.ok(body.includes('30 * 1000'), '缺少 30s 重试');
  assert.ok(body.includes('promptKugouRelogin'), '确证失效时应提示（非清除）重登');
  assert.ok(!body.includes('triggerKugouReLogin'), '启动校验不得清除凭证');
  assert.ok(mainSrc.includes('ensureKugouAuthOnBoot();'), '启动路径未接上分级校验');
  /* 断言必须限定在 ensureKugouAuthOnBoot 函数体内：
     早先用的是全文件 mainSrc.includes(...)，而 refreshKugouToken 里
     「续期成功后同步一次 VIP 状态」也会出现同样的字面量 ——
     那处与启动路径无关，却把断言判成了失败（误伤）。
     启动路径要禁的是「用旧的无重试 silent 刷新替代分级校验」，
     即函数体内不得直接调用 silent 刷新。 */
  assert.ok(!body.includes('refreshKugouVipStatus({ silent: true })'),
    '启动路径仍在用旧的 silent 刷新（无重试）');
  /* 反向确认：真正的续期路径仍应保留 VIP 状态同步（不能为了过测试把它删掉） */
  const refreshTokenBody = requireSrc(extractFunction(mainSrc, 'refreshKugouToken'), 'refreshKugouToken');
  assert.ok(refreshTokenBody.includes('refreshKugouVipStatus({ silent: true })'),
    'token 续期成功后应同步一次 VIP 状态');
});

/* ── 7. 静态契约：VIP 当日额度补偿 ── */
test('runKugouVipClaimAndUpgrade: 失败按判定记账并补偿重试 ≤3 次', () => {
  const body = requireSrc(extractFunction(mainSrc, 'runKugouVipClaimAndUpgrade'), 'runKugouVipClaimAndUpgrade');
  assert.ok(body.includes('shouldMarkKugouVipDayAttempted'), '未接入额度判定');
  assert.ok(/if \(_markDay\) \{[\s\S]*?KUGOU_VIP_LAST_AUTO_DATE_KEY/.test(body),
    '当天标记必须受 _markDay 门控（旧的失败无条件记账应已移除）');
  assert.ok(body.includes('kugouVipTempRetryCount < 3'), '缺少补偿重试上限');
  assert.ok(body.includes('30 * 1000'), '补偿重试间隔应为 30s');
  assert.ok(body.includes('!_markDay && !manual'), '补偿重试必须排除手动触发与需记账的失败');
});

test('clearKugouVipLoopTimer: 复位补偿重试计数', () => {
  const body = requireSrc(extractFunction(mainSrc, 'clearKugouVipLoopTimer'), 'clearKugouVipLoopTimer');
  assert.ok(body.includes('kugouVipTempRetryCount = 0'), '新一轮领取前未复位重试计数');
});

/* ── 8. 静态契约：测试凭证按钮不再清凭证 ── */
test('Token 测试失败分支：按分类处理，不再靠消息子串清除凭证', () => {
  assert.ok(mainSrc.includes('classifyKugouRequestError(err, err && err.payload)'), '未接入分类');
  assert.ok(mainSrc.includes("promptKugouRelogin('酷狗凭证已失效，请重新登录')"), '失效时未走非破坏性提示');
  assert.ok(!mainSrc.includes("if (msg.includes('凭证已失效') || msg.includes('未登录') || msg.includes('152'))"),
    '旧的子串匹配分支仍在');
});

test('KUGOU_AUTH_KIND_* 常量不再是死代码', () => {
  for (const k of KINDS) {
    const n = (mainSrc.match(new RegExp('\\b' + k + '\\b', 'g')) || []).length;
    assert.ok(n >= 2, `${k} 只出现 ${n} 次（定义之外应至少被引用 1 次）`);
  }
});

/* ── 9. 配置迁移白名单双源对齐 ── */
function migrationGroups(src) {
  const i = src.indexOf('const HARMONIA_MIGRATION_GROUPS');
  if (i < 0) return null;
  const j = src.indexOf('};', i);
  return j < 0 ? null : src.slice(i, j + 2);
}
test('HARMONIA_MIGRATION_GROUPS: 键名已修正为 stAnalysisCache5', () => {
  const g = requireSrc(migrationGroups(mainSrc), 'HARMONIA_MIGRATION_GROUPS');
  assert.ok(g.includes("'stAnalysisCache5'"), '网页版白名单缺少真实缓存键 stAnalysisCache5');
  assert.ok(!/['"]stAnalysisCache['"]/.test(g), '网页版白名单仍写着不存在的键 stAnalysisCache');
  assert.ok(g.includes("'smartTransitionEnabled'") && g.includes("'stMixDuration'"), '智能过渡相关键缺失');
});

test('HARMONIA_MIGRATION_GROUPS: 双源白名单一致（允许两端各自的专有键）', { skip: appSrc ? false : '独立检出，无 HarmoniaApp/' }, () => {
  const web = requireSrc(migrationGroups(mainSrc), 'web HARMONIA_MIGRATION_GROUPS');
  const app = requireSrc(migrationGroups(appSrc), 'app HARMONIA_MIGRATION_GROUPS');
  assert.ok(app.includes("'stAnalysisCache5'"), '客户端白名单未同步修正 stAnalysisCache5');
  assert.ok(app.includes("'smartTransitionEnabled'") && app.includes("'stMixDuration'"),
    '客户端白名单缺少智能过渡相关键（导入网页版导出文件时会静默丢设置）');
  /* 两端允许各自多出「本端专有」的键，但除此之外必须完全一致：
       - 客户端专有：desktopLyricsTransparentBg（Windows 桌面歌词透明背景，网页端没有此能力）
       - 网页端专有：kugouVipAutoEnabled（酷狗 VIP 每日自动领取开关，客户端 UI 未提供该设置）
     早先的断言只允许客户端多一个键，网页端多出来的键会被判为「不一致」——
     那不是漂移，而是把「本端专有设置」当成了漂移。 */
  const WEB_ONLY = "'kugouVipAutoEnabled', ";
  const APP_ONLY = "'desktopLyricsTransparentBg', ";
  const appNormalized = app.replace(APP_ONLY, '');
  const webNormalized = web.replace(WEB_ONLY, '');
  assert.equal(appNormalized, webNormalized,
    '双源白名单不一致；除两端各自的专有键（客户端 desktopLyricsTransparentBg / 网页端 kugouVipAutoEnabled）外应完全相同');
  assert.ok(app.includes(APP_ONLY.trim()), '客户端应保留其专有键 desktopLyricsTransparentBg');
  assert.ok(web.includes(WEB_ONLY.trim()), '网页端应保留其专有键 kugouVipAutoEnabled');
});
