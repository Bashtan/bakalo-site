import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const html   = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'index.html'), 'utf8');
const css    = html.match(/<style>([\s\S]*?)<\/style>/)[1].replace(/\/\*[\s\S]*?\*\//g, '');
const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1];
const markup = html.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<script>[\s\S]*?<\/script>/g, '');
const ids    = new Set([...markup.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));

// Body of the first block whose header contains `needle` (handles nested braces)
function block(needle, from = 0) {
  const at = css.indexOf(needle, from);
  if (at < 0) return '';
  let depth = 0, i = css.indexOf('{', at);
  const start = i;
  do { depth += css[i] === '{' ? 1 : css[i] === '}' ? -1 : 0; i++; } while (depth);
  return css.slice(start + 1, i - 1);
}

describe('logo + hidden admin login', () => {
  const logo = markup.match(/<nav[\s\S]*?<img src="data:image\/png;base64,([A-Za-z0-9+/=]+)" alt="Bakalo"/);

  test('is the original image, byte for byte', () => {
    expect(createHash('sha256').update(Buffer.from(logo[1], 'base64')).digest('hex')).toBe('bbc10fa99b52a034a9df5b6b3eae97b38450752b2c4945ec0578503c43682d40');
    expect(css).toMatch(/\.nav-logo-wrap img \{[^}]*border-radius: 12px/);
  });

  test('triple-click is bound to it', () => {
    expect(script).toContain("document.querySelector('nav a img')");
    expect(script).toMatch(/logoClicks >= 3[\s\S]{0,80}openAuthModal\(\)/);
  });
});

describe('wiring', () => {
  test('every element the script looks up by id exists in the markup', () => {
    const wanted = [...script.matchAll(/(?:\$|getElementById|setupTabs)\('([\w-]+)'/g)].map(m => m[1]);
    expect(wanted.length).toBeGreaterThan(60);
    expect([...new Set(wanted)].filter(id => !ids.has(id))).toEqual([]);
  });

  test('every in-page link has a destination', () => {
    const anchors = [...markup.matchAll(/href="#([^"]*)"/g)].map(m => m[1]);
    expect(anchors.filter(a => !ids.has(a))).toEqual([]);
  });

  test('every inline handler calls a function that exists', () => {
    const fns = [...html.matchAll(/on(?:click|input|change)="(\w+)\(/g)].map(m => m[1]);
    for (const fn of new Set(fns)) expect(script, fn).toMatch(new RegExp(`(?:function|const) ${fn}\\b`));
  });

  test('ids are unique', () => {
    const all = [...markup.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
    expect(all.filter((id, i) => all.indexOf(id) !== i)).toEqual([]);
  });

  test('links that open a new tab do not expose the opener', () => {
    const blank = [...html.matchAll(/<a\b[^>]*target="_blank"[^>]*>/g)].map(m => m[0]);
    expect(blank.filter(a => !/rel="noopener"/.test(a))).toEqual([]);
  });

  test('no framework or render-blocking script', () => {
    expect([...markup.matchAll(/<script[^>]+src=/g)]).toHaveLength(0);
    expect(html).not.toMatch(/tailwind|react(?:-dom)?(?:\.production)?(?:\.min)?\.js|vue(?:\.global)?\.js/i);
  });
});

describe('public copy', () => {
  test('no visa-petition labels anywhere a visitor or search engine can read', () => {
    const visible = markup.replace(/<img[^>]+>/g, '');            // markup incl. meta tags, nav, headings, aria-labels
    const strings = script.match(/`[^`]*`|'[^'\n]*'|"[^"\n]*"/g).join(' ');  // text the script renders
    for (const label of [/EB-?2/i, /\bNIW\b/, /National Interest Waiver/i]) {
      expect(visible, String(label)).not.toMatch(label);
      expect(strings, String(label)).not.toMatch(label);
    }
  });

  test('the second nav group is labelled U.S. Research & Impact on desktop and phone', () => {
    expect(markup).toMatch(/aria-controls="menuUsImpact">U\.S\. Research &amp; Impact </);
    expect(markup).toContain('<p class="group">U.S. Research &amp; Impact</p>');
  });
});

describe('link helpers', () => {
  const grab = re => script.match(re)[0];
  const { isLink, ssrnId, doiId, esc } = new Function(`
    ${grab(/function esc\(s\) \{[\s\S]*?\n\}/)}
    ${grab(/const isLink = .*/)}
    ${grab(/const ssrnId = .*/)}
    ${grab(/const doiId  = .*/)}
    return { isLink, ssrnId, doiId, esc };`)();

  test('placeholders and unsafe schemes never become buttons', () => {
    for (const bad of ['#', '', null, undefined, 'javascript:alert(1)', '#https://example.com']) expect(isLink(bad), String(bad)).toBe(false);
    expect(isLink('https://ssrn.com/abstract=6720603')).toBe(true);
  });

  test('identifiers are read from the stored URLs', () => {
    expect(ssrnId('https://ssrn.com/abstract=6720603')).toBe('6720603');
    expect(ssrnId('https://papers.ssrn.com/sol3/papers.cfm?abstract_id=6663479')).toBe('6663479');
    expect(doiId('https://doi.org/10.25264/2311-5149-2025-37(65)-37-42')).toBe('10.25264/2311-5149-2025-37(65)-37-42');
    expect(doiId('#')).toBe('');
  });

  test('content is escaped', () => expect(esc('<b a="1">&')).toBe('&lt;b a=&quot;1&quot;&gt;&amp;'));
});

describe('colour tokens meet WCAG AA on every surface', () => {
  const root = Object.fromEntries([...block(':root').matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
  const resolve = v => { const m = v.match(/^var\((--[\w-]+)\)$/); return m ? resolve(root[m[1]]) : v; };
  const tokens = sel => Object.fromEntries([...block(sel).matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(m => [m[1], resolve(m[2].trim())]));
  const lum = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4).reduce((t, c, i) => t + c * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

  test.each([['dark', '[data-surface="dark"] {', ['--ob-0', '--ob-1', '--ob-2', '--ob-3']], ['light', '[data-surface="light"] {', ['--iv-0', '--iv-1']]])('%s', (_, sel, surfaces) => {
    const t = tokens(sel);
    for (const text of ['--fg', '--fg-2', '--fg-3', '--accent']) for (const s of surfaces) expect(ratio(t[text], root[s]), `${text} on ${s}`).toBeGreaterThanOrEqual(4.5);
  });
});

describe('motion, layout and print', () => {
  test('anything that moves is opt-in', () => {
    const safe = block('@media (prefers-reduced-motion: no-preference)');
    for (const rule of ['scroll-behavior: smooth', '.js .reveal { opacity: 0', '@keyframes shimmer']) expect(safe).toContain(rule);
    expect(css.replace(safe, '')).not.toMatch(/scroll-behavior: smooth|\.reveal \{ opacity: 0/);
    expect(css).toContain('@media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
    expect(script).toMatch(/function setKpi[\s\S]{0,400}!motionOK\(\)/);
  });

  test('figures use lining, tabular numerals', () => expect(css).toContain('font-variant-numeric: lining-nums tabular-nums'));

  test('the article grid cannot force a phone to scroll sideways', () => expect(css).toContain('minmax(min(300px, 100%), 1fr)'));

  test('a printed copy carries every evidence row', () => {
    const print = block('@media print');
    expect(print).toMatch(/\.is-extra \{ display: grid !important/);
    expect(print).toMatch(/\.js \.reveal \{ opacity: 1 !important/);
  });
});
