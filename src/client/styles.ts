/**
 * Precision Native Telemetry CSS — styled exclusively via DSH `--dsw-*` semantic
 * tokens with clean local fallbacks inside `.dsr-root`.
 *
 * Design discipline:
 * - Zero `@keyframes` or continuous animations (instant, calm telemetry feel).
 * - Full `prefers-reduced-motion: reduce` support.
 * - Automatic adaptation to DSH Light, DSH Dark, and community skins.
 * - Tabular numerals (`font-variant-numeric: tabular-nums`) on all metrics.
 * - Container queries on `.dsr-root` for seamless desktop, split-pane & narrow views.
 */
export const PRECISION_CSS = `
.dsr-root {
  --dsr-bg: var(--dsw-alias-bg-base, #ffffff);
  --dsr-surface: var(--dsw-alias-bg-layer-1, var(--dsw-alias-card-fill, #f8f9fb));
  --dsr-surface-2: var(--dsw-alias-bg-layer-2, #f1f3f7);
  --dsr-surface-hover: var(--dsw-alias-card-fill-hover, var(--dsw-alias-bg-layer-2, #eef1f6));
  --dsr-border: var(--dsw-alias-border-l2, rgba(127, 136, 154, 0.22));
  --dsr-border-strong: var(--dsw-alias-border-l3, rgba(127, 136, 154, 0.36));
  --dsr-text: var(--dsw-alias-label-primary, inherit);
  --dsr-text-2: var(--dsw-alias-label-secondary, rgba(127, 136, 154, 0.9));
  --dsr-text-3: var(--dsw-alias-label-tertiary, rgba(127, 136, 154, 0.72));
  --dsr-brand: var(--dsw-alias-brand-primary, #3b82f6);
  --dsr-brand-soft: color-mix(in srgb, var(--dsr-brand) 12%, transparent);
  --dsr-ok: var(--dsw-alias-state-success-primary, #16a34a);
  --dsr-ok-soft: color-mix(in srgb, var(--dsr-ok) 12%, transparent);
  --dsr-warn: var(--dsw-alias-state-warn-primary, #d97706);
  --dsr-warn-soft: color-mix(in srgb, var(--dsr-warn) 13%, transparent);
  --dsr-danger: var(--dsw-alias-state-error-primary, #dc2626);
  --dsr-danger-soft: color-mix(in srgb, var(--dsr-danger) 12%, transparent);
  --dsr-info: var(--dsw-alias-state-business-primary, #7c3aed);
  --dsr-info-soft: color-mix(in srgb, var(--dsr-info) 12%, transparent);
  --dsr-radius-sm: 6px;
  --dsr-radius: 10px;
  --dsr-radius-lg: 12px;
  --dsr-mono: ui-monospace, "JetBrains Mono", SFMono-Regular, Menlo, Consolas, monospace;
  --dsr-sans: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", "PingFang SC", sans-serif);

  container-type: inline-size;
  font-family: var(--dsr-sans);
  color: var(--dsr-text);
  background: var(--dsr-bg);
  min-height: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  font-size: 13px;
  line-height: 1.48;
  box-sizing: border-box;
}
.dsr-root *, .dsr-root *::before, .dsr-root *::after { box-sizing: border-box; }

/* Top Precision Header */
.dsr-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 20px;
  border-bottom: 1px solid var(--dsr-border);
  background: var(--dsr-bg);
  flex-shrink: 0;
  flex-wrap: wrap;
}
.dsr-brand-group { display: flex; align-items: center; gap: 14px; min-width: 0; }
.dsr-title-wrap { display: flex; align-items: baseline; gap: 8px; }
.dsr-title { margin: 0; font-size: 15px; font-weight: 650; letter-spacing: -0.015em; }
.dsr-version { font-family: var(--dsr-mono); font-size: 11px; color: var(--dsr-text-3); }

/* Segmented Nav */
.dsr-nav {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: 8px;
  background: var(--dsr-surface);
  border: 1px solid var(--dsr-border);
}
.dsr-nav-item {
  border: none;
  background: transparent;
  color: var(--dsr-text-2);
  font-size: 12.5px;
  font-weight: 500;
  padding: 4px 11px;
  border-radius: 6px;
  cursor: pointer;
  transition: background 140ms ease, color 140ms ease;
}
.dsr-nav-item:hover { color: var(--dsr-text); background: var(--dsr-surface-hover); }
.dsr-nav-item.is-active {
  background: var(--dsr-bg);
  color: var(--dsr-text);
  font-weight: 600;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
}

.dsr-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

/* Live Pill */
.dsr-live-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--dsr-text-2);
  padding: 3px 9px;
  border-radius: 999px;
  background: var(--dsr-surface);
  border: 1px solid var(--dsr-border);
}
.dsr-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--dsr-text-3); }
.dsr-dot.is-live { background: var(--dsr-ok); }
.dsr-dot.is-busy { background: var(--dsr-warn); }

/* Scrollable Workspace Body */
.dsr-body {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: 20px 24px 48px;
}
.dsr-container { max-width: 1360px; margin: 0 auto; display: flex; flex-direction: column; gap: 18px; }

/* Buttons & Inputs */
.dsr-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border-radius: var(--dsr-radius-sm);
  border: 1px solid var(--dsr-border);
  background: var(--dsr-surface);
  color: var(--dsr-text);
  font-size: 12.5px;
  font-weight: 500;
  padding: 5px 10px;
  cursor: pointer;
  transition: background 140ms ease, border-color 140ms ease;
  white-space: nowrap;
}
.dsr-btn:hover:not(:disabled) { background: var(--dsr-surface-hover); border-color: var(--dsr-border-strong); }
.dsr-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.dsr-btn-primary {
  background: var(--dsr-brand);
  border-color: var(--dsr-brand);
  color: #ffffff;
}
.dsr-btn-primary:hover:not(:disabled) { filter: brightness(1.06); background: var(--dsr-brand); }
.dsr-btn-ghost { background: transparent; border-color: transparent; color: var(--dsr-text-2); }
.dsr-btn-ghost:hover:not(:disabled) { background: var(--dsr-surface); color: var(--dsr-text); }

.dsr-input, .dsr-select {
  height: 30px;
  border-radius: var(--dsr-radius-sm);
  border: 1px solid var(--dsr-border);
  background: var(--dsr-bg);
  color: var(--dsr-text);
  padding: 0 10px;
  font-size: 12.5px;
  outline: none;
}
.dsr-input:focus, .dsr-select:focus { border-color: var(--dsr-brand); }

.dsr-kbd {
  font-family: var(--dsr-mono);
  font-size: 10.5px;
  padding: 1px 5px;
  border-radius: 4px;
  border: 1px solid var(--dsr-border);
  color: var(--dsr-text-3);
  background: var(--dsr-bg);
}

/* KPI Grid */
.dsr-kpi-grid {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 12px;
}
.dsr-kpi {
  background: var(--dsr-surface);
  border: 1px solid var(--dsr-border);
  border-radius: var(--dsr-radius);
  padding: 13px 15px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.dsr-kpi-label { font-size: 11.5px; color: var(--dsr-text-2); display: flex; justify-content: space-between; align-items: center; gap: 6px; }
.dsr-kpi-val {
  font-size: 23px;
  font-weight: 650;
  font-family: var(--dsr-mono);
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.02em;
}
.dsr-kpi-sub { font-size: 11.5px; color: var(--dsr-text-3); font-variant-numeric: tabular-nums; }

/* Cards & Grid */
.dsr-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.dsr-grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
.dsr-card {
  background: var(--dsr-surface);
  border: 1px solid var(--dsr-border);
  border-radius: var(--dsr-radius-lg);
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}
.dsr-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.dsr-card-title { margin: 0; font-size: 13.5px; font-weight: 600; letter-spacing: -0.01em; }
.dsr-muted { color: var(--dsr-text-2); font-size: 12px; margin: 0; }

/* Tags & Evidence */
.dsr-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1.5px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 550;
  white-space: nowrap;
  border: 1px solid transparent;
}
.dsr-tag-neutral { background: var(--dsr-surface-2); color: var(--dsr-text-2); border-color: var(--dsr-border); }
.dsr-tag-brand { background: var(--dsr-brand-soft); color: var(--dsr-brand); }
.dsr-tag-success { background: var(--dsr-ok-soft); color: var(--dsr-ok); }
.dsr-tag-warn { background: var(--dsr-warn-soft); color: var(--dsr-warn); }
.dsr-tag-danger { background: var(--dsr-danger-soft); color: var(--dsr-danger); }
.dsr-tag-info { background: var(--dsr-info-soft); color: var(--dsr-info); }

.dsr-evidence {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 10.5px;
  font-weight: 550;
  border: 1px solid var(--dsr-border);
  color: var(--dsr-text-2);
  background: var(--dsr-bg);
}
.dsr-evidence[data-kind="fact"] { color: var(--dsr-ok); border-color: color-mix(in srgb, var(--dsr-ok) 35%, transparent); background: var(--dsr-ok-soft); }
.dsr-evidence[data-kind="association"] { color: var(--dsr-brand); border-color: color-mix(in srgb, var(--dsr-brand) 35%, transparent); background: var(--dsr-brand-soft); }
.dsr-evidence[data-kind="inference"] { color: var(--dsr-warn); border-color: color-mix(in srgb, var(--dsr-warn) 35%, transparent); background: var(--dsr-warn-soft); }
.dsr-evidence[data-kind="estimate"] { color: var(--dsr-info); border-color: color-mix(in srgb, var(--dsr-info) 35%, transparent); background: var(--dsr-info-soft); }
.dsr-evidence[data-kind="missing"] { color: var(--dsr-text-3); background: var(--dsr-surface-2); }

/* Tables */
.dsr-table-wrap { overflow: auto; width: 100%; }
.dsr-table-wrap:focus-visible { outline: 2px solid var(--dsr-brand); outline-offset: 2px; }
.dsr-table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 12.5px; }
.dsr-table th {
  text-align: left;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: var(--dsr-text-3);
  padding: 8px 10px;
  border-bottom: 1px solid var(--dsr-border);
  white-space: nowrap;
}
.dsr-table thead th { position: sticky; inset-block-start: 0; z-index: 1; background: var(--dsr-surface); }
.dsr-table td, .dsr-table tbody th {
  padding: 9px 10px;
  border-bottom: 1px solid var(--dsr-border);
  vertical-align: middle;
}
.dsr-table tbody th { font-size: 12.5px; text-transform: none; letter-spacing: normal; color: var(--dsr-text); }
.dsr-table tr:last-child td, .dsr-table tr:last-child th { border-bottom: none; }
.dsr-cell-description { max-width: 360px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 400; }
.dsr-cell-meta { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: 4px; }
.dsr-table tbody tr:hover { background: var(--dsr-surface-hover); }
.dsr-num { text-align: right; font-family: var(--dsr-mono); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dsr-link {
  background: none;
  border: none;
  padding: 0;
  color: var(--dsr-brand);
  font-weight: 550;
  cursor: pointer;
  text-align: left;
  font-size: inherit;
}
.dsr-link:hover { text-decoration: underline; }
.dsr-mono { font-family: var(--dsr-mono); font-size: 12px; }

/* Toolbar & Filter Pills */
.dsr-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.dsr-check-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--dsr-border);
  background: var(--dsr-surface);
  cursor: pointer;
  user-select: none;
}

/* Progress / Rate Bar */
.dsr-meter {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 110px;
}
.dsr-meter-track {
  width: 56px;
  height: 6px;
  border-radius: 999px;
  background: var(--dsr-surface-2);
  overflow: hidden;
  flex-shrink: 0;
}
.dsr-meter-fill { height: 100%; border-radius: 999px; background: var(--dsr-brand); }
.dsr-meter-fill.is-danger { background: var(--dsr-danger); }
.dsr-meter-fill.is-ok { background: var(--dsr-ok); }

/* Notice / Banner */
.dsr-banner {
  padding: 10px 14px;
  border-radius: var(--dsr-radius);
  border: 1px solid color-mix(in srgb, var(--dsr-warn) 35%, transparent);
  background: var(--dsr-warn-soft);
  color: var(--dsr-text);
  font-size: 12.5px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

/* Timeline & Swimlane */
.dsr-timeline { display: flex; flex-direction: column; gap: 6px; }
.dsr-tl-row {
  display: grid;
  grid-template-columns: 62px 88px 1fr auto;
  align-items: center;
  gap: 10px;
  padding: 7px 10px;
  border-radius: var(--dsr-radius-sm);
  background: var(--dsr-bg);
  border: 1px solid var(--dsr-border);
}

/* Diff Block */
.dsr-diff-box {
  font-family: var(--dsr-mono);
  font-size: 11.5px;
  border: 1px solid var(--dsr-border);
  border-radius: var(--dsr-radius-sm);
  overflow: hidden;
}
.dsr-diff-del { background: var(--dsr-danger-soft); padding: 6px 10px; border-bottom: 1px solid var(--dsr-border); white-space: pre-wrap; word-break: break-word; }
.dsr-diff-add { background: var(--dsr-ok-soft); padding: 6px 10px; white-space: pre-wrap; word-break: break-word; }

/* Switch */
.dsr-switch {
  width: 36px;
  height: 20px;
  border-radius: 999px;
  border: 1px solid var(--dsr-border-strong);
  background: var(--dsr-surface-2);
  padding: 2px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  transition: background 140ms ease;
}
.dsr-switch.is-on { background: var(--dsr-brand); border-color: var(--dsr-brand); justify-content: flex-end; }
.dsr-switch-thumb { width: 14px; height: 14px; border-radius: 50%; background: #ffffff; box-shadow: 0 1px 2px rgba(0,0,0,0.2); }

/* Modal & Command Palette */
.dsr-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(10, 14, 22, 0.48);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 10vh;
  z-index: 9999;
}
.dsr-modal {
  width: min(620px, 92vw);
  max-height: 76vh;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  background: var(--dsr-bg);
  border: 1px solid var(--dsr-border-strong);
  border-radius: var(--dsr-radius-lg);
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.28);
}
.dsr-modal-head { padding: 14px 16px; border-bottom: 1px solid var(--dsr-border); display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.dsr-modal-body { padding: 14px 16px; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; }
.dsr-palette-item {
  width: 100%;
  text-align: left;
  border: none;
  background: transparent;
  color: var(--dsr-text);
  padding: 8px 10px;
  border-radius: var(--dsr-radius-sm);
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  cursor: pointer;
}
.dsr-palette-item:hover { background: var(--dsr-surface-hover); }

/* Right Sidebar Companion & Session Panel Card */
.dsr-sidebar {
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  font-size: 12.5px;
  color: var(--dsr-text);
}
.dsr-sidebar-kpis { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.dsr-mini-kpi { padding: 8px 10px; border-radius: var(--dsr-radius-sm); background: var(--dsr-surface); border: 1px solid var(--dsr-border); }
.dsr-mini-kpi .v { font-family: var(--dsr-mono); font-size: 16px; font-weight: 650; }
.dsr-mini-kpi .k { font-size: 11px; color: var(--dsr-text-2); }

/* Config Row */
.dsr-config-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 14px;
  padding: 10px 0;
  border-bottom: 1px solid var(--dsr-border);
}
.dsr-config-row:last-child { border-bottom: none; }

/* Responsive Container Queries */
@container (max-width: 1080px) {
  .dsr-kpi-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .dsr-grid-2, .dsr-grid-3 { grid-template-columns: 1fr; }
}
@container (max-width: 640px) {
  .dsr-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dsr-body { padding: 14px 12px 32px; }
  .dsr-tl-row { grid-template-columns: 50px 76px 1fr; }
}

@media (prefers-reduced-motion: reduce) {
  .dsr-root * { transition: none !important; scroll-behavior: auto !important; }
}
`
