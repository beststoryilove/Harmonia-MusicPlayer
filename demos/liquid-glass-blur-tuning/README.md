# 液态玻璃模糊调参对照墙

把「新液态玻璃」的磨砂模糊做成四档并排对比，供肉眼定夺 `FIXED.blur` 取值。

```bash
node serve.mjs --open          # 或 npm start，默认 http://127.0.0.1:8796/
```

必须经 http 打开（iframe 引用主项目真实 CSS/JS，`file://` 下会被 CORS 拦截）。

## 用法

- 每行一个档位：**现状 15 / 轻度 20 / 中度 25 / 重度 30**（`js/liquid-glass-v2.js` 的 `FIXED.blur` 值）。
- 每行右上可切 **折射态**（桌面 Chromium 真实观感）/ **降级态**（非 Chromium / 移动端的 CSS blur 观感）。
- 底部滑杆可在 15–45 间微调（实时重建滤镜链，不碰引擎源码——引擎按引用导出 `FIXED`）。

## 判据

看样张里的小字还认不认得出、背景色块融雾的程度。模糊越重，小字越先失去锐度。

## 选定后落地（见 specs 设计文档）

**2026-10-25 已落地：用户选「中度 blur=25」。**

- `Harmonia/js/liquid-glass-v2.js`：`FIXED.blur` 15 → 25 + 文件头注释；✔
- `Harmonia/css/liquid-glass-v2.css`：桌面降级 blur(20px) → blur(26px)、窄屏 14px → 18px（按既有比例 1.3× 同步）；✔
- `Harmonia/main.html`：设置页「参数已固化为 160/25/60」描述文本同步；✔
