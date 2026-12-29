// Host palettes cross the native bridge as data, never executable CSS.
// When embedded elsewhere, the surrounding document's tokens / color scheme win.
(() => {
  'use strict';
  let palette;
  try { palette = JSON.parse(window.SettingsHost?.theme?.() || '{}'); }
  catch { return; }
  if (!palette || typeof palette !== 'object') return;
  const root = document.documentElement;
  if (palette.mode === 'dark' || palette.mode === 'light') root.dataset.agentMode = palette.mode;
  for (const key of ['background','panel','raised','line','text','muted','accent','onAccent']) {
    if (typeof palette[key] === 'string' && /^#[0-9a-f]{6}$/i.test(palette[key])) {
      root.style.setProperty('--agent-' + key, palette[key]);
    }
  }
})();
