/**
 * 参数面板：滑杆、预设、导出。
 *
 * 面板只改**参数值与 uniform**，不改 DOM 结构、不改几何 —— 这是设计文档第 6 节的约定，
 * 也是"用户自己调参定夺"能成立的前提：调参不会把对比条件改掉。
 *
 * 数值展示元数据（中文名、步长、单位）留在这里，`src/geometry.js` 只保留
 * 与着色器共享的数值定义，避免纯数学模块混入表现层关注点。
 */

import { PARAM_SPECS, PARAM_NAMES, clampParams, clampParam, PRESETS } from './geometry.js';

/** 滑杆的表现层元数据。 */
export const PARAM_UI = Object.freeze({
  bevelWidth: { label: 'bevel 宽度', step: 0.5, unit: 'px', hint: '边缘折射带从外轮廓向内的宽度' },
  bevelDepth: { label: 'bevel 深度', step: 0.01, unit: '×', hint: '折射曲线深度，越大越集中在边缘' },
  refractionStrength: { label: '折射强度', step: 0.5, unit: 'px', hint: '最大法线方向采样偏移' },
  magnification: { label: '中心放大', step: 0.0005, unit: '×', hint: '平面区的轻微放大，营造厚度感' },
  aberration: { label: '色散', step: 0.05, unit: 'px', hint: 'R/B 相对 G 的额外偏移，只出现在边缘' },
  specularStrength: { label: '边缘高光', step: 0.01, unit: '×', hint: 'Fresnel 高光强度，方向随法线变化' },
  tintOpacity: { label: '材质 tint', step: 0.01, unit: '×', hint: '暗色染色浓度' },
  blurLevel: { label: '磨砂强度', step: 0.1, unit: 'LOD', hint: 'mipmap 层级，越大越糊' },
  shadowStrength: { label: '暗化/投影', step: 0.01, unit: '×', hint: '背光侧内阴影与外投影' },
});

/**
 * 创建参数面板。
 *
 * @param {{
 *   root: HTMLElement,
 *   initial?: Record<string, number>,
 *   onChange: (params: Record<string, number>, meta: {reason: string}) => void,
 *   onPreset?: (key: string) => void,
 *   onScene?: (sceneId: string) => void,
 *   scenes?: Array<{id: string, label: string, description: string}>,
 *   initialScene?: string,
 * }} opts
 * @returns {{ get: () => Record<string, number>, set: (params: object, reason?: string) => void, setPreset: (key: string) => void }}
 */
export function createControls(opts) {
  const { root, onChange } = opts;
  let state = clampParams(opts.initial || {});
  let activePreset = null;

  root.innerHTML = '';

  /* ---------- 预设 ---------- */
  const presetRow = document.createElement('div');
  presetRow.className = 'ctl__row ctl__row--presets';
  presetRow.innerHTML = '<span class="ctl__rowlabel">预设</span>';
  const presetBtns = new Map();
  for (const [key, preset] of Object.entries(PRESETS)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ctl__preset';
    btn.dataset.preset = key;
    btn.textContent = preset.label;
    btn.addEventListener('click', () => applyPreset(key));
    presetRow.appendChild(btn);
    presetBtns.set(key, btn);
  }
  root.appendChild(presetRow);

  /* ---------- 场景 ---------- */
  if (opts.scenes?.length) {
    const sceneRow = document.createElement('div');
    sceneRow.className = 'ctl__row ctl__row--scenes';
    sceneRow.innerHTML = '<span class="ctl__rowlabel">背景</span>';
    for (const scene of opts.scenes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ctl__scene';
      btn.dataset.scene = scene.id;
      btn.textContent = scene.label;
      btn.title = scene.description;
      btn.addEventListener('click', () => {
        for (const b of sceneRow.querySelectorAll('.ctl__scene')) b.classList.toggle('is-active', b === btn);
        opts.onScene?.(scene.id);
      });
      if (scene.id === (opts.initialScene || '')) btn.classList.add('is-active');
      sceneRow.appendChild(btn);
    }
    root.appendChild(sceneRow);
  }

  /* ---------- 滑杆 ---------- */
  const list = document.createElement('div');
  list.className = 'ctl__list';
  const inputs = new Map();
  const outputs = new Map();

  for (const name of PARAM_NAMES) {
    const spec = PARAM_SPECS[name];
    const ui = PARAM_UI[name] || { label: name, step: (spec.max - spec.min) / 100, unit: '' };

    const item = document.createElement('div');
    item.className = 'ctl__item';

    const labelId = `ctl-${name}`;
    const head = document.createElement('div');
    head.className = 'ctl__head';
    head.innerHTML = `
      <label class="ctl__label" for="${labelId}" title="${ui.hint || ''}">${ui.label}</label>
      <output class="ctl__value" for="${labelId}"></output>`;

    const input = document.createElement('input');
    input.type = 'range';
    input.id = labelId;
    input.className = 'ctl__slider';
    input.min = String(spec.min);
    input.max = String(spec.max);
    input.step = String(ui.step);
    input.value = String(state[name]);

    const out = head.querySelector('.ctl__value');

    input.addEventListener('input', () => {
      state = clampParams({ ...state, [name]: input.value });
      out.textContent = format(name, state[name], ui.unit);
      activePreset = null;
      syncPresetButtons();
      onChange(state, { reason: 'param' });
    });

    item.append(head, input);
    list.appendChild(item);

    inputs.set(name, input);
    outputs.set(name, out);
  }
  root.appendChild(list);

  /* ---------- 导出 ---------- */
  const actions = document.createElement('div');
  actions.className = 'ctl__actions';
  const exportBtn = document.createElement('button');
  exportBtn.type = 'button';
  exportBtn.className = 'ctl__action';
  exportBtn.textContent = '复制参数 JSON';
  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'ctl__action';
  resetBtn.textContent = '重置为预设';
  actions.append(exportBtn, resetBtn);
  root.appendChild(actions);

  const exportBox = document.createElement('textarea');
  exportBox.className = 'ctl__export';
  exportBox.readOnly = true;
  exportBox.rows = 4;
  exportBox.setAttribute('aria-label', '当前参数 JSON');
  root.appendChild(exportBox);

  exportBtn.addEventListener('click', async () => {
    const json = JSON.stringify(state, null, 2);
    exportBox.value = json;
    exportBox.select();
    let copied = false;
    try {
      await navigator.clipboard.writeText(json);
      copied = true;
    } catch (_) {
      copied = false;
    }
    exportBtn.textContent = copied ? '已复制 ✓' : '已选中（请手动复制）';
    setTimeout(() => { exportBtn.textContent = '复制参数 JSON'; }, 1800);
  });

  resetBtn.addEventListener('click', () => applyPreset(activePreset || 'apple'));

  function applyPreset(key) {
    const preset = PRESETS[key];
    if (!preset) return;
    activePreset = key;
    state = clampParams(preset.params, state);
    syncInputs();
    syncPresetButtons();
    onChange(state, { reason: 'preset' });
    opts.onPreset?.(key);
  }

  function syncInputs() {
    for (const name of PARAM_NAMES) {
      const input = inputs.get(name);
      const out = outputs.get(name);
      const ui = PARAM_UI[name] || { unit: '' };
      input.value = String(state[name]);
      out.textContent = format(name, state[name], ui.unit);
    }
  }

  function syncPresetButtons() {
    for (const [key, btn] of presetBtns) btn.classList.toggle('is-active', key === activePreset);
  }

  function format(name, value, unit) {
    const digits = name === 'magnification' ? 4 : (value < 10 ? 2 : 1);
    return `${Number(value).toFixed(digits)}${unit ? ` ${unit}` : ''}`;
  }

  applyPreset('apple');

  return {
    get: () => ({ ...state }),
    set: (params, reason = 'external') => {
      state = clampParams(params, state);
      syncInputs();
      onChange(state, { reason });
    },
    setPreset: applyPreset,
    setParam: (name, value) => {
      state = clampParams({ ...state, [name]: clampParam(name, value) });
      syncInputs();
      activePreset = null;
      syncPresetButtons();
      onChange(state, { reason: 'external' });
    },
  };
}
