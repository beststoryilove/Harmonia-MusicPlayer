/**
 * 极简 PNG 解码器（零依赖）。
 *
 * 为什么需要：像素断言要比较截图内容，而 Node 没有内置图片解码。
 * 这里只实现 Chrome `Page.captureScreenshot` 实际会产出的子集：
 * 8-bit、非隔行、colorType 2(RGB) 或 6(RGBA)。遇到其它形态明确抛错，
 * 不做静默降级 —— 静默失败会让"断言通过"变成假象。
 *
 * 只依赖 node:zlib（IDAT 是 zlib 流）。
 */

import { inflateSync } from 'node:zlib';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * @typedef {{width:number, height:number, data:Uint8Array}} RgbaImage
 *   data 为 width*height*4 的 RGBA 字节（RGB 输入会自动补 alpha=255）
 */

/**
 * 解码 PNG。
 *
 * @param {Buffer|Uint8Array} input
 * @returns {RgbaImage}
 */
export function decodePng(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (buf.length < 8 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('不是 PNG：签名不匹配');
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idat = [];

  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd > buf.length) throw new Error(`PNG 块 ${type} 越界`);

    if (type === 'IHDR') {
      width = buf.readUInt32BE(dataStart);
      height = buf.readUInt32BE(dataStart + 4);
      bitDepth = buf[dataStart + 8];
      colorType = buf[dataStart + 9];
      interlace = buf[dataStart + 12];
    } else if (type === 'IDAT') {
      idat.push(buf.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4; /* 跳过 CRC */
  }

  if (!width || !height) throw new Error('PNG 缺少 IHDR');
  if (bitDepth !== 8) throw new Error(`不支持的位深：${bitDepth}（只支持 8）`);
  if (interlace !== 0) throw new Error('不支持隔行 PNG');
  if (colorType !== 2 && colorType !== 6) {
    throw new Error(`不支持的颜色类型：${colorType}（只支持 2/6）`);
  }
  if (!idat.length) throw new Error('PNG 缺少 IDAT');

  const channels = colorType === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;

  if (raw.length < height * (stride + 1)) {
    throw new Error(`PNG 像素数据不足：期望 ${height * (stride + 1)}，实际 ${raw.length}`);
  }

  const out = new Uint8Array(width * height * 4);
  let prev = new Uint8Array(stride);
  let line = new Uint8Array(stride);

  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart];
    const src = raw.subarray(rowStart + 1, rowStart + 1 + stride);

    unfilter(filter, src, line, prev, channels, stride);

    /* 写入 RGBA 输出 */
    let o = y * width * 4;
    if (channels === 4) {
      out.set(line, o);
    } else {
      for (let x = 0; x < width; x += 1) {
        out[o] = line[x * 3];
        out[o + 1] = line[x * 3 + 1];
        out[o + 2] = line[x * 3 + 2];
        out[o + 3] = 255;
        o += 4;
      }
    }

    prev = line;
    line = new Uint8Array(stride);
  }

  return { width, height, data: out };
}

/**
 * 逐行反滤波（PNG 规范 9.2）。
 *
 * @param {number} filter
 * @param {Uint8Array} src 本行原始字节
 * @param {Uint8Array} dst 输出行（会被就地写入）
 * @param {Uint8Array} prev 上一行已反滤波的字节
 * @param {number} bpp 每像素字节数
 * @param {number} stride
 */
function unfilter(filter, src, dst, prev, bpp, stride) {
  for (let i = 0; i < stride; i += 1) {
    const x = src[i];
    const a = i >= bpp ? dst[i - bpp] : 0;
    const b = prev[i];
    const c = i >= bpp ? prev[i - bpp] : 0;
    let value;
    switch (filter) {
      case 0: value = x; break;
      case 1: value = x + a; break;
      case 2: value = x + b; break;
      case 3: value = x + ((a + b) >> 1); break;
      case 4: value = x + paeth(a, b, c); break;
      default: throw new Error(`未知的 PNG 行滤波类型：${filter}`);
    }
    dst[i] = value & 0xff;
  }
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * 取一个像素（越界返回 0,0,0,0）。
 *
 * @param {RgbaImage} img
 * @param {number} x
 * @param {number} y
 * @returns {[number, number, number, number]}
 */
export function pixelAt(img, x, y) {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return [0, 0, 0, 0];
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]];
}

/**
 * 两张同尺寸图像在指定矩形区域内的平均绝对差（0~255）。
 *
 * @param {RgbaImage} a
 * @param {RgbaImage} b
 * @param {{x:number, y:number, w:number, h:number}} region
 * @returns {{meanDiff:number, changedRatio:number, samples:number}}
 */
export function regionDiff(a, b, region) {
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error(`图像尺寸不一致：${a.width}x${a.height} vs ${b.width}x${b.height}`);
  }
  const x0 = Math.max(0, Math.round(region.x));
  const y0 = Math.max(0, Math.round(region.y));
  const x1 = Math.min(a.width, Math.round(region.x + region.w));
  const y1 = Math.min(a.height, Math.round(region.y + region.h));

  let sum = 0;
  let changed = 0;
  let samples = 0;
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const i = (y * a.width + x) * 4;
      const dr = Math.abs(a.data[i] - b.data[i]);
      const dg = Math.abs(a.data[i + 1] - b.data[i + 1]);
      const db = Math.abs(a.data[i + 2] - b.data[i + 2]);
      const d = (dr + dg + db) / 3;
      sum += d;
      if (d > 6) changed += 1;
      samples += 1;
    }
  }
  if (samples === 0) throw new Error('比较区域为空');
  return { meanDiff: sum / samples, changedRatio: changed / samples, samples };
}
