window.__ModuleLoader__.load({
  id: '@local/release-kit',
  factory(require) {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const React = require('react')
    const { useCallback, useEffect, useMemo, useRef, useState } = React
    const h = React.createElement
    const API_PREFIX = '/api/release-kit'

    // Styles for the slot occupants (composer banner + session-row badge) that
    // render outside .rk-view. Kept separate so each slot component can inject
    // just this subset via a plain <style> element (no DSH-internal dependency).
    const SLOT_CSS = `
.rk-slot {
  --rk-accent: var(--dsw-alias-accent, #79a2ff);
  --rk-green: #53d18f;
  --rk-amber: #f2b855;
  --rk-border: var(--dsw-alias-border-l1, rgba(255, 255, 255, 0.09));
  --rk-text: var(--dsw-alias-text-primary, #eef0f4);
  --rk-muted: var(--dsw-alias-text-secondary, #98a0ae);
  --rk-faint: #737b8a;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  color-scheme: dark;
}
/* The banner lives in the composer footer row next to the token/step counters,
   so it must read as plain inline metadata: no box, no fill, no bold label. */
.rk-banner {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 0; margin: 0; border: 0; background: none;
  font-size: 12px; line-height: 1.2; font-weight: 400; color: var(--rk-muted);
  white-space: nowrap; vertical-align: middle;
}
.rk-banner-sep { color: var(--rk-faint); }
.rk-banner-label { display: inline-flex; align-items: center; gap: 5px; font-weight: 400; color: var(--rk-muted); }
.rk-banner-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--rk-green); box-shadow: none; flex: none; }
.rk-banner-dot.rk-dot-pending { background: var(--rk-amber); }
.rk-banner-dot.rk-dot-warn { background: var(--rk-amber); }
.rk-banner-item { display: inline-flex; align-items: center; gap: 5px; color: var(--rk-muted); }
.rk-banner-link { color: var(--rk-muted); text-decoration: none; cursor: pointer; }
.rk-banner-link:hover { color: var(--rk-accent); text-decoration: underline; }
.rk-banner-build { color: var(--rk-amber); }
.rk-row-badge { display: inline-flex; align-items: center; gap: 3px; }
.rk-badge-mini { display: inline-flex; align-items: center; justify-content: center; min-width: 16px; height: 16px; padding: 0 4px; border-radius: 999px; font-size: 10px; line-height: 1; font-weight: 600; }
.rk-badge-mini.rk-mini-dev { background: rgba(83, 209, 143, 0.16); color: var(--rk-green); }
.rk-badge-mini.rk-mini-build { background: rgba(242, 184, 85, 0.16); color: var(--rk-amber); }
`

    // Inject the slot styles into <head> exactly once. Slot occupants render
    // outside .rk-view, so View's inline <style> doesn't cover them.
    let slotCssInjected = false
    function ensureSlotCss() {
      if (slotCssInjected) return
      slotCssInjected = true
      try {
        const el = document.createElement('style')
        el.setAttribute('data-release-kit-slot', '')
        el.textContent = SLOT_CSS
        document.head.appendChild(el)
      } catch (e) { /* headless / no DOM: ignore */ }
    }

    const CSS = `
.rk-view {
  --rk-bg: var(--dsw-alias-bg-l1, #131416);
  --rk-surface: var(--dsw-alias-bg-l2, #1b1d21);
  --rk-surface-2: var(--dsw-alias-bg-l3, #22262d);
  --rk-border: var(--dsw-alias-border-l1, rgba(255, 255, 255, 0.09));
  --rk-border-strong: rgba(255, 255, 255, 0.16);
  --rk-text: var(--dsw-alias-text-primary, #eef0f4);
  --rk-muted: var(--dsw-alias-text-secondary, #98a0ae);
  --rk-faint: #737b8a;
  --rk-accent: #79a2ff;
  --rk-accent-strong: #4f82f5;
  --rk-green: #53d18f;
  --rk-amber: #f2b855;
  --rk-red: #ff7c7c;
  height: 100%;
  overflow-y: auto;
  background:
    radial-gradient(1100px 460px at 12% -12%, rgba(79, 130, 245, 0.13), transparent 62%),
    var(--rk-bg);
  color: var(--rk-text);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  color-scheme: dark;
}
.rk-view *, .rk-view *::before, .rk-view *::after { box-sizing: border-box; }
.rk-view button, .rk-view input { font: inherit; }
.rk-shell { max-width: 1180px; margin: 0 auto; padding: 26px 28px 60px; }
.rk-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 20px; margin-bottom: 18px; }
.rk-eyebrow { font-size: 11px; font-weight: 700; letter-spacing: 0.16em; color: var(--rk-accent); margin-bottom: 7px; }
.rk-title { margin: 0; font-size: 25px; line-height: 1.25; font-weight: 650; letter-spacing: -0.02em; }
.rk-sub { margin: 8px 0 0; max-width: 660px; color: var(--rk-muted); font-size: 13px; line-height: 1.65; }
.rk-header-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: flex-end; padding-top: 6px; }
.rk-workspace { display: inline-flex; align-items: center; gap: 7px; max-width: 350px; padding: 7px 11px; border: 1px solid var(--rk-border); border-radius: 999px; background: rgba(255, 255, 255, 0.025); color: var(--rk-muted); font-size: 12px; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rk-ws-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--rk-green); box-shadow: 0 0 8px rgba(83, 209, 143, 0.6); flex: none; }
.rk-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap; margin-bottom: 18px; padding-bottom: 14px; border-bottom: 1px solid var(--rk-border); }
.rk-tabs { display: inline-flex; gap: 5px; padding: 4px; border-radius: 11px; background: rgba(255, 255, 255, 0.04); border: 1px solid var(--rk-border); }
.rk-tab { display: inline-flex; align-items: center; gap: 8px; padding: 7px 15px; border: 0; border-radius: 8px; background: transparent; color: var(--rk-muted); font-size: 13px; font-weight: 500; cursor: pointer; transition: background 0.15s, color 0.15s; }
.rk-tab:hover { color: var(--rk-text); background: rgba(255, 255, 255, 0.05); }
.rk-tab.rk-tab-active { background: rgba(121, 162, 255, 0.16); color: #c7d9ff; box-shadow: inset 0 0 0 1px rgba(121, 162, 255, 0.22); }
.rk-tab-count { min-width: 18px; padding: 1px 6px; border-radius: 999px; font-size: 10px; background: rgba(121, 162, 255, 0.18); color: var(--rk-accent); }
.rk-tools { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.rk-tool { display: inline-flex; align-items: center; gap: 6px; padding: 4px 9px; border: 1px solid var(--rk-border); border-radius: 999px; background: rgba(255, 255, 255, 0.025); color: var(--rk-muted); font-size: 11px; }
.rk-tool-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--rk-green); flex: none; }
.rk-tool.rk-tool-missing { color: var(--rk-red); border-color: rgba(255, 124, 124, 0.24); background: rgba(255, 124, 124, 0.06); }
.rk-tool.rk-tool-missing .rk-tool-dot { background: var(--rk-red); }
.rk-tools-error { color: var(--rk-amber); font-size: 11px; }
.rk-grid { display: grid; grid-template-columns: minmax(0, 1.08fr) minmax(0, 0.92fr); gap: 16px; align-items: start; }
.rk-side { display: grid; gap: 16px; min-width: 0; }
.rk-build-grid { display: grid; grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr); gap: 16px; align-items: start; }
.rk-card { min-width: 0; border: 1px solid var(--rk-border); border-radius: 14px; background: linear-gradient(180deg, rgba(255, 255, 255, 0.018), transparent 130px), var(--rk-surface); padding: 18px; box-shadow: 0 12px 32px rgba(0, 0, 0, 0.16); }
.rk-card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 15px; }
.rk-card-title { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 15px; line-height: 1.35; font-weight: 600; }
.rk-card-sub { margin: 5px 0 0; color: var(--rk-muted); font-size: 12px; line-height: 1.55; }
.rk-step { display: inline-flex; align-items: center; justify-content: center; width: 19px; height: 19px; border-radius: 6px; background: rgba(121, 162, 255, 0.15); color: var(--rk-accent); font-size: 10px; font-weight: 700; flex: none; }
.rk-fieldset { border: 0; margin: 0; padding: 0; min-width: 0; display: grid; gap: 12px; }
.rk-fieldset:disabled { opacity: 0.72; }
.rk-field { display: grid; gap: 5px; min-width: 0; }
.rk-field-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 11px; }
.rk-label { font-size: 12px; font-weight: 500; color: #c8cedb; }
.rk-optional { font-weight: 400; color: var(--rk-faint); margin-left: 5px; font-size: 11px; }
.rk-input { width: 100%; height: 35px; padding: 0 10px; border: 1px solid var(--rk-border); border-radius: 8px; background: rgba(0, 0, 0, 0.19); color: var(--rk-text); font-size: 12.5px; outline: none; transition: border-color 0.15s, box-shadow 0.15s; }
.rk-input::placeholder { color: #626a79; }
.rk-input:hover { border-color: var(--rk-border-strong); }
.rk-input:focus { border-color: rgba(121, 162, 255, 0.65); box-shadow: 0 0 0 3px rgba(121, 162, 255, 0.12); }
.rk-input.rk-mono { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12px; }
.rk-input.rk-invalid { border-color: rgba(255, 124, 124, 0.7); }
.rk-hint { color: var(--rk-faint); font-size: 11px; line-height: 1.5; }
.rk-error-text { color: var(--rk-red); font-size: 11px; line-height: 1.5; }
.rk-details { margin-top: 14px; border: 1px solid var(--rk-border); border-radius: 10px; background: rgba(0, 0, 0, 0.11); }
.rk-summary { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 12px; cursor: pointer; font-size: 12px; font-weight: 500; color: #c8cedb; user-select: none; }
.rk-summary-hint { color: var(--rk-faint); font-size: 11px; font-weight: 400; }
.rk-details-body { display: grid; gap: 12px; padding: 2px 12px 14px; border-top: 1px solid var(--rk-border); padding-top: 12px; }
.rk-form-footer { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--rk-border); }
.rk-save-state { display: inline-flex; align-items: center; gap: 6px; color: var(--rk-muted); font-size: 11px; }
.rk-save-state.rk-dirty { color: var(--rk-amber); }
.rk-mini-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; flex: none; }
.rk-btn-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.rk-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 33px; padding: 0 12px; border: 1px solid var(--rk-border); border-radius: 8px; background: rgba(255, 255, 255, 0.04); color: var(--rk-text); font-size: 12px; font-weight: 500; cursor: pointer; white-space: nowrap; transition: background 0.15s, border-color 0.15s, opacity 0.15s; }
.rk-btn:hover:not(:disabled) { background: rgba(255, 255, 255, 0.08); border-color: var(--rk-border-strong); }
.rk-btn:disabled { cursor: not-allowed; opacity: 0.45; }
.rk-btn-ghost { background: transparent; color: var(--rk-muted); }
.rk-btn-ghost:hover:not(:disabled) { color: var(--rk-text); }
.rk-btn-primary { background: linear-gradient(180deg, #6997ff, #4d7fe8); border-color: rgba(151, 184, 255, 0.65); color: #fff; box-shadow: 0 4px 14px rgba(56, 104, 220, 0.24); }
.rk-btn-primary:hover:not(:disabled) { background: linear-gradient(180deg, #78a5ff, #588af3); border-color: rgba(178, 204, 255, 0.85); }
.rk-btn-danger { color: #ffb4b4; border-color: rgba(255, 124, 124, 0.34); background: rgba(255, 124, 124, 0.08); }
.rk-btn-danger:hover:not(:disabled) { background: rgba(255, 124, 124, 0.15); border-color: rgba(255, 124, 124, 0.55); }
.rk-btn-warn { color: #f5cf93; border-color: rgba(242, 184, 85, 0.38); background: rgba(242, 184, 85, 0.08); }
.rk-btn-warn:hover:not(:disabled) { background: rgba(242, 184, 85, 0.16); border-color: rgba(242, 184, 85, 0.62); }
.rk-btn-sm { min-height: 27px; padding: 0 9px; font-size: 11px; border-radius: 7px; }
.rk-select { height: 27px; padding: 0 7px; border: 1px solid var(--rk-border); border-radius: 7px; background: rgba(0, 0, 0, 0.25); color: var(--rk-text); font-size: 11px; outline: none; }
.rk-select:focus { border-color: rgba(121, 162, 255, 0.65); }
.rk-project-build { display: inline-flex; align-items: center; gap: 6px; color: var(--rk-faint); font-size: 11px; }
.rk-btn-lg { min-height: 40px; padding: 0 20px; font-size: 13px; border-radius: 10px; }
.rk-badge { display: inline-flex; align-items: center; gap: 5px; padding: 3px 8px; border: 1px solid var(--rk-border); border-radius: 999px; font-size: 10.5px; line-height: 1.35; font-weight: 500; white-space: nowrap; }
.rk-badge-success { color: var(--rk-green); border-color: rgba(83, 209, 143, 0.25); background: rgba(83, 209, 143, 0.08); }
.rk-badge-running { color: #b7d0ff; border-color: rgba(121, 162, 255, 0.28); background: rgba(121, 162, 255, 0.11); }
.rk-badge-warn { color: var(--rk-amber); border-color: rgba(242, 184, 85, 0.27); background: rgba(242, 184, 85, 0.08); }
.rk-badge-error { color: var(--rk-red); border-color: rgba(255, 124, 124, 0.3); background: rgba(255, 124, 124, 0.08); }
.rk-badge-idle { color: var(--rk-muted); background: rgba(255, 255, 255, 0.035); }
.rk-badge-changed { color: var(--rk-green); border-color: rgba(83, 209, 143, 0.24); background: rgba(83, 209, 143, 0.07); }
.rk-badge-accent { color: var(--rk-accent); border-color: rgba(121, 162, 255, 0.24); background: rgba(121, 162, 255, 0.09); }
.rk-alert { display: flex; align-items: flex-start; gap: 8px; padding: 9px 11px; margin-bottom: 12px; border-radius: 9px; font-size: 12px; line-height: 1.55; border: 1px solid var(--rk-border); background: rgba(255, 255, 255, 0.025); color: var(--rk-muted); word-break: break-word; }
.rk-alert-error { color: #ffc0c0; border-color: rgba(255, 124, 124, 0.28); background: rgba(255, 124, 124, 0.08); }
.rk-alert-warn { color: #f5cf93; border-color: rgba(242, 184, 85, 0.26); background: rgba(242, 184, 85, 0.07); }
.rk-alert-success { color: #a8f0cb; border-color: rgba(83, 209, 143, 0.26); background: rgba(83, 209, 143, 0.07); }
.rk-alert-icon { flex: none; font-weight: 700; line-height: 1.55; }
.rk-center { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; min-height: 260px; color: var(--rk-muted); text-align: center; padding: 25px; }
.rk-center-title { color: var(--rk-text); font-size: 14px; font-weight: 500; }
.rk-spinner { display: inline-block; width: 14px; height: 14px; border: 2px solid rgba(121, 162, 255, 0.22); border-top-color: var(--rk-accent); border-radius: 50%; animation: rk-spin 0.8s linear infinite; flex: none; }
.rk-spinner-sm { width: 11px; height: 11px; border-width: 1.5px; }
@keyframes rk-spin { to { transform: rotate(360deg); } }
.rk-project-list { display: grid; gap: 7px; max-height: 294px; overflow-y: auto; padding-right: 2px; }
.rk-project { padding: 10px 11px; border: 1px solid var(--rk-border); border-radius: 10px; background: rgba(0, 0, 0, 0.12); transition: border-color 0.15s; }
.rk-project:hover { border-color: var(--rk-border-strong); }
.rk-project-top { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
.rk-project-name { font-size: 12.5px; font-weight: 600; color: #e2e6ee; margin-right: 2px; }
.rk-project-path { margin-top: 5px; color: var(--rk-faint); font-size: 11px; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; word-break: break-all; }
.rk-project-meta { margin-top: 6px; color: var(--rk-muted); font-size: 11px; display: flex; gap: 10px; flex-wrap: wrap; }
.rk-project-meta code, .rk-code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 11px; }
.rk-empty { text-align: center; padding: 22px 12px; color: var(--rk-muted); font-size: 12px; line-height: 1.65; }
.rk-empty-title { color: #d7dce6; font-size: 12.5px; font-weight: 500; margin-bottom: 3px; }
.rk-plan-block { display: grid; gap: 10px; }
.rk-plan-metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 7px; }
.rk-metric { padding: 9px 10px; border: 1px solid var(--rk-border); border-radius: 9px; background: rgba(0, 0, 0, 0.12); }
.rk-metric-value { font-size: 18px; line-height: 1.25; font-weight: 650; color: #edf1f8; letter-spacing: -0.01em; }
.rk-metric-label { margin-top: 2px; color: var(--rk-faint); font-size: 10.5px; }
.rk-plan-label { color: var(--rk-faint); font-size: 10.5px; font-weight: 500; letter-spacing: 0.05em; margin-bottom: 5px; }
.rk-path-box { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding: 9px 10px; border-radius: 9px; border: 1px solid var(--rk-border); background: rgba(0, 0, 0, 0.17); min-width: 0; }
.rk-path { color: #cfd8e9; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 11px; line-height: 1.6; word-break: break-all; min-width: 0; }
.rk-chips { display: flex; gap: 5px; flex-wrap: wrap; }
.rk-chip { display: inline-flex; align-items: center; gap: 5px; padding: 3px 7px; border-radius: 6px; border: 1px solid var(--rk-border); background: rgba(255, 255, 255, 0.035); color: #c5ccda; font-size: 11px; line-height: 1.45; max-width: 100%; word-break: break-all; }
.rk-chip-type { color: var(--rk-accent); font-size: 9px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; flex: none; }
.rk-commit-details { margin-top: 2px; border-top: 1px solid var(--rk-border); padding-top: 8px; }
.rk-commit-details summary { cursor: pointer; color: var(--rk-muted); font-size: 11px; }
.rk-commit-list { margin: 7px 0 0; padding-left: 17px; color: var(--rk-muted); font-size: 11px; line-height: 1.65; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; word-break: break-word; }
.rk-warnings { margin: 0; padding-left: 17px; color: #eac78c; font-size: 11px; line-height: 1.65; }
.rk-scan-time { color: var(--rk-faint); font-size: 10.5px; margin-top: 10px; }
.rk-run-card { display: grid; gap: 13px; }
.rk-run-state { display: flex; align-items: flex-start; gap: 11px; padding: 12px; border-radius: 11px; border: 1px solid var(--rk-border); background: rgba(0, 0, 0, 0.13); }
.rk-run-icon { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border-radius: 9px; font-size: 13px; font-weight: 700; background: rgba(255, 255, 255, 0.06); color: var(--rk-muted); flex: none; }
.rk-run-icon.rk-run-running { background: rgba(121, 162, 255, 0.13); color: var(--rk-accent); }
.rk-run-icon.rk-run-success { background: rgba(83, 209, 143, 0.12); color: var(--rk-green); }
.rk-run-icon.rk-run-warn { background: rgba(242, 184, 85, 0.11); color: var(--rk-amber); }
.rk-run-icon.rk-run-error { background: rgba(255, 124, 124, 0.11); color: var(--rk-red); }
.rk-run-title { font-size: 13.5px; font-weight: 600; line-height: 1.4; }
.rk-run-desc { margin-top: 3px; color: var(--rk-muted); font-size: 11.5px; line-height: 1.55; word-break: break-word; }
.rk-progress { height: 3px; border-radius: 999px; background: rgba(255, 255, 255, 0.06); overflow: hidden; }
.rk-progress-bar { height: 100%; width: 36%; border-radius: inherit; background: linear-gradient(90deg, transparent, #6f9dff, transparent); animation: rk-slide 1.25s ease-in-out infinite; }
@keyframes rk-slide { from { transform: translateX(-120%); } to { transform: translateX(360%); } }
.rk-run-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.rk-run-hint { color: var(--rk-muted); font-size: 11px; line-height: 1.55; }
.rk-build-plan { padding: 10px 11px; border-radius: 10px; border: 1px solid var(--rk-border); background: rgba(0, 0, 0, 0.11); display: grid; gap: 5px; }
.rk-build-plan-title { color: var(--rk-muted); font-size: 11px; display: flex; align-items: center; gap: 6px; }
.rk-history { display: grid; gap: 6px; }
.rk-history-item { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--rk-border); background: rgba(0, 0, 0, 0.1); }
.rk-history-main { min-width: 0; }
.rk-history-name { font-size: 11.5px; color: #d4dae6; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rk-history-time { margin-top: 2px; color: var(--rk-faint); font-size: 10.5px; }
.rk-log-card { display: flex; flex-direction: column; padding-bottom: 14px; }
.rk-log-meta { display: inline-flex; align-items: center; gap: 6px; color: var(--rk-faint); font-size: 11px; }
.rk-log { height: 474px; max-height: 60vh; overflow-y: auto; border: 1px solid var(--rk-border); border-radius: 10px; background: #0d0f13; padding: 10px 0; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; }
.rk-log-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; color: var(--rk-faint); text-align: center; padding: 22px; gap: 5px; font-family: inherit; font-size: 12px; }
.rk-log-line { display: grid; grid-template-columns: 60px 44px 8px minmax(0, 1fr); align-items: start; gap: 7px; padding: 5px 12px; font-size: 11.5px; line-height: 1.6; border-left: 2px solid transparent; }
.rk-log-line:hover { background: rgba(255, 255, 255, 0.025); }
.rk-log-time { color: #5f6776; white-space: nowrap; padding-top: 1px; font-size: 10.5px; }
.rk-log-stage { color: #7c90b6; font-size: 10.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding-top: 1px; }
.rk-log-dot { width: 6px; height: 6px; border-radius: 50%; background: #6c7484; margin-top: 6px; }
.rk-log-dot.rk-level-success { background: var(--rk-green); box-shadow: 0 0 7px rgba(83, 209, 143, 0.38); }
.rk-log-dot.rk-level-error { background: var(--rk-red); }
.rk-log-dot.rk-level-warn { background: var(--rk-amber); }
.rk-log-msg { color: #bcc5d4; white-space: pre-wrap; word-break: break-word; min-width: 0; }
.rk-log-line.rk-level-error .rk-log-msg { color: #ffb3b3; }
.rk-log-line.rk-level-success .rk-log-msg { color: #b6e9d0; }
.rk-log-line.rk-level-warn .rk-log-msg { color: #f0cf96; }
.rk-log-wait { display: flex; align-items: center; gap: 7px; color: #8690a1; padding: 8px 12px 4px; font-size: 11px; font-family: inherit; }
.rk-toast { position: fixed; z-index: 30; right: 28px; bottom: 26px; max-width: min(420px, calc(100vw - 40px)); display: flex; align-items: flex-start; gap: 8px; padding: 11px 13px; border-radius: 10px; border: 1px solid var(--rk-border-strong); background: #252a33; color: #e8edf7; font-size: 12px; line-height: 1.55; box-shadow: 0 12px 34px rgba(0, 0, 0, 0.4); animation: rk-toast-in 0.18s ease-out; }
.rk-toast.rk-toast-success { border-color: rgba(83, 209, 143, 0.35); }
.rk-toast.rk-toast-error { border-color: rgba(255, 124, 124, 0.45); }
@keyframes rk-toast-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }
.rk-modal-backdrop { position: fixed; z-index: 40; inset: 0; display: flex; align-items: center; justify-content: center; padding: 20px; background: rgba(0, 0, 0, 0.58); backdrop-filter: blur(3px); }
.rk-modal { width: min(500px, 100%); padding: 20px; border-radius: 15px; border: 1px solid var(--rk-border-strong); background: #1d2128; color: var(--rk-text); box-shadow: 0 22px 60px rgba(0, 0, 0, 0.5); }
.rk-modal h3 { margin: 0 0 8px; font-size: 16px; font-weight: 600; }
.rk-modal p { margin: 0 0 12px; color: var(--rk-muted); font-size: 12.5px; line-height: 1.65; }
.rk-modal-plan { display: grid; gap: 8px; padding: 11px; margin-bottom: 12px; border-radius: 10px; border: 1px solid var(--rk-border); background: rgba(0, 0, 0, 0.15); }
.rk-modal-plan-row { display: flex; gap: 8px; align-items: baseline; font-size: 11.5px; color: var(--rk-muted); flex-wrap: wrap; }
.rk-modal-plan-row strong { color: #dce2ed; font-weight: 500; }
.rk-modal-note { color: var(--rk-faint) !important; font-size: 11.5px !important; margin-bottom: 16px !important; }
.rk-modal-actions { display: flex; justify-content: flex-end; gap: 8px; }
.rk-foot { margin-top: 18px; text-align: center; color: var(--rk-faint); font-size: 10.5px; }
/* ---- Dev services tab ---- */
.rk-dev-toolbar { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; margin-bottom: 16px; }
.rk-section-title { margin: 0; font-size: 16px; font-weight: 620; letter-spacing: -0.01em; }
.rk-dev-toolbar p { margin: 5px 0 0; }
.rk-dev-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; align-items: start; }
.rk-dev-card { display: flex; flex-direction: column; gap: 12px; }
.rk-dev-fields { display: grid; gap: 10px; }
.rk-dev-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding-top: 2px; }
.rk-dev-meta { color: var(--rk-faint); font-size: 11px; margin-left: 2px; }
.rk-dev-log-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; border-top: 1px solid var(--rk-border); padding-top: 11px; }
.rk-dev-log-title { color: var(--rk-muted); font-size: 11.5px; font-weight: 500; }
.rk-dev-log { height: 300px; overflow-y: auto; border: 1px solid var(--rk-border); border-radius: 10px; background: #0d0f13; padding: 8px 0; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; }
.rk-dev-log-line { display: grid; grid-template-columns: 64px 36px minmax(0, 1fr); align-items: start; gap: 7px; padding: 3px 11px; font-size: 11.5px; line-height: 1.55; }
.rk-dev-log-line:hover { background: rgba(255, 255, 255, 0.025); }
.rk-dev-log-tag { color: #7c90b6; font-size: 10px; white-space: nowrap; padding-top: 1px; }
.rk-dev-log-tag.rk-dev-log-err { color: var(--rk-amber); }
.rk-dev-log-line .rk-log-msg { color: #bcc5d4; white-space: pre-wrap; word-break: break-word; min-width: 0; }
.rk-dev-hint { color: var(--rk-faint); font-size: 11px; line-height: 1.55; }
@media (max-width: 900px) {
  .rk-shell { padding: 20px 16px 48px; }
  .rk-grid, .rk-build-grid, .rk-dev-grid { grid-template-columns: minmax(0, 1fr); }
  .rk-header { flex-direction: column; gap: 10px; }
  .rk-header-actions { padding-top: 0; justify-content: flex-start; }
  .rk-workspace { max-width: 100%; }
}
@media (max-width: 520px) {
  .rk-field-row { grid-template-columns: minmax(0, 1fr); }
  .rk-log { height: 360px; }
  .rk-log-line { grid-template-columns: 52px 38px 6px minmax(0, 1fr); gap: 5px; padding-left: 8px; padding-right: 8px; }
  .rk-toast { right: 16px; bottom: 16px; }
}

/* Slot occupants (composer banner + session-row badge) render outside .rk-view,
   so they define their own scoped theme tokens from the DSH alias variables. */
${SLOT_CSS}
`

    class ApiFailure extends Error {
      constructor(message, code, status) {
        super(message)
        this.name = 'ApiFailure'
        this.code = code || ''
        this.status = status || 0
      }
    }

    async function api(path, options) {
      const opts = options || {}
      const request = {
        method: opts.method || 'GET',
        credentials: 'same-origin',
        signal: opts.signal,
      }
      if (opts.body !== undefined) {
        request.headers = { 'content-type': 'application/json' }
        request.body = JSON.stringify(opts.body)
      }
      let response
      try {
        response = await fetch(API_PREFIX + path, request)
      } catch (error) {
        if (error && error.name === 'AbortError') throw error
        throw new ApiFailure('无法连接本机打包服务，请确认页面连接与插件状态后重试。', 'NETWORK_ERROR')
      }
      let data = null
      try {
        data = await response.json()
      } catch {}
      if (!response.ok || !data || data.ok === false) {
        const message = data && data.message ? data.message : `请求失败（HTTP ${response.status}）`
        throw new ApiFailure(message, data && data.code, response.status)
      }
      return data
    }

    function toDraft(config) {
      const c = config || {}
      return {
        outputDir: c.outputDir || '',
        nameTemplate: c.nameTemplate || '',
        projectName: c.projectName || '',
        scanDepth: c.scanDepth === undefined ? 6 : String(c.scanDepth),
        baselineRef: c.baselineRef || '',
        backendCommand: c.backendCommand || '',
        frontendBuildScript: c.frontendBuildScript || '',
        frontendBuildScripts: { ...(c.frontendBuildScripts || {}) },
        toolPaths: {
          maven: (c.toolPaths && c.toolPaths.maven) || '',
          yarn: (c.toolPaths && c.toolPaths.yarn) || '',
          npm: (c.toolPaths && c.toolPaths.npm) || '',
          git: (c.toolPaths && c.toolPaths.git) || '',
          zip: (c.toolPaths && c.toolPaths.zip) || '',
        },
      }
    }

    function validateDraft(draft) {
      const errors = {}
      if (!String(draft.outputDir || '').trim()) errors.outputDir = '请填写补丁包输出目录。'
      if (!String(draft.nameTemplate || '').trim()) errors.nameTemplate = '请填写补丁包名称模板。'
      if (!String(draft.backendCommand || '').trim()) errors.backendCommand = '请填写 Maven 后端构建参数。'
      if (!String(draft.frontendBuildScript || '').trim()) errors.frontendBuildScript = '请填写前端构建脚本名。'
      const depth = Number(draft.scanDepth)
      if (!Number.isInteger(depth) || depth < 1 || depth > 12) {
        errors.scanDepth = '扫描深度需为 1–12 之间的整数。'
      }
      return errors
    }

    function draftToPatch(draft) {
      return {
        outputDir: String(draft.outputDir || '').trim(),
        nameTemplate: String(draft.nameTemplate || '').trim(),
        projectName: String(draft.projectName || '').trim(),
        scanDepth: Number(draft.scanDepth),
        baselineRef: String(draft.baselineRef || '').trim(),
        backendCommand: String(draft.backendCommand || '').trim(),
        frontendBuildScript: String(draft.frontendBuildScript || '').trim(),
        frontendBuildScripts: Object.fromEntries(
          Object.entries(draft.frontendBuildScripts || {})
            .filter(([, script]) => String(script || '').trim())
            .map(([project, script]) => [project, String(script).trim()])),
        toolPaths: {
          maven: String((draft.toolPaths && draft.toolPaths.maven) || '').trim(),
          yarn: String((draft.toolPaths && draft.toolPaths.yarn) || '').trim(),
          npm: String((draft.toolPaths && draft.toolPaths.npm) || '').trim(),
          git: String((draft.toolPaths && draft.toolPaths.git) || '').trim(),
          zip: String((draft.toolPaths && draft.toolPaths.zip) || '').trim(),
        },
      }
    }

    function shortPath(value) {
      if (!value) return ''
      const parts = String(value).split(/[\\/]+/).filter(Boolean)
      return parts.length ? parts[parts.length - 1] : String(value)
    }

    // Dev/build servers emit ANSI colour escapes; strip them so log lines stay
    // readable instead of showing literal [32m sequences.
    const ANSI_OSC = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g
    const ANSI_CSI = /\x1b\[[0-9;?]*[A-Za-z]/g
    const ANSI_ESC = /\x1b[@-Z\\-_]/g
    function stripAnsi(text) {
      return String(text == null ? '' : text)
        .replace(ANSI_OSC, '').replace(ANSI_CSI, '').replace(ANSI_ESC, '')
    }

    function formatTime(iso) {
      try {
        return new Date(iso).toLocaleTimeString('zh-CN', {
          hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit',
        })
      } catch {
        return ''
      }
    }

    function formatDateTime(iso) {
      if (!iso) return ''
      try {
        return new Date(iso).toLocaleString('zh-CN', {
          month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
        })
      } catch {
        return ''
      }
    }

    function jobBadge(job) {
      if (!job) return { label: '空闲', tone: 'idle' }
      if (job.status === 'running') return { label: '进行中', tone: 'running' }
      if (job.status === 'failed') return { label: '失败', tone: 'error' }
      if (job.status === 'cancelled') return { label: '已取消', tone: 'idle' }
      if (job.result && job.result.skipped) return { label: '无需打包', tone: 'warn' }
      return { label: '已完成', tone: 'success' }
    }

    const STAGE_LABELS = {
      queued: '队列',
      planning: '计划',
      prepare: '准备',
      frontend: '前端',
      backend: '后端',
      sql: 'SQL',
      package: '打包',
      baseline: '基线',
      done: '完成',
      failed: '失败',
      cancelled: '取消',
    }

    function stageLabel(stage) {
      if (!stage) return '任务'
      return STAGE_LABELS[stage] || String(stage).slice(0, 8)
    }

    function runningSummary(job) {
      if (!job) return '打包任务正在运行…'
      if (job.stage === 'queued') return '任务已进入队列，即将开始…'
      if (job.stage === 'planning') return '正在分析 Git 改动与工程结构…'
      if (job.stage === 'building') return '正在构建子工程并生成补丁包…'
      return '正在执行打包任务…'
    }

    function resultText(job) {
      if (!job) return '尚无打包任务'
      if (job.status === 'running') return '正在打包'
      if (job.status === 'failed') return '打包失败'
      if (job.status === 'cancelled') return '打包已取消'
      if (job.result && job.result.skipped) return '无需打包'
      return '打包完成'
    }

    function ToolchainBar(props) {
      const tc = props.toolchain
      if (!tc) {
        return h('div', { className: 'rk-tools' },
          h('span', { className: 'rk-tools-error', title: props.error || '' },
            props.error ? '工具链检测失败' : '正在检测工具链…'))
      }
      const frontendOk = !!(tc.yarn || tc.npm)
      const frontendLabel = tc.yarn ? 'yarn' : (tc.npm ? 'npm' : '前端')
      const items = [
        { label: 'Git', ok: tc.git, hint: 'Git 未找到，可在高级设置中填写路径。' },
        { label: 'Maven', ok: tc.maven, hint: 'Maven 未找到，后端改动将无法编译。' },
        { label: frontendLabel, ok: frontendOk, hint: 'yarn / npm 均未找到，前端改动将无法构建。' },
        { label: 'tar', ok: tc.zip, hint: 'tar 未找到，无法生成 ZIP 包。' },
      ]
      return h('div', { className: 'rk-tools', 'aria-label': '工具链状态' },
        items.map((item) => h('span', {
          key: item.label,
          className: 'rk-tool' + (item.ok ? '' : ' rk-tool-missing'),
          title: item.ok ? `${item.label} 可用` : item.hint,
        },
        h('span', { className: 'rk-tool-dot' }),
        item.label,
        item.ok ? null : h('span', null, '未找到'))))
    }

    function Field(props) {
      return h('label', { className: 'rk-field' },
        h('span', { className: 'rk-label' },
          props.label,
          props.optional ? h('span', { className: 'rk-optional' }, props.optional) : null),
        props.children,
        props.error
          ? h('span', { className: 'rk-error-text' }, props.error)
          : (props.hint ? h('span', { className: 'rk-hint' }, props.hint) : null))
    }

    function ProjectCard(props) {
      const scan = props.scan
      const projects = props.projects
      const overrides = props.buildScriptOverrides || {}
      const changeBuildScript = props.onBuildScriptChange || (() => {})
      const buildScriptPicker = (p) => {
        if (p.type === 'maven') return null
        const scripts = Array.isArray(p.buildScripts) ? p.buildScripts : []
        if (scripts.length < 2) return null
        const chosen = overrides[p.path] && scripts.includes(overrides[p.path]) ? overrides[p.path] : scripts[0]
        return h('label', { className: 'rk-project-build' },
          h('span', null, '构建脚本'),
          h('select', {
            className: 'rk-select', value: chosen,
            onChange: (event) => changeBuildScript(p.path, event.target.value),
          }, scripts.map((script) => h('option', { key: script, value: script }, script))))
      }
      return h('section', { className: 'rk-card' },
        h('div', { className: 'rk-card-head' },
          h('div', null,
            h('h2', { className: 'rk-card-title' }, h('span', { className: 'rk-step' }, '2'), '工作区工程'),
            h('p', { className: 'rk-card-sub' }, '按已保存的扫描配置识别 Maven 与前端工程；绿色标记为有 Git 改动。')),
          h('button', {
            type: 'button', className: 'rk-btn rk-btn-sm', onClick: props.onScan,
            disabled: scan.loading || props.dirty,
            title: props.dirty ? '请先保存或撤销配置修改，再进行扫描。' : '扫描当前工作区工程',
          }, scan.loading ? '扫描中…' : (projects ? '重新扫描' : '扫描工作区'))),
        scan.error ? h('div', { className: 'rk-alert rk-alert-error' },
          h('span', { className: 'rk-alert-icon' }, '!'), h('span', null, scan.error)) : null,
        scan.loading && !projects
          ? h('div', { className: 'rk-empty' },
              h('div', null, h('span', { className: 'rk-spinner' }), ' ', '正在扫描工程…'))
          : (!projects
              ? h('div', { className: 'rk-empty' },
                  h('div', { className: 'rk-empty-title' }, '尚未扫描工作区'),
                  '点击「扫描工作区」查看已识别的 Maven 与前端工程。')
              : (projects.length === 0
                  ? h('div', { className: 'rk-empty' },
                      h('div', { className: 'rk-empty-title' }, '没有识别到可打包的工程'),
                      '可在高级设置中调整扫描深度，然后重新扫描。')
                  : h('div', { className: 'rk-project-list' },
                      projects.map((p, index) => h('div', { className: 'rk-project', key: `${p.type}:${p.path}:${index}` },
                        h('div', { className: 'rk-project-top' },
                          h('span', { className: 'rk-project-name' }, p.name),
                          h('span', { className: 'rk-badge ' + (p.type === 'maven' ? 'rk-badge-accent' : 'rk-badge-idle') },
                            p.type === 'maven' ? 'Maven' : '前端'),
                          p.isAggregator ? h('span', { className: 'rk-badge rk-badge-warn' }, '聚合 POM') : null,
                          p.changed ? h('span', { className: 'rk-badge rk-badge-changed' }, '有改动') : null),
                        h('div', { className: 'rk-project-path' }, p.path || '.'),
                        h('div', { className: 'rk-project-meta' },
                          buildScriptPicker(p),
                          p.buildCmd ? h('span', null, '命令 ', h('code', null, p.buildCmd)) : null,
                          (p.modules && p.modules.length) ? h('span', null, `${p.modules.length} 个子模块`) : null)))))),
        scan.scannedAt ? h('div', { className: 'rk-scan-time' },
          `上次扫描：${formatDateTime(scan.scannedAt)}`, scan.loading ? ' · 正在刷新…' : '') : null,
        props.dirty ? h('div', { className: 'rk-hint', style: { marginTop: '9px' } },
          '有未保存的配置修改，扫描与改动分析将在保存后刷新。') : null)
    }

    function PlanCard(props) {
      const plan = props.plan
      const state = props.planState
      const warnings = plan && Array.isArray(plan.warnings) ? plan.warnings : []
      const modules = plan && Array.isArray(plan.changedModules) ? plan.changedModules : []
      const sqlFiles = plan && Array.isArray(plan.sqlFiles) ? plan.sqlFiles : []
      const commits = plan && Array.isArray(plan.commits) ? plan.commits : []
      return h('section', { className: 'rk-card' },
        h('div', { className: 'rk-card-head' },
          h('div', null,
            h('h2', { className: 'rk-card-title' }, h('span', { className: 'rk-step' }, '3'), '改动分析'),
            h('p', { className: 'rk-card-sub' }, '只读分析 Git 改动，预览本次将打包的模块、SQL 与输出路径。')),
          h('button', {
            type: 'button', className: 'rk-btn rk-btn-sm', onClick: props.onPlan,
            disabled: state.loading || props.dirty,
            title: props.dirty ? '请先保存或撤销配置修改，再分析改动。' : '重新分析当前 Git 改动',
          }, state.loading ? '分析中…' : (plan ? '重新分析' : '分析改动'))),
        state.error ? h('div', { className: 'rk-alert rk-alert-error' },
          h('span', { className: 'rk-alert-icon' }, '!'), h('span', null, state.error)) : null,
        state.loading && !plan
          ? h('div', { className: 'rk-empty' },
              h('div', null, h('span', { className: 'rk-spinner' }), ' ', '正在分析 Git 改动与基线…'))
          : (!plan
              ? h('div', { className: 'rk-empty' },
                  h('div', { className: 'rk-empty-title' }, '尚未分析改动'),
                  '分析会读取 git 提交与工作区改动，不会修改任何文件。')
              : h('div', { className: 'rk-plan-block' },
                  h('div', { className: 'rk-plan-metrics' },
                    h('div', { className: 'rk-metric' },
                      h('div', { className: 'rk-metric-value' }, modules.length),
                      h('div', { className: 'rk-metric-label' }, '改动模块')),
                    h('div', { className: 'rk-metric' },
                      h('div', { className: 'rk-metric-value' }, sqlFiles.length),
                      h('div', { className: 'rk-metric-label' }, 'SQL 文件')),
                    h('div', { className: 'rk-metric' },
                      h('div', { className: 'rk-metric-value' }, plan.changedFileCount || 0),
                      h('div', { className: 'rk-metric-label' }, '改动文件'))),
                  h('div', null,
                    h('div', { className: 'rk-plan-label' }, '补丁包名称'),
                    h('div', { className: 'rk-path-box' },
                      h('span', { className: 'rk-path' }, plan.packageName || '—'),
                      h('button', {
                        type: 'button', className: 'rk-btn rk-btn-sm rk-btn-ghost', onClick: () => props.onCopy(plan.packageName || ''),
                        disabled: !plan.packageName,
                      }, '复制'))),
                  h('div', null,
                    h('div', { className: 'rk-plan-label' }, '输出路径'),
                    h('div', { className: 'rk-path-box' },
                      h('span', { className: 'rk-path' }, plan.outputPath || '—'),
                      h('button', {
                        type: 'button', className: 'rk-btn rk-btn-sm rk-btn-ghost', onClick: () => props.onCopy(plan.outputPath || ''),
                        disabled: !plan.outputPath,
                      }, '复制'))),
                  h('div', null,
                    h('div', { className: 'rk-plan-label' }, '将打包的模块'),
                    modules.length
                      ? h('div', { className: 'rk-chips' },
                          modules.map((m, i) => h('span', { className: 'rk-chip', key: `${m.name}:${i}` },
                            h('span', { className: 'rk-chip-type' }, m.type === 'maven' ? 'MVN' : 'WEB'),
                            m.name)))
                      : h('div', { className: 'rk-empty', style: { padding: '7px 0', textAlign: 'left' } },
                          '没有检测到需要打包的模块。')),
                  sqlFiles.length
                    ? h('div', null,
                        h('div', { className: 'rk-plan-label' }, '随包 DDL / DML'),
                        h('div', { className: 'rk-chips' },
                          sqlFiles.map((file, i) => h('span', { className: 'rk-chip', key: `${file}:${i}` }, file))))
                    : null,
                  h('div', { className: 'rk-project-meta' },
                    h('span', null, '基线 ', h('code', null, plan.baseline || 'HEAD')),
                    plan.headCommit ? h('span', null, 'HEAD ', h('code', null, plan.headCommit)) : null,
                    plan.detectedProjects !== undefined ? h('span', null, `识别 ${plan.detectedProjects} 个工程`) : null),
                  warnings.length
                    ? h('ul', { className: 'rk-warnings' }, warnings.map((w, i) => h('li', { key: i }, w)))
                    : null,
                  commits.length
                    ? h('details', { className: 'rk-commit-details' },
                        h('summary', null, `将纳入的提交（${commits.length}）`),
                        h('ul', { className: 'rk-commit-list' }, commits.map((c, i) => h('li', { key: i }, c))))
                    : null,
                  h('div', { className: 'rk-btn-row' },
                    h('button', { type: 'button', className: 'rk-btn rk-btn-sm', onClick: props.onGoBuild }, '前往打包 →')))))
    }

    function ConfigPanel(props) {
      const draft = props.draft
      const errors = props.fieldErrors || {}
      const scan = props.scan
      const planState = props.planState
      const setField = (key, value) => props.setDraft((previous) => ({ ...previous, [key]: value }))
      const setToolPath = (key, value) => props.setDraft((previous) => ({
        ...previous,
        toolPaths: { ...(previous.toolPaths || {}), [key]: value },
      }))
      const textInput = (key, inputProps) => h('input', {
        className: 'rk-input' + (errors[key] ? ' rk-invalid' : '') + ((inputProps && inputProps.mono) ? ' rk-mono' : ''),
        type: (inputProps && inputProps.type) || 'text',
        value: draft[key],
        placeholder: (inputProps && inputProps.placeholder) || '',
        spellCheck: false,
        autoComplete: 'off',
        onChange: (event) => setField(key, event.target.value),
        'aria-invalid': errors[key] ? 'true' : undefined,
      })
      return h('div', { className: 'rk-grid' },
        h('section', { className: 'rk-card' },
          h('div', { className: 'rk-card-head' },
            h('div', null,
              h('h2', { className: 'rk-card-title' }, h('span', { className: 'rk-step' }, '1'), '打包配置'),
              h('p', { className: 'rk-card-sub' }, '保存后会立即应用到后续的工程扫描、改动分析与打包任务。')),
            props.dirty ? h('span', { className: 'rk-badge rk-badge-warn' }, '未保存') : null),
          props.saveError ? h('div', { className: 'rk-alert rk-alert-error' },
            h('span', { className: 'rk-alert-icon' }, '!'), h('span', null, props.saveError)) : null,
          h('form', { onSubmit: (event) => { event.preventDefault(); props.onSave() } },
            h('fieldset', { className: 'rk-fieldset', disabled: props.saving || false },
              h(Field, { label: '补丁包输出目录', error: errors.outputDir, hint: '默认自动识别当前用户的下载目录（兼容 Windows / macOS / Linux）；最终 ZIP 会写入这里。' },
                textInput('outputDir', { mono: true, placeholder: '默认：当前用户下载目录' })),
              h('div', { className: 'rk-field-row' },
                h(Field, {
                  label: '补丁包名称模板', error: errors.nameTemplate,
                  hint: '可用占位符：{project}、{date}、{timestamp}',
                }, textInput('nameTemplate', { mono: true, placeholder: '{project}-patch-{date}' })),
                h(Field, { label: '工程名', optional: '可选', hint: '留空时使用 Git 仓库或工作区目录名。' },
                  textInput('projectName', { placeholder: '例如 canteen' }))),
              h('div', { className: 'rk-field-row' },
                h(Field, { label: '工程扫描深度', error: errors.scanDepth, hint: '值越大扫描越深，1–12 的整数。' },
                  textInput('scanDepth', { type: 'number' })),
                h(Field, {
                  label: '打包基线', optional: '可选',
                  hint: '留空时自动沿用上次打包提交；也可填分支或 commit。',
                }, textInput('baselineRef', { mono: true, placeholder: '自动沿用上次打包提交' }))),
              h('details', { className: 'rk-details' },
                h('summary', { className: 'rk-summary' },
                  h('span', null, '高级设置'),
                  h('span', { className: 'rk-summary-hint' }, '构建命令 · 工具路径')),
                h('div', { className: 'rk-details-body' },
                  h(Field, { label: 'Maven 后端构建参数', error: errors.backendCommand, hint: '会拼接在 mvn 后面执行；不包含 clean。' },
                    textInput('backendCommand', { mono: true, placeholder: 'package -DskipTests -T 1C' })),
                  h(Field, { label: '前端构建脚本名', error: errors.frontendBuildScript, hint: '兜底脚本名；扫描到构建脚本的前端工程可在上方工程卡片中单独选择，默认取第一个。' },
                    textInput('frontendBuildScript', { mono: true, placeholder: 'build' })),
                  h('div', { className: 'rk-field-row' },
                    h(Field, { label: 'Maven 路径', optional: '可选' },
                      h('input', { className: 'rk-input rk-mono', type: 'text', spellCheck: false, autoComplete: 'off', value: (draft.toolPaths && draft.toolPaths.maven) || '', placeholder: '自动从 PATH 查找', onChange: (event) => setToolPath('maven', event.target.value) })),
                    h(Field, { label: 'Yarn 路径', optional: '可选' },
                      h('input', { className: 'rk-input rk-mono', type: 'text', spellCheck: false, autoComplete: 'off', value: (draft.toolPaths && draft.toolPaths.yarn) || '', placeholder: '自动从 PATH 查找', onChange: (event) => setToolPath('yarn', event.target.value) }))),
                  h('div', { className: 'rk-field-row' },
                    h(Field, { label: 'npm 路径', optional: '可选' },
                      h('input', { className: 'rk-input rk-mono', type: 'text', spellCheck: false, autoComplete: 'off', value: (draft.toolPaths && draft.toolPaths.npm) || '', placeholder: '自动从 PATH 查找', onChange: (event) => setToolPath('npm', event.target.value) })),
                    h(Field, { label: 'tar / zip 路径', optional: '可选' },
                      h('input', { className: 'rk-input rk-mono', type: 'text', spellCheck: false, autoComplete: 'off', value: (draft.toolPaths && draft.toolPaths.zip) || '', placeholder: '用于生成 ZIP 包', onChange: (event) => setToolPath('zip', event.target.value) }))),
                  h(Field, { label: 'Git 路径', optional: '可选', hint: '留空的所有工具路径都会从系统 PATH 自动解析。' },
                    h('input', { className: 'rk-input rk-mono', type: 'text', spellCheck: false, autoComplete: 'off', value: (draft.toolPaths && draft.toolPaths.git) || '', placeholder: '自动从 PATH 查找', onChange: (event) => setToolPath('git', event.target.value) }))))),
            h('div', { className: 'rk-form-footer' },
              h('span', { className: 'rk-save-state' + (props.dirty ? ' rk-dirty' : '') },
                h('span', { className: 'rk-mini-dot' }),
                props.saving ? '正在保存配置…' : (props.dirty ? '有未保存的修改' : '当前配置已保存')),
              h('div', { className: 'rk-btn-row' },
                h('button', { type: 'button', className: 'rk-btn rk-btn-ghost', onClick: props.onReset, disabled: props.saving || !props.dirty }, '撤销修改'),
                h('button', { type: 'submit', className: 'rk-btn rk-btn-primary', disabled: props.saving || !props.dirty },
                  props.saving ? '保存中…' : '保存配置'))))),
        h('div', { className: 'rk-side' },
          h(ProjectCard, {
            projects: props.projects, scan, dirty: props.dirty,
            onScan: props.onScan,
            buildScriptOverrides: props.draft.frontendBuildScripts,
            onBuildScriptChange: (project, script) => props.setDraft((prev) => ({
              ...prev,
              frontendBuildScripts: { ...(prev.frontendBuildScripts || {}), [project]: script },
            })),
          }),
          h(PlanCard, {
            plan: props.plan, planState, dirty: props.dirty,
            onPlan: props.onPlan, onGoBuild: props.onGoBuild, onCopy: props.onCopy,
          })))
    }

    function BuildPanel(props) {
      const job = props.job
      const plan = job && job.plan ? job.plan : props.plan
      const running = !!job && job.status === 'running'
      const badge = jobBadge(job)
      const events = job && Array.isArray(job.events) ? job.events : []
      const logRef = useRef(null)
      const eventCount = events.length
      useEffect(() => {
        const node = logRef.current
        if (node) node.scrollTop = node.scrollHeight
      }, [job && job.id, eventCount])
      const modules = plan && Array.isArray(plan.changedModules) ? plan.changedModules : []
      const sqlFiles = plan && Array.isArray(plan.sqlFiles) ? plan.sqlFiles : []
      const warnings = plan && Array.isArray(plan.warnings) ? plan.warnings : []
      const result = job && job.result ? job.result : null
      let runIcon = '·'
      let runTone = ''
      let runTitle = '等待开始'
      let runDesc = '点击「开始打包」，系统会先分析最新 Git 改动，再只构建和打包涉及改动的子工程。'
      if (job) {
        if (job.status === 'running') {
          runIcon = '…'
          runTone = 'rk-run-running'
          runTitle = resultText(job)
          runDesc = runningSummary(job)
        } else if (job.status === 'success' && result && result.skipped) {
          runIcon = '–'
          runTone = 'rk-run-warn'
          runTitle = '无需打包'
          runDesc = result.reason || '未检测到需要打包的改动，本次未生成压缩包。'
        } else if (job.status === 'success') {
          runIcon = '✓'
          runTone = 'rk-run-success'
          runTitle = '打包完成'
          runDesc = job.finishedAt ? `完成于 ${formatDateTime(job.finishedAt)}` : '补丁包已生成。'
        } else if (job.status === 'failed') {
          runIcon = '!'
          runTone = 'rk-run-error'
          runTitle = '打包失败'
          runDesc = job.error || '构建过程中出现错误，请查看下方执行日志。'
        } else if (job.status === 'cancelled') {
          runIcon = '×'
          runTone = 'rk-run-warn'
          runTitle = '打包已取消'
          runDesc = '任务已被终止，未生成新的补丁包。'
        }
      }
      return h('div', { className: 'rk-build-grid' },
        h('div', { className: 'rk-side' },
          h('section', { className: 'rk-card rk-run-card' },
            h('div', { className: 'rk-card-head', style: { marginBottom: 0 } },
              h('div', null,
                h('h2', { className: 'rk-card-title' }, h('span', { className: 'rk-step' }, '★'), '打包任务'),
                h('p', { className: 'rk-card-sub' }, '任务在 Host 后台运行，切换到其他标签或关闭页面不会中断。')),
              h('span', { className: 'rk-badge rk-badge-' + badge.tone }, badge.label)),
            h('div', { className: 'rk-run-state' },
              h('span', { className: 'rk-run-icon ' + runTone },
                running ? h('span', { className: 'rk-spinner' }) : runIcon),
              h('div', { style: { minWidth: 0 } },
                h('div', { className: 'rk-run-title' }, runTitle),
                h('div', { className: 'rk-run-desc' }, runDesc))),
            running ? h('div', { className: 'rk-progress', role: 'progressbar', 'aria-label': '打包进行中' },
              h('div', { className: 'rk-progress-bar' })) : null,
            props.pollError ? h('div', { className: 'rk-alert rk-alert-warn', style: { marginBottom: 0 } },
              h('span', { className: 'rk-alert-icon' }, '!'),
              h('span', null, `日志同步暂时中断，正在自动重试：${props.pollError}`)) : null,
            props.dirty ? h('div', { className: 'rk-alert rk-alert-warn', style: { marginBottom: 0 } },
              h('span', { className: 'rk-alert-icon' }, '!'),
              h('span', null, '配置有未保存的修改，请先保存后再开始打包。'),
              h('button', { type: 'button', className: 'rk-btn rk-btn-sm rk-btn-ghost', onClick: props.onGoConfig }, '去保存')) : null,
            h('div', { className: 'rk-run-actions' },
              running
                ? h('button', {
                    type: 'button', className: 'rk-btn rk-btn-danger rk-btn-lg', onClick: props.onCancel,
                    disabled: props.cancelRequested,
                  }, props.cancelRequested ? '正在取消…' : '取消打包')
                : h(React.Fragment, null,
                    h('button', {
                      type: 'button', className: 'rk-btn rk-btn-primary rk-btn-lg', onClick: props.onOpenConfirm,
                      disabled: props.dirty || props.starting,
                      title: props.dirty ? '请先保存配置。' : '分析并启动打包（仅打包 Git 改动模块）',
                    }, props.starting ? '正在启动…' : (job ? '再次打包' : '开始打包')),
                    h('button', {
                      type: 'button', className: 'rk-btn rk-btn-warn rk-btn-lg', onClick: props.onOpenForceConfirm,
                      disabled: props.dirty || props.starting,
                      title: props.dirty ? '请先保存配置。' : '忽略 Git 改动，打包全部已识别工程与 SQL 文件',
                    }, '强制打包')),
              running ? null : h('span', { className: 'rk-run-hint' }, '常规仅打包改动模块；强制打包全部工程')),
            h('div', { className: 'rk-build-plan' },
              h('div', { className: 'rk-build-plan-title' },
                '补丁包预览',
                running && job && job.stage === 'planning' ? h('span', { className: 'rk-spinner rk-spinner-sm' }) : null),
              plan
                ? h(React.Fragment, null,
                    h('div', { className: 'rk-path' }, plan.outputPath || '—'),
                    h('div', { className: 'rk-run-hint' },
                      `${plan.force ? '全部工程' : '改动模块'} ${modules.length} 个 · ${sqlFiles.length} 个 SQL 文件`,
                      (plan.changedModules && plan.changedModules.length) ? ` · ${plan.changedModules.map((m) => m.name).join('、')}` : ''))
                : h('div', { className: 'rk-run-hint' }, '尚未分析改动。开始打包时会先重新分析当前 Git 改动，再生成补丁包。')),
            result && job && job.status === 'success' && !result.skipped && result.outputPath
              ? h('div', { className: 'rk-alert rk-alert-success', style: { marginBottom: 0 } },
                  h('span', { className: 'rk-alert-icon' }, '✓'),
                  h('div', { style: { minWidth: 0, flex: 1 } },
                    h('div', null, '补丁包已生成'),
                    h('div', { className: 'rk-path', style: { marginTop: '3px' } }, result.outputPath)),
                  h('button', { type: 'button', className: 'rk-btn rk-btn-sm rk-btn-ghost', onClick: () => props.onCopy(result.outputPath) }, '复制路径'))
              : null,
            job && job.status === 'failed'
              ? h('div', { className: 'rk-alert rk-alert-error', style: { marginBottom: 0 } },
                  h('span', { className: 'rk-alert-icon' }, '!'), h('span', null, job.error || '打包失败，请查看执行日志。'))
              : null,
            warnings.length && plan && !running
              ? h('div', { className: 'rk-alert rk-alert-warn', style: { marginBottom: 0 } },
                  h('span', { className: 'rk-alert-icon' }, '!'),
                  h('div', null, warnings.map((w, i) => h('div', { key: i }, w))))
              : null),
          props.history && props.history.length
            ? h('section', { className: 'rk-card' },
                h('div', { className: 'rk-card-head', style: { marginBottom: 11 } },
                  h('div', null,
                    h('h2', { className: 'rk-card-title' }, '最近打包'),
                    h('p', { className: 'rk-card-sub' }, '当前工作区最近 5 次 Web 端打包记录。'))),
                h('div', { className: 'rk-history' },
                  props.history.map((entry) => {
                    const entryBadge = jobBadge(entry)
                    const label = entry.packageName || (entry.skipped ? '无需打包' : '打包任务')
                    return h('div', { className: 'rk-history-item', key: entry.id },
                      h('div', { className: 'rk-history-main' },
                        h('div', { className: 'rk-history-name', title: entry.outputPath || label }, label),
                        h('div', { className: 'rk-history-time' },
                          formatDateTime(entry.startedAt),
                          entry.finishedAt ? ` → ${formatDateTime(entry.finishedAt)}` : '')),
                      h('div', { className: 'rk-btn-row' },
                        entry.status === 'success' && entry.outputPath && !entry.skipped
                          ? h('button', { type: 'button', className: 'rk-btn rk-btn-sm rk-btn-ghost', onClick: () => props.onCopy(entry.outputPath) }, '复制路径')
                          : null,
                        h('span', { className: 'rk-badge rk-badge-' + entryBadge.tone }, entryBadge.label)))
                  })))
            : null),
        h('section', { className: 'rk-card rk-log-card' },
          h('div', { className: 'rk-card-head' },
            h('div', null,
              h('h2', { className: 'rk-card-title' }, '执行日志'),
              h('p', { className: 'rk-card-sub' }, '实时显示构建步骤、子工程进度与最终结果。')),
            h('span', { className: 'rk-log-meta' },
              running ? h('span', { className: 'rk-spinner rk-spinner-sm' }) : null,
              job ? `${events.length} 条事件` : '暂无事件')),
          h('div', { className: 'rk-log', ref: logRef, 'aria-live': 'polite' },
            !job
              ? h('div', { className: 'rk-log-empty' },
                  h('div', { style: { fontSize: '18px', opacity: 0.5 } }, '>_'),
                  h('div', { style: { color: '#9da6b6' } }, '还没有打包任务'),
                  h('div', null, '在左侧点击「开始打包」后，这里会实时输出日志。'))
              : (events.length === 0
                  ? h('div', { className: 'rk-log-empty' }, h('span', { className: 'rk-spinner' }), '正在准备任务…')
                  : h(React.Fragment, null,
                      events.map((event, index) => {
                        const level = event.level === 'success' || event.level === 'error' || event.level === 'warn'
                          ? event.level : 'info'
                        return h('div', { className: 'rk-log-line rk-level-' + level, key: `${event.at || ''}:${index}` },
                          h('span', { className: 'rk-log-time' }, formatTime(event.at)),
                          h('span', { className: 'rk-log-stage', title: event.stage || '' }, stageLabel(event.stage)),
                          h('span', { className: 'rk-log-dot rk-level-' + level }),
                          h('div', { className: 'rk-log-msg' }, stripAnsi(event.message || '')))
                      }),
                      running
                        ? h('div', { className: 'rk-log-wait' },
                            h('span', { className: 'rk-spinner rk-spinner-sm' }), '等待下一条日志…')
                        : null))))
        )
    }

    function ConfirmModal(props) {
      const plan = props.plan
      const force = !!props.force
      const planLoading = !!props.planLoading
      const modules = plan && Array.isArray(plan.changedModules) ? plan.changedModules : []
      const sqlFiles = plan && Array.isArray(plan.sqlFiles) ? plan.sqlFiles : []
      const hasPlan = !!plan
      return h('div', {
        className: 'rk-modal-backdrop', role: 'presentation',
        onMouseDown: (event) => {
          if (event.target === event.currentTarget && !props.starting) props.onClose()
        },
      },
      h('div', { className: 'rk-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'rk-confirm-title' },
        h('h3', { id: 'rk-confirm-title' }, force ? '确认强制打包？' : '确认开始打包？'),
        h('p', null, force
          ? '将忽略 Git 改动基线，构建并打包当前工作区识别到的全部前端 / 后端工程与 SQL 文件，并把补丁包写入下方路径。任务启动后可在「打包任务」中查看实时日志。'
          : '将只构建并打包涉及 Git 改动的子工程，并把补丁包写入下方路径。任务启动后可在「打包任务」中查看实时日志。'),
        h('div', { className: 'rk-modal-plan' },
          planLoading
            ? h('div', { className: 'rk-modal-plan-row' },
                h('span', { className: 'rk-spinner rk-spinner-sm' }),
                h('span', null, '正在生成全量打包计划…'))
            : hasPlan
            ? h(React.Fragment, null,
                h('div', { className: 'rk-modal-plan-row' }, h('span', null, '补丁包'), h('strong', { className: 'rk-path' }, plan.outputPath || '—')),
                h('div', { className: 'rk-modal-plan-row' },
                  h('span', null, force ? '打包范围' : '改动范围'),
                  h('strong', null, force
                    ? `全部工程（${modules.length} 个模块） · ${sqlFiles.length} 个 SQL 文件`
                    : `${modules.length} 个模块 · ${sqlFiles.length} 个 SQL 文件`)),
                modules.length
                  ? h('div', { className: 'rk-modal-plan-row' },
                      h('span', null, '模块'),
                      h('strong', null, modules.map((m) => m.name).join('、')))
                  : null)
            : h('div', { className: 'rk-modal-plan-row' },
                h('span', null, force
                  ? '尚未扫描工程，开始后会打包识别到的全部前端 / 后端工程与 SQL 文件。'
                  : '尚未分析改动，开始后会先扫描当前 Git 改动再决定打包内容。'))),
        h('p', { className: 'rk-modal-note' }, force
          ? '提示：强制打包会重新构建全部工程，耗时更长，完成后同样会更新打包基线。'
          : '提示：配置保存后立即生效；开始打包时会重新分析 Git 基线，确保基于最新改动构建。'),
        h('div', { className: 'rk-modal-actions' },
          h('button', { type: 'button', className: 'rk-btn', onClick: props.onClose, disabled: props.starting }, '取消'),
          h('button', { type: 'button', className: 'rk-btn rk-btn-primary', onClick: props.onConfirm, disabled: props.starting },
            props.starting ? '正在启动…' : (force ? '确认强制打包' : '确认开始打包')))))
    }

    const DEV_STATUS_LABELS = {
      running: '运行中', starting: '启动中', exited: '已退出', stopped: '已停止', error: '异常',
    }

    function DevServiceCard(props) {
      const { label, icon, service, candidates, draft, onChange, busy, onAction, onCopy } = props
      const logRef = useRef(null)
      const status = service ? service.status : 'stopped'
      const running = status === 'running' || status === 'starting'
      const up = serviceUp(service)
      const starting = running && !up
      const tone = up ? 'running' : (starting ? 'running' : (status === 'error' ? 'error' : (status === 'exited' ? 'warn' : 'idle')))
      const badgeText = up
        ? (service.portUnknown
          ? '已启动（端口未知）'
          : (service.portUnreachable ? '已启动（端口未响应）' : '已启动'))
        : (starting ? '启动中' : (DEV_STATUS_LABELS[status] || status))
      const lines = service && Array.isArray(service.lines) ? service.lines : []

      useEffect(() => {
        const node = logRef.current
        if (node) node.scrollTop = node.scrollHeight
      }, [lines.length])

      return h('div', { className: 'rk-card rk-dev-card' },
        h('div', { className: 'rk-card-head' },
          h('div', null,
            h('h3', { className: 'rk-card-title' }, h('span', { className: 'rk-step' }, icon), label),
            h('p', { className: 'rk-card-sub' }, running
              ? (up
                ? `${service.port ? `端口 ${service.port}${service.portUnreachable ? '（探测无响应）' : ''}，` : ''}进程自 ${formatTime(service.startedAt)} 起运行，日志实时刷新。`
                : `进程自 ${formatTime(service.startedAt)} 起运行，正在等待端口就绪…`)
              : (service && status === 'exited'
                ? `进程已退出（代码 ${service.exitCode === null ? '—' : service.exitCode}），点“重启”可再次启动。`
                : '选择工程与启动命令后点“启动”。'))),
          h('span', { className: 'rk-badge rk-badge-' + tone }, badgeText)),
        h('div', { className: 'rk-dev-fields' },
          h('div', { className: 'rk-field' },
            h('label', { className: 'rk-label' }, '工程'),
            h('select', {
              className: 'rk-select', value: draft.project || '',
              onChange: (event) => onChange('project', event.target.value), disabled: !!busy,
            },
              h('option', { value: '' }, '自动识别'),
              (candidates || []).map((project) => h('option', {
                key: project.path, value: project.path,
              }, `${project.name || shortPath(project.path)} · ${shortPath(project.path)}`)))),
          h('div', { className: 'rk-field' },
            h('label', { className: 'rk-label' }, '启动命令'),
            h('input', {
              className: 'rk-input rk-mono', value: draft.command || '',
              placeholder: '例如 npm run dev / mvn spring-boot:run',
              onChange: (event) => onChange('command', event.target.value), disabled: !!busy,
            }))),
        h('div', { className: 'rk-dev-actions' },
          running
            ? h('button', {
              type: 'button', className: 'rk-btn rk-btn-danger', disabled: !!busy,
              onClick: () => onAction('stop'),
            }, busy ? '处理中…' : '停止')
            : h('button', {
              type: 'button', className: 'rk-btn rk-btn-primary', disabled: !!busy,
              onClick: () => onAction('start'),
            }, busy ? '处理中…' : '启动'),
          h('button', {
            type: 'button', className: 'rk-btn', disabled: !!busy || !service,
            onClick: () => onAction('restart'),
          }, '重启'),
          h('span', { className: 'rk-dev-meta' }, service
            ? `启动于 ${formatTime(service.startedAt)} · ${lines.length} 行日志`
            : '尚未启动')),
        service && service.error
          ? h('div', { className: 'rk-alert rk-alert-error' },
            h('span', { className: 'rk-alert-icon' }, '!'), h('span', null, service.error))
          : null,
        h('div', { className: 'rk-dev-log-head' },
          h('span', { className: 'rk-dev-log-title' }, '运行日志'),
          h('button', {
            type: 'button', className: 'rk-btn rk-btn-ghost rk-btn-sm',
            disabled: !lines.length, onClick: () => onCopy(lines.map((line) => line.text).join('\n')),
          }, '复制')),
        h('div', { className: 'rk-dev-log', ref: logRef },
          lines.length
            ? lines.map((line) => h('div', { key: line.i, className: 'rk-dev-log-line' },
              h('span', { className: 'rk-log-time' }, formatTime(line.at)),
              h('span', {
                className: 'rk-dev-log-tag' + (line.stream === 'stderr' ? ' rk-dev-log-err' : ''),
              }, line.stream === 'stderr' ? 'ERR' : 'OUT'),
              h('span', { className: 'rk-log-msg' }, stripAnsi(line.text))))
            : h('div', { className: 'rk-log-empty' }, '暂无日志，启动后实时显示。')))
    }

    function DevPanel(props) {
      const { data, loading, error, drafts, dirty, busy, onChange, onSave, onAction, onAll, onCopy } = props
      const candidates = (data && data.candidates) || {}
      const services = (data && data.services) || {}
      const toolchain = data && data.toolchain
      const anyRunning = ['frontend', 'backend'].some((role) => {
        const service = services[role]
        return service && (service.status === 'running' || service.status === 'starting')
      })
      return h('div', null,
        h('div', { className: 'rk-dev-toolbar' },
          h('div', null,
            h('h2', { className: 'rk-section-title' }, '开发服务'),
            h('p', { className: 'rk-card-sub' },
              '扫描当前工作区识别前后端工程与启动命令，可手动修改后单独或一键启停。进程在 Host 后台运行，不依赖当前会话。')),
          h('div', { className: 'rk-btn-row' },
            h('button', {
              type: 'button', className: 'rk-btn rk-btn-primary',
              disabled: !!busy || loading, onClick: () => onAll('start-all'),
            }, '一键启动全部'),
            h('button', {
              type: 'button', className: 'rk-btn rk-btn-warn',
              disabled: !!busy || loading || !anyRunning, onClick: () => onAll('restart-all'),
            }, '一键重启全部'),
            h('button', {
              type: 'button', className: 'rk-btn rk-btn-danger',
              disabled: !!busy || loading || !anyRunning, onClick: () => onAll('stop-all'),
            }, '一键停止全部'))),
        toolchain && (!toolchain.npm && !toolchain.yarn)
          ? h('div', { className: 'rk-alert rk-alert-warn' },
            h('span', { className: 'rk-alert-icon' }, '!'),
            h('span', null, '未检测到可用的前端包管理器，前端服务可能无法启动；请在“配置与工程”中检查工具路径。'))
          : null,
        error
          ? h('div', { className: 'rk-alert rk-alert-error' },
            h('span', { className: 'rk-alert-icon' }, '!'), h('span', null, error))
          : null,
        loading && !data
          ? h('div', { className: 'rk-card rk-center' },
            h('span', { className: 'rk-spinner' }), h('div', { className: 'rk-center-title' }, '正在识别开发服务…'))
          : h('div', { className: 'rk-dev-grid' },
            h(DevServiceCard, {
              label: '前端服务', icon: 'F',
              service: services.frontend, candidates: candidates.frontend,
              draft: drafts.frontend || {}, busy: busy === 'frontend',
              onChange: (key, value) => onChange('frontend', key, value),
              onAction: (action) => onAction('frontend', action), onCopy,
            }),
            h(DevServiceCard, {
              label: '后端服务', icon: 'B',
              service: services.backend, candidates: candidates.backend,
              draft: drafts.backend || {}, busy: busy === 'backend',
              onChange: (key, value) => onChange('backend', key, value),
              onAction: (action) => onAction('backend', action), onCopy,
            })),
        h('div', { className: 'rk-form-footer' },
          h('span', { className: 'rk-save-state' + (dirty ? ' rk-dirty' : '') },
            h('span', { className: 'rk-mini-dot' }),
            dirty ? '启动配置有未保存的修改' : '启动配置已保存'),
          h('button', {
            type: 'button', className: 'rk-btn rk-btn-primary',
            disabled: !dirty || !!busy, onClick: onSave,
          }, busy === 'save' ? '保存中…' : '保存启动配置')))
    }

    function View(props) {
      const sessionId = props.sessionId || ''
      const [phase, setPhase] = useState('loading')
      const [loadError, setLoadError] = useState('')
      const [reloadToken, setReloadToken] = useState(0)
      const [workspace, setWorkspace] = useState('')
      const [config, setConfig] = useState({})
      const [draft, setDraft] = useState(() => toDraft({}))
      const [dirty, setDirtyFlag] = useState(false)
      const [saving, setSaving] = useState(false)
      const [saveError, setSaveError] = useState('')
      const [fieldErrors, setFieldErrors] = useState({})
      const [toolchain, setToolchain] = useState(null)
      const [toolchainError, setToolchainError] = useState('')
      const [job, setJob] = useState(null)
      const [history, setHistory] = useState([])
      const [projects, setProjects] = useState(null)
      const [scan, setScan] = useState({ loading: false, error: '', scannedAt: '' })
      const [plan, setPlan] = useState(null)
      const [planState, setPlanState] = useState({ loading: false, error: '' })
      const [tab, setTab] = useState('config')
      const [refreshing, setRefreshing] = useState(false)
      const [starting, setStarting] = useState(false)
      const [cancelRequested, setCancelRequested] = useState(false)
      const [confirmOpen, setConfirmOpen] = useState(false)
      const [confirmForce, setConfirmForce] = useState(false)
      const [confirmPlan, setConfirmPlan] = useState(null)
      const [confirmPlanLoading, setConfirmPlanLoading] = useState(false)
      const [pollError, setPollError] = useState('')
      const [toast, setToast] = useState(null)
      const [devData, setDevData] = useState(null)
      const [devLoading, setDevLoading] = useState(false)
      const [devError, setDevError] = useState('')
      const [devBusy, setDevBusy] = useState('')
      const [devDrafts, setDevDrafts] = useState(() => ({
        frontend: { project: '', command: '' }, backend: { project: '', command: '' },
      }))
      const [devDirty, setDevDirty] = useState(false)
      const devDirtyRef = useRef(false)

      const notify = useCallback((type, message) => {
        setToast({ type, message, key: Date.now() + Math.random() })
      }, [])

      useEffect(() => {
        if (!toast) return undefined
        const timer = setTimeout(() => setToast(null), 4200)
        return () => clearTimeout(timer)
      }, [toast])

      const setDirty = useCallback((value) => {
        setDirtyFlag(value)
      }, [])

      const updateDraft = useCallback((updater) => {
        setDraft((previous) => {
          const next = typeof updater === 'function' ? updater(previous) : updater
          return next
        })
        setDirtyFlag(true)
        setFieldErrors({})
        setSaveError('')
      }, [])

      const runScan = useCallback(async (signal) => {
        if (!sessionId) return
        setScan({ loading: true, error: '', scannedAt: '' })
        try {
          const data = await api('/scan', { method: 'POST', body: { sessionId }, signal })
          if (signal && signal.aborted) return
          setProjects(Array.isArray(data.projects) ? data.projects : [])
          if (data.toolchain) {
            setToolchain(data.toolchain)
            setToolchainError('')
          }
          setScan({ loading: false, error: '', scannedAt: data.scannedAt || new Date().toISOString() })
        } catch (error) {
          if (error && error.name === 'AbortError') return
          if (signal && signal.aborted) return
          setScan({ loading: false, error: error.message || String(error), scannedAt: '' })
        }
      }, [sessionId])

      const runPlan = useCallback(async (signal) => {
        if (!sessionId) return
        setPlanState({ loading: true, error: '' })
        try {
          const data = await api('/plan', { method: 'POST', body: { sessionId, since: '' }, signal })
          if (signal && signal.aborted) return
          setPlan(data.plan || null)
          setPlanState({ loading: false, error: '' })
        } catch (error) {
          if (error && error.name === 'AbortError') return
          if (signal && signal.aborted) return
          setPlanState({ loading: false, error: error.message || String(error) })
        }
      }, [sessionId])

      const loadDev = useCallback(async (signal) => {
        if (!sessionId) return
        setDevLoading(true)
        try {
          const query = `sessionId=${encodeURIComponent(sessionId)}&since=0`
          const data = await api(`/devserver/state?${query}`, { signal })
          if (signal && signal.aborted) return
          setDevData(data)
          setDevError('')
          if (!devDirtyRef.current) {
            const next = {}
            for (const role of ['frontend', 'backend']) {
              const configured = (data.config && data.config[role]) || {}
              const suggested = (data.suggestions && data.suggestions[role]) || {}
              next[role] = {
                project: configured.project || suggested.project || '',
                command: configured.command || suggested.command || '',
              }
            }
            setDevDrafts(next)
          }
        } catch (error) {
          if (error && error.name === 'AbortError') return
          if (signal && signal.aborted) return
          setDevError(error.message || String(error))
        } finally {
          setDevLoading(false)
        }
      }, [sessionId])

      const changeDevDraft = useCallback((role, key, value) => {
        devDirtyRef.current = true
        setDevDirty(true)
        setDevDrafts((previous) => ({
          ...previous, [role]: { ...(previous[role] || {}), [key]: value },
        }))
      }, [])

      const saveDevConfig = useCallback(async () => {
        if (!sessionId) return
        setDevBusy('save')
        try {
          const body = { sessionId }
          for (const role of ['frontend', 'backend']) {
            const draftValue = devDrafts[role] || {}
            body[role] = { project: draftValue.project || '', command: draftValue.command || '' }
          }
          await api('/devserver/command', { method: 'POST', body })
          devDirtyRef.current = false
          setDevDirty(false)
          notify('success', '开发服务启动配置已保存。')
          await loadDev()
        } catch (error) {
          notify('error', error.message || String(error))
        } finally {
          setDevBusy('')
        }
      }, [sessionId, devDrafts, loadDev, notify])

      const runDevAction = useCallback(async (action, role) => {
        if (!sessionId) return
        setDevBusy(role || 'all')
        try {
          const body = { sessionId }
          if (role) {
            body.role = role
            const draftValue = devDrafts[role] || {}
            body.project = draftValue.project || ''
            body.command = draftValue.command || ''
          } else {
            for (const item of ['frontend', 'backend']) {
              const draftValue = devDrafts[item] || {}
              body[item] = { project: draftValue.project || '', command: draftValue.command || '' }
            }
          }
          const data = await api(`/devserver/${action}`, { method: 'POST', body })
          const verb = action.replace('-all', '').replace('start', '启动').replace('stop', '停止').replace('restart', '重启')
          if (data.results && Object.values(data.results).some((result) => result.error)) {
            const failed = Object.entries(data.results).filter(([, result]) => result.error)
            notify('error', `${verb}未完成：${failed.map(([item, result]) => `${item} ${result.error}`).join('；')}`)
          } else {
            notify('success', `已${verb}${role ? (role === 'frontend' ? '前端服务' : '后端服务') : '全部开发服务'}。`)
          }
          await loadDev()
        } catch (error) {
          notify('error', error.message || String(error))
        } finally {
          setDevBusy('')
        }
      }, [sessionId, devDrafts, loadDev, notify])

      // Poll dev service status and logs while the dev tab is visible.
      useEffect(() => {
        if (tab !== 'dev' || !sessionId || phase !== 'ready') return undefined
        let stopped = false
        let timer = null
        const tick = async () => {
          await loadDev()
          if (!stopped) timer = setTimeout(tick, 1500)
        }
        void tick()
        return () => {
          stopped = true
          if (timer) clearTimeout(timer)
        }
      }, [tab, sessionId, phase, loadDev])

      // Initial load + light auto-refresh of the read-only analysis.
      useEffect(() => {
        if (!sessionId) {
          setPhase('error')
          setLoadError('未获取到会话标识，无法定位当前工作区。请刷新页面或重新打开会话。')
          return undefined
        }
        const controller = new AbortController()
        let alive = true
        setPhase('loading')
        setLoadError('')
        setProjects(null)
        setPlan(null)
        setScan({ loading: false, error: '', scannedAt: '' })
        setPlanState({ loading: false, error: '' })
        setJob(null)
        setHistory([])
        setToolchain(null)
        setToolchainError('')
        setDirtyFlag(false)
        setFieldErrors({})
        setSaveError('')
        setRefreshing(false)
        ;(async () => {
          try {
            const data = await api(`/state?sessionId=${encodeURIComponent(sessionId)}`, { signal: controller.signal })
            if (!alive) return
            setWorkspace(data.workspace || '')
            setConfig(data.config || {})
            setDraft(toDraft(data.config || {}))
            setToolchain(data.toolchain || null)
            setToolchainError(data.toolchainError || '')
            setJob(data.job || null)
            setHistory(Array.isArray(data.history) ? data.history : [])
            if (data.job && data.job.status === 'running') setTab('build')
            setPhase('ready')
            // Fire-and-forget: the panels show their own loading/error states.
            void runScan(controller.signal)
            void runPlan(controller.signal)
          } catch (error) {
            if (!alive || (error && error.name === 'AbortError')) return
            setPhase('error')
            setLoadError(error.message || String(error))
          }
        })()
        return () => {
          alive = false
          controller.abort()
        }
      }, [sessionId, reloadToken, runScan, runPlan])

      // Keep the current job's log in sync while it runs.
      useEffect(() => {
        if (!sessionId || !job || job.status !== 'running') return undefined
        let stopped = false
        let timer = null
        const tick = async () => {
          try {
            const data = await api(`/job?sessionId=${encodeURIComponent(sessionId)}`)
            if (stopped) return
            setPollError('')
            setJob(data.job || null)
            setHistory(Array.isArray(data.history) ? data.history : [])
            if (data.job && data.job.status === 'running') {
              timer = setTimeout(tick, 900)
            } else {
              setCancelRequested(false)
              if (data.job && data.job.status === 'success') {
                notify('success', data.job.result && data.job.result.skipped
                  ? '当前没有需要打包的改动，任务已跳过。'
                  : '打包完成，补丁包已生成。')
              } else if (data.job && data.job.status === 'failed') {
                notify('error', data.job.error || '打包失败，请查看执行日志。')
              } else if (data.job && data.job.status === 'cancelled') {
                notify('info', '打包任务已取消。')
              }
            }
          } catch (error) {
            if (stopped) return
            if (error && error.name === 'AbortError') return
            setPollError(error.message || String(error))
            timer = setTimeout(tick, 1800)
          }
        }
        timer = setTimeout(tick, 750)
        return () => {
          stopped = true
          if (timer) clearTimeout(timer)
        }
      }, [sessionId, job && job.id, job && job.status, notify])

      const handleSave = useCallback(async () => {
        const errors = validateDraft(draft)
        setFieldErrors(errors)
        if (Object.keys(errors).length > 0) {
          setSaveError('请先修正表单中标出的问题，再保存配置。')
          return
        }
        setSaving(true)
        setSaveError('')
        try {
          const data = await api('/config', {
            method: 'POST',
            body: { sessionId, config: draftToPatch(draft) },
          })
          setConfig(data.config || {})
          setDraft(toDraft(data.config || {}))
          setDirty(false)
          setFieldErrors({})
          notify('success', '配置已保存，正在刷新扫描与改动分析。')
          void runScan()
          void runPlan()
        } catch (error) {
          setSaveError(error.message || String(error))
        } finally {
          setSaving(false)
        }
      }, [sessionId, draft, notify, runScan, runPlan, setDirty])

      const handleReset = useCallback(() => {
        setDraft(toDraft(config))
        setDirty(false)
        setFieldErrors({})
        setSaveError('')
      }, [config, setDirty])

      const handleRefresh = useCallback(async () => {
        if (!sessionId || dirty || refreshing) return
        setRefreshing(true)
        try {
          const data = await api(`/state?sessionId=${encodeURIComponent(sessionId)}`)
          setWorkspace(data.workspace || '')
          setConfig(data.config || {})
          setDraft(toDraft(data.config || {}))
          setDirty(false)
          setFieldErrors({})
          setSaveError('')
          setToolchain(data.toolchain || null)
          setToolchainError(data.toolchainError || '')
          setJob(data.job || null)
          setHistory(Array.isArray(data.history) ? data.history : [])
          if (data.job && data.job.status === 'running') setTab('build')
          notify('success', '已从本机服务刷新工作区状态。')
          void runScan()
          void runPlan()
        } catch (error) {
          notify('error', error.message || String(error))
        } finally {
          setRefreshing(false)
        }
      }, [sessionId, dirty, refreshing, notify, runScan, runPlan, setDirty])

      const closeConfirm = useCallback(() => {
        if (starting) return
        setConfirmOpen(false)
        setConfirmForce(false)
        setConfirmPlan(null)
        setConfirmPlanLoading(false)
      }, [starting])

      const handleOpenConfirm = useCallback(() => {
        if (dirty) return
        setConfirmForce(false)
        setConfirmPlan(null)
        setConfirmPlanLoading(false)
        setConfirmOpen(true)
      }, [dirty])

      const handleOpenForceConfirm = useCallback(() => {
        if (dirty || !sessionId) return
        setConfirmForce(true)
        setConfirmPlan(null)
        setConfirmPlanLoading(true)
        setConfirmOpen(true)
        api('/plan', { method: 'POST', body: { sessionId, since: '', force: true } })
          .then((data) => setConfirmPlan(data.plan || null))
          .catch((error) => notify('error', error.message || String(error)))
          .finally(() => setConfirmPlanLoading(false))
      }, [dirty, sessionId, notify])

      const handleConfirmStart = useCallback(async () => {
        if (!sessionId || starting) return
        setStarting(true)
        try {
          const data = await api('/build', {
            method: 'POST', body: { sessionId, since: '', force: confirmForce },
          })
          setJob(data.job || null)
          setCancelRequested(false)
          setPollError('')
          setConfirmOpen(false)
          setConfirmForce(false)
          setConfirmPlan(null)
          setConfirmPlanLoading(false)
          setTab('build')
          notify('info', confirmForce
            ? '强制打包任务已启动，正在扫描工程并构建全部模块。'
            : '打包任务已启动，正在分析改动并构建。')
        } catch (error) {
          if (error && error.code === 'BUILD_RUNNING') {
            try {
              const state = await api(`/job?sessionId=${encodeURIComponent(sessionId)}`)
              setJob(state.job || null)
              setHistory(Array.isArray(state.history) ? state.history : [])
              setTab('build')
              setConfirmOpen(false)
              setConfirmForce(false)
              setConfirmPlan(null)
              setConfirmPlanLoading(false)
            } catch {}
          }
          notify('error', error.message || String(error))
        } finally {
          setStarting(false)
        }
      }, [sessionId, starting, confirmForce, notify])

      const handleCancel = useCallback(async () => {
        if (!sessionId || cancelRequested) return
        setCancelRequested(true)
        try {
          const data = await api('/cancel', { method: 'POST', body: { sessionId } })
          if (data.job && data.job.status !== 'running') {
            setJob(data.job)
            setCancelRequested(false)
          }
          notify('info', data.canceled ? '已请求取消，正在终止构建子进程…' : '当前没有正在运行的打包任务。')
        } catch (error) {
          setCancelRequested(false)
          notify('error', error.message || String(error))
        }
      }, [sessionId, cancelRequested, notify])

      const handleCopy = useCallback(async (text) => {
        if (!text) return
        try {
          await navigator.clipboard.writeText(text)
          notify('success', '已复制到剪贴板。')
        } catch {
          notify('error', '复制失败，请手动选择文本复制。')
        }
      }, [notify])

      const Header = h('div', { className: 'rk-header' },
        h('div', null,
          h('div', { className: 'rk-eyebrow' }, 'RELEASE KIT · 本地打包工作台'),
          h('h1', { className: 'rk-title' }, '打包发布台'),
          h('p', { className: 'rk-sub' }, '在当前工作区里修改打包配置、分析 Git 改动与工程结构，并一键构建生成补丁包。')),
        h('div', { className: 'rk-header-actions' },
          workspace ? h('span', { className: 'rk-workspace', title: workspace },
            h('span', { className: 'rk-ws-dot' }), shortPath(workspace)) : null,
          h('button', {
            type: 'button', className: 'rk-btn rk-btn-ghost', onClick: handleRefresh,
            disabled: phase !== 'ready' || refreshing || dirty || saving,
            title: dirty ? '有未保存的修改，请先保存或撤销后再刷新。' : '重新读取配置与任务状态，并刷新扫描和分析',
          }, refreshing ? '刷新中…' : '刷新')))

      if (phase === 'loading') {
        return h('div', { className: 'rk-view' },
          h('style', null, CSS),
          h('div', { className: 'rk-shell' },
            Header,
            h('div', { className: 'rk-card rk-center' },
              h('span', { className: 'rk-spinner' }),
              h('div', { className: 'rk-center-title' }, '正在读取工作区配置…'))))
      }

      if (phase === 'error') {
        return h('div', { className: 'rk-view' },
          h('style', null, CSS),
          h('div', { className: 'rk-shell' },
            Header,
            h('div', { className: 'rk-card rk-center' },
              h('div', { className: 'rk-center-title' }, '无法加载打包工作台'),
              h('div', { className: 'rk-alert rk-alert-error', style: { marginBottom: 0, textAlign: 'left' } },
                h('span', { className: 'rk-alert-icon' }, '!'), h('span', null, loadError)),
              h('button', { type: 'button', className: 'rk-btn rk-btn-primary', onClick: () => setReloadToken((n) => n + 1) }, '重试'))))
      }

      const badge = jobBadge(job)
      return h('div', { className: 'rk-view' },
        h('style', null, CSS),
        h('div', { className: 'rk-shell' },
          Header,
          h('div', { className: 'rk-toolbar' },
            h('div', { className: 'rk-tabs', role: 'tablist', 'aria-label': '打包工作台视图' },
              h('button', {
                type: 'button', role: 'tab', 'aria-selected': tab === 'config',
                className: 'rk-tab' + (tab === 'config' ? ' rk-tab-active' : ''),
                onClick: () => setTab('config'),
              }, '配置与工程'),
              h('button', {
                type: 'button', role: 'tab', 'aria-selected': tab === 'dev',
                className: 'rk-tab' + (tab === 'dev' ? ' rk-tab-active' : ''),
                onClick: () => setTab('dev'),
              }, '开发服务'),
              h('button', {
                type: 'button', role: 'tab', 'aria-selected': tab === 'build',
                className: 'rk-tab' + (tab === 'build' ? ' rk-tab-active' : ''),
                onClick: () => setTab('build'),
              }, '打包任务',
              job ? h('span', { className: 'rk-tab-count' }, job.status === 'running' ? '…' : (job.result && job.result.skipped ? '–' : (job.status === 'success' ? '✓' : '!'))) : null)),
            h(ToolchainBar, { toolchain, error: toolchainError })),
          tab === 'config'
            ? h(ConfigPanel, {
                draft, setDraft: updateDraft, dirty, saving, saveError, fieldErrors,
                onSave: handleSave, onReset: handleReset,
                projects, scan, onScan: () => { if (!dirty) void runScan() },
                plan, planState, onPlan: () => { if (!dirty) void runPlan() },
                onGoBuild: () => setTab('build'), onCopy: handleCopy,
              })
            : tab === 'dev'
            ? h(DevPanel, {
                data: devData, loading: devLoading, error: devError,
                drafts: devDrafts, dirty: devDirty, busy: devBusy,
                onChange: changeDevDraft, onSave: saveDevConfig,
                onAction: (role, action) => runDevAction(action, role),
                onAll: (action) => runDevAction(action, null), onCopy: handleCopy,
              })
            : h(BuildPanel, {
                job, history, plan, dirty, cancelRequested, starting, pollError,
                onOpenConfirm: handleOpenConfirm,
                onOpenForceConfirm: handleOpenForceConfirm,
                onCloseConfirm: closeConfirm,
                onConfirm: handleConfirmStart,
                onCancel: handleCancel, onCopy: handleCopy,
                onGoConfig: () => setTab('config'),
              }),
          h('div', { className: 'rk-foot' }, 'Release Kit v1.0.0 · 配置与任务仅在本机处理 · 构建在 Host 后台执行')),
        confirmOpen
          ? h(ConfirmModal, {
              plan: confirmForce ? confirmPlan : ((job && job.plan) ? job.plan : plan),
              force: confirmForce,
              planLoading: confirmPlanLoading,
              starting,
              onClose: closeConfirm,
              onConfirm: handleConfirmStart,
            })
          : null,
        toast
          ? h('div', { className: 'rk-toast rk-toast-' + toast.type, role: 'status' },
              h('span', { className: 'rk-alert-icon' }, toast.type === 'success' ? '✓' : (toast.type === 'error' ? '!' : 'i')),
              h('span', null, toast.message))
          : null)
    }

    exports.View = View

    // Poll the lightweight /overview endpoint for one session's workspace.
    // Used by both the composer banner and the session-row badge; the timer is
    // cleared and the in-flight request aborted on unmount to avoid leaks.
    function useOverview(sessionId, intervalMs) {
      const [data, setData] = useState(null)
      useEffect(() => {
        if (!sessionId) {
          setData(null)
          return undefined
        }
        let alive = true
        let controller = null
        const tick = async () => {
          controller = new AbortController()
          try {
            const result = await api('/overview?sessionId=' + encodeURIComponent(sessionId), { signal: controller.signal })
            if (alive) setData(result)
          } catch (error) {
            if (alive && !(error && error.name === 'AbortError')) setData(null)
          }
        }
        void tick()
        const timer = setInterval(tick, intervalMs)
        return () => {
          alive = false
          clearInterval(timer)
          try { controller && controller.abort() } catch {}
        }
      }, [sessionId, intervalMs])
      return data
    }

    // A service is "up" once its port accepts connections (ready), or once the
    // host gave up waiting (portUnknown / portUnreachable). Status alone is not
    // enough: the process can be alive while its port is still binding.
    function serviceUp(service) {
      return !!service
        && (service.ready === true || service.portUnknown === true || service.portUnreachable === true)
    }

    function serviceStateText(service) {
      if (!service) return ''
      if (service.portUnknown === true) return '已启动（端口未知）'
      if (service.portUnreachable === true) return '已启动（端口未响应）'
      if (service.ready === true) return '已启动'
      if (service.status === 'starting' || service.status === 'running') return '启动中…'
      return ''
    }

    function overviewActive(data) {
      if (!data) return false
      const services = data.services || {}
      const devActive = ['frontend', 'backend'].some((role) => {
        const service = services[role]
        return service && (service.status === 'running' || service.status === 'starting')
      })
      const building = !!(data.build && data.build.status === 'running')
      return devActive || building
    }

    // Full-width informational bar above the composer of the active session.
    // Shows a clickable frontend URL (opens the default browser) and the
    // backend port, plus a build-in-progress note when applicable.
    function DevStatusBanner(props) {
      ensureSlotCss()
      const sessionId = props.sessionId || ''
      const data = useOverview(sessionId, 4000)
      if (!overviewActive(data)) return null
      const services = data.services || {}
      const frontend = services.frontend
      const backend = services.backend
      const frontendOn = serviceUp(frontend)
      const backendOn = serviceUp(backend)
      const building = !!(data.build && data.build.status === 'running')
      const frontendPending = !frontendOn && frontend
        && (frontend.status === 'running' || frontend.status === 'starting')
      const backendPending = !backendOn && backend
        && (backend.status === 'running' || backend.status === 'starting')
      const anyPending = frontendPending || backendPending
      const anyWarn = [frontend, backend].some((service) => service
        && serviceUp(service)
        && (service.portUnknown === true || service.portUnreachable === true))
      const items = []
      if (frontendOn && frontend.url) {
        items.push(h('a', {
          key: 'fe', className: 'rk-banner-link', href: frontend.url,
          target: '_blank', rel: 'noopener noreferrer',
          title: '在默认浏览器打开前端',
        }, `前端 ${frontend.url}`))
      } else if (frontendOn) {
        items.push(h('span', { key: 'fe', className: 'rk-banner-item' },
          frontend.port
            ? `前端端口 ${frontend.port}${frontend.portUnreachable ? '（未响应）' : ''}`
            : '前端已启动'))
      } else if (frontendPending) {
        items.push(h('span', { key: 'fe', className: 'rk-banner-item' }, '前端启动中…'))
      }
      if (backendOn && backend.port) {
        items.push(h('span', { key: 'be', className: 'rk-banner-item' },
          `后端端口 ${backend.port}${backend.portUnreachable ? '（未响应）' : ''}`))
      } else if (backendOn) {
        items.push(h('span', { key: 'be', className: 'rk-banner-item' }, '后端已启动'))
      } else if (backendPending) {
        items.push(h('span', { key: 'be', className: 'rk-banner-item' }, '后端启动中…'))
      }
      if (building) {
        items.push(h('span', { key: 'build', className: 'rk-banner-item rk-banner-build' },
          `打包中${data.build.stage ? ` · ${STAGE_LABELS[data.build.stage] || data.build.stage}` : ''}`))
      }
      const children = [h('span', { key: 'label', className: 'rk-banner-label' },
        h('span', {
          className: 'rk-banner-dot' + (anyPending ? ' rk-dot-pending' : (anyWarn ? ' rk-dot-warn' : '')),
        }), '开发服务')]
      items.forEach((item, index) => {
        if (index > 0) children.push(h('span', { key: `sep${index}`, className: 'rk-banner-sep' }, '·'))
        children.push(item)
      })
      return h('div', { className: 'rk-slot rk-banner' }, children)
    }

    // Small trailing badge on each session row: a green dot when that
    // session's workspace has a live dev service, an amber dot while packaging.
    function SessionDevBadge(props) {
      ensureSlotCss()
      const sessionId = props.sessionId || ''
      const data = useOverview(sessionId, 6000)
      if (!overviewActive(data)) return null
      const services = data.services || {}
      const running = ['frontend', 'backend'].filter((role) => serviceUp(services[role]))
      const building = !!(data.build && data.build.status === 'running')
      const parts = []
      if (running.length) {
        const detail = running.map((role) => {
          const service = services[role]
          const port = service.port ? ` :${service.port}` : ''
          const flag = service.portUnreachable ? '（未响应）' : (service.portUnknown ? '（端口未知）' : '')
          return `${role === 'frontend' ? '前端' : '后端'}${port}${flag}`
        }).join('，')
        parts.push(`开发服务运行中 · ${detail}`)
      }
      if (building) parts.push('正在打包')
      const title = parts.join('；')
      return h('span', { className: 'rk-slot rk-row-badge', title },
        running.length
          ? h('span', { className: 'rk-badge-mini rk-mini-dev' }, '●')
          : null,
        building
          ? h('span', { className: 'rk-badge-mini rk-mini-build' }, '●')
          : null)
    }

    exports.apply = function apply(ctx) {
      ctx.slots.inject('conversation.view', () => ctx.slots.register({
        name: 'conversation.view',
        id: 'release-kit',
        order: 30,
        label: () => '打包发布',
        inject: (sessionId) => ({ sessionId }),
      }, View))
      ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
        name: 'conversation.composer.dock',
        id: 'release-kit-dev-status',
        order: 20,
        label: () => '开发服务状态',
        inject: (sessionId) => ({ sessionId }),
      }, DevStatusBanner))
      ctx.slots.inject('sidebar.session.row.trailing', () => ctx.slots.register({
        name: 'sidebar.session.row.trailing',
        id: 'release-kit-dev-badge',
        order: 20,
        label: () => '开发服务状态',
        inject: () => ({}),
      }, SessionDevBadge))
    }
    exports.inject = ['slots']
    return module.exports
  },
})
