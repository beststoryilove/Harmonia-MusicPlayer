/**
 * 优化版液态玻璃的 WebGL2 渲染器。
 *
 * 设计要点：
 *
 * 1) **单画布、单 context、单 program**。浏览器对同时存活的 WebGL 上下文数量有上限
 *    （常见 8~16），每块玻璃一个 context 会很快耗尽。这里用一块全屏画布，
 *    每帧对每个面板发一次 draw call（面板外扩矩形作为四边形），面板外 discard。
 *    全局 12 块玻璃共用同一个 program 与同一张背景纹理。
 *
 * 2) **画布必须夹在背景层与内容层之间**，且 `pointer-events: none`。
 *    画布只负责光学合成，文字与图标留在 DOM 前景层，保证清晰与可访问。
 *
 * 3) **premultipliedAlpha 保持默认的 true**。着色器输出的是非预乘颜色，
 *    混合用 `SRC_ALPHA, ONE_MINUS_SRC_ALPHA`，落到帧缓冲里就是预乘值，
 *    正是浏览器期望的格式。若把它设成 false，会在合成时再乘一次 alpha，
 *    表现为「玻璃比预期透得多」——这是本类实现最常见的坑。
 */

import { VERTEX_SHADER, FRAGMENT_SHADER } from './shaders.js';

/** 材质 tint 颜色，取自项目 v2 的 `--lgv2-tint: rgba(24, 22, 34, .46)` 的色相。 */
const TINT_COLOR = [24 / 255, 22 / 255, 34 / 255];

const SHARED_UNIFORMS = [
  'uViewport', 'uScene', 'uBevelWidth', 'uBevelDepth', 'uRefraction',
  'uMagnification', 'uAberration', 'uSpecular', 'uTint', 'uTintColor',
  'uBlurLod', 'uShadow', 'uDrift', 'uDriftScale', 'uOverscan',
];

const PANEL_UNIFORMS = ['uRectMin', 'uRectMax', 'uCenter', 'uHalf', 'uRadius'];

/**
 * 创建渲染器。
 *
 * @param {HTMLCanvasElement} canvas
 * @returns {{
 *   supported: boolean,
 *   reason: string,
 *   resize: (w:number, h:number, dpr:number) => void,
 *   setScene: (source: HTMLCanvasElement) => boolean,
 *   render: (state: object) => void,
 *   dispose: () => void,
 *   contextLost: () => boolean,
 *   stats: () => object
 * }}
 */
export function createGlassRenderer(canvas) {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    desynchronized: true,
    powerPreference: 'low-power',
  });

  if (!gl) {
    return unsupported('当前浏览器不支持 WebGL2');
  }

  let program = null;
  let quadBuffer = null;
  let texture = null;
  let lost = false;
  let lastError = '';
  let drawCalls = 0;
  let lastUploadMs = 0;

  /* ---- 上下文丢失 / 恢复 ---- */
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    lost = true;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false;
    program = null;
    quadBuffer = null;
    texture = null;
    lastError = '';
  });

  function compile(type, source, label) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) || '未知错误';
      gl.deleteShader(shader);
      throw new Error(`${label} 着色器编译失败：${log}`);
    }
    return shader;
  }

  function buildProgram() {
    const vs = compile(gl.VERTEX_SHADER, VERTEX_SHADER, '顶点');
    const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER, '片元');
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.bindAttribLocation(prog, 0, 'aUnit');
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog) || '未知错误';
      gl.deleteProgram(prog);
      throw new Error(`程序链接失败：${log}`);
    }
    prog.__uniforms = {};
    for (const name of [...SHARED_UNIFORMS, ...PANEL_UNIFORMS]) {
      prog.__uniforms[name] = gl.getUniformLocation(prog, name);
    }
    return prog;
  }

  try {
    program = buildProgram();
  } catch (error) {
    return unsupported(error.message);
  }

  /* 单位四边形：TRIANGLE_STRIP 顺序 (0,0)(1,0)(0,1)(1,1) */
  quadBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  gl.disable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  /* 见表头第 3 点：输出非预乘颜色，用这个混合式落成预乘值 */
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  /**
   * 上传背景。必须用**同一张**画布（与 DOM 背景层同源），且开启 mipmap ——
   * 磨砂就是靠 `textureLod` 完成的，没有 mipmap 就没有磨砂。
   *
   * @param {HTMLCanvasElement} source
   * @returns {boolean}
   */
  function setScene(source) {
    if (lost) return false;
    try {
      if (!texture) texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.generateMipmap(gl.TEXTURE_2D);
      return true;
    } catch (error) {
      lastError = `背景纹理上传失败：${error.message}`;
      return false;
    }
  }

  function resize(width, height, dpr) {
    const ratio = Math.max(1, Math.min(4, dpr || 1));
    const w = Math.max(2, Math.round(width * ratio));
    const h = Math.max(2, Math.round(height * ratio));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }

  /**
   * 绘制一帧。
   *
   * @param {{
   *   panels: Array<{cx:number,cy:number,hx:number,hy:number,r:number}>,
   *   params: Record<string, number>,
   *   viewport: {w:number, h:number},
   *   drift: {tx:number, ty:number, scale:number},
   *   overscan: number,
   * }} state 坐标一律为 framebuffer 像素
   */
  function render(state) {
    if (lost || !program) return;

    const { panels = [], params, viewport, drift, overscan } = state;

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!texture || panels.length === 0) return;

    gl.useProgram(program);
    const u = program.__uniforms;

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    if (u.uScene) gl.uniform1i(u.uScene, 0);

    if (u.uViewport) gl.uniform2f(u.uViewport, viewport.w, viewport.h);
    if (u.uBevelWidth) gl.uniform1f(u.uBevelWidth, params.bevelWidth);
    if (u.uBevelDepth) gl.uniform1f(u.uBevelDepth, params.bevelDepth);
    if (u.uRefraction) gl.uniform1f(u.uRefraction, params.refractionStrength);
    if (u.uMagnification) gl.uniform1f(u.uMagnification, params.magnification);
    if (u.uAberration) gl.uniform1f(u.uAberration, params.aberration);
    if (u.uSpecular) gl.uniform1f(u.uSpecular, params.specularStrength);
    if (u.uTint) gl.uniform1f(u.uTint, params.tintOpacity);
    if (u.uTintColor) gl.uniform3f(u.uTintColor, TINT_COLOR[0], TINT_COLOR[1], TINT_COLOR[2]);
    if (u.uBlurLod) gl.uniform1f(u.uBlurLod, params.blurLevel);
    if (u.uShadow) gl.uniform1f(u.uShadow, params.shadowStrength);
    if (u.uDrift) gl.uniform2f(u.uDrift, drift.tx, drift.ty);
    if (u.uDriftScale) gl.uniform1f(u.uDriftScale, drift.scale);
    if (u.uOverscan) gl.uniform1f(u.uOverscan, overscan);

    let calls = 0;
    for (const panel of panels) {
      /* 外扩矩形：给投影留出空间，否则阴影会被四边形裁掉 */
      const margin = Math.max(panel.hy * 0.55, 24) + 12;
      const minX = panel.cx - panel.hx - margin;
      const minY = panel.cy - panel.hy - margin;
      const maxX = panel.cx + panel.hx + margin;
      const maxY = panel.cy + panel.hy + margin;

      if (u.uRectMin) gl.uniform2f(u.uRectMin, minX, minY);
      if (u.uRectMax) gl.uniform2f(u.uRectMax, maxX, maxY);
      if (u.uCenter) gl.uniform2f(u.uCenter, panel.cx, panel.cy);
      if (u.uHalf) gl.uniform2f(u.uHalf, panel.hx, panel.hy);
      if (u.uRadius) gl.uniform1f(u.uRadius, panel.r);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      calls += 1;
    }
    drawCalls = calls;
  }

  function stats() {
    return {
      drawCalls,
      panels: drawCalls,
      uploadMs: lastUploadMs,
      textureSize: texture ? { w: canvas.width, h: canvas.height } : null,
    };
  }

  function dispose() {
    if (lost) return;
    if (texture) gl.deleteTexture(texture);
    if (quadBuffer) gl.deleteBuffer(quadBuffer);
    if (program) gl.deleteProgram(program);
    texture = null;
    quadBuffer = null;
    program = null;
  }

  return {
    supported: true,
    reason: '',
    resize,
    setScene,
    render,
    dispose,
    contextLost: () => lost,
    stats,
    error: () => lastError,
  };

  function unsupported(reason) {
    return {
      supported: false,
      reason,
      resize() {},
      setScene() { return false; },
      render() {},
      dispose() {},
      contextLost: () => true,
      stats: () => ({ drawCalls: 0, panels: 0 }),
      error: () => reason,
    };
  }
}
