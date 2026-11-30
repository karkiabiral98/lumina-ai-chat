'use strict';
/**
 * WCAG 2.1 contrast ratio checker for Lumina tokens.
 * Usage: node tests/tools/check-contrast.js
 * Reads token values from public/tokens.css, computes ratios, prints table.
 * Exits non-zero if any required pair fails (body ≥ 4.5:1, UI/large ≥ 3:1).
 */

const fs = require('fs');
const path = require('path');

function hexToRgb(hex) {
  const s = hex.trim().replace(/^#/, '');
  if (s.length === 3) {
    return s.split('').map(c => parseInt(c + c, 16));
  }
  const m = s.match(/^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return null;
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

function rgbToLuminance(r, g, b) {
  const toLin = c => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
}

function contrastRatio(fgHex, bgHex) {
  const fg = hexToRgb(fgHex);
  const bg = hexToRgb(bgHex);
  if (!fg || !bg) return null;
  const L1 = rgbToLuminance(...fg);
  const L2 = rgbToLuminance(...bg);
  const lighter = Math.max(L1, L2);
  const darker = Math.min(L1, L2);
  return (lighter + 0.05) / (darker + 0.05);
}

function parseTokens(css) {
  const tokens = {};
  const re = /--([\w-]+):\s*([^;]+);/g;
  let m;
  while ((m = re.exec(css)) !== null) {
    tokens[m[1]] = m[2].trim();
  }
  return tokens;
}

function extractThemeBlock(css, selector) {
  const start = css.indexOf(selector);
  if (start === -1) return '';
  const open = css.indexOf('{', start);
  if (open === -1) return '';
  let depth = 1;
  let i = open + 1;
  for (; i < css.length && depth > 0; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}') depth--;
  }
  return css.slice(open + 1, i - 1);
}

function main() {
  const cssPath = path.join(__dirname, '..', '..', 'public', 'tokens.css');
  const css = fs.readFileSync(cssPath, 'utf8');

  // :root (light)
  const lightTokens = parseTokens(extractThemeBlock(css, ':root'));
  // [data-theme="dark"]
  const darkTokens = parseTokens(extractThemeBlock(css, '[data-theme="dark"]'));

  // Alias resolution
  function resolve(tokenObj, name) {
    const val = tokenObj[name];
    if (!val) return null;
    if (val.startsWith('var(--')) {
      const inner = val.match(/var\(--([\w-]+)\)/);
      return inner ? resolve(tokenObj, inner[1]) : val;
    }
    return val;
  }

  // Blend a foreground over a background (used for color-mix(..., transparent)).
  // fgHex/bgHex are '#rrggbb'; alpha 0..1. Returns '#rrggbb'.
  function blendOver(fgHex, bgHex, alpha) {
    const f = hexToRgb(fgHex);
    const b = hexToRgb(bgHex);
    if (!f || !b) return null;
    const out = f.map((v, i) => Math.round(v * alpha + b[i] * (1 - alpha)));
    return '#' + out.map(v => v.toString(16).padStart(2, '0')).join('');
  }

  // Resolve a token to a usable hex, expanding color-mix(in srgb, var(--x) P%, transparent)
  // into the hex it effectively renders as when painted over bgHex.
  function toEffectiveHex(tokenObj, name, bgHex) {
    const raw = resolve(tokenObj, name);
    if (!raw) return null;
    const cm = raw.match(/^color-mix\(in srgb,\s*var\(--([\w-]+)\)\s*(\d+(?:\.\d+)?)%\s*,\s*transparent\)$/i);
    if (cm) {
      const baseHex = resolve(tokenObj, cm[1]);
      const alpha = parseFloat(cm[2]) / 100;
      return blendOver(baseHex, bgHex, alpha);
    }
    return hexToRgb(raw) ? raw : null;
  }

  const pairs = [
    // [label, fgToken, bgToken, minRatio, theme]
    ['text on bg (body)', 'color-text', 'color-bg', 4.5, 'light'],
    ['text on surface', 'color-text', 'color-surface', 4.5, 'light'],
    ['muted on bg', 'color-text-muted', 'color-bg', 3, 'light'],
    ['muted on sidebar', 'color-text-muted', 'color-sidebar', 3, 'light'],
    ['send icon on button', 'color-btn-text', 'color-btn-bg', 3, 'light'],
    ['brand on bg', 'brand', 'color-bg', 3, 'light'],
    ['brand on surface', 'brand', 'color-surface', 3, 'light'],
    ['placeholder on surface', 'color-text-muted', 'color-surface', 3, 'light'],
    ['focus ring on bg', 'focus-ring-color', 'color-bg', 3, 'light'],

    // B6 syntax highlight tokens (code blocks now paint var(--surface))
    ['code keyword (light)', 'code-keyword', 'color-surface', 4.5, 'light'],
    ['code string (light)', 'code-string', 'color-surface', 4.5, 'light'],
    ['code number (light)', 'code-number', 'color-surface', 4.5, 'light'],
    ['code comment (light)', 'code-comment', 'color-surface', 4.5, 'light'],
    ['code fn (light)', 'code-fn', 'color-surface', 4.5, 'light'],
    ['code title (light)', 'code-title', 'color-surface', 4.5, 'light'],

    ['text on bg (body)', 'color-text', 'color-bg', 4.5, 'dark'],
    ['text on surface', 'color-text', 'color-surface', 4.5, 'dark'],
    ['muted on bg', 'color-text-muted', 'color-bg', 3, 'dark'],
    ['muted on sidebar', 'color-text-muted', 'color-sidebar', 3, 'dark'],
    ['send icon on button', 'color-btn-text', 'color-btn-bg', 3, 'dark'],
    ['brand on bg', 'brand', 'color-bg', 3, 'dark'],
    ['brand on surface', 'brand', 'color-surface', 3, 'dark'],
    ['placeholder on surface', 'color-text-muted', 'color-surface', 3, 'dark'],
    ['focus ring on bg', 'focus-ring-color', 'color-bg', 3, 'dark'],

    // B6 syntax highlight tokens (code blocks now paint var(--surface); dark surface == #1A1A1A)
    ['code keyword (dark)', 'code-keyword', 'color-surface', 4.5, 'dark'],
    ['code string (dark)', 'code-string', 'color-surface', 4.5, 'dark'],
    ['code number (dark)', 'code-number', 'color-surface', 4.5, 'dark'],
    ['code comment (dark)', 'code-comment', 'color-surface', 4.5, 'dark'],
    ['code fn (dark)', 'code-fn', 'color-surface', 4.5, 'dark'],
    ['code title (dark)', 'code-title', 'color-surface', 4.5, 'dark'],
  ];

  let anyFail = false;
  console.log('\nWCAG 2.1 Contrast Ratios\n');
  console.log('Theme      | Pair                        | FG              | BG              | Ratio  | Req  | Pass');
  console.log('-----------|-----------------------------|-----------------|-----------------|--------|------|-----');

  for (const [label, fgTok, bgTok, minRatio, theme] of pairs) {
    const tokens = theme === 'light' ? lightTokens : darkTokens;
    const bg = resolve(tokens, bgTok);
    const fg = toEffectiveHex(tokens, fgTok, bg);
    if (!fg || !bg) {
      console.log(`${theme.padEnd(10)} | ${label.padEnd(29)} | ${'MISSING'.padEnd(15)} | ${'MISSING'.padEnd(15)} | N/A    | ${minRatio.toFixed(1).padStart(4)} | ❌`);
      anyFail = true;
      continue;
    }
    const ratio = contrastRatio(fg, bg);
    const pass = ratio !== null && ratio >= minRatio - 1e-9;
    if (!pass) anyFail = true;
    const fgShown = fg === resolve(tokens, fgTok) ? fg : `${fg} (blended)`;
    console.log(`${theme.padEnd(10)} | ${label.padEnd(29)} | ${fgShown.padEnd(15)} | ${bg.padEnd(15)} | ${ratio ? ratio.toFixed(2).padStart(6) : 'N/A'.padStart(6)} | ${minRatio.toFixed(1).padStart(4)} | ${pass ? '✅' : '❌'}`);
  }

  console.log('');
  if (anyFail) {
    console.log('❌ Some contrast requirements not met.');
    process.exit(1);
  } else {
    console.log('✅ All contrast requirements met.');
    process.exit(0);
  }
}

main();