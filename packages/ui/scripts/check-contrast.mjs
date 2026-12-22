#!/usr/bin/env node
/**
 * Checks the colour pairings the components use against WCAG 2.2 AA, in the
 * light and dark themes, by reading the tokens straight from tokens.css.
 *
 * Text needs 4.5:1 (1.4.3). Borders, focus rings and other non-text UI need
 * 3:1 (1.4.11). Exits with status 1 if any pairing fails.
 */
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const TOKENS = fileURLToPath(new URL('../src/styles/tokens.css', import.meta.url));

/** [foreground, background, minimum ratio, what it is] */
const PAIRS = [
  ['--cw-fg', '--cw-bg', 4.5, 'body text on the page'],
  ['--cw-fg', '--cw-surface', 4.5, 'body text on a card'],
  ['--cw-fg', '--cw-surface-raised', 4.5, 'body text in a dialog'],
  ['--cw-fg', '--cw-surface-hover', 4.5, 'text on a hovered row'],
  ['--cw-fg', '--cw-surface-pressed', 4.5, 'text on a pressed row'],
  ['--cw-fg-muted', '--cw-bg', 4.5, 'secondary text on the page'],
  ['--cw-fg-muted', '--cw-surface', 4.5, 'secondary text on a card'],
  ['--cw-fg-muted', '--cw-surface-raised', 4.5, 'secondary text in a dialog'],
  ['--cw-fg-muted', '--cw-surface-sunken', 4.5, 'secondary text in a sunken area'],
  ['--cw-brand-on-accent', '--cw-brand-accent', 4.5, 'primary button label'],
  ['--cw-brand-on-accent', '--cw-brand-accent-hover', 4.5, 'primary button label, hovered'],
  ['--cw-brand-on-accent', '--cw-brand-accent-pressed', 4.5, 'primary button label, pressed'],
  ['--cw-brand-accent-text', '--cw-surface', 4.5, 'accent text on a card'],
  ['--cw-brand-accent-text', '--cw-bg', 4.5, 'accent text on the page'],
  ['--cw-brand-accent-text', '--cw-brand-accent-subtle', 4.5, 'accent badge'],
  ['--cw-success-text', '--cw-success-subtle', 4.5, 'success badge'],
  ['--cw-success-text', '--cw-surface', 4.5, 'success text on a card'],
  ['--cw-warning-text', '--cw-warning-subtle', 4.5, 'warning badge'],
  ['--cw-warning-text', '--cw-surface', 4.5, 'warning text on a card'],
  ['--cw-danger-text', '--cw-danger-subtle', 4.5, 'danger badge'],
  ['--cw-danger-text', '--cw-surface', 4.5, 'error message on a card'],
  ['--cw-info-text', '--cw-info-subtle', 4.5, 'info badge'],
  ['--cw-on-danger', '--cw-danger-solid', 4.5, 'destructive button label'],
  ['--cw-on-danger', '--cw-danger-solid-hover', 4.5, 'destructive button label, hovered'],
  ['--cw-border-strong', '--cw-surface', 3, 'input outline on a card'],
  ['--cw-border-strong', '--cw-bg', 3, 'input outline on the page'],
  ['--cw-brand-accent', '--cw-bg', 3, 'focus ring on the page'],
  ['--cw-brand-accent', '--cw-surface', 3, 'focus ring on a card'],
  ['--cw-brand-accent', '--cw-surface', 3, 'selected switch or checkbox on a card'],
  ['--cw-success-solid', '--cw-surface', 3, 'success icon on a card'],
  ['--cw-warning-solid', '--cw-surface', 3, 'warning icon on a card'],
  ['--cw-danger-solid', '--cw-surface', 3, 'danger icon on a card']
];

/** Reads every custom property declared in the first :root block. */
function parseRoot(css) {
  const start = css.indexOf(':root {');
  if(start === -1) {
    throw new Error('No ":root {" block in tokens.css.');
  }
  let depth = 0;
  let end = start;
  for(let i = css.indexOf('{', start); i < css.length; i++) {
    if(css[i] === '{') {
      depth++;
    } else if(css[i] === '}' && --depth === 0) {
      end = i;
      break;
    }
  }
  const body = css.slice(start, end).replace(/\/\*[\s\S]*?\*\//g, '');
  const vars = new Map();
  for(const match of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    vars.set(match[1], match[2].trim().replace(/\s+/g, ' '));
  }
  return vars;
}

/** Splits "a, b" at the top-level comma. */
function splitArgs(text) {
  let depth = 0;
  for(let i = 0; i < text.length; i++) {
    if(text[i] === '(') {
      depth++;
    } else if(text[i] === ')') {
      depth--;
    } else if(text[i] === ',' && depth === 0) {
      return [text.slice(0, i).trim(), text.slice(i + 1).trim()];
    }
  }
  throw new Error(`Expected two arguments in "${text}".`);
}

/** Resolves a token to a hex colour for one theme (0 = light, 1 = dark). */
function resolve(vars, value, theme, seen = new Set()) {
  value = value.trim();
  const ld = value.match(/^light-dark\(([\s\S]*)\)$/);
  if(ld) {
    return resolve(vars, splitArgs(ld[1])[theme], theme, seen);
  }
  const ref = value.match(/^var\((--[\w-]+)\)$/);
  if(ref) {
    const name = ref[1];
    if(seen.has(name)) {
      throw new Error(`Circular reference through ${name}.`);
    }
    if(!vars.has(name)) {
      throw new Error(`Unknown token ${name}.`);
    }
    return resolve(vars, vars.get(name), theme, new Set([...seen, name]));
  }
  if(/^#[0-9a-f]{6}$/i.test(value)) {
    return value.toLowerCase();
  }
  throw new Error(`Cannot resolve "${value}" to a hex colour.`);
}

function luminance(hex) {
  const channels = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map(c =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const vars = parseRoot(readFileSync(TOKENS, 'utf8'));
let failures = 0;

for(const [theme, label] of [[0, 'light'], [1, 'dark']]) {
  console.log(`\n${label} theme`);
  for(const [fg, bg, min, what] of PAIRS) {
    const fgHex = resolve(vars, `var(${fg})`, theme);
    const bgHex = resolve(vars, `var(${bg})`, theme);
    const r = ratio(fgHex, bgHex);
    const ok = r >= min;
    if(!ok) {
      failures++;
    }
    console.log(
      `  ${ok ? 'pass' : 'FAIL'}  ${r.toFixed(2).padStart(5)}:1 (min ${min})  ` +
      `${what}: ${fg} ${fgHex} on ${bg} ${bgHex}`);
  }
}

console.log(failures ? `\n${failures} pairing(s) fail WCAG AA.` :
  '\nAll pairings meet WCAG AA.');
process.exit(failures ? 1 : 0);
