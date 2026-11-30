'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { spawnSync } = require('node:child_process');
const { ROOT } = require('./helpers.cjs');

const PROBE = 'tools/structure-probe.js';

test('structure probe is a syntactically valid developer tool outside every release package', () => {
  const probePath = path.join(ROOT, PROBE);
  assert.ok(fs.existsSync(probePath), `${PROBE} exists`);
  const syntax = spawnSync(process.execPath, ['--check', probePath], { encoding: 'utf8' });
  assert.equal(syntax.status, 0, syntax.stderr);
  const build = fs.readFileSync(path.join(ROOT, 'scripts/build.py'), 'utf8');
  const allowlist = build.match(/^FILES = \(([\s\S]*?)^\)/m);
  assert.ok(allowlist, 'build.py keeps an explicit FILES allowlist');
  const packaged = [...allowlist[1].matchAll(/"([^"]+)"/g)].map(match => match[1]);
  assert.ok(packaged.includes('src/content.js'), 'allowlist parsed');
  assert.deepEqual(packaged.filter(file => file.startsWith('tools/') || /probe/i.test(file)), [], 'no probe file is packaged');
  const manifests = ['manifest.json', 'manifests/firefox.json'].map(file => fs.readFileSync(path.join(ROOT, file), 'utf8'));
  for (const manifest of manifests) assert.equal(manifest.includes('structure-probe'), false, 'no manifest references the probe');
});

function readZipEntryNames(buffer) {
  let eocd = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  assert.ok(eocd >= 0, 'valid ZIP End of Central Directory record');
  const count = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  const names = [];
  for (let idx = 0; idx < count; idx++) {
    assert.equal(buffer.readUInt32LE(offset), 0x02014b50, `valid central directory entry #${idx}`);
    const nameLen = buffer.readUInt16LE(offset + 28);
    const extraLen = buffer.readUInt16LE(offset + 30);
    const commentLen = buffer.readUInt16LE(offset + 32);
    names.push(buffer.subarray(offset + 46, offset + 46 + nameLen).toString('utf8'));
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return names;
}

test('structure probe stays excluded from built Chrome and Firefox release ZIPs', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const zips = ['chrome', 'firefox'].map(browser => ({
    browser,
    file: path.join(ROOT, 'dist', `obsidian-prism-web-${pkg.version}-${browser}.zip`)
  }));
  if (zips.some(item => !fs.existsSync(item.file))) {
    const candidates = [process.env.PYTHON, process.platform === 'win32' ? 'python' : 'python3', 'python3', 'python'].filter(Boolean);
    let built = false;
    let lastError = '';
    for (const cmd of [...new Set(candidates)]) {
      const run = spawnSync(cmd, [path.join(ROOT, 'scripts/build.py')], { cwd: ROOT, encoding: 'utf8' });
      if (run.status === 0) { built = true; break; }
      lastError = run.stderr || run.error?.message || String(run.status);
    }
    assert.ok(built, `scripts/build.py builds Chrome and Firefox release ZIPs (${lastError})`);
  }
  for (const { browser, file } of zips) {
    assert.ok(fs.existsSync(file), `${browser} release ZIP exists at ${path.relative(ROOT, file)}`);
    const entries = readZipEntryNames(fs.readFileSync(file));
    assert.ok(entries.includes('manifest.json'), `${browser} ZIP contains manifest.json`);
    assert.ok(entries.includes('src/content.js'), `${browser} ZIP contains src/content.js`);
    assert.deepEqual(
      entries.filter(name => name.startsWith('tools/') || /probe/i.test(name)),
      [],
      `${browser} release ZIP excludes tools/structure-probe.js`
    );
  }
});

test('structure probe documents its run modes and privacy limits', () => {
  const source = fs.readFileSync(path.join(ROOT, PROBE), 'utf8');
  for (const phrase of ['DevTools', 'ego-browser', 'never', 'text']) assert.ok(source.includes(phrase), `probe header mentions ${phrase}`);
  // The probe must not read text-bearing DOM properties or path/id fields at all.
  for (const property of ['textContent', 'innerText', 'innerHTML', 'outerHTML', '.value', 'nodeValue', "getAttribute('aria-label')", "getAttribute('title')", "getAttribute('href')", "getAttribute('src')", "getAttribute('placeholder')"]) {
    assert.equal(source.includes(property), false, `probe never reads ${property}`);
  }
  assert.equal(/getAttribute\s*\(\s*['"](?:aria-label|title|href|src|placeholder|alt)['"]\s*\)/.test(source), false, 'probe never reads quoted text/url attributes');
  assert.equal(/\.\s*id\b|getAttribute\s*\(\s*['"]id['"]\s*\)/.test(source), false, 'probe never reads element id');
  assert.equal(/location\.(?:pathname|search|href|hash)\b/.test(source), false, 'probe never reads page path or query');
});

function matchSimpleSelector(node, token) {
  let rest = token.trim();
  if (!rest || rest === '*') return Boolean(rest);
  const tag = rest.match(/^[a-z0-9-]+/i);
  if (tag) {
    if (node.localName !== tag[0].toLowerCase()) return false;
    rest = rest.slice(tag[0].length);
  }
  while (rest.length) {
    if (rest.startsWith('#')) {
      const m = rest.match(/^#([A-Za-z0-9_-]+)/);
      if (!m || node.getAttribute('id') !== m[1]) return false;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith('.')) {
      const m = rest.match(/^\.([A-Za-z0-9_-]+)/);
      if (!m || !node.classList.includes(m[1])) return false;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith(':is(')) {
      const end = rest.indexOf(')');
      if (end < 0) return false;
      const inner = rest.slice(4, end);
      if (!inner.split(',').some(part => matchSelector(node, part))) return false;
      rest = rest.slice(end + 1);
    } else if (rest.startsWith('[')) {
      const m = rest.match(/^\[([A-Za-z0-9_-]+)(?:([*^]?=)"([^"]*)")?\]/);
      if (!m) return false;
      const val = node.getAttribute(m[1]);
      if (val === null) return false;
      if (m[2] === '=' && val !== m[3]) return false;
      if (m[2] === '*=' && !val.includes(m[3])) return false;
      if (m[2] === '^=' && !val.startsWith(m[3])) return false;
      rest = rest.slice(m[0].length);
    } else {
      return false;
    }
  }
  return true;
}

function matchSelector(node, selector) {
  for (const branch of selector.split(',')) {
    const tokens = branch.trim().split(/\s+/);
    let cursor = node;
    let ok = true;
    for (let i = tokens.length - 1; i >= 0; i--) {
      if (tokens[i] === '>') {
        cursor = cursor?.parentElement;
        if (!cursor || !matchSimpleSelector(cursor, tokens[--i])) { ok = false; break; }
        continue;
      }
      if (i === tokens.length - 1) {
        if (!cursor || !matchSimpleSelector(cursor, tokens[i])) { ok = false; break; }
      } else {
        let anc = cursor.parentElement;
        while (anc && !matchSimpleSelector(anc, tokens[i])) anc = anc.parentElement;
        if (!anc) { ok = false; break; }
        cursor = anc;
      }
    }
    if (ok) return true;
  }
  return false;
}

function makeMockDom(hostname, variant = 'default', variantOpts = {}) {
  const all = [];
  let styleSheets = [];
  function create(localName, opts = {}) {
    const attrs = new Map(Object.entries(opts.attrs || {}));
    const el = {
      localName,
      classList: opts.classes || [],
      children: [],
      parentElement: null,
      nextElementSibling: null,
      isContentEditable: Boolean(opts.contentEditable),
      scrollHeight: opts.scrollHeight ?? 400,
      clientHeight: opts.clientHeight ?? 400,
      rect: {
        x: 0, y: 0, width: 100, height: 40,
        left: opts.rect?.left ?? opts.rect?.x ?? 0,
        top: opts.rect?.top ?? opts.rect?.y ?? 0,
        right: 100, bottom: 40, ...(opts.rect || {})
      },
      style: { display: 'block', position: 'static', visibility: 'visible', opacity: '1', minHeight: '0px', ...opts.style },
      pseudos: opts.pseudos || {},
      getAttributeNames: () => [...attrs.keys()],
      getAttribute: name => (name === 'class' && el.classList.length ? el.classList.join(' ') : (attrs.get(name) ?? null)),
      setAttribute: (name, value) => { attrs.set(name, String(value)); },
      removeAttribute: name => { attrs.delete(name); },
      hasAttribute: name => (name === 'class' && el.classList.length > 0) || attrs.has(name),
      getBoundingClientRect: () => (typeof opts.getRect === 'function' ? opts.getRect(el) : { ...el.rect }),
      contains: other => { for (let c = other; c; c = c.parentElement) if (c === el) return true; return false; },
      matches: sel => matchSelector(el, sel),
      closest: sel => { for (let c = el; c; c = c.parentElement) if (matchSelector(c, sel)) return c; return null; },
      querySelectorAll: sel => {
        const list = [];
        const walk = root => { for (const child of root.children) { if (matchSelector(child, sel)) list.push(child); walk(child); } };
        walk(el);
        return list;
      },
      querySelector: sel => el.querySelectorAll(sel)[0] || null,
      append(...nodes) {
        for (const child of nodes) {
          if (el.children.length) el.children[el.children.length - 1].nextElementSibling = child;
          child.parentElement = el;
          el.children.push(child);
        }
      }
    };
    if (el.rect.right === 100 && opts.rect?.x !== undefined && opts.rect?.width !== undefined) el.rect.right = el.rect.x + el.rect.width;
    if (el.rect.bottom === 40 && opts.rect?.y !== undefined && opts.rect?.height !== undefined) el.rect.bottom = el.rect.y + el.rect.height;
    all.push(el);
    return el;
  }

  const html = create('html', { attrs: variantOpts.rootAttrs || {} });
  const body = create('body');
  html.append(body);
  if (hostname === 'chatgpt.com' && variant === 'deep-footer') {
    // v0.4.3 #41: the 2026-11-24 live footer. An absolutely positioned layer inside the scroll container paints
    // the band with ::before/::after (anchor positioned); most of the 22 steps from the form are display: contents.
    const contents = { display: 'contents' };
    const zero = { x: 0, y: 0, width: 0, height: 0 };
    const main = create('main', { rect: { x: 260, y: 0, width: 1280, height: 900 }, style: { position: 'relative' } });
    const outerShell1 = create('div', {
      classes: ['app-shell-main-content', '[--thread-content-top-inset:0px]', '[--secret-token:68f0c2a1-4d3b-4e8a-9c71-2b5e8f0a6d13]', 'after:content-["Secret_private_phrase"]', 'hover:user-12345', '[--uid:987654321]'],
      rect: { x: 260, y: 0, width: 1280, height: 900 },
      style: { display: 'flex', overflowY: 'visible', paddingBottom: '24px', '--thread-content-top-inset': '0px' }
    });
    const outerShell2 = create('div', {
      classes: ['[--thread-content-responsive-max-width:48rem]', '[--secret-bg:url("https://secret.example/shell.png")]'],
      rect: { x: 260, y: 0, width: 1280, height: 876 },
      style: { display: 'flex', overflowY: 'visible', paddingBottom: '24px', '--thread-content-responsive-max-width': '48rem' }
    });
    const scrollLayout = create('div', {
      classes: ['group/thread-scroll-layout', '[--thread-content-x:initial]'],
      rect: { x: 260, y: 0, width: 1280, height: 852 },
      style: { position: 'relative', display: 'flex', overflowY: 'visible', paddingBottom: '0px', '--thread-content-x': 'initial' }
    });
    const scroller = create('div', {
      classes: ['thread-scroll-container'],
      rect: { x: 260, y: 52, width: 1280, height: 800 },
      style: { overflowY: 'auto', paddingBottom: '0px' }
    });
    const turn = create('div', { attrs: { 'data-turn-key': '68f0c2a1-4d3b-4e8a-9c71-2b5e8f0a6d13' } });
    const footer = create('div', {
      classes: ['footer-A8ZvKV'],
      rect: { x: 260, y: 692, width: 1280, height: 160 },
      style: { position: 'absolute', zIndex: '20', anchorScope: '--thread-composer', paddingBottom: '0px' },
      pseudos: {
        '::before': {
          content: '""', display: 'block', position: 'absolute', zIndex: '-1', top: '50px', bottom: '16px', left: '16px', right: '16px',
          insetInlineStart: '16px', insetInlineEnd: '16px', width: '1248px',
          backgroundImage: 'linear-gradient(rgba(0, 0, 0, 0), rgb(14, 14, 14))', backgroundColor: 'rgba(0, 0, 0, 0)'
        },
        '::after': {
          content: '""', display: 'block', position: 'absolute', zIndex: '-1', top: '144px', bottom: '0px', left: '16px', right: '16px',
          insetInlineStart: '16px', insetInlineEnd: '16px', width: '1248px',
          backgroundImage: 'none', backgroundColor: 'rgb(14, 14, 14)'
        }
      }
    });
    const chain = (top, count) => {
      let cur = top;
      for (let i = 0; i < count; i++) { const next = create('div', { rect: zero, style: contents }); cur.append(next); cur = next; }
      return cur;
    };
    const scrollFooter = create('div', {
      attrs: { 'data-thread-scroll-footer': 'true' },
      classes: ['after:block', 'after:h-(--thread-composer-bottom-inset)'],
      rect: { x: 260, y: 692, width: 1280, height: 160 },
      style: { '--thread-composer-bottom-inset': '24px' },
      pseudos: {
        '::before': { content: 'none' },
        '::after': { content: '""', display: 'block', height: '24px', backgroundColor: 'rgba(0, 0, 0, 0)' }
      }
    });
    chain(footer, 5).append(scrollFooter);
    const backdrop = create('div', {
      attrs: { 'data-thread-composer-backdrop': 'true', 'data-pip-obstacle': 'thread-footer' },
      rect: { x: 496, y: 696, width: 808, height: 132 },
      style: {
        maxWidth: '808px', paddingLeft: '20px', paddingRight: '20px',
        '--thread-content-max-width': '48rem',
        '--thread-content-responsive-max-width': '48rem',
        '--thread-body-max-width': '48rem'
      }
    });
    const secretButton = create('button', { attrs: { 'aria-label': 'Secret footer label', 'data-message-id': '5f2c9a81-0d3e-4b7a-9c61-2e8f0a6d13b4' } });
    const footerSpacer = create('div', { classes: ['thread-footer-spacer_v4'], rect: { x: 496, y: 804, width: 808, height: 12 }, style: { height: '12px' } });
    const footerDisclaimer = create('div', {
      classes: ['disclaimer_v7rk'],
      attrs: { 'data-testid': 'footer-disclaimer', 'data-secret-note': 'Private disclaimer prose' },
      rect: { x: 496, y: 816, width: 808, height: 36 },
      style: { minHeight: '36px', viewTransitionName: 'vt-5f2c9a81-0d3e-4b7a-9c61-2e8f0a6d13b4' }
    });
    chain(scrollFooter, 4).append(backdrop, secretButton, footerSpacer, footerDisclaimer);
    const column = create('div', { classes: ['composer-column'], rect: { x: 516, y: 696, width: 768, height: 108 } });
    chain(backdrop, 4).append(column);
    const form = create('form', { attrs: { 'data-chatgpt-composer': '', 'data-secret': 'Private user text' }, style: { anchorName: '--thread-composer' } });
    chain(column, 5).append(form);
    const layout = create('div', { attrs: { 'data-composer-layout': 'single-line', 'data-composer-body': '' }, rect: { x: 516, y: 728, width: 768, height: 100 } });
    const grid = create('div', { classes: ['composerGrid_h2vs'], style: { display: 'grid' } });
    const editor = create('div', { attrs: { contenteditable: 'true', role: 'textbox', id: 'prompt-textarea' }, contentEditable: true });
    grid.append(editor);
    layout.append(grid);
    form.append(layout);
    scroller.append(turn, footer);
    scrollLayout.append(scroller);
    outerShell2.append(scrollLayout);
    outerShell1.append(outerShell2);
    main.append(outerShell1);
    body.append(main);
  } else if (hostname === 'chatgpt.com' && variant === 'default') {
    const page = create('div', { classes: ['page'] });
    const mainCol = create('div', { classes: ['main-column'] });
    const main = create('main', {
      attrs: { id: 'main' },
      rect: { x: 260, y: 0, width: 1280, height: 900, left: 260, top: 0, right: 1540, bottom: 900 },
      style: { '--thread-content-max-width': '48rem', position: 'relative' }
    });
    const parent = create('div', { classes: ['composer-parent'] });
    const scroller = create('div', { attrs: { 'data-prism-test-scroller': '' } });
    const transcript = create('div', { classes: ['transcriptContent_q8xz'], style: { '--thread-content-max-width': '48rem', '--user-chat-width': '70%' } });
    const turn = create('div', { attrs: { 'data-turn-key': '68f0c2a1-4d3b-4e8a-9c71-2b5e8f0a6d13' }, classes: ['turn-container'], style: { '--user-chat-width': '70%' } });
    const virtualTurn = create('div', { attrs: { 'data-virtualized-turn': '' }, style: { '--user-chat-width': '70%' } });
    const userTurn = create('div', {
      attrs: { 'data-content-search-unit-key': '68f0c2a1-4d3b-4e8a-9c71-2b5e8f0a6d13:0:user' },
      classes: ['user-turn'],
      style: { '--user-chat-width': '70%' }
    });
    const userBubbleWrap = create('div', { classes: ['user-bubble-wrap'], style: { maxWidth: 'var(--user-chat-width, 70%)', '--user-chat-width': '70%' } });
    const userBubble = create('div', {
      attrs: { 'data-user-message-bubble': 'true' },
      classes: ['user-message-bubble-color'],
      style: { maxWidth: '70%', '--user-chat-width': '70%' }
    });
    userBubbleWrap.append(userBubble);
    userTurn.append(userBubbleWrap);
    virtualTurn.append(userTurn);
    turn.append(virtualTurn);
    transcript.append(turn);
    scroller.append(transcript);
    const dock = create('div', {
      attrs: { id: 'thread-bottom-container' },
      classes: ['content-fade_b9xk'],
      rect: { x: 260, y: 700, width: 1280, height: 144 },
      style: {
        position: 'relative',
        backgroundColor: 'rgb(33, 33, 33)',
        boxShadow: '0 -24px 0 0 #2b2738, 0 18px 0 0 rgba(43, 39, 56, 0.9490196078431372)',
        '--sharp-edge-bottom-shadow': '0 -24px 0 0 #2b2738, 0 18px 0 0 #2b2738',
        '--sharp-edge-bottom-shadow-placeholder-content': '""',
        '--sharp-edge-top-shadow': '0 2px 0 0 #2b2738',
        '--sharp-edge-top-shadow-placeholder-content': 'Secret top placeholder',
        '--composer-surface-primary': 'rgba(48, 48, 48, 0.9490196078431372)',
        '--main-surface-primary': '#212121'
      },
      pseudos: {
        '::before': {
          content: '""', display: 'block', position: 'absolute', top: '-24px', height: '28px',
          backgroundImage: 'linear-gradient(transparent, rgb(33, 33, 33))',
          maskImage: 'linear-gradient(to bottom, rgba(0, 0, 0, 0), rgb(0, 0, 0))',
          webkitMaskImage: 'linear-gradient(to bottom, rgba(0, 0, 0, 0), rgb(0, 0, 0))'
        },
        '::after': {
          content: '""', display: 'block', position: 'absolute', left: '0px', right: '0px', bottom: '0px', height: '96px', zIndex: '-1',
          boxShadow: '0 -24px 0 0 #2b2738, 0 0 0 url("https://secret.example/pseudo.png")',
          backgroundImage: 'linear-gradient(transparent, rgb(45, 42, 58))',
          maskImage: 'linear-gradient(to bottom, rgba(0, 0, 0, 0), rgb(0, 0, 0))'
        }
      }
    });
    const contentFadeContainer = create('div', {
      classes: ['content-fade-container', 'content-fade'],
      style: { position: 'absolute', left: '0px', right: '0px', bottom: '0px', height: '96px', zIndex: '-1' },
      pseudos: {
        '::before': { content: 'normal' },
        '::after': {
          content: '""', display: 'block', position: 'absolute', left: '0px', right: '0px', bottom: '0px', height: '96px', zIndex: '-1',
          backgroundImage: 'linear-gradient(transparent, #2d2a3a 20%, #2d2a3a)',
          maskImage: 'linear-gradient(to bottom, transparent, #000)'
        }
      }
    });
    const scrollToBottomBtn = create('button', {
      attrs: { type: 'button', 'aria-label': 'Scroll to bottom' },
      classes: ['scroll-to-bottom-btn']
    });
    contentFadeContainer.append(scrollToBottomBtn);
    const extraFade1 = create('div', {
      classes: ['fade-mask_a1'],
      pseudos: { '::before': { content: 'normal' }, '::after': { content: 'none' } }
    });
    const extraFade2 = create('div', {
      classes: ['content-fade_extra'],
      style: {
        boxShadow: '0 0 0 #00000014 68f0c2a1-4d3b-4e8a-9c71-2b5e8f0a6d13 r_5f2c9a81 4f8a1c2e9b7d url("https://secret.example/fade.png")',
        maxWidth: '100000px',
        zIndex: '2147483647',
        backgroundImage: 'translate3d(0px, 0px, 0px)',
        '--sharp-edge-bottom-shadow-placeholder-content': 'https://secret.example/placeholder'
      }
    });
    const threadBottom = create('div', { attrs: { id: 'thread-bottom' } });
    const threadBottomAfterSpacer = create('div', { classes: ['thread-bottom-trailing-spacer'], style: { height: '12px' } });
    const col = create('div', { classes: ['composer-column'], style: { '--thread-content-max-width': '48rem' } });
    const form = create('form', { attrs: { 'data-chatgpt-composer': '', 'data-secret': 'Private user text' } });
    const composerLayout = create('div', {
      attrs: { 'data-composer-layout': 'single-line' },
      classes: ['ComposerLayoutRoot_m3kp'],
      rect: { x: 400, y: 730, width: 768, height: 100 }
    });
    const formInnerCorner = create('button', {
      attrs: { type: 'button', 'aria-label': 'Start Voice', 'data-composer-voice-start': 'true', 'data-secret-btn': 'Private voice prose' },
      classes: ['voice-btn-dark'],
      rect: { x: 1400, y: 800, width: 36, height: 36 },
      style: { position: 'absolute', backgroundColor: 'rgb(255, 255, 255)', color: 'rgb(0, 0, 0)', '--icon-inverted': '#000000' }
    });
    const voiceIconWrap = create('span', {
      classes: ['text-black'],
      rect: { x: 1408, y: 808, width: 20, height: 20 },
      style: { color: 'rgb(0, 0, 0)' }
    });
    const voiceSvg = create('svg', {
      rect: { x: 1408, y: 808, width: 20, height: 20 },
      style: { color: 'rgb(0, 0, 0)', fill: 'rgb(0, 0, 0)', stroke: 'none' }
    });
    voiceIconWrap.append(voiceSvg);
    formInnerCorner.append(voiceIconWrap);
    composerLayout.append(formInnerCorner);
    form.append(composerLayout);
    const spacer = create('div', { classes: ['composer-below-spacer'], rect: { x: 400, y: 830, width: 768, height: 24 }, style: { height: '24px' } });
    const disclaimer = create('div', {
      classes: ['disclaimer_v7rk'],
      rect: { x: 400, y: 854, width: 768, height: 46 },
      style: { minHeight: '44px' }
    });
    const disclaimerLink = create('a', { attrs: { href: 'https://secret.example/help' } });
    disclaimer.append(disclaimerLink);
    const dockOuterSpacer = create('div', {
      classes: ['dock-outer-spacer'],
      rect: { x: 260, y: 844, width: 1280, height: 28 },
      style: { height: '28px' }
    });
    const disclaimerOuterWrap = create('div', {
      classes: ['disclaimer-outer-wrap'],
      attrs: { 'data-testid': 'bottom-disclaimer' },
      rect: { x: 260, y: 864, width: 1280, height: 36 },
      style: { marginTop: '-8px', marginBottom: '0px', minHeight: '36px', paddingBottom: '12px', viewTransitionName: 'disclaimer-shell' }
    });
    const secretVtShell = create('div', {
      attrs: { style: 'view-transition-name: vt-68f0c2a1-4d3b-4e8a-9c71-2b5e8f0a6d13' },
      style: { viewTransitionName: 'vt-68f0c2a1-4d3b-4e8a-9c71-2b5e8f0a6d13' }
    });
    const mixedIdVtShell = create('div', {
      attrs: { 'data-testid': 'disclaimer-extra' },
      style: { viewTransitionName: 'r_5f2c9a81' }
    });
    const cornerBtn = create('button', {
      attrs: { type: 'button', 'aria-label': 'Help and shortcuts', id: 'corner-help-98765' },
      classes: ['host-corner-help'],
      rect: { x: 1492, y: 852, width: 32, height: 32 },
      style: { position: 'fixed', backgroundImage: 'url("https://secret.example/icon.png")' }
    });
    const cornerChild = create('span', {
      rect: { x: 1498, y: 858, width: 16, height: 16 },
      style: { position: 'absolute' }
    });
    cornerBtn.append(cornerChild);
    const dialog = create('div', { attrs: { role: 'dialog' } });
    const dialogFloat = create('button', {
      rect: { x: 1450, y: 820, width: 40, height: 40 },
      style: { position: 'fixed' }
    });
    dialog.append(dialogFloat);
    const owned = create('div', { attrs: { 'data-op-owned': 'true' } });
    const ownedFloat = create('button', {
      rect: { x: 1400, y: 820, width: 40, height: 40 },
      style: { position: 'fixed' }
    });
    owned.append(ownedFloat);
    const sidebar = create('aside', {
      attrs: { id: 'stage-slideover-sidebar' },
      style: { '--sidebar-surface-primary': '#181818', backgroundColor: 'rgb(24, 24, 24)' }
    });
    const nav = create('nav');
    const activeRow = create('div', {
      attrs: { role: 'group', 'aria-current': 'page', 'data-secret-row': 'Private sidebar title' },
      classes: ['sidebar-active-row'],
      rect: { x: 8, y: 120, width: 262, height: 36 },
      style: { backgroundColor: 'rgba(255, 255, 255, 0.1)', borderRadius: '10px', fontWeight: '400' }
    });
    const activeLink = create('a', {
      attrs: { href: 'https://secret.example/c/68f0c2a1-4d3b-4e8a-9c71-2b5e8f0a6d13', 'aria-current': 'page', 'aria-label': 'Private sidebar label' },
      rect: { x: 16, y: 128, width: 243, height: 20 },
      style: { fontWeight: '400' }
    });
    activeRow.append(activeLink);
    nav.append(activeRow);
    sidebar.append(nav);
    col.append(form, spacer, disclaimer);
    threadBottom.append(col);
    dock.append(contentFadeContainer, threadBottom, threadBottomAfterSpacer);
    parent.append(scroller, extraFade1, extraFade2, dock, dockOuterSpacer, disclaimerOuterWrap, secretVtShell, mixedIdVtShell);
    main.append(parent);
    mainCol.append(main);
    page.append(sidebar, mainCol);
    body.append(page, cornerBtn, dialog, owned);
  } else if (hostname === 'gemini.google.com') {
    const app = create('chat-app');
    const chatWindow = create('chat-window', {
      style: { '--bard-chat-window-content-width-default': '744px', '--bard-chat-window-content-width': '708px' }
    });
    const geminiScroller = create('div', { classes: ['chat-history-scroll-container'] });
    const conversation = create('div', { classes: ['conversation-container', 'enable-extended-and-xl-grid'] });
    const userQuery = create('user-query', { style: { maxWidth: '708px' } });
    const userQueryContent = create('user-query-content');
    const userQueryContainer = create('div', { classes: ['user-query-container'] });
    const queryContent = create('div', { classes: ['query-content'], style: { maxWidth: '588px' } });
    const bubbleContainer = create('div', { classes: ['user-query-bubble-container'], style: { maxWidth: '520px' } });
    const geminiBubble = create('div', { classes: ['user-query-bubble-with-background'], style: { maxWidth: '458px' } });
    const queryText = create('div', { classes: ['query-text'], style: { maxWidth: '458px' } });
    const queryLine = create('p', { classes: ['query-text-line'], style: { maxWidth: '458px' } });
    queryText.append(queryLine);
    geminiBubble.append(queryText);
    bubbleContainer.append(geminiBubble);
    queryContent.append(bubbleContainer);
    userQueryContainer.append(queryContent);
    userQueryContent.append(userQueryContainer);
    userQuery.append(userQueryContent);
    conversation.append(userQuery);
    geminiScroller.append(conversation);
    const inputContainer = create('input-container', {
      classes: ['input-gradient'],
      rect: { x: 312, y: 767, width: 1228, height: 133 },
      style: { position: 'absolute', minHeight: '133px' }
    });
    const inputAreaContainer = create('div', { classes: ['input-area-container'] });
    const inputArea = create('input-area-v2', { rect: { x: 540, y: 790, width: 660, height: 72 } });
    const textInputField = create('div', {
      classes: ['text-input-field'],
      style: { display: 'grid', gridTemplateAreas: '"file-preview file-preview file-preview" "leading-actions text-input trailing-actions"' }
    });
    const innerFloat = create('button', { rect: { x: 1400, y: 800, width: 32, height: 32 }, style: { position: 'fixed' } });
    inputArea.append(textInputField, innerFloat);
    inputAreaContainer.append(inputArea);
    const disclaimer = create('hallucination-disclaimer', { rect: { x: 500, y: 860, width: 500, height: 36 } });
    inputContainer.append(inputAreaContainer, disclaimer);
    const cornerBtn = create('button', {
      attrs: { type: 'button', 'aria-label': 'Help and shortcuts' },
      classes: ['host-corner-help'],
      rect: { x: 1492, y: 852, width: 32, height: 32 },
      style: { position: 'fixed' }
    });
    const sidenav = create('bard-sidenav', {
      style: { '--gem-sys-color--surface': '#1e1f20', '--gem-sys-color--on-surface': '#e3e3e3', backgroundColor: 'rgb(30, 31, 32)' }
    });
    const sideNavV2 = create('side-navigation-v2');
    const geminiActive = create('a', {
      attrs: { href: '/app/4f8a1c2e9b7d', 'aria-current': 'page', 'aria-label': 'Private gemini sidebar label', 'data-conversation-id': '4f8a1c2e9b7d' },
      classes: ['conversation-item'],
      rect: { x: 12, y: 108, width: 288, height: 36 },
      style: { backgroundColor: 'rgb(31, 55, 96)', borderRadius: '999px', fontWeight: '400' },
      pseudos: {
        '::before': { content: '""', backgroundColor: 'rgba(168, 199, 250, 0.12)' },
        '::after': { content: 'none' }
      }
    });
    sideNavV2.append(geminiActive);
    sidenav.append(sideNavV2);
    chatWindow.append(geminiScroller, inputContainer);
    app.append(sidenav, chatWindow);
    body.append(app, cornerBtn);
  }
  if (hostname === 'chatgpt.com' && (variant === 'work-model' || variant === 'work-model-buggy')) {
    const activeEffort = variantOpts.effort || 'medium';
    const buggy = variant === 'work-model-buggy';
    const efforts = ['none', 'minimal', 'light', 'medium', 'high', 'extra-high', 'max', 'ultra', 'persistent'];
    const main = create('main', {
      attrs: { id: 'main' },
      rect: { x: 260, y: 0, width: 1280, height: 900 },
      style: { position: 'relative', '--thread-content-max-width': '48rem' }
    });
    const scroller = create('div', { attrs: { 'data-prism-test-scroller': '' }, rect: { x: 260, y: 52, width: 1280, height: 740 }, style: { overflowY: 'auto' } });
    const turn = create('div', { attrs: { 'data-turn-key': '68f0c2a1-4d3b-4e8a-9c71-2b5e8f0a6d13' } });
    scroller.append(turn);
    const form = create('form', { attrs: { 'data-chatgpt-composer': '', 'data-secret-work': 'Private work draft' } });
    const layout = create('div', {
      attrs: { 'data-composer-layout': 'single-line' },
      classes: ['ComposerLayoutRoot_m3kp', 'workCard__a8K2m9'],
      rect: { x: 516, y: 780, width: 768, height: 84 },
      style: { backgroundColor: 'rgba(48, 48, 48, 0.95)', borderTopWidth: '1px', borderTopStyle: 'solid', borderTopColor: 'rgba(255, 255, 255, 0.12)' }
    });
    const grid = create('div', {
      classes: ['composerGrid_h2vs'],
      style: { display: 'grid', gridTemplateColumns: '36px 560px 152px' }
    });
    const modelBtn = create('button', {
      attrs: {
        type: 'button',
        'aria-label': 'Select ChatGPT model private',
        'aria-haspopup': 'menu',
        'data-selected-reasoning-effort': activeEffort,
        'data-secret-work-btn': 'Private model note'
      },
      classes: ['workBtn__a8K2m9', 'css-1k9x8m7q'],
      rect: { x: 640, y: 816, width: 168, height: 32 },
      style: { display: 'inline-flex', color: 'rgb(236, 236, 236)', fontWeight: '500', fontSize: '13.5px', opacity: '1' }
    });
    const directWrap = create('span', {
      classes: ['workWrap_9f8e7d6c'],
      rect: { x: 652, y: 822, width: 132, height: 20 },
      style: { display: 'inline-flex', color: 'rgb(236, 236, 236)', fontWeight: '500', opacity: '1' }
    });
    const modelLabel = create('span', {
      attrs: { 'data-model-selector-label': 'true', 'data-secret-label': 'GPT-6.2 Sol private' },
      classes: ['modelLabel__b7M4q2'],
      rect: { x: 652, y: 822, width: 74, height: 20 },
      style: { display: 'inline-flex', color: 'rgb(236, 236, 236)', fontWeight: '500', fontSize: '13.5px', opacity: '1', filter: 'none' }
    });
    const effortViewport = create('span', {
      classes: ['effortViewport_8a4c2e9f'],
      rect: { x: 732, y: 822, width: 52, height: 20 },
      style: { display: 'inline-flex', position: 'relative', overflow: 'hidden', color: 'rgb(175, 175, 175)', fontWeight: '400', opacity: '1' }
    });
    for (const effort of efforts) {
      const isActive = effort === activeEffort;
      const slot = create('span', {
        attrs: isActive ? { 'data-reasoning-effort': effort } : { 'data-reasoning-effort': effort, 'aria-hidden': 'true' },
        classes: ['effortSlot_9f8e7d6c'],
        rect: { x: 732, y: 822, width: 52, height: 20 },
        style: {
          display: 'inline-flex',
          opacity: isActive || buggy ? '1' : '0',
          filter: isActive ? 'blur(0px)' : 'blur(4px)',
          color: buggy ? 'rgb(16, 163, 127)' : 'rgb(175, 175, 175)',
          fontWeight: buggy ? '600' : '400'
        }
      });
      effortViewport.append(slot);
    }
    const chevron = create('svg', { attrs: { 'aria-hidden': 'true' }, rect: { x: 788, y: 826, width: 13, height: 13 } });
    directWrap.append(modelLabel, effortViewport);
    modelBtn.append(directWrap, chevron);
    grid.append(modelBtn);
    layout.append(grid);
    form.append(layout);
    main.append(scroller, form);
    body.append(main);
  }
  if (hostname === 'chatgpt.com' && variant === 'dots-view') {
    const profileOpen = Boolean(variantOpts.profileOpen);
    const panelWidth = profileOpen ? 360 : 0;
    const convWidth = 1280 - panelWidth;
    const composerX = 260 + (convWidth - 768) / 2;
    const main = create('main', {
      attrs: { id: 'main' },
      rect: { x: 260, y: 0, width: 1280, height: 900, left: 260, top: 0, right: 1540, bottom: 900 },
      style: { position: 'relative', display: 'flex', flexDirection: 'column', '--thread-content-max-width': '48rem' }
    });
    const workspace = create('div', {
      classes: ['dots-workspace-layout'],
      rect: { x: 260, y: 52, width: 1280, height: 848 },
      style: { display: 'flex', flexDirection: 'row', backgroundColor: 'rgba(0, 0, 0, 0)' }
    });
    const shell1 = create('div', {
      classes: ['dots-canvas-shell', 'dotsShell__b7M4q2', '[--thread-content-responsive-max-width:48rem]'],
      rect: { x: 260, y: 52, width: convWidth, height: 848 },
      style: { display: 'flex', flexDirection: 'column', backgroundColor: 'rgb(24, 24, 24)', '--thread-content-responsive-max-width': '48rem', '--thread-content-max-width': '48rem' }
    });
    const shell2 = create('div', {
      classes: ['dots-canvas-shell'],
      rect: { x: 260, y: 52, width: convWidth, height: 848 },
      style: { display: 'flex', flexDirection: 'column', backgroundColor: 'rgb(29, 29, 29)' }
    });
    const shell3 = create('div', {
      classes: ['dots-canvas-shell'],
      rect: { x: 260, y: 52, width: convWidth, height: 848 },
      style: { display: 'flex', flexDirection: 'column', position: 'relative', backgroundColor: 'rgb(33, 33, 33)' }
    });
    const scroller = create('div', {
      attrs: { 'data-prism-test-scroller': '' },
      classes: ['dots-message-scroller'],
      rect: { x: 260, y: 52, width: convWidth, height: 848 },
      scrollHeight: 2400,
      clientHeight: 848,
      style: {
        display: 'flex',
        flexDirection: 'column',
        overflowY: 'auto',
        paddingBottom: '0px',
        maskImage: 'linear-gradient(to bottom, rgb(0, 0, 0) 0px, rgb(0, 0, 0) calc(100% - 48px), rgba(0, 0, 0, 0) 100%)',
        webkitMaskImage: 'linear-gradient(to bottom, rgb(0, 0, 0) 0px, rgb(0, 0, 0) calc(100% - 48px), rgba(0, 0, 0, 0) 100%)'
      },
      pseudos: {
        '::before': { content: 'none' },
        '::after': { content: '""', display: 'block', height: '0px', flexShrink: '1', minHeight: '0px', backgroundColor: 'rgba(0, 0, 0, 0)' }
      }
    });
    const turn = create('div', { attrs: { 'data-turn-key': '68f0c2a1-4d3b-4e8a-9c71-2b5e8f0a6d13' } });
    scroller.append(turn);
    const footer = create('div', {
      classes: ['dots-footer-container'],
      rect: { x: 260, y: 822, width: convWidth, height: 78, left: 260, top: 822, right: 260 + convWidth, bottom: 900 },
      style: { position: 'absolute', zIndex: '20', backgroundColor: 'rgba(0, 0, 0, 0)' }
    });
    const siblingBand = create('div', {
      classes: ['dots-footer-gradient-backdrop', 'dotsBand_8a4c2e9f'],
      attrs: { 'data-secret-dots': 'Private dots secret' },
      rect: { x: 260, y: 822, width: convWidth, height: 78, left: 260, top: 822, right: 260 + convWidth, bottom: 900 },
      style: {
        position: 'absolute',
        zIndex: '0',
        height: '78px',
        pointerEvents: 'auto',
        backgroundColor: 'rgba(0, 0, 0, 0)',
        backgroundImage: 'linear-gradient(rgba(14, 14, 14, 0) 0%, rgb(14, 14, 14) 38%, rgb(14, 14, 14) 100%)'
      }
    });
    const composerOuter = create('div', {
      classes: ['dots-composer-outer'],
      rect: { x: 260, y: 841.4, width: convWidth, height: 58.6 },
      style: { position: 'relative', zIndex: '1', paddingBottom: '4.6px' }
    });
    const composerWrapper = create('div', {
      classes: ['dots-composer-wrapper'],
      rect: { x: composerX - 20, y: 841.4, width: 808, height: 42 },
      style: { maxWidth: '808px', '--thread-content-max-width': '48rem' }
    });
    const form = create('form', { attrs: { 'data-chatgpt-composer': '' } });
    const borderRestored = Boolean(variantOpts.borderRestored);
    const layout = create('div', {
      attrs: { 'data-composer-layout': 'single-line' },
      classes: ['ComposerLayoutRoot_m3kp', 'ComposerBorder__x9k2m7'],
      rect: { x: composerX, y: 841.4, width: 768, height: 42, left: composerX, top: 841.4, right: composerX + 768, bottom: 883.4 },
      style: borderRestored ? {
        backgroundColor: 'rgba(48, 48, 48, 0.95)',
        borderTopWidth: '1px', borderTopStyle: 'solid', borderTopColor: 'rgba(255, 255, 255, 0.14)',
        borderRightWidth: '1px', borderRightStyle: 'solid', borderRightColor: 'rgba(255, 255, 255, 0.14)',
        borderBottomWidth: '1px', borderBottomStyle: 'solid', borderBottomColor: 'rgba(255, 255, 255, 0.14)',
        borderLeftWidth: '1px', borderLeftStyle: 'solid', borderLeftColor: 'rgba(255, 255, 255, 0.14)'
      } : {
        backgroundColor: 'rgba(48, 48, 48, 0.95)',
        borderTopWidth: '0px', borderTopStyle: 'none', borderTopColor: 'rgba(0, 0, 0, 0)',
        borderRightWidth: '0px', borderRightStyle: 'none', borderRightColor: 'rgba(0, 0, 0, 0)',
        borderBottomWidth: '0px', borderBottomStyle: 'none', borderBottomColor: 'rgba(0, 0, 0, 0)',
        borderLeftWidth: '0px', borderLeftStyle: 'none', borderLeftColor: 'rgba(0, 0, 0, 0)'
      }
    });
    const grid = create('div', {
      classes: ['composerGrid_h2vs'],
      style: { display: 'grid', gridTemplateColumns: '36px 640px 76px', gridTemplateAreas: '"leading primary trailing"' }
    });
    const addBtn = create('button', { attrs: { type: 'button', 'aria-label': 'Add files and more' } });
    const editor = create('div', { attrs: { id: 'prompt-textarea', contenteditable: 'true', role: 'textbox' }, contentEditable: true });
    const dictateBtn = create('button', { attrs: { type: 'button', 'aria-label': 'Dictate' } });
    const sendBtn = create('button', { attrs: { type: 'button', 'data-testid': 'send-button', 'aria-label': 'Send prompt' } });
    grid.append(addBtn, editor, dictateBtn, sendBtn);
    layout.append(grid);
    form.append(layout);
    composerWrapper.append(form);
    const bottomWrap = create('div', {
      classes: ['dots-composer-bottom-wrap'],
      rect: { x: 260, y: 883.4, width: convWidth, height: 12 },
      style: { height: '12px', backgroundColor: 'rgba(0, 0, 0, 0)' }
    });
    composerOuter.append(composerWrapper, bottomWrap);
    footer.append(siblingBand, composerOuter);
    shell3.append(scroller, footer);
    shell2.append(shell3);
    shell1.append(shell2);
    const profilePanel = create('aside', {
      attrs: { role: 'complementary', 'aria-label': 'Private profile panel' },
      classes: ['dots-profile-panel', 'profileRail__c4D9p1'],
      rect: profileOpen
        ? { x: 260 + convWidth, y: 52, width: 360, height: 848, left: 260 + convWidth, top: 52, right: 1540, bottom: 900 }
        : { x: 0, y: 0, width: 0, height: 0, left: 0, top: 0, right: 0, bottom: 0 },
      style: {
        display: profileOpen ? 'flex' : 'none',
        position: 'relative',
        width: profileOpen ? '360px' : '0px',
        transform: 'none',
        backgroundColor: 'rgb(22, 22, 22)'
      }
    });
    workspace.append(shell1, profilePanel);
    main.append(workspace);
    body.append(main);
    styleSheets = [{
      cssRules: [
        ...(borderRestored ? [{
          nameList: ['op-composer-border', 'components']
        }, {
          name: 'op-composer-border',
          cssRules: [{
            selectorText: '[data-composer-layout]',
            style: {
              getPropertyValue: prop => (prop === 'border-top-width' ? '1px' : prop === 'border-top-style' ? 'solid' : ''),
              getPropertyPriority: prop => ((prop === 'border-top-width' || prop === 'border-top-style') ? 'important' : '')
            }
          }]
        }] : []),
        {
          name: 'components',
          cssRules: [{
            selectorText: '.ComposerBorder__x9k2m7',
            style: {
              getPropertyValue: prop => (prop === 'border-top-width' ? '0px' : prop === 'border-top-style' ? 'none' : ''),
              getPropertyPriority: prop => ((prop === 'border-top-width' || prop === 'border-top-style') ? 'important' : '')
            }
          }]
        }
      ]
    }];
  }
  if (hostname === 'chatgpt.com' && variant === 'nextgen-home') {
    const main = create('main', {
      attrs: { id: 'main-nextgen-99999' },
      rect: { x: 260, y: 0, width: 1280, height: 900, left: 260, top: 0, right: 1540, bottom: 900 },
      style: { display: 'flex', flexDirection: 'column', alignItems: 'stretch', width: '1280px', maxWidth: 'none', marginLeft: '0px', marginRight: '0px', position: 'relative' }
    });
    const respShell = create('div', {
      classes: ['[--thread-content-responsive-max-width:48rem]', 'homeShell__q8M2z4', '[--secret-home:68f0c2a1-4d3b-4e8a-9c71-2b5e8f0a6d13]'],
      rect: { x: 260, y: 0, width: 1280, height: 900 },
      style: {
        display: 'flex', flexDirection: 'column', alignItems: 'stretch', width: '1280px', maxWidth: 'none',
        marginLeft: '0px', marginRight: '0px', '--thread-content-responsive-max-width': '48rem'
      }
    });
    const homeStage = create('div', {
      classes: ['nextgen-home-stage'],
      rect: { x: 260, y: 52, width: 1280, height: 848 },
      style: { display: 'flex', flexDirection: 'column', alignItems: 'center', width: '1280px', maxWidth: 'none', marginLeft: '0px', marginRight: '0px' }
    });
    const contentsWrap = (parent, count) => {
      let cur = parent;
      for (let i = 0; i < count; i++) {
        const next = create('div', {
          classes: [`contentsWrap__a1B2c${i}d9`],
          rect: { x: 0, y: 0, width: 0, height: 0 },
          style: { display: 'contents', flexDirection: 'row', alignItems: 'normal', width: 'auto', maxWidth: 'none', marginLeft: '0px', marginRight: '0px' }
        });
        cur.append(next);
        cur = next;
      }
      return cur;
    };
    const grandparent = create('div', {
      classes: ['nextgen-composer-column'],
      rect: { x: 399, y: 360, width: 1001.8, height: 120 },
      style: { display: 'flex', flexDirection: 'column', alignItems: 'stretch', width: '1001.83px', maxWidth: '1001.83px', marginLeft: '139.1px', marginRight: '139.1px' }
    });
    const formParent = create('div', {
      classes: ['flex', 'flex-col', 'homeWrap__x7K9m2'],
      attrs: { 'data-secret-home-wrap': 'Private home wrapper note' },
      rect: { x: 399, y: 360, width: 41.3, height: 84 },
      style: { display: 'flex', flexDirection: 'column', alignItems: 'stretch', width: '41.33px', maxWidth: '1081.83px', marginLeft: '0px', marginRight: '960.5px' }
    });
    const formAttrs = { 'data-composer-placement': 'home', 'data-secret-form': 'Private home form note' };
    if (!variantOpts.withoutChatGPTComposerAttr) formAttrs['data-chatgpt-composer'] = '';
    const form = create('form', {
      attrs: formAttrs,
      rect: { x: 399, y: 360, width: 41.3, height: 84 },
      style: { display: 'block', width: '41.33px', maxWidth: 'none', marginLeft: '0px', marginRight: '0px' }
    });
    const compactSurfaceAttr = variantOpts.compactMarks ? { 'data-op-composer-compact': 'true' } : {};
    const compactGridAttr = variantOpts.compactMarks ? { 'data-op-composer-compact-grid': 'true' } : {};
    const layout = create('div', {
      attrs: { 'data-composer-layout': 'multiline', role: 'presentation', 'data-op-composer-surface': 'true', ...compactSurfaceAttr },
      classes: ['nextgenCard__f4N8p2'],
      rect: { x: 399, y: 360, width: 41.3, height: 84, left: 399, top: 360, right: 440.3, bottom: 444 },
      style: { display: 'block', position: 'relative', zIndex: '10', width: '41.33px', maxWidth: 'none', marginLeft: '0px', marginRight: '0px', borderBottomWidth: '1px' },
      getRect: () => {
        if (variantOpts.throwOnAB && html.getAttribute('data-op-composer') === 'false') {
          throw new Error('simulated A/B reflow failure');
        }
        const enabledVal = html.getAttribute('data-op-enabled');
        const composerVal = html.getAttribute('data-op-composer');
        let w = 768;
        if (enabledVal === 'true' && composerVal === 'true') w = 41.33;
        else if (enabledVal === 'true' && composerVal === 'false') w = 16;
        return { x: 399, y: 360, left: 399, top: 360, width: w, height: 84, right: 399 + w, bottom: 444 };
      }
    });
    const grid = create('div', {
      attrs: { 'data-composer-rows': 'stacked', 'data-composer-footer-responsive': '', ...compactGridAttr },
      style: { display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)' }
    });
    const leading = create('div', { attrs: { 'data-composer-leading-controls': '' } });
    const addBtn = create('button', { attrs: { type: 'button', 'aria-label': 'Add files and more' } });
    leading.append(addBtn);
    const primary = create('div', { classes: ['nextgen-composer-primary'] });
    const editor = create('div', { attrs: { contenteditable: 'true', role: 'textbox', 'data-placeholder': 'Ask anything private' }, contentEditable: true });
    primary.append(editor);
    const expansion = create('div', { attrs: { 'data-composer-expansion-control': '' } });
    const trailing = create('div', { attrs: { 'data-composer-trailing-controls': '' } });
    const modelBtn = create('button', { attrs: { type: 'button', 'aria-label': 'Select ChatGPT model', 'data-selected-reasoning-effort': 'high' } });
    trailing.append(modelBtn);
    grid.append(leading, primary, expansion, trailing);
    layout.append(grid);
    if (variantOpts.withDrawer) {
      const overlap = variantOpts.drawerOverlapPx ?? 5;
      const drawer = create('div', {
        attrs: { id: 'work-drawer-88123', 'data-secret-drawer': 'Private drawer metadata' },
        classes: ['work-utility-drawer', 'workDrawer__k7M3p9'],
        rect: { x: 399, y: 443, width: 768, height: 42, left: 399, top: 443, right: 1167, bottom: 485 },
        style: { display: 'block', position: 'absolute', zIndex: '0', top: '100%' }
      });
      const drawerInner = create('div', {
        classes: ['work-utility-drawer-inner', 'drawerInner__p2Q8w4'],
        rect: { x: 399, y: 423, width: 768, height: 62, left: 399, top: 423, right: 1167, bottom: 485 },
        style: { display: 'block', marginTop: '-20px', paddingTop: '16px', backgroundColor: 'rgba(0, 0, 0, 0)' }
      });
      const surfaceTop = 444 - overlap;
      const drawerSurface = create('div', {
        attrs: { role: 'group', 'aria-label': 'Private workspace tools', 'data-secret-surface': 'Secret surface note' },
        classes: ['work-utility-drawer-surface', 'drawerSurface__m5R9n1'],
        rect: { x: 399, y: surfaceTop, width: 768, height: 46, left: 399, top: surfaceTop, right: 1167, bottom: surfaceTop + 46 },
        style: {
          display: 'flex', position: 'relative', zIndex: 'auto',
          backgroundColor: 'rgb(47, 47, 47)',
          borderRadius: '0px 0px 16px 16px',
          borderTopWidth: '0px', borderBottomWidth: '0px'
        }
      });
      for (const label of ['Choose project private', 'Files private', 'Plugins private', 'Open desktop app private']) {
        const btn = create('button', {
          attrs: { type: 'button', 'aria-label': label },
          rect: { x: 410, y: surfaceTop + 10, width: 110, height: 28 },
          style: { display: 'inline-flex', backgroundColor: 'rgba(0, 0, 0, 0)' }
        });
        drawerSurface.append(btn);
      }
      drawerInner.append(drawerSurface);
      drawer.append(drawerInner);
      if (variantOpts.drawerContentsDepth) {
        contentsWrap(layout, variantOpts.drawerContentsDepth).append(drawer);
      } else {
        layout.append(drawer);
      }
    }
    if (variantOpts.withFormCornerButton) {
      const formCornerBtn = create('button', {
        attrs: { type: 'button', 'aria-label': 'Private form corner action' },
        rect: { x: 1480, y: 840, width: 36, height: 36, left: 1480, top: 840, right: 1516, bottom: 876 },
        style: { display: 'inline-flex', position: 'fixed' }
      });
      form.append(formCornerBtn);
    }
    form.append(layout);
    formParent.append(form);
    contentsWrap(grandparent, 5).append(formParent);
    contentsWrap(homeStage, 5).append(grandparent);
    respShell.append(homeStage);
    main.append(respShell);
    body.append(main);
  }
  const document = {
    documentElement: html,
    body,
    styleSheets,
    querySelector: sel => html.querySelector(sel),
    querySelectorAll: sel => html.querySelectorAll(sel)
  };
  return {
    location: { hostname, pathname: '/c/secret-conversation-id', search: '?token=secret' },
    innerWidth: 1540,
    innerHeight: 900,
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: true }),
    document,
    getComputedStyle(element, pseudo) {
      const source = pseudo ? (element.pseudos?.[pseudo] || { content: 'none' }) : element.style;
      return {
        ...source,
        getPropertyValue: prop => String(source[prop] || '')
      };
    }
  };
}

test('structure probe collects pseudo paint/mask, full ancestor depth, siblingsAfter and cornerFloats cleanly', () => {
  const vm = require('node:vm');
  const probeSource = fs.readFileSync(path.join(ROOT, PROBE), 'utf8');

  const runProbe = host => JSON.parse(JSON.stringify(vm.runInNewContext(probeSource, makeMockDom(host))));
  const chatgpt = runProbe('chatgpt.com');
  const chatgptJson = JSON.stringify(chatgpt);
  assert.equal(chatgptJson.includes('Private user text'), false, 'redacts long data values');
  assert.equal(chatgptJson.includes('Help and shortcuts'), false, 'never leaks aria-label');
  assert.equal(chatgptJson.includes('Scroll to bottom'), false, 'never leaks scroll-to-bottom aria-label');
  assert.equal(chatgptJson.includes('Secret top placeholder'), false, 'redacts *-placeholder-content custom properties');
  assert.equal(chatgptJson.includes('corner-help-98765'), false, 'never leaks element id');
  assert.equal(chatgptJson.includes('secret.example'), false, 'never leaks href or url(...)');
  assert.equal(chatgptJson.includes('secret-conversation-id'), false, 'never leaks page path');
  assert.equal(chatgptJson.includes('68f0c2a1-4d3b-4e8a-9c71-2b5e8f0a6d13'), false, 'redacts UUID in viewTransitionName and CSS values');
  assert.equal(chatgptJson.includes('r_5f2c9a81'), false, 'redacts mixed-id in viewTransitionName and CSS values');
  assert.equal(chatgptJson.includes('4f8a1c2e9b7d'), false, 'redacts long hex in CSS values');

  assert.equal(chatgpt.targets.composerAncestors.count, 9, 'collects deeper ancestor chain (> 6 levels) up through html');
  assert.equal(chatgpt.targets.composerAncestors.samples.length, 9, 'ancestorsOf collects beyond old depth 6');
  assert.ok(chatgpt.targets.composerAncestors.samples.some(s => s.classes.includes('page')), 'captures .page ancestor');
  assert.ok(chatgpt.targets.composerAncestors.samples.some(s => s.tag === 'body'), 'captures body ancestor');

  const dock = chatgpt.targets.composerAncestors.samples.find(s => s.classes.includes('content-fade_b9xk'));
  assert.ok(dock?.pseudos?.before?.hasContent, 'attaches ::before pseudo details when content exists');
  assert.match(dock.pseudos.before.backgroundImage, /linear-gradient/);
  assert.match(dock.pseudos.before.maskImage, /linear-gradient/);
  assert.ok(dock?.pseudos?.after?.hasContent, 'attaches ::after pseudo details when content exists');
  assert.equal(dock.pseudos.after.left, '0px');
  assert.equal(dock.pseudos.after.right, '0px');
  assert.equal(dock.pseudos.after.zIndex, '-1');
  assert.match(dock.pseudos.after.boxShadow, /#2b2738/);
  assert.equal(dock.pseudos.after.boxShadow.includes('url([url])'), true, 'redacts url(...) inside pseudo boxShadow');
  assert.equal(dock.style.boxShadow, '0 -24px 0 0 #2b2738, 0 18px 0 0 rgba(43, 39, 56, 0.9490196078431372)', 'preserves hex colors and floating point numbers in boxShadow');
  assert.equal(dock.style['--sharp-edge-bottom-shadow'], '0 -24px 0 0 #2b2738, 0 18px 0 0 #2b2738');
  assert.equal(dock.style['--sharp-edge-bottom-shadow-placeholder-content'], '[text]');
  assert.equal(dock.style['--sharp-edge-top-shadow'], '0 2px 0 0 #2b2738');
  assert.equal(dock.style['--sharp-edge-top-shadow-placeholder-content'], '[text]');
  assert.equal(dock.style['--composer-surface-primary'], 'rgba(48, 48, 48, 0.9490196078431372)');
  assert.equal(dock.style['--main-surface-primary'], '#212121');
  assert.equal(dock.rect.bottom, 844);
  assert.equal(dock.rect.viewportBottomOffset, 56);

  assert.equal(chatgpt.targets.contentFades.count, 4, 'finds all 4 contentFade nodes');
  assert.equal(chatgpt.targets.contentFades.samples.length, 4, 'spec.limit collects contentFades beyond SAMPLE_LIMIT=3');
  const fadeContainer = chatgpt.targets.contentFades.samples.find(s => s.classes.includes('content-fade-container'));
  assert.ok(fadeContainer?.pseudos?.after?.hasContent, 'captures non-empty container .content-fade::after');
  assert.equal(fadeContainer.pseudos.before.hasContent, false, 'treats content: normal as hasContent=false');
  const normalFade = chatgpt.targets.contentFades.samples.find(s => s.classes.includes('fade-mask_a1'));
  assert.equal(normalFade.pseudos, undefined, 'omits pseudos when ::before is normal and ::after is none');
  const extraFade = chatgpt.targets.contentFades.samples.find(s => s.classes.includes('content-fade_extra'));
  assert.equal(extraFade.style.maxWidth, '100000px', 'does not redact numeric CSS lengths');
  assert.equal(extraFade.style.zIndex, '2147483647', 'does not redact max z-index integer');
  assert.equal(extraFade.style.backgroundImage, 'translate3d(0px, 0px, 0px)', 'does not redact translate3d keyword');
  assert.equal(extraFade.style.boxShadow, '0 0 0 #00000014 [id] [id] [id] url([url])', 'redacts UUID, mixed-id, long hex, and url(...) while keeping 8-digit hex colors');
  assert.equal(extraFade.style['--sharp-edge-bottom-shadow-placeholder-content'], '[url]', 'redacts URL in placeholder-content custom prop via redactValue');

  assert.equal(chatgpt.targets.threadBottomSiblings.count, 1, 'captures siblings after #thread-bottom');
  assert.deepEqual(chatgpt.targets.threadBottomSiblings.samples[0].classes, ['thread-bottom-trailing-spacer']);

  assert.equal(chatgpt.targets.dockSiblings.count, 4, 'captures external siblings after #thread-bottom-container');
  const [outerSpacer, outerDisclaimer, vtUuidShell, vtMixedShell] = chatgpt.targets.dockSiblings.samples;
  assert.equal(outerSpacer.classes[0], 'dock-outer-spacer');
  assert.equal(outerSpacer.childCount, 0);
  assert.equal(outerDisclaimer.classes[0], 'disclaimer-outer-wrap');
  assert.equal(outerDisclaimer.style.marginTop, '-8px');
  assert.equal(outerDisclaimer.style.marginBottom, '0px');
  assert.equal(outerDisclaimer.style.viewTransitionName, 'disclaimer-shell');
  assert.equal(vtUuidShell.style.viewTransitionName, '[id]', 'redacts UUID in viewTransitionName via redactValue');
  assert.equal(vtMixedShell.style.viewTransitionName, '[id]', 'redacts mixed-id in viewTransitionName via redactValue');

  assert.equal(chatgpt.targets.disclaimerShells.count, 4, 'disclaimerShells captures disclaimer classes, testids, and view-transition-name styles');
  assert.equal(chatgpt.targets.disclaimerShells.samples.length, 4);

  assert.deepEqual(chatgpt.bottomOffsets, { dockBottomOffset: 56, threadFooterBottomOffset: null, composerBottomOffset: 70 });

  const mainAnc = chatgpt.targets.composerAncestors.samples.find(s => s.tag === 'main');
  assert.equal(mainAnc?.style['--thread-content-max-width'], '48rem', 'reads --thread-content-max-width on main');
  assert.equal(mainAnc?.style.minHeight, '0px', 'STYLE_KEYS includes minHeight');

  assert.equal(chatgpt.targets.composerSiblings.count, 2, 'collects siblings after ChatGPT composer form');
  const [spacer, disclaimer] = chatgpt.targets.composerSiblings.samples;
  assert.deepEqual({ cls: spacer.classes[0], childCount: spacer.childCount, hasInteractive: spacer.hasInteractive }, { cls: 'composer-below-spacer', childCount: 0, hasInteractive: false });
  assert.deepEqual({ cls: disclaimer.classes[0], childCount: disclaimer.childCount, hasInteractive: disclaimer.hasInteractive, minHeight: disclaimer.style.minHeight }, { cls: 'disclaimer_v7rk', childCount: 1, hasInteractive: true, minHeight: '44px' });

  assert.equal(chatgpt.targets.cornerFloats.count, 1, 'captures corner button while excluding dialog, op-owned, form child and nested span');
  assert.deepEqual(chatgpt.targets.cornerFloats.samples[0].classes, ['host-corner-help']);

  assert.equal(chatgpt.targets.userBubbleAncestors.count, 8, 'collects ChatGPT userBubbleAncestors up to depth 8');
  assert.equal(chatgpt.targets.userBubbleAncestors.samples.length, 8);
  assert.ok(chatgpt.targets.userBubbleAncestors.samples.some(s => s.classes.includes('user-bubble-wrap')), 'captures bubble wrapper');
  assert.ok(chatgpt.targets.userBubbleAncestors.samples.some(s => s.classes.includes('user-turn') && s.data['data-content-search-unit-key'] === '[id]:0:user'), 'captures .user-turn with redacted unit key');
  assert.ok(chatgpt.targets.userBubbleAncestors.samples.some(s => s.data['data-turn-key'] === '[id]'), 'captures [data-turn-key] with redacted key');
  const chatgptTranscriptAnc = chatgpt.targets.userBubbleAncestors.samples.find(s => s.classes.includes('transcriptContent_q8xz'));
  assert.ok(chatgptTranscriptAnc, 'captures transcriptContent in userBubbleAncestors');
  assert.equal(chatgptTranscriptAnc.style['--thread-content-max-width'], '48rem');
  assert.equal(chatgptTranscriptAnc.style['--user-chat-width'], '70%');
  assert.equal(chatgptJson.includes('Private sidebar title'), false, 'redacts data-* on sidebarActive');
  assert.equal(chatgptJson.includes('Private sidebar label'), false, 'never leaks aria-label on sidebarActive');
  assert.equal(chatgpt.targets.sidebarActive.count, 2, 'collects ChatGPT sidebarActive outer row and inner link without duplicates');
  assert.ok(chatgpt.targets.sidebarActive.samples.some(s => s.classes.includes('sidebar-active-row') && s.style.borderRadius === '10px' && s.data['data-secret-row'] === '[text]'));
  assert.ok(chatgpt.targets.sidebarActive.samples.some(s => s.tag === 'a' && s.hasAriaLabel === true));

  const gemini = runProbe('gemini.google.com');
  const geminiJson = JSON.stringify(gemini);
  assert.equal(geminiJson.includes('Private gemini sidebar label'), false, 'never leaks Gemini sidebarActive aria-label');
  assert.equal(geminiJson.includes('4f8a1c2e9b7d'), false, 'redacts Gemini sidebarActive hex ids');
  assert.equal(gemini.targets.sidebarActive.count, 1, 'collects Gemini sidebarActive without duplicates across nested sidebar containers');
  assert.equal(gemini.targets.sidebarActive.samples[0].classes[0], 'conversation-item');
  assert.equal(gemini.targets.sidebarActive.samples[0].data['data-conversation-id'], '[id]');
  assert.equal(gemini.targets.sidebarActive.samples[0].style.borderRadius, '999px');
  assert.equal(gemini.targets.sidebarActive.samples[0].pseudos?.before?.hasContent, true);
  assert.equal(gemini.targets.sidebarActive.samples[0].pseudos?.before?.backgroundColor, 'rgba(168, 199, 250, 0.12)');
  assert.equal(gemini.targets.sidebar.samples[0].style['--gem-sys-color--on-surface'], '#e3e3e3');
  assert.equal(gemini.targets.inputSiblings.count, 1, 'collects siblings after Gemini .input-area-container');
  assert.equal(gemini.targets.inputSiblings.samples[0].tag, 'hallucination-disclaimer');
  assert.equal(gemini.targets.inputSiblings.samples[0].hasInteractive, false);
  assert.equal(gemini.targets.inputAncestors.count, 6, 'collects Gemini inputAncestors chain');
  assert.equal(gemini.targets.inputAncestors.samples.length, 6);
  assert.equal(gemini.targets.userBubbleAncestors.count, 8, 'collects Gemini userBubbleAncestors up to depth 8');
  assert.equal(gemini.targets.userBubbleAncestors.samples.length, 8);
  assert.ok(gemini.targets.userBubbleAncestors.samples.some(s => s.classes.includes('user-query-bubble-container') && s.style.maxWidth === '520px'));
  assert.ok(gemini.targets.userBubbleAncestors.samples.some(s => s.classes.includes('query-content') && s.style.maxWidth === '588px'));
  assert.ok(gemini.targets.userBubbleAncestors.samples.some(s => s.tag === 'user-query' && s.style.maxWidth === '708px'));
  const geminiChatWindow = gemini.targets.userBubbleAncestors.samples.find(s => s.tag === 'chat-window');
  assert.ok(geminiChatWindow, 'captures chat-window in userBubbleAncestors');
  assert.equal(geminiChatWindow.style['--bard-chat-window-content-width-default'], '744px');
  assert.equal(geminiChatWindow.style['--bard-chat-window-content-width'], '708px');
  assert.equal(gemini.targets.userQueryText.count, 2, 'collects Gemini userQueryText nodes');
  assert.ok(gemini.targets.userQueryText.samples.some(s => s.classes.includes('query-text') && s.style.maxWidth === '458px'));
  assert.ok(gemini.targets.userQueryText.samples.some(s => s.classes.includes('query-text-line') && s.style.maxWidth === '458px'));
  assert.ok(gemini.targets.inputAreaChildren.count >= 2, 'collects Gemini inputAreaChildren');
  assert.ok(gemini.targets.inputAreaChildren.samples.some(s => s.tag === 'input-area-v2'));
  assert.ok(gemini.targets.inputAreaChildren.samples.some(s => s.classes.includes('text-input-field')));
  assert.deepEqual(gemini.bottomOffsets, { dockBottomOffset: 0, threadFooterBottomOffset: null, composerBottomOffset: 38 });
  assert.equal(gemini.targets.cornerFloats.count, 1, 'captures Gemini corner button while excluding input-area-v2 inner float');
  assert.deepEqual(gemini.targets.cornerFloats.samples[0].classes, ['host-corner-help']);

  assert.equal(chatgpt.targets.composerButtons.count, 1, 'captures ChatGPT composer button with redacted subtree');
  assert.equal(chatgpt.targets.composerButtons.samples[0].data['data-composer-voice-start'], 'true');
  assert.equal(chatgpt.targets.composerButtons.samples[0].data['data-secret-btn'], '[text]');
  assert.equal(chatgpt.targets.composerButtons.samples[0].style['--icon-inverted'], '#000000');
  assert.equal(chatgpt.targets.composerButtons.samples[0].subtree[0].tag, 'span');
  assert.equal(chatgpt.targets.composerButtons.samples[0].subtree[0].children[0].tag, 'svg');
  assert.equal(chatgpt.targets.composerButtons.samples[0].subtree[0].children[0].style.fill, 'rgb(0, 0, 0)');

  const unknown = runProbe('unknown.example');
  assert.deepEqual(unknown.bottomOffsets, { dockBottomOffset: null, threadFooterBottomOffset: null, composerBottomOffset: null });
});

test('structure probe reports the painted composer footer: ancestor depth, boxless wrappers, pseudo paint and anchor positioning', () => {
  const vm = require('node:vm');
  const probeSource = fs.readFileSync(path.join(ROOT, PROBE), 'utf8');
  const result = JSON.parse(JSON.stringify(vm.runInNewContext(probeSource, makeMockDom('chatgpt.com', 'deep-footer'))));
  const json = JSON.stringify(result);
  for (const secret of ['Private user text', 'Private disclaimer prose', 'Secret footer label', 'Secret_private_phrase', 'secret.example', '5f2c9a81-0d3e-4b7a-9c61-2e8f0a6d13b4', '68f0c2a1-4d3b-4e8a-9c71-2b5e8f0a6d13', 'prompt-textarea', 'secret-conversation-id', '12345', '987654321']) {
    assert.equal(json.includes(secret), false, `probe output omits ${secret}`);
  }
  // v0.4.4 #46: bottomOffsets resolve from Thread Footer when #thread-bottom-container is absent.
  assert.deepEqual(result.bottomOffsets, { dockBottomOffset: 48, threadFooterBottomOffset: 48, composerBottomOffset: 72 });

  const footer = result.targets.composerFooter;
  assert.equal(footer.count, 1, 'finds the painted footer above the composer');
  assert.deepEqual(footer.chains, {
    form: { ancestors: 22, noBox: 18 },
    composerLayout: { ancestors: 23, noBox: 18 },
    editor: { ancestors: 25, noBox: 18 }
  }, 'counts ancestors from form, Composer Surface and editor to the painted footer, and those that generate no box');
  assert.deepEqual(footer.markers, { scrollFooter: 16, composerBackdrop: 11 }, 'reports where the host footer markers sit on the form chain');
  const [sample] = footer.samples;
  assert.deepEqual(sample.classes, ['footer-A8ZvKV']);
  assert.equal(sample.style.position, 'absolute');
  assert.equal(sample.style.zIndex, '20');
  assert.equal(sample.anchor.anchorScope, '--thread-composer', 'reports the footer anchor scope');
  assert.equal(footer.formAnchor.anchorName, '--thread-composer', 'reports the composer anchor name');
  assert.match(sample.pseudos.before.backgroundImage, /linear-gradient\(rgba\(0, 0, 0, 0\), rgb\(14, 14, 14\)\)/);
  assert.equal(sample.pseudos.after.backgroundColor, 'rgb(14, 14, 14)');
  for (const pseudo of ['before', 'after']) {
    assert.equal(sample.pseudos[pseudo].insetInlineStart, '16px', `${pseudo} inset-inline-start`);
    assert.equal(sample.pseudos[pseudo].insetInlineEnd, '16px', `${pseudo} inset-inline-end`);
  }
  assert.equal(sample.pseudos.before.top, '50px');
  assert.equal(sample.pseudos.after.bottom, '0px');

  // v0.4.4 #46: Thread Footer internals (::after inset, width vars, internal spacers & disclaimers), outer wrappers & scroller overlap.
  assert.equal(footer.scrollFooter?.style['--thread-composer-bottom-inset'], '24px');
  assert.equal(footer.scrollFooter?.pseudos?.after?.height, '24px');
  assert.equal(footer.composerBackdrop?.style['--thread-content-max-width'], '48rem');
  assert.equal(footer.composerBackdrop?.style['--thread-content-responsive-max-width'], '48rem');
  assert.equal(footer.composerBackdrop?.style['--thread-body-max-width'], '48rem');
  assert.ok(footer.internalSpacers.some(s => s.classes.includes('thread-footer-spacer_v4') && s.childCount === 0 && s.hasInteractive === false), 'captures internal empty spacer inside Thread Footer');
  assert.ok(footer.internalDisclaimers.some(s => s.classes.includes('disclaimer_v7rk') && s.style.viewTransitionName === '[id]' && s.data['data-secret-note'] === '[text]'), 'captures & redacts internal disclaimer inside Thread Footer');

  const outer = result.targets.outerWrappers;
  assert.ok(outer.count >= 3, 'captures outer non-scrolling wrappers above the scroller');
  assert.ok(outer.samples.some(s => s.classes.includes('[--thread-content-top-inset:0px]') && s.style.paddingBottom === '24px' && s.classes.includes('[--secret-token:[id]]') && s.classes.includes('after:content-["[text]"]') && s.classes.includes('hover:[id]') && s.classes.includes('[--uid:[id]]')), 'captures outer wrapper 1 paddingBottom & redacts secrets and numeric IDs inside Tailwind arbitrary classes');
  assert.ok(outer.samples.some(s => s.classes.includes('[--thread-content-responsive-max-width:48rem]') && s.style.paddingBottom === '24px' && s.style['--thread-content-responsive-max-width'] === '48rem' && s.classes.includes('[--secret-bg:url([url])]')), 'captures outer wrapper 2 paddingBottom & custom property');
  assert.ok(outer.samples.some(s => s.classes.includes('[--thread-content-x:initial]') && s.style.paddingBottom === '0px'), 'captures scroll-layout wrapper');

  assert.equal(result.targets.threadScrollFooter.count, 1);
  assert.equal(result.targets.threadComposerBackdrop.count, 1);
  assert.equal(result.targets.composerBackdropSiblings.count, 3, 'captures siblings after [data-thread-composer-backdrop]');
  assert.ok(result.targets.composerBackdropSiblings.samples.some(s => s.classes.includes('thread-footer-spacer_v4')));
  assert.ok(result.targets.composerBackdropSiblings.samples.some(s => s.classes.includes('disclaimer_v7rk')));

  const overlap = result.targets.scrollerOverlap;
  assert.equal(overlap.found, true, 'finds conversation scroller');
  assert.equal(overlap.scroller.paddingBottom, '0px');
  assert.equal(overlap.scroller.overflowY, 'auto');
  assert.equal(overlap.scroller.containsFooter, true);
  assert.equal(overlap.scroller.containsComposer, true);
  assert.equal(overlap.scroller.rect.bottom, 852);
  assert.equal(overlap.footerTop, 692);
  assert.equal(overlap.composerTop, 728);
  assert.equal(overlap.footerOverlapPx, 160);
  assert.equal(overlap.composerOverlapPx, 124);

  const plain = JSON.parse(JSON.stringify(vm.runInNewContext(probeSource, makeMockDom('chatgpt.com'))));
  assert.equal(plain.targets.composerFooter.count, 1, 'the v0.4.2 in-flow dock also paints a ::before');
  assert.deepEqual(plain.targets.composerFooter.samples[0].classes, ['content-fade_b9xk']);
  assert.deepEqual(plain.targets.composerFooter.chains.form, { ancestors: 3, noBox: 0 }, 'the in-flow dock sits three boxed layers above the form');
  assert.deepEqual(plain.targets.composerFooter.markers, { scrollFooter: null, composerBackdrop: null }, 'no host footer markers on the v0.4.2 shape');
  assert.equal(plain.targets.scrollerOverlap.found, true);
  assert.equal(plain.targets.scrollerOverlap.scroller.containsFooter, false);
});

test('structure probe samples ChatGPT Work Model Capsule effort slots, visibility, separation and redacts hashed classes', () => {
  const vm = require('node:vm');
  const probeSource = fs.readFileSync(path.join(ROOT, PROBE), 'utf8');

  const clean = JSON.parse(JSON.stringify(vm.runInNewContext(probeSource, makeMockDom('chatgpt.com', 'work-model', { effort: 'medium' }))));
  const cleanJson = JSON.stringify(clean);
  for (const secret of [
    'Select ChatGPT model private',
    'Private work draft',
    'Private model note',
    'GPT-6.2 Sol private',
    'workCard__a8K2m9',
    'workBtn__a8K2m9',
    'css-1k9x8m7q',
    'workWrap_9f8e7d6c',
    'modelLabel__b7M4q2',
    'effortViewport_8a4c2e9f',
    'effortSlot_9f8e7d6c',
    'secret-conversation-id'
  ]) {
    assert.equal(cleanJson.includes(secret), false, `Work probe omits "${secret}"`);
  }

  const capsule = clean.targets.modelCapsule;
  assert.equal(capsule.count, 1, 'finds Work Model Capsule button');
  const [sample] = capsule.samples;
  assert.equal(sample.classes, undefined, 'modelCapsule sample emits no raw class list');
  assert.equal(sample.selectedEffort, 'medium');
  assert.equal(sample.effortSlotCount, 9);
  assert.equal(sample.visibleSlotCount, 1);
  assert.equal(sample.blurredVisibleSlotCount, 0);
  assert.equal(sample.ariaHiddenSlotCount, 8);
  assert.equal(sample.hasSeparateModelLabel, true);
  assert.equal(sample.hasEffortViewport, true);
  assert.equal(sample.labelAndViewportSeparated, true);
  assert.equal(sample.directChildWrapsBoth, true);
  assert.equal(sample.isDualSegment, true);
  assert.equal(sample.modelLabel.style.color, 'rgb(236, 236, 236)');
  assert.equal(sample.modelLabel.style.fontWeight, '500');
  assert.equal(sample.slots.length, 9);
  const activeSlot = sample.slots.find(slot => slot.effort === 'medium');
  assert.deepEqual(
    { visible: activeSlot?.visible, ariaHidden: activeSlot?.ariaHidden, opacity: activeSlot?.opacity, filter: activeSlot?.filter },
    { visible: true, ariaHidden: false, opacity: '1', filter: 'blur(0px)' }
  );
  const inactiveSlots = sample.slots.filter(slot => slot.effort !== 'medium');
  assert.equal(inactiveSlots.length, 8);
  for (const slot of inactiveSlots) {
    assert.equal(slot.visible, false, `inactive effort ${slot.effort} is hidden`);
    assert.equal(slot.ariaHidden, true, `inactive effort ${slot.effort} keeps aria-hidden`);
    assert.equal(slot.opacity, '0', `inactive effort ${slot.effort} keeps opacity 0`);
    assert.equal(slot.filter, 'blur(4px)', `inactive effort ${slot.effort} keeps blur(4px)`);
  }

  // Falsifiability check: when opacity: 1 overrides the 8 blurred inactive slots, the probe detects all 9 visible + 8 blurred.
  const buggy = JSON.parse(JSON.stringify(vm.runInNewContext(probeSource, makeMockDom('chatgpt.com', 'work-model-buggy', { effort: 'medium' }))));
  assert.equal(buggy.targets.modelCapsule.samples[0].visibleSlotCount, 9, 'detects opacity override exposing all 9 effort slots');
  assert.equal(buggy.targets.modelCapsule.samples[0].blurredVisibleSlotCount, 8, 'detects 8 blurred inactive slots overlapping active label');
});

test('structure probe samples ChatGPT Dots border @layer cascade, sibling gradient band, opaque canvas shells, flex scroller, and profile panel privately', () => {
  const vm = require('node:vm');
  const probeSource = fs.readFileSync(path.join(ROOT, PROBE), 'utf8');

  const closed = JSON.parse(JSON.stringify(vm.runInNewContext(probeSource, makeMockDom('chatgpt.com', 'dots-view', { profileOpen: false }))));
  const closedJson = JSON.stringify(closed);
  for (const secret of [
    'Private profile panel',
    'Private dots secret',
    'Add files and more',
    'Send prompt',
    'ComposerBorder__x9k2m7',
    'dotsBand_8a4c2e9f',
    'dotsShell__b7M4q2',
    'profileRail__c4D9p1',
    'secret-conversation-id'
  ]) {
    assert.equal(closedJson.includes(secret), false, `Dots probe omits "${secret}"`);
  }

  assert.equal(closed.targets.modelCapsule.count, 0, 'Dots view has no Model Capsule');
  assert.deepEqual(closed.bottomOffsets, { dockBottomOffset: 0, threadFooterBottomOffset: null, composerBottomOffset: 16.6 });

  const dots = closed.targets.dotsView;
  assert.equal(dots.composerBorder.found, true);
  assert.equal(dots.composerBorder.hasVisibleBorder, false);
  assert.equal(dots.composerBorder.widths.top, '0px');
  assert.equal(dots.composerBorder.styles.top, 'none');
  assert.deepEqual(dots.composerBorder.cascade.declaredLayers, ['components']);
  assert.equal(dots.composerBorder.cascade.zeroBorderLayer, 'components');
  assert.equal(dots.composerBorder.cascade.layeredZeroBorderActive, true);
  assert.equal(dots.composerBorder.hasModelCapsule, false);
  assert.equal(dots.composerBorder.cardHeight, 42);
  assert.equal(dots.composerBorder.bottomGap, 16.6);

  assert.equal(dots.footerSiblingBackdrop.count, 1, 'captures 78px sibling gradient backdrop inside Dots footer');
  assert.equal(dots.footerSiblingBackdrop.samples[0].rect.height, 78);
  assert.match(dots.footerSiblingBackdrop.samples[0].style.backgroundImage, /linear-gradient/);
  assert.equal(dots.footerSiblingBackdrop.samples[0].classes, undefined, 'footerSiblingBackdrop emits no raw class list');

  assert.equal(dots.opaqueCanvasShells.count, 3, 'captures 3 nested opaque dark canvas shells inside Primary Surface');
  assert.deepEqual(
    dots.opaqueCanvasShells.samples.map(s => s.style.backgroundColor),
    ['rgb(33, 33, 33)', 'rgb(29, 29, 29)', 'rgb(24, 24, 24)']
  );
  assert.equal(dots.opaqueCanvasShells.samples[2].widthVars['--thread-content-responsive-max-width'], '48rem');

  assert.equal(dots.scrollerLayout.found, true);
  assert.equal(dots.scrollerLayout.isFlexColumn, true);
  assert.equal(dots.scrollerLayout.hasFadeMask, true);
  assert.equal(dots.scrollerLayout.after.flexShrink, '1');
  assert.equal(dots.scrollerLayout.afterCollapsedInFlexColumn, true);

  assert.equal(dots.profileSidePanel.open, false);
  assert.equal(dots.profileSidePanel.panel, null);
  assert.equal(dots.profileSidePanel.mainWidth, 1280);
  assert.equal(dots.profileSidePanel.conversationWidth, 1280);
  assert.equal(dots.profileSidePanel.rightInsetPx, 0);
  assert.equal(dots.profileSidePanel.composerCenterShiftPx, 0);

  const opened = JSON.parse(JSON.stringify(vm.runInNewContext(probeSource, makeMockDom('chatgpt.com', 'dots-view', { profileOpen: true }))));
  const openedJson = JSON.stringify(opened);
  assert.equal(openedJson.includes('Private profile panel'), false, 'open profile panel omits aria-label');
  assert.equal(openedJson.includes('profileRail__c4D9p1'), false, 'open profile panel omits hashed class');
  const panel = opened.targets.dotsView.profileSidePanel;
  assert.equal(panel.open, true);
  assert.equal(panel.panel.tag, 'aside');
  assert.equal(panel.panel.role, 'complementary');
  assert.equal(panel.panel.hasAriaLabel, true);
  assert.equal(panel.panel.rect.width, 360);
  assert.equal(panel.mainWidth, 1280);
  assert.equal(panel.conversationWidth, 920);
  assert.equal(panel.rightInsetPx, 360);
  assert.equal(panel.composerCenterShiftPx, -180);
  assert.equal(panel.composerClearsPanel, true);

  const restored = JSON.parse(JSON.stringify(vm.runInNewContext(probeSource, makeMockDom('chatgpt.com', 'dots-view', { borderRestored: true }))));
  assert.equal(restored.targets.dotsView.composerBorder.hasVisibleBorder, true, 'reports visible border once earlier @layer wins');
  assert.deepEqual(restored.targets.dotsView.composerBorder.cascade.declaredLayers, ['op-composer-border', 'components']);
  assert.equal(restored.targets.dotsView.composerBorder.cascade.layeredZeroBorderActive, false, 'layeredZeroBorderActive flips false when 1px border is visible');
});

test('structure probe walks full Composer Surface ancestor chain to main including all display: contents layers privately', () => {
  const vm = require('node:vm');
  const probeSource = fs.readFileSync(path.join(ROOT, PROBE), 'utf8');
  const result = JSON.parse(JSON.stringify(vm.runInNewContext(probeSource, makeMockDom('chatgpt.com', 'nextgen-home', {
    rootAttrs: { 'data-op-enabled': 'true', 'data-op-composer': 'true', 'data-op-home': 'true', 'data-op-content-width': 'wide' }
  }))));
  const json = JSON.stringify(result);
  for (const secret of [
    'main-nextgen-99999',
    'homeShell__q8M2z4',
    'homeWrap__x7K9m2',
    'nextgenCard__f4N8p2',
    'contentsWrap__a1B2c0d9',
    '68f0c2a1-4d3b-4e8a-9c71-2b5e8f0a6d13',
    'Private home wrapper note',
    'Private home form note',
    'Ask anything private',
    'Add files and more',
    'Select ChatGPT model',
    'secret-conversation-id'
  ]) {
    assert.equal(json.includes(secret), false, `next-gen home probe omits "${secret}"`);
  }

  const chain = result.targets.composerSurfaceAncestors;
  assert.ok(chain && chain.found, 'captures composerSurfaceAncestors');
  assert.equal(chain.reachedMain, true, 'walks all the way up to main without depth truncation');
  assert.equal(chain.totalCount, 16, 'captures all 16 ancestors (> 12) from Composer Surface through main');
  assert.equal(chain.chain.length, 16, 'does not truncate ancestor chain at depth 12 or SAMPLE_LIMIT');
  assert.equal(chain.contentsCount, 10, 'captures all 10 display: contents layers');
  assert.equal(chain.nonContentsCount, 6, 'counts 6 non-contents layout layers');
  assert.equal(chain.chain[chain.chain.length - 1].tag, 'main', 'ends chain at main');

  const formNode = chain.chain[0];
  assert.equal(formNode.tag, 'form');
  assert.equal(formNode.data['data-composer-placement'], 'home');

  const flexWrap = chain.chain[1];
  assert.equal(flexWrap.isContents, false);
  assert.equal(flexWrap.style.display, 'flex');
  assert.equal(flexWrap.style.flexDirection, 'column');
  assert.equal(flexWrap.style.alignItems, 'stretch');
  assert.equal(flexWrap.style.width, '41.33px');
  assert.equal(flexWrap.style.maxWidth, '1081.83px');
  assert.equal(flexWrap.style.marginLeft, '0px');
  assert.equal(flexWrap.style.marginRight, '960.5px');
  assert.ok(flexWrap.classes.includes('[id]'), 'redacts hashed class on flex wrapper');

  const firstContents = chain.chain[2];
  assert.equal(firstContents.isContents, true);
  assert.equal(firstContents.style.display, 'contents');

  const grandparent = chain.chain.find(entry => entry.classes.includes('nextgen-composer-column'));
  assert.ok(grandparent, 'captures vertical flex grandparent beyond display: contents layers');
  assert.equal(grandparent.style.flexDirection, 'column');
  assert.equal(grandparent.style.width, '1001.83px');
  assert.equal(grandparent.style.maxWidth, '1001.83px');
});

test('structure probe captures data-op-content-width, compact marks, and same-frame reversible A/B widths with exact data-op-* restoration', () => {
  const vm = require('node:vm');
  const probeSource = fs.readFileSync(path.join(ROOT, PROBE), 'utf8');
  const snapshotDataOpAttrs = dom => {
    const html = dom.document.documentElement;
    return Object.fromEntries(
      html.getAttributeNames()
        .filter(name => name.startsWith('data-op-'))
        .sort()
        .map(name => [name, html.getAttribute(name)])
    );
  };

  // Case 1: Active extension with wide preset, 0 compact marks, collapsed width recovering on extensionOff.
  const activeDom = makeMockDom('chatgpt.com', 'nextgen-home', {
    rootAttrs: {
      'data-op-enabled': 'true',
      'data-op-composer': 'true',
      'data-op-home': 'true',
      'data-op-content-width': 'wide',
      'data-op-effective-palette': 'obsidian'
    }
  });
  const activeBefore = snapshotDataOpAttrs(activeDom);
  const activeRes = JSON.parse(JSON.stringify(vm.runInNewContext(probeSource, activeDom)));
  assert.deepEqual(snapshotDataOpAttrs(activeDom), activeBefore, 'active extension: every data-op-* attribute on html is identical after A/B');

  const ab = activeRes.targets.composerWidthAB;
  assert.ok(ab && ab.found, 'captures composerWidthAB');
  assert.equal(ab.contentWidth, 'wide');
  assert.equal(ab.enabled, 'true');
  assert.equal(ab.composerRestyle, 'true');
  assert.equal(ab.home, 'true');
  assert.deepEqual(ab.compactMarks, { surface: 0, grid: 0 }, 'counts 0 compact marks on Home Chat');
  assert.deepEqual(ab.widths, { current: 41.3, composerRestyleOff: 16, extensionOff: 768 }, 'captures current, composerRestyleOff, and extensionOff widths');

  // Case 2: Un-extended native page (no data-op-* attributes present before probe) leaves zero attributes afterward.
  const nativeDom = makeMockDom('chatgpt.com', 'nextgen-home', { rootAttrs: {} });
  const nativeBefore = snapshotDataOpAttrs(nativeDom);
  assert.deepEqual(nativeBefore, {});
  const nativeRes = JSON.parse(JSON.stringify(vm.runInNewContext(probeSource, nativeDom)));
  assert.deepEqual(snapshotDataOpAttrs(nativeDom), {}, 'native page: absent data-op-* attributes are removed in finally (not left as "false")');
  assert.equal(nativeRes.targets.composerWidthAB.contentWidth, null);
  assert.equal(nativeRes.targets.composerWidthAB.enabled, null);
  assert.equal(nativeRes.targets.composerWidthAB.composerRestyle, null);
  assert.deepEqual(nativeRes.targets.composerWidthAB.widths, { current: 768, composerRestyleOff: 768, extensionOff: 768 });

  // Case 3: Partial attributes (data-op-enabled present, data-op-composer absent) + compact marks counted.
  const partialDom = makeMockDom('chatgpt.com', 'nextgen-home', {
    rootAttrs: { 'data-op-enabled': 'true', 'data-op-content-width': 'full' },
    compactMarks: true
  });
  const partialBefore = snapshotDataOpAttrs(partialDom);
  const partialRes = JSON.parse(JSON.stringify(vm.runInNewContext(probeSource, partialDom)));
  assert.deepEqual(snapshotDataOpAttrs(partialDom), partialBefore, 'partial attributes: existing kept identically, absent removed');
  assert.equal(partialDom.document.documentElement.hasAttribute('data-op-composer'), false);
  assert.equal(partialRes.targets.composerWidthAB.contentWidth, 'full');
  assert.deepEqual(partialRes.targets.composerWidthAB.compactMarks, { surface: 1, grid: 1 }, 'counts compact surface & grid marks');

  // Case 4: Even if reflow throws midway through A/B, finally still restores every data-op-* attribute identically.
  const throwDom = makeMockDom('chatgpt.com', 'nextgen-home', {
    rootAttrs: { 'data-op-enabled': 'true', 'data-op-composer': 'true', 'data-op-content-width': 'wide' },
    throwOnAB: true
  });
  const throwBefore = snapshotDataOpAttrs(throwDom);
  const throwRes = JSON.parse(JSON.stringify(vm.runInNewContext(probeSource, throwDom)));
  assert.deepEqual(snapshotDataOpAttrs(throwDom), throwBefore, 'finally restores exact data-op-* attributes even when A/B throws');
  assert.equal(throwRes.targets.composerWidthAB.error, 'Error');
});

test('structure probe captures Work Utility drawer geometry, overlap delta, stacking relation, and redacts drawer secrets', () => {
  const vm = require('node:vm');
  const probeSource = fs.readFileSync(path.join(ROOT, PROBE), 'utf8');

  // Absent when no Work Utility drawer exists.
  const noDrawer = JSON.parse(JSON.stringify(vm.runInNewContext(probeSource, makeMockDom('chatgpt.com', 'nextgen-home', { withDrawer: false }))));
  assert.equal(noDrawer.targets.workUtilityDrawer.found, false);

  // Overlapping Work Utility drawer (5px above card bottom).
  const overlapping = JSON.parse(JSON.stringify(vm.runInNewContext(probeSource, makeMockDom('chatgpt.com', 'nextgen-home', {
    withDrawer: true,
    drawerOverlapPx: 5
  }))));
  const json = JSON.stringify(overlapping);
  for (const secret of [
    'work-drawer-88123',
    'Private drawer metadata',
    'Private workspace tools',
    'Secret surface note',
    'Choose project private',
    'Files private',
    'Plugins private',
    'Open desktop app private',
    'workDrawer__k7M3p9',
    'drawerInner__p2Q8w4',
    'drawerSurface__m5R9n1'
  ]) {
    assert.equal(json.includes(secret), false, `Work drawer probe omits "${secret}"`);
  }

  const d = overlapping.targets.workUtilityDrawer;
  assert.equal(d.found, true);
  assert.equal(d.cardBottom, 444);
  assert.equal(d.cardPosition, 'relative');
  assert.equal(d.cardZIndex, '10');
  assert.equal(d.cardBorderBottomWidth, '1px');
  assert.equal(d.drawerSurfaceTop, 439);
  assert.equal(d.topDeltaPx, -5);
  assert.equal(d.overlapPx, 5);
  assert.equal(d.overlapsCardBottom, true);
  assert.equal(d.position, 'absolute');
  assert.equal(d.zIndex, '0');
  assert.equal(d.top, '100%');
  assert.equal(d.hasRoleGroup, true);
  assert.equal(d.buttonCount, 4);
  assert.equal(d.drawerSurface.role, 'group');
  assert.equal(d.drawerSurface.style.backgroundColor, 'rgb(47, 47, 47)');
  assert.equal(d.drawerSurface.style.borderRadius, '0px 0px 16px 16px');
  assert.ok(d.drawer.classes.includes('[id]'), 'redacts hashed class on drawer wrapper');
  assert.ok(d.drawerSurface.classes.includes('[id]'), 'redacts hashed class on drawer surface');

  // Aligned (zero overlap) drawer reports topDeltaPx >= 0, overlapPx === 0, overlapsCardBottom === false.
  const aligned = JSON.parse(JSON.stringify(vm.runInNewContext(probeSource, makeMockDom('chatgpt.com', 'nextgen-home', {
    withDrawer: true,
    drawerOverlapPx: 0
  }))));
  const a = aligned.targets.workUtilityDrawer;
  assert.equal(a.found, true);
  assert.equal(a.drawerSurfaceTop, 444);
  assert.equal(a.topDeltaPx, 0);
  assert.equal(a.overlapPx, 0);
  assert.equal(a.overlapsCardBottom, false);

  // Parity with src/adapters.js: unwraps display: contents wrappers around Work Utility drawer and excludes
  // form[data-composer-placement] (even without data-chatgpt-composer) from cornerFloats & composerForm selectors.
  const contentsWrapped = JSON.parse(JSON.stringify(vm.runInNewContext(probeSource, makeMockDom('chatgpt.com', 'nextgen-home', {
    withDrawer: true,
    drawerOverlapPx: 5,
    drawerContentsDepth: 2,
    withoutChatGPTComposerAttr: true,
    withFormCornerButton: true
  }))));
  const cw = contentsWrapped.targets.workUtilityDrawer;
  assert.equal(cw.found, true, 'unwraps display: contents wrappers when probing workUtilityDrawer');
  assert.equal(cw.overlapPx, 5);
  assert.equal(cw.buttonCount, 4);
  assert.equal(contentsWrapped.targets.composerForm.count, 1, 'composerForm matches form[data-composer-placement] without data-chatgpt-composer');
  assert.equal(contentsWrapped.targets.cornerFloats.count, 0, 'cornerFloats excludes controls inside form[data-composer-placement]');
  assert.equal(JSON.stringify(contentsWrapped).includes('Private form corner action'), false, 'omits aria-label on form corner button');
});

function makePNG(width, height, colorType, pixels) {
  const channels = colorType === 6 ? 4 : 3;
  const rows = [];
  const raw = (x, y, c) => (x < 0 || y < 0 ? 0 : pixels[(y * width + x) * channels + c]);
  const paeth = (a, b, c) => {
    const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  for (let y = 0; y < height; y++) {
    // Each row uses a different PNG filter type (None, Sub, Up, Average, Paeth), as browser encoders do.
    const filter = y % 5;
    const row = Buffer.alloc(1 + width * channels);
    row[0] = filter;
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < channels; c++) {
        const left = raw(x - 1, y, c), up = raw(x, y - 1, c), corner = raw(x - 1, y - 1, c);
        const predictor = [0, left, up, (left + up) >> 1, paeth(left, up, corner)][filter];
        row[1 + x * channels + c] = (raw(x, y, c) - predictor + 256) & 255;
      }
    }
    rows.push(row);
  }
  const chunk = (type, data) => {
    const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
    return Buffer.concat([length, Buffer.from(type, 'ascii'), data, Buffer.alloc(4)]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4);
  header[8] = 8; header[9] = colorType; header[10] = 0; header[11] = 0; header[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

test('measurement PNG decoder returns exact RGBA pixels for RGB and RGBA screenshots', async () => {
  const { decodePNG } = await import('./measure.mjs');
  const rgba = [10, 20, 30, 255, 200, 100, 50, 128, 0, 0, 0, 0, 255, 255, 255, 255, 7, 8, 9, 255, 70, 80, 90, 255];
  const decoded = decodePNG(makePNG(3, 2, 6, rgba));
  assert.equal(decoded.width, 3);
  assert.equal(decoded.height, 2);
  assert.deepEqual(decoded.at(1, 0), { r: 200, g: 100, b: 50, a: 128 });
  assert.deepEqual(decoded.at(2, 1), { r: 70, g: 80, b: 90, a: 255 });
  // Five rows exercise all five filter types.
  const rgb = Array.from({ length: 2 * 5 * 3 }, (_, index) => (index * 53 + 17) % 256);
  const opaque = decodePNG(makePNG(2, 5, 2, rgb));
  for (let y = 0; y < 5; y++) for (let x = 0; x < 2; x++) {
    const offset = (y * 2 + x) * 3;
    assert.deepEqual(opaque.at(x, y), { r: rgb[offset], g: rgb[offset + 1], b: rgb[offset + 2], a: 255 }, `pixel ${x},${y}`);
  }
});
