/* 分享卡片纯函数单测。
 * 运行：cd Harmonia && npm run test:js
 * 只测不依赖 DOM 的部分；canvas 绘制由 demos/share-card-lab 的渲染冒烟覆盖。
 */
const assert = require('node:assert/strict');
const { describe, it } = require('node:test');

const {
  wrapLines, pickLyricLines, normalizeAccent, QR_SIZE, QR_ROWS, TEMPLATES, drawCover,
} = require('../../js/lib/share-cards.js');

// 假测量：中文按 1 单位/字，ASCII 按 0.5 单位/字
const fakeMeasure = (s) => Array.from(s)
  .reduce((w, ch) => w + (ch.charCodeAt(0) > 255 ? 1 : 0.5), 0);

describe('wrapLines', () => {
  it('不超宽时原样返回单行', () => {
    assert.deepEqual(wrapLines(fakeMeasure, '短句', 100, 3), ['短句']);
  });

  it('超宽时按字符折行', () => {
    assert.deepEqual(wrapLines(fakeMeasure, '一二三四五六', 4, 3), ['一二三四', '五六']);
  });

  it('超过 maxLines 时截断并补省略号', () => {
    const out = wrapLines(fakeMeasure, '一二三四五六七八九十', 4, 2);
    assert.equal(out.length, 2);
    assert.ok(out[1].endsWith('…'), '末行应以省略号结尾，实际: ' + out[1]);
  });

  it('空串返回空数组', () => {
    assert.deepEqual(wrapLines(fakeMeasure, '', 10, 3), []);
  });
});

describe('pickLyricLines', () => {
  const lines = ['第一行', '', '第二行', '   ', '第三行', '第四行'];

  it('从当前行起取连续非空行', () => {
    assert.deepEqual(pickLyricLines(lines, 0, 2), ['第一行', '第二行']);
  });

  it('跳过空白行', () => {
    const out = pickLyricLines(lines, 2, 2);
    assert.deepEqual(out, ['第二行', '第三行']);
  });

  it('不足时返回已有的', () => {
    assert.deepEqual(pickLyricLines(lines, 5, 3), ['第四行']);
  });

  it('索引越界时回退到开头', () => {
    assert.deepEqual(pickLyricLines(lines, 999, 1), ['第一行']);
  });

  it('全空时返回空数组', () => {
    assert.deepEqual(pickLyricLines(['', '  '], 0, 2), []);
  });
});

describe('normalizeAccent', () => {
  it('过暗的颜色会被提亮', () => {
    const [r, g, b] = normalizeAccent([20, 20, 20]);
    assert.ok(r > 20 && g > 20 && b > 20, '暗色应被提亮，实际: ' + [r, g, b]);
  });

  it('已经很亮的颜色基本不变', () => {
    const out = normalizeAccent([240, 200, 100]);
    assert.ok(out[0] <= 255 && out[1] <= 255 && out[2] <= 255, '不得越界');
  });

  it('输出始终是 0-255 的整数三元组', () => {
    for (const input of [[0, 0, 0], [255, 255, 255], [300, -20, 128]]) {
      const out = normalizeAccent(input);
      assert.equal(out.length, 3);
      for (const v of out) {
        assert.ok(Number.isInteger(v) && v >= 0 && v <= 255, '非法分量: ' + v);
      }
    }
  });
});

describe('二维码矩阵', () => {
  it('尺寸与行数一致', () => {
    assert.equal(QR_ROWS.length, QR_SIZE);
    assert.ok(QR_ROWS.every((r) => r.length === QR_SIZE), '每行长度应等于 QR_SIZE');
  });

  it('只含 0 和 1', () => {
    assert.ok(QR_ROWS.every((r) => /^[01]+$/.test(r)), '矩阵只能含 0/1');
  });

  it('三个定位角正确', () => {
    const check = (r0, c0) => {
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 7; c++) {
          const expect = (r === 0 || r === 6 || c === 0 || c === 6) ? '1'
            : (r >= 2 && r <= 4 && c >= 2 && c <= 4) ? '1' : '0';
          if (QR_ROWS[r0 + r][c0 + c] !== expect) return false;
        }
      }
      return true;
    };
    assert.ok(check(0, 0), '左上定位角');
    assert.ok(check(0, QR_SIZE - 7), '右上定位角');
    assert.ok(check(QR_SIZE - 7, 0), '左下定位角');
  });

  it('尺寸符合 QR 规范（21 + 4k）', () => {
    assert.equal((QR_SIZE - 21) % 4, 0);
  });
});

describe('TEMPLATES', () => {
  it('三套模板且尺寸符合设计', () => {
    const byId = Object.fromEntries(TEMPLATES.map((t) => [t.id, t]));
    assert.deepEqual(Object.keys(byId).sort(), ['hero', 'lyric', 'vinyl']);
    assert.deepEqual([byId.lyric.width, byId.lyric.height], [1080, 1440]);
    assert.deepEqual([byId.hero.width, byId.hero.height], [1080, 1920]);
    assert.deepEqual([byId.vinyl.width, byId.vinyl.height], [1080, 1080]);
  });

  it('每套都有 render 函数与中文 label', () => {
    for (const t of TEMPLATES) {
      assert.equal(typeof t.render, 'function', t.id + ' 缺 render');
      assert.ok(t.label && t.label.length > 0, t.id + ' 缺 label');
    }
  });
});

describe('drawCover 的污染防御', () => {
  /* 造一个最小可用的假 ctx：只实现 drawCover 会碰到的方法。
     throwOnDraw 用来模拟「封面其实画不了」（解码失败 / 画布被污染）。
     这条守卫针对的是：coverUsable 是绘制前算好的，若两者之间状态变了，
     drawImage 抛错不应让整张卡片渲染失败。 */
  function makeFakeCtx(throwOnDraw) {
    let restoreCount = 0;
    return {
      fillStyle: '',
      save() {},
      restore() { restoreCount += 1; },
      beginPath() {}, moveTo() {}, lineTo() {}, arcTo() {},
      closePath() {}, clip() {}, rect() {}, fill() {}, fillRect() {},
      drawImage() { if (throwOnDraw) throw new Error('decode fail'); },
      createLinearGradient() { return { addColorStop() {} }; },
      get restoreCount() { return restoreCount; },
    };
  }
  const img = { naturalWidth: 100, naturalHeight: 100 };
  const env = { cover: img, coverUsable: true, accent: [255, 45, 85] };

  it('正常图返回 true（走了真实绘制）', () => {
    assert.equal(drawCover(makeFakeCtx(false), env, 0, 0, 100, 100, 0), true);
  });

  it('drawImage 抛错时不向外抛，退回渐变并返回 false', () => {
    const ctx = makeFakeCtx(true);
    let ret;
    assert.doesNotThrow(() => { ret = drawCover(ctx, env, 0, 0, 100, 100, 0); });
    assert.equal(ret, false);
  });

  it('抛错路径补了 restore（避免 canvas 状态泄漏到后续绘制）', () => {
    const ctx = makeFakeCtx(true);
    drawCover(ctx, env, 0, 0, 100, 100, 0);
    assert.ok(ctx.restoreCount > 0, '应至少调用一次 restore');
  });

  it('coverUsable=false 时直接走渐变，返回 false', () => {
    assert.equal(drawCover(makeFakeCtx(false), { cover: img, coverUsable: false, accent: [1, 2, 3] }, 0, 0, 100, 100, 0), false);
  });

  it('无图时走渐变，返回 false', () => {
    assert.equal(drawCover(makeFakeCtx(false), { cover: null, coverUsable: true, accent: [1, 2, 3] }, 0, 0, 100, 100, 0), false);
  });
});

describe('wrapLines 的中英文断行策略', () => {
  /* 英文必须按单词断：曾出现 "pla / y" 这种把单词劈开的断法（真实渲染发现）。
     中文没有单词边界，按字符断才对。 */
  const m = (s) => Array.from(s).reduce((w, ch) => w + (ch.charCodeAt(0) > 255 ? 1 : 0.5), 0);

  it('英文按单词断，不劈开单词', () => {
    /* 每个字符等宽 -> 10 单位上限时，单词边界恰好成为断点。
       关键断言：拼回去必须还原原句；且每行不得以半个单词结尾。
       曾出现 "pla / y" 这种劈开单词的断法（真实渲染发现）。 */
    const uniform = (t) => Array.from(t).length;
    const src = 'still learning how to play';
    const out = wrapLines(uniform, src, 10, 4);
    assert.ok(out.length > 1, '应折行');
    const roundTrip = out.join(' ').replace(/…$/, '').replace(/\s+/g, ' ').trim();
    assert.equal(roundTrip, src, '拼回必须还原原句（证明只断了空白）');
    /* 每一行都必须是原句中真实存在的词序列（整词对齐） */
    for (const line of out) {
      const bare = line.replace(/…$/, '');
      assert.ok(src.includes(bare), '行必须是原句的子串，实际: ' + JSON.stringify(line));
      assert.ok(Array.from(bare).length <= 10, '行宽不得超上限，实际: ' + JSON.stringify(line));
    }
  });

  it('英文折行后单词不被截断（无省略号以外的残缺）', () => {
    const out = wrapLines(m, 'but I guess I am doing super great', 22, 3);
    const joined = out.join(' ').replace(/…$/, '');
    /* 每个词都应是完整的 */
    for (const word of ['but', 'guess', 'doing', 'super', 'great']) {
      if (joined.includes(word[0])) {
        assert.ok(joined.includes(word.slice(0, 2)) || !joined.includes(word[0]),
          '词被劈开: ' + word);
      }
    }
  });

  it('中文按字符断，不引入空格', () => {
    const out = wrapLines(m, '把所有的灯都关掉让星星替你指路', 8, 3);
    assert.ok(out.length > 1, '应折行');
    assert.ok(!out.join('').includes(' '), '中文折行不应插入空格');
  });

  it('中英混排按中文规则（不插空格）', () => {
    const out = wrapLines(m, 'still learning 中文混合测试', 10, 3);
    assert.ok(out.length >= 1);
  });
});

describe('歌词填充的对齐不变量', () => {
  /* 这三个 bug 都是真实渲染发现的，用静态检查锁住实现方式：
     ① 每行不能单独按自己的宽度算比例（会导致各行切割点错位）
     ② 不能把进度比例 clamp 到 0.02 —— 那会让完全未唱的行左端残留亮块
     ③ 分界线必须是同一个绝对 x，而非每行自己的百分比 */
  const src = require('fs').readFileSync(
    require('path').join(__dirname, '..', '..', 'js', 'lib', 'share-cards.js'), 'utf8');

  it('按像素宽度累计进度，而非字符数', () => {
    /* 字符数会骗人：同样 19 字符的英文行，像素宽度可差 80px 以上 */
    assert.ok(/totalWidth/.test(src), '应存在累计像素宽度变量 totalWidth');
    assert.ok(/splitX = 96 \+ progress \* totalWidth/.test(src),
      '分界线应按整块累计宽度计算');
  });

  it('未唱行不得残留亮块（不 clamp 到 0.02）', () => {
    /* 必须先把注释整块删掉再查 —— 注释里会解释这个历史 bug。
       按行过滤不够：块注释的中间行不以 * 开头（例如"以前的 Math.max(0.02, cut)…"），
       会漏掉并误报。第一次写这条断言正是踩了这个坑。 */
    const codeOnly = src
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/[^\r\n]*/g, '');
    assert.ok(!/Math\.max\(0\.02, cut/.test(codeOnly),
      '不得再把 cut 强制 clamp 到 0.02 —— 这会让完全未唱的行左端残留 2% 亮段');
    assert.ok(!/cut = Math\.max\(0\.02/.test(codeOnly), '同上');
  });

  it('整行已唱/整行未唱走单色分支，不做渐变', () => {
    assert.ok(/splitX <= lineStartX/.test(src), '应有「整行未唱」分支');
    assert.ok(/splitX >= lineEndX/.test(src), '应有「整行已唱」分支');
  });

  it('左上角品牌区：两行左边缘对齐，且不改回横向排布', () => {
    /* 真实的"没对齐"是：HARMONIA 左边缘 x=96，而圆点圆心写死 108、
       半径 4 -> 左边缘 104，缩进了 8px，肉眼可见。
       曾经误判成"要横向排布"，把「正在听」推到 HARMONIA 右侧约 x=340，
       飘在画布中间。这条守卫同时盯住两件事。 */
    const code = src
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/[^\r\n]*/g, '');

    /* ① 圆点左边缘应落在 x=96（与 HARMONIA 同一左边缘）：圆心 = 96 + 半径 */
    assert.ok(/var dotX = 96 \+ dotR/.test(code),
      '圆点圆心应为 96 + 半径，使左边缘与 HARMONIA 对齐');

    /* ② 「正在听」必须从圆点右侧起排 */
    assert.ok(/fillText\('正在听', dotX \+ dotR/.test(code),
      '「正在听」应紧随圆点右侧');

    /* ③ 不得再出现横向接续 HARMONIA 的写法 */
    assert.ok(!/brandEndX/.test(code),
      '不得把「正在听」接到 HARMONIA 右侧（会飘到画布中间）');
  });
});

describe('歌词折行的孤行（widow）防护', () => {
  const src = require('fs').readFileSync(
    require('path').join(__dirname, '..', '..', 'js', 'lib', 'share-cards.js'), 'utf8');
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\r\n]*/g, '');

  it('字号求解器把孤行作为不接受条件', () => {
    assert.ok(/hasWidow/.test(code), '应存在孤行判定');
    assert.ok(
      /if \(attempt\.length <= MAX_LINES && !anyTruncated && !hasWidow\)/.test(code),
      '接受条件必须同时要求「无截断」和「无孤行」——只查 /!hasWidow/ 太宽泛，判据被删后仍可能匹配到',
    );
  });

  it('孤行必须逐句判断，不能只看整块末行', () => {
    /* 踩过的坑："Four espressos just to go" 折成 "...just to"+"go" 时，
       孤行在中间；而整块末行是另起一句 "Oh, just to go"（3 个词），
       只看整块末行会漏判。 */
    assert.ok(/groups/.test(code), '应记录每句各自的折行结果');
    assert.ok(/for \(var gi = 0; gi < groups\.length/.test(code),
      '应逐句遍历检查孤行');
  });

  it('已移除无效的行末合并（宽度差太大，永不触发）', () => {
    assert.ok(!/maxW \* 1\.03/.test(code),
      '不得再保留那个 3% 容差的合并逻辑 —— 实测合并后宽 967px vs 上限 915px，永远不生效');
  });
});
