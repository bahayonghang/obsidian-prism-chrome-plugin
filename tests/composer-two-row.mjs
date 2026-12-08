/**
 * v0.3.1 #19: two-row prototype Composer Surface on the probe-derived fixtures.
 * Measures what the user sees (control geometry, host DOM order, native input behaviour) and that every
 * off switch restores the native single-row grid. Host behaviour (send on Enter, model menu, file picker)
 * is simulated by test-side handlers that are installed before the native snapshot.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { controlGeometry, decodePNG, channelGap } from './measure.mjs';
import { LIVE_SELECTORS, onLiveFixture, injectExtension, patchConfig, applyChatGPTWorkModelCapsule, setChatGPTWorkReasoningEffort, applyChatGPTDotsView, applyChatGPTNextGenHome, applyChatGPTWorkUtilityDrawer, applyGeminiExpandedComposer, applyChatGPTFreeComposer } from './live-fixtures.mjs';

/** The element that visibly paints the Composer Surface card on each host. */
const CARD = { chatgpt: '[data-composer-layout]', gemini: '.text-input-field' };
/** Rightmost trailing control (send / voice / microphone). */
const TRAILING = { chatgpt: 'voice', gemini: 'mic' };
const SITE_SWITCH = { chatgpt: 'enableChatGPT', gemini: 'enableGemini' };
/** Host CSS for a hypothetical redesign that renames the composer grid areas (negative fixture case). */
const RENAMED_TEMPLATE = { chatgpt: '"top top top" "lead input tail"', gemini: '"fp fp fp" "lead input tail"' };
const RENAMED_AREAS = {
  chatgpt: `[class*="composerGrid"]{grid-template-areas:${RENAMED_TEMPLATE.chatgpt}}.composer-header{grid-area:top}.composer-leading{grid-area:lead}.composer-primary{grid-area:input}.composer-trailing{grid-area:tail}`,
  gemini: `.text-input-field{grid-template-areas:${RENAMED_TEMPLATE.gemini}}.file-preview-container{grid-area:fp}.leading-actions-wrapper{grid-area:lead}.text-input-field_textarea-wrapper{grid-area:input}.trailing-actions-wrapper{grid-area:tail}`
};

function controlsOf(host) {
  const s = LIVE_SELECTORS[host];
  const out = { editor: s.editor, add: s.add, model: s.model, attachment: s.attachment };
  if (host === 'chatgpt') Object.assign(out, { dictate: s.dictate, voice: s.voice });
  else out.mic = s.mic;
  return out;
}

/** 'two-row' when the editor sits fully above the add button, 'single-row' when both share a row. */
function shapeProbe([card, editor, add]) {
  const root = document.querySelector(card);
  const e = root?.querySelector(editor)?.getBoundingClientRect();
  const a = root?.querySelector(add)?.getBoundingClientRect();
  if (!e || !a) return 'missing';
  if (e.bottom <= a.top + 0.5) return 'two-row';
  return Math.abs((e.top + e.bottom) / 2 - (a.top + a.bottom) / 2) <= 10 ? 'single-row' : 'other';
}

async function waitForShape(page, host, shape, label) {
  const s = LIVE_SELECTORS[host];
  try {
    await page.waitForFunction(([args, wanted, source]) => (0, eval)(`(${source})`)(args) === wanted,
      [[CARD[host], s.editor, s.add], shape, shapeProbe.toString()], { timeout: 3000 });
  } catch {
    const actual = await page.evaluate(([args, source]) => (0, eval)(`(${source})`)(args), [[CARD[host], s.editor, s.add], shapeProbe.toString()]);
    assert.fail(`${label}: expected a ${shape} composer, got ${actual}`);
  }
  // Let the same configure pass finish restoring or applying reversible marks.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

/** Simulates the host's own composer behaviour without touching the composer subtree. */
async function installHostBehaviour(page, host) {
  const s = LIVE_SELECTORS[host];
  await page.evaluate(({ host, s, card }) => {
    const root = document.querySelector(card);
    const editor = root.querySelector(s.editor);
    const state = window.__hostComposer = { sends: [], uploads: 0 };
    // The host resets to its original empty paragraph nodes after sending.
    const empty = [...editor.childNodes].map(node => [node, [...node.childNodes]]);
    // Send on Enter, newline on Shift+Enter, never while an IME composition is active (host contract).
    editor.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
      event.preventDefault();
      state.sends.push(editor.innerText.replace(/\n+$/, ''));
      for (const [node, children] of empty) node.replaceChildren(...children);
      editor.replaceChildren(...empty.map(([node]) => node));
    });
    // Hidden native file input opened by the leading + button.
    const input = document.createElement('input');
    input.type = 'file'; input.hidden = true; input.id = 'host-file-input';
    document.body.append(input);
    root.querySelector(s.add).addEventListener('click', () => input.click());
    input.addEventListener('change', () => {
      state.uploads += input.files.length;
      const chip = root.querySelector(s.attachment).cloneNode(true);
      chip.setAttribute('data-host-upload', '');
      root.querySelector(s.attachment).parentElement.append(chip);
    });
    // Popper-style model menu anchored to the model button's current rectangle.
    const model = root.querySelector(s.model);
    model.addEventListener('click', () => {
      const anchor = model.getBoundingClientRect();
      const menu = document.createElement('div');
      menu.setAttribute('role', 'menu'); menu.id = 'host-model-menu';
      menu.style.cssText = 'position:fixed;display:flex;flex-direction:column;width:180px;padding:6px;z-index:50';
      for (const tier of ['Instant', 'High']) {
        const item = document.createElement('button');
        item.type = 'button'; item.setAttribute('role', 'menuitem'); item.textContent = tier;
        item.addEventListener('click', () => {
          model.querySelector('span').textContent = host === 'chatgpt' ? tier : `Neon ${tier}`;
          if (host === 'chatgpt') model.setAttribute('data-selected-reasoning-effort', tier.toLowerCase());
          else model.setAttribute('aria-label', `Open mode picker, currently Neon ${tier}`);
          menu.remove();
        });
        menu.append(item);
      }
      document.body.append(menu);
      const height = menu.getBoundingClientRect().height;
      menu.style.left = `${anchor.left}px`;
      menu.style.top = `${anchor.top - height - 8}px`;
    });
  }, { host, s, card: CARD[host] });
}

/** Every host element in <body> (extension-owned nodes excluded) with its parent, in document order. */
async function rememberHostNodes(page) {
  await page.evaluate(() => {
    const nodes = [...document.body.querySelectorAll('*')].filter(node => !node.closest('[data-op-owned]'));
    window.__hostNodes = nodes.map(node => [node, node.parentElement]);
  });
}
async function assertHostNodesUnchanged(page, label) {
  const result = await page.evaluate(() => {
    const now = [...document.body.querySelectorAll('*')].filter(node => !node.closest('[data-op-owned]'));
    const saved = window.__hostNodes;
    const firstDiff = now.findIndex((node, index) => !saved[index] || saved[index][0] !== node || saved[index][1] !== node.parentElement);
    return { now: now.length, saved: saved.length, firstDiff, at: firstDiff >= 0 ? now[firstDiff].outerHTML.slice(0, 120) : '' };
  });
  assert.equal(result.now, result.saved, `${label}: host element count is unchanged`);
  assert.equal(result.firstDiff, -1, `${label}: host parent/child order is identical (first difference: ${result.at})`);
}

/** Attributes and layout-relevant computed styles of the card subtree. */
async function cardSnapshot(page, host, { geometry = false, selector = CARD[host] } = {}) {
  return page.locator(selector).evaluate((root, geometry) => {
    const base = root.getBoundingClientRect();
    return [root, ...root.querySelectorAll('*')].map(node => {
      const style = getComputedStyle(node);
      const attrs = node.getAttributeNames().sort().map(name => `${name}=${node.getAttribute(name)}`);
      const layout = ['display', 'gridTemplateColumns', 'gridTemplateAreas', 'gridArea', 'order', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
        'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'borderTopLeftRadius', 'rowGap', 'columnGap'].map(key => `${key}:${style[key]}`);
      const out = { tag: node.localName, attrs, layout };
      if (geometry) {
        const r = node.getBoundingClientRect();
        out.box = [r.left - base.left, r.top - base.top, r.width, r.height].map(value => Math.round(value * 2) / 2).join(',');
        out.paint = ['backgroundColor', 'backgroundImage', 'boxShadow', 'outlineStyle', 'color', 'fontFamily'].map(key => `${key}:${style[key]}`);
      }
      return out;
    });
  }, geometry);
}

function contrastRatio(foregroundValue, backgroundValue) {
  const parse = value => {
    const srgb = value.startsWith('color(srgb ');
    if (!srgb && !/^rgba?\(/.test(value)) return null;
    const numbers = value.match(/-?\d*\.?\d+/g)?.map(Number);
    if (!numbers || numbers.length < 3 || (numbers.length > 3 && numbers[3] !== 1)) return null;
    return numbers.slice(0, 3).map(number => number / (srgb ? 1 : value.includes('%') ? 100 : 255));
  };
  const fg = parse(foregroundValue), bg = parse(backgroundValue);
  assert.ok(fg && bg, `expected opaque sRGB colors, got ${JSON.stringify({ foregroundValue, backgroundValue })}`);
  const lum = rgb => rgb.map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const a = lum(fg), b = lum(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function parseRgba(value) {
  if (!value) return null;
  const srgb = value.startsWith('color(srgb ');
  if (!srgb && !/^rgba?\(/.test(value)) return null;
  const numbers = value.match(/-?\d*\.?\d+/g)?.map(Number);
  if (!numbers || numbers.length < 3) return null;
  const scale = srgb ? 255 : value.includes('%') ? 2.55 : 1;
  return {
    r: numbers[0] * scale,
    g: numbers[1] * scale,
    b: numbers[2] * scale,
    a: numbers.length > 3 ? numbers[3] : 1
  };
}

function compositeOver(fgColor, bgColor) {
  const fg = typeof fgColor === 'string' ? parseRgba(fgColor) : fgColor;
  const bg = typeof bgColor === 'string' ? parseRgba(bgColor) : bgColor;
  assert.ok(fg && bg, `expected parseable colors for compositing, got ${JSON.stringify({ fgColor, bgColor })}`);
  const a = Math.max(0, Math.min(1, fg.a));
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
    a: 1
  };
}

function contrastRatioComposited(foregroundValue, surfaceBgValue, backdropBgValue = 'rgb(14, 14, 17)') {
  const backdrop = parseRgba(backdropBgValue);
  const surface = compositeOver(surfaceBgValue, backdrop);
  const fg = compositeOver(foregroundValue, surface);
  const lum = c => [c.r, c.g, c.b].map(v => v / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const a = lum(fg), b = lum(surface);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function assertNeutralColor(value, label) {
  const c = parseRgba(value);
  assert.ok(c, `${label}: expected parseable color, got ${value}`);
  const spread = Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);
  assert.ok(spread <= 45, `${label}: expected neutral low-saturation tone (channel spread ${spread.toFixed(1)} <= 45, got ${value})`);
}

function parseShadowLayers(boxShadow) {
  if (!boxShadow || boxShadow === 'none') return [];
  const parts = [];
  let depth = 0, start = 0;
  for (let i = 0; i < boxShadow.length; i++) {
    const ch = boxShadow[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) {
      parts.push(boxShadow.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(boxShadow.slice(start).trim());
  return parts.filter(Boolean);
}

async function assertTwoRow(page, host, label) {
  const s = LIVE_SELECTORS[host];
  const geometry = await controlGeometry(page, CARD[host], controlsOf(host));
  const { container, controls } = geometry;
  const { editor, add, model, attachment } = controls;
  const trailing = controls[TRAILING[host]];
  assert.ok(editor && add && model && attachment && trailing, `${label}: editor, +, Model Capsule, trailing control and attachment exist`);
  const visual = await page.locator(CARD[host]).evaluate((node, sels) => {
    const style = getComputedStyle(node);
    const cardBefore = getComputedStyle(node, '::before');
    const surfaceNode = node.matches('[data-op-composer-surface="true"]') ? node : (node.closest('[data-op-composer-surface="true"]') || node);
    const surfaceStyle = getComputedStyle(surfaceNode);
    const surfaceBefore = getComputedStyle(surfaceNode, '::before');
    const addNode = node.querySelector(sels.add);
    const modelNode = node.querySelector(sels.model);
    const before = modelNode ? getComputedStyle(modelNode, '::before') : null;
    const tierNode = modelNode?.querySelector('.model-tier, .mode-tier, [data-reasoning-effort]:not([aria-hidden="true"])') || (modelNode?.hasAttribute('data-selected-reasoning-effort') ? modelNode.querySelector('span') : null);
    const trailingNode = node.querySelector(sels.trailing);
    const attachmentNode = node.querySelector(sels.attachment);
    const dictateNode = sels.dictate ? node.querySelector(sels.dictate) : null;
    const read = (el, props) => el ? Object.fromEntries(props.map(p => [p, getComputedStyle(el)[p]])) : null;
    return {
      card: {
        background: surfaceStyle.backgroundColor,
        backgroundImage: surfaceStyle.backgroundImage,
        backdropFilter: surfaceStyle.backdropFilter || surfaceStyle.webkitBackdropFilter || 'none',
        border: parseFloat(surfaceStyle.borderTopWidth),
        borders: [surfaceStyle.borderTopWidth, surfaceStyle.borderRightWidth, surfaceStyle.borderBottomWidth, surfaceStyle.borderLeftWidth],
        borderStyles: [surfaceStyle.borderTopStyle, surfaceStyle.borderRightStyle, surfaceStyle.borderBottomStyle, surfaceStyle.borderLeftStyle],
        borderColor: surfaceStyle.borderTopColor,
        outlineStyle: surfaceStyle.outlineStyle,
        borderRadius: surfaceStyle.borderRadius,
        boxShadow: surfaceStyle.boxShadow,
        beforeContent: surfaceBefore.content,
        canvasCount: surfaceNode.querySelectorAll('canvas').length,
        left: parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft)
      },
      add: addNode ? {
        ...read(addNode, ['backgroundColor', 'borderTopWidth', 'borderTopColor', 'boxShadow', 'borderRadius', 'width', 'height', 'color'])
      } : null,
      model: modelNode ? {
        ...read(modelNode, ['backgroundColor', 'borderTopWidth', 'borderTopColor', 'boxShadow', 'color', 'height', 'minWidth', 'paddingLeft', 'paddingRight', 'gap', 'borderRadius', 'fontFamily', 'fontSize', 'fontWeight']),
        width: modelNode.getBoundingClientRect().width,
        before: { content: before.content, width: before.width, height: before.height, borderRadius: before.borderRadius, clipPath: before.clipPath, backgroundColor: before.backgroundColor },
        tier: read(tierNode, ['color', 'fontWeight', 'fontFamily', 'fontSize']),
        chevron: (() => {
          const icon = modelNode.querySelector('svg:last-of-type, mat-icon:last-of-type, .mat-icon:last-of-type');
          if (!icon) return null;
          const cr = icon.getBoundingClientRect();
          const textEl = modelNode.querySelector('span:not(:has(svg))');
          const tr = textEl ? textEl.getBoundingClientRect() : null;
          return {
            ...read(icon, ['opacity', 'width', 'height', 'color']),
            gapFromText: tr ? Math.round((cr.left - tr.right) * 10) / 10 : null,
            left: cr.left
          };
        })()
      } : null,
      trailing: trailingNode ? {
        primaryAttr: trailingNode.getAttribute('data-op-composer-primary-action'),
        ...read(trailingNode, ['backgroundColor', 'borderTopWidth', 'borderTopColor', 'boxShadow', 'borderRadius', 'width', 'height', 'color']),
        svg: (() => {
          const svg = trailingNode.querySelector('svg');
          const shape = svg?.querySelector('path, rect, circle, ellipse, polygon') || svg;
          return shape ? read(shape, ['color', 'fill', 'stroke']) : null;
        })()
      } : null,
      attachment: read(attachmentNode, ['borderRadius', 'borderTopWidth', 'backgroundColor', 'color']),
      dictate: dictateNode ? {
        primaryAttr: dictateNode.getAttribute('data-op-composer-primary-action'),
        ...read(dictateNode, ['backgroundColor', 'borderTopColor', 'borderRadius', 'width', 'height', 'color']),
        svg: (() => {
          const svg = dictateNode.querySelector('svg');
          const shape = svg?.querySelector('path, rect, circle, ellipse, polygon') || svg;
          return shape ? read(shape, ['color', 'fill', 'stroke']) : null;
        })()
      } : null
    };
  }, { add: s.add, model: s.model, trailing: s[TRAILING[host]], attachment: s.attachment, dictate: s.dictate || null });

  const { card } = visual;
  const bg = parseRgba(card.background);
  assert.ok(bg && bg.a >= 0.95, `${label}: Composer Surface card background is solid/near-solid opaque (got ${card.background})`);
  assert.match(card.backgroundImage, /linear-gradient\(/, `${label}: Composer Surface card renders top sheen gradient`);
  assert.equal(card.backdropFilter, 'none', `${label}: Composer Surface clears host backdrop-filter`);
  assert.deepEqual(card.borders, ['1px', '1px', '1px', '1px'], `${label}: Composer Surface has 1px border on all four sides`);
  assert.deepEqual(card.borderStyles, ['solid', 'solid', 'solid', 'solid'], `${label}: Composer Surface has solid border on all four sides`);
  assert.equal(card.outlineStyle, 'none', `${label}: composer card has no second outline`);
  assert.equal(card.borderRadius, '12px', `${label}: composer card uses balanced 12px optical radius`);
  assert.match(card.boxShadow, /inset/, `${label}: composer card includes top specular inset highlight`);
  assert.equal(card.beforeContent, 'none', `${label}: resting composer renders no prismatic ::before rim`);
  assert.equal(card.canvasCount, 0, `${label}: ADR-0002 zero Canvas elements inside Composer Surface`);
  for (const layer of parseShadowLayers(card.boxShadow)) {
    if (layer.includes('inset')) continue;
    const lengths = layer.replace(/(?:rgba?\([^)]+\)|color\([^)]+\))/g, '').trim().match(/-?\d*\.?\d+px/g)?.map(parseFloat) || [];
    if (lengths.length >= 2) {
      assert.ok(lengths[1] >= 0, `${label}: resting outer shadow must be downward drop shadow, not upward halo (${layer})`);
    }
    const colorMatch = layer.match(/(?:rgba?\([^)]+\)|color\([^)]+\))/);
    if (colorMatch) {
      const c = parseRgba(colorMatch[0]);
      assert.ok(c, `${label}: expected parseable shadow color (${layer})`);
      const spread = Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);
      assert.ok(spread <= 45 || c.a <= 0.15, `${label}: resting outer shadow has no colored violet/cyan glow haze (${layer})`);
    }
  }

  for (const [name, control] of Object.entries({ add, model, trailing })) {
    assert.ok(editor.bottom <= control.top + 0.5, `${label}: editor (bottom ${editor.bottom}) sits above the toolbar ${name} (top ${control.top})`);
  }
  assert.ok(attachment.bottom <= editor.top + 0.5, `${label}: attachment preview (bottom ${attachment.bottom}) sits above the editor (top ${editor.top})`);
  assert.ok(Math.abs(editor.width - container.innerWidth) <= 8, `${label}: editor width ${editor.width} spans the card inner width ${container.innerWidth} (±8px)`);
  assert.ok(Math.abs(editor.left - card.left) <= 8, `${label}: editor starts at the card inner edge (${editor.left} vs ${card.left})`);
  assert.ok(add.left < model.left, `${label}: + (${add.left}) is left of the Model Capsule (${model.left})`);
  assert.ok(model.left - add.right <= 24, `${label}: Model Capsule (left ${model.left}) sits immediately right of + (right ${add.right})`);
  assert.ok(model.right < container.width * 0.55, `${label}: Model Capsule (right ${model.right}) stays in the left half of card (${container.width})`);
  assert.ok(model.right <= trailing.left + 0.5, `${label}: Model Capsule (right ${model.right}) is left of ${TRAILING[host]} (left ${trailing.left})`);
  if (controls.dictate) {
    assert.ok(model.right < controls.dictate.left && controls.dictate.right <= trailing.left + 0.5, `${label}: dictate stays on the right ahead of ${TRAILING[host]}`);
    assert.equal(visual.dictate.primaryAttr, null, `${label}: dictate never receives primary-action mark`);
    assert.equal(visual.dictate.backgroundColor, 'rgba(0, 0, 0, 0)', `${label}: secondary dictate icon uses clean transparent background`);
    assert.equal(visual.dictate.borderTopColor, 'rgba(0, 0, 0, 0)', `${label}: secondary dictate icon uses transparent border`);
    assert.ok(Math.abs(controls.dictate.width - 30) <= 1 && Math.abs(controls.dictate.height - 30) <= 1, `${label}: dictate is 30x30 ghost circle`);
    if (visual.dictate.svg) {
      assert.equal(visual.dictate.svg.fill, 'none', `${label}: stroked dictate SVG keeps fill:none (not filled solid)`);
      const dictatePaint = visual.dictate.svg.stroke && visual.dictate.svg.stroke !== 'none' ? visual.dictate.svg.stroke : visual.dictate.svg.color;
      const dictateRatio = contrastRatioComposited(dictatePaint, card.background);
      assert.ok(dictateRatio >= 4.5, `${label}: dictate icon contrast >= 4.5:1 (got ${dictateRatio.toFixed(2)}:1)`);
    }
  }
  assert.ok(Math.abs(add.centerY - model.centerY) <= 10 && Math.abs(model.centerY - trailing.centerY) <= 10, `${label}: +, Model Capsule and ${TRAILING[host]} share the toolbar row`);
  assert.ok(add.left - card.left <= 8, `${label}: + leads the toolbar row at the left edge (${add.left})`);
  assert.ok(container.width - trailing.right <= card.left + 8, `${label}: ${TRAILING[host]} trails at the right edge (${trailing.right} of ${container.width})`);

  // Neutral low-saturation elevated pill hierarchy for + and Model Capsule (no accent wash on body/border).
  assert.ok(Math.abs(add.width - 30) <= 1 && Math.abs(add.height - 30) <= 1, `${label}: + trigger is 30x30 circle`);
  assert.equal(visual.add.borderTopWidth, '1px', `${label}: + trigger has 1px subtle border`);
  assert.match(visual.add.boxShadow, /inset/, `${label}: + trigger has top inset specular`);
  assertNeutralColor(visual.add.backgroundColor, `${label}: + trigger background`);
  assertNeutralColor(visual.add.borderTopColor, `${label}: + trigger border`);

  assert.equal(visual.model.height, '32px', `${label}: Model Capsule height is 32px`);
  assert.ok(visual.model.width >= 107.5, `${label}: Model Capsule min-width gives balanced >= 108px presence (got ${visual.model.width}px)`);
  assert.equal(visual.model.paddingLeft, '13px', `${label}: Model Capsule paddingLeft is 13px`);
  assert.equal(visual.model.paddingRight, '14px', `${label}: Model Capsule paddingRight is 14px`);
  assert.equal(visual.model.gap, '7px', `${label}: Model Capsule gap is 7px`);
  assert.equal(visual.model.fontSize, '13.5px', `${label}: Model Capsule fontSize is 13.5px`);
  assert.doesNotMatch(visual.model.fontFamily, /monospace/i, `${label}: Model Capsule uses clean sans-serif UI font (got ${visual.model.fontFamily})`);
  assert.equal(visual.model.borderTopWidth, '1px', `${label}: Model Capsule has 1px subtle border`);
  assert.match(visual.model.boxShadow, /inset/, `${label}: Model Capsule has top inset specular`);
  assert.equal(visual.model.backgroundColor, visual.add.backgroundColor, `${label}: Model Capsule shares neutral pill background with +`);
  assert.equal(visual.model.borderTopColor, visual.add.borderTopColor, `${label}: Model Capsule shares neutral pill border with +`);
  assert.equal(visual.model.before.content, '""', `${label}: Model Capsule renders CSS ::before star`);
  assert.equal(visual.model.before.width, '12px', `${label}: star width is 12px`);
  assert.equal(visual.model.before.height, '12px', `${label}: star height is 12px`);
  assert.notEqual(visual.model.before.borderRadius, '50%', `${label}: star is not a round dot`);
  assert.match(visual.model.before.clipPath, /^polygon\(/, `${label}: Model Capsule ::before renders 4-pointed star polygon clip-path`);
  assert.notEqual(visual.model.before.backgroundColor, visual.model.color, `${label}: star accent differs from capsule text`);
  if (visual.model.tier) {
    assert.equal(visual.model.tier.color, visual.model.before.backgroundColor, `${label}: star and tier share --op-accent`);
    assert.notEqual(visual.model.tier.color, visual.model.color, `${label}: tier accent differs from base capsule text`);
    assert.ok(Number(visual.model.tier.fontWeight) >= 600, `${label}: tier label is semibold`);
    assert.equal(visual.model.tier.fontSize, '13.5px', `${label}: tier inherits 13.5px font size`);
  }
  if (visual.model.chevron) {
    assert.ok(visual.model.chevron.gapFromText === null || (visual.model.chevron.gapFromText >= 4 && visual.model.chevron.gapFromText <= 14), `${label}: chevron stays compact beside model text without hollow gap (${visual.model.chevron.gapFromText}px)`);
    assert.ok(parseFloat(visual.model.chevron.opacity) <= 0.65, `${label}: resting chevron is subdued (${visual.model.chevron.opacity})`);
    assert.notEqual(visual.model.chevron.color, visual.model.before.backgroundColor, `${label}: chevron stays neutral instead of inheriting accent`);
  }

  assert.equal(visual.attachment.borderRadius, '8px', `${label}: attachment preview renders with compact balanced 8px optical radius`);
  assert.equal(visual.attachment.borderTopWidth, '1px', `${label}: attachment card carries 1px border`);

  // Idle Start Voice (ChatGPT) renders as a 32x32 neutral elevated circle with high-contrast icon;
  // idle Microphone (Gemini) renders as a transparent 30x30 ghost circle with high-contrast icon.
  assert.equal(visual.trailing.primaryAttr, null, `${label}: idle ${TRAILING[host]} never receives data-op-composer-primary-action`);
  assert.ok(parseFloat(visual.trailing.borderRadius) >= 999, `${label}: idle ${TRAILING[host]} is circular`);
  if (host === 'chatgpt') {
    assert.ok(Math.abs(trailing.width - 32) <= 1 && Math.abs(trailing.height - 32) <= 1, `${label}: idle Start Voice is 32x32 neutral elevated circle (${trailing.width}x${trailing.height})`);
    assert.equal(visual.trailing.borderTopWidth, '1px', `${label}: idle Start Voice has 1px subtle border`);
    assert.match(visual.trailing.boxShadow, /inset/, `${label}: idle Start Voice has top inset specular`);
    assert.equal(visual.trailing.backgroundColor, visual.add.backgroundColor, `${label}: idle Start Voice shares neutral elevated pill fill`);
    assertNeutralColor(visual.trailing.backgroundColor, `${label}: idle Start Voice background`);
    const voiceBg = compositeOver(visual.trailing.backgroundColor, card.background);
    const voicePaint = (visual.trailing.svg?.fill && visual.trailing.svg.fill !== 'none' ? visual.trailing.svg.fill : null) ||
      (visual.trailing.svg?.stroke && visual.trailing.svg.stroke !== 'none' ? visual.trailing.svg.stroke : null) ||
      visual.trailing.color;
    const voiceRatio = contrastRatioComposited(voicePaint, `rgb(${Math.round(voiceBg.r)}, ${Math.round(voiceBg.g)}, ${Math.round(voiceBg.b)})`);
    assert.ok(voiceRatio >= 4.5, `${label}: idle Start Voice icon contrast >= 4.5:1 (got ${voiceRatio.toFixed(2)}:1)`);
  } else {
    assert.equal(visual.trailing.backgroundColor, 'rgba(0, 0, 0, 0)', `${label}: idle ${TRAILING[host]} uses transparent ghost background`);
    assert.equal(visual.trailing.borderTopColor, 'rgba(0, 0, 0, 0)', `${label}: idle ${TRAILING[host]} uses transparent ghost border`);
    assert.ok(Math.abs(trailing.width - 30) <= 1 && Math.abs(trailing.height - 30) <= 1, `${label}: idle ${TRAILING[host]} is 30x30 ghost circle (${trailing.width}x${trailing.height})`);
    if (visual.trailing.svg) {
      const micPaint = (visual.trailing.svg.stroke && visual.trailing.svg.stroke !== 'none' ? visual.trailing.svg.stroke : null) || visual.trailing.svg.color;
      const micRatio = contrastRatioComposited(micPaint, card.background);
      assert.ok(micRatio >= 4.5, `${label}: idle Gemini mic icon contrast >= 4.5:1 (got ${micRatio.toFixed(2)}:1)`);
    }
  }
  return geometry;
}

/**
 * Verifies v0.4.4 #47 optical contract dynamically without modifying shared live fixture files:
 * - Corner presets (sharp 6px/4px, balanced 12px/8px, soft 16px/10px)
 * - 4-sided 1px solid border + backdrop-filter: none surviving host border:0 / blur(12px) stress overrides
 * - Calm resting state vs :hover / :focus-within 1px prismatic ::before rim (glow on/off, motion off, reduced motion)
 * - Active Send (enabled >= 4.5:1 contrast & disabled subdued) and Stop 30x30 solid circular primary actions,
 *   while Start Voice (including [data-composer-voice-start] with white paint) & Mic remain transparent ghost buttons.
 */
async function assertOpticalStatesAndActions(page, host, label, { testPresetsAndGlow = false } = {}) {
  const s = LIVE_SELECTORS[host];
  const surfaceSel = '[data-op-composer-surface="true"]';

  // 1) Host border:0 + backdrop-filter:blur(12px) stress resistance + inverted voice icon / monospace / Material icon stress
  await page.evaluate(sel => {
    const style = document.createElement('style');
    style.id = 'op-v044-stress-style';
    style.textContent = [
      '.op-v044-host-reset{border:0 !important;border-style:none !important;backdrop-filter:blur(12px) !important;-webkit-backdrop-filter:blur(12px) !important}',
      '.op-v044-voice-pill{background:#ffffff;color:#000000;border:1px solid #ffffff;--icon-inverted:#000000;--text-inverted:#000000}',
      '.op-stress-voice-shell{background:#ffffff;color:#000000;display:inline-flex;align-items:center;justify-content:center;border-radius:999px}',
      '.op-stress-voice-svg{color:var(--icon-inverted,#000000);fill:#000000}',
      '.op-stress-voice-svg path{fill:#000000}',
      '.op-stress-mono{font-family:ui-monospace,Consolas,monospace;font-size:11px;color:#52525b}',
      '.google-symbols{font-family:"Material Symbols Outlined",sans-serif;font-style:normal}'
    ].join('');
    document.head.append(style);
    document.querySelector(sel)?.classList.add('op-v044-host-reset');
  }, surfaceSel);
  const stressed = await page.locator(surfaceSel).evaluate(node => {
    const st = getComputedStyle(node);
    return {
      borders: [st.borderTopWidth, st.borderRightWidth, st.borderBottomWidth, st.borderLeftWidth],
      styles: [st.borderTopStyle, st.borderRightStyle, st.borderBottomStyle, st.borderLeftStyle],
      backdrop: st.backdropFilter || st.webkitBackdropFilter || 'none'
    };
  });
  assert.deepEqual(stressed.borders, ['1px', '1px', '1px', '1px'], `${label}: 1px border survives host border:0 !important reset`);
  assert.deepEqual(stressed.styles, ['solid', 'solid', 'solid', 'solid'], `${label}: solid border survives host border-style:none !important reset`);
  assert.equal(stressed.backdrop, 'none', `${label}: backdrop-filter:none survives host blur(12px) !important`);

  // 2) Active Send (enabled + disabled) & Stop 32x32 solid circles, while Voice (inverted-icon stress) & Model Capsule (font/Material stress) stay legible
  const voiceOrMicSel = s[TRAILING[host]];
  await page.evaluate(({ host, voiceOrMicSel, modelSel }) => {
    const trailing = document.querySelector('[data-op-composer-toolbar="true"]');
    const idleBtn = trailing?.querySelector(voiceOrMicSel);
    const modelBtn = document.querySelector(modelSel);
    window.__opSavedModelChildren = modelBtn ? [...modelBtn.childNodes] : null;
    window.__opSavedIdleChildren = idleBtn ? [...idleBtn.childNodes] : null;
    if (host === 'chatgpt' && idleBtn) {
      idleBtn.setAttribute('data-composer-voice-start', 'true');
      idleBtn.classList.add('op-v044-voice-pill');
      const shell = document.createElement('div');
      shell.className = 'op-stress-voice-shell';
      shell.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" class="op-stress-voice-svg"><path d="M4 10h2v4H4zM9 7h2v10H9zM14 4h2v16h-2zM19 8h2v8h-2z"/></svg>';
      idleBtn.replaceChildren(shell);
    }
    if (modelBtn) {
      if (host === 'chatgpt') {
        const pair = document.createElement('div');
        pair.className = 'op-stress-model-pair';
        const baseSpan = document.createElement('span');
        baseSpan.className = 'op-stress-mono';
        baseSpan.textContent = '6';
        const tierSpan = document.createElement('span');
        tierSpan.className = 'op-stress-mono';
        tierSpan.style.opacity = '0.55';
        tierSpan.textContent = 'Pro';
        pair.append(baseSpan, tierSpan);
        const chevronWrap = document.createElement('span');
        chevronWrap.className = 'op-stress-chevron-wrap';
        chevronWrap.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
        modelBtn.replaceChildren(pair, chevronWrap);
      } else {
        const labelSpan = document.createElement('span');
        labelSpan.className = 'mdc-button__label';
        const textSpan = document.createElement('span');
        textSpan.className = 'op-stress-mono';
        textSpan.textContent = 'Pro';
        const matIcon = document.createElement('mat-icon');
        matIcon.className = 'mat-icon google-symbols';
        matIcon.setAttribute('fonticon', 'keyboard_arrow_down');
        matIcon.textContent = 'keyboard_arrow_down';
        const touch = document.createElement('span');
        touch.className = 'mat-mdc-button-touch-target';
        labelSpan.append(textSpan, matIcon);
        modelBtn.replaceChildren(labelSpan, touch);
      }
    }
    const send = document.createElement('button');
    send.type = 'button';
    send.id = 'op-v044-test-send';
    send.setAttribute(host === 'chatgpt' ? 'data-testid' : 'data-test-id', 'send-button');
    send.setAttribute('aria-label', host === 'chatgpt' ? 'Send prompt' : 'Send message');
    send.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>';
    trailing.append(send);
    ObsidianPrismRuntime.refresh();
  }, { host, voiceOrMicSel, modelSel: `${CARD[host]} ${s.model}` });
  await page.waitForFunction(() => document.getElementById('op-v044-test-send')?.getAttribute('data-op-composer-primary-action') === 'true');
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

  const sendState = await page.evaluate(({ sel, surfaceSel, modelSel, dictateSel }) => {
    const send = document.getElementById('op-v044-test-send');
    const idle = document.querySelector(sel);
    const surface = document.querySelector(surfaceSel);
    const model = document.querySelector(modelSel);
    const dictate = dictateSel ? document.querySelector(dictateSel) : null;
    const ss = getComputedStyle(send);
    const sr = send.getBoundingClientRect();
    const is = idle ? getComputedStyle(idle) : null;
    const ir = idle ? idle.getBoundingClientRect() : null;
    const voiceShell = idle?.querySelector('.op-stress-voice-shell');
    const voicePath = idle?.querySelector('.op-stress-voice-svg path');
    const monoSpans = model ? [...model.querySelectorAll('.op-stress-mono')] : [];
    const monoSpan = monoSpans[0] || null;
    const tierSpan = monoSpans[1] || null;
    const chevronSvg = model?.querySelector('.op-stress-chevron-wrap svg');
    const matIcon = model?.querySelector('mat-icon.google-symbols');
    const dictateSvg = dictate?.querySelector('svg');
    const modelBefore = model ? getComputedStyle(model, '::before') : null;
    return {
      surfaceBg: getComputedStyle(surface).backgroundColor,
      send: { bg: ss.backgroundColor, color: ss.color, radius: ss.borderRadius, w: sr.width, h: sr.height, attr: send.getAttribute('data-op-composer-primary-action') },
      idle: idle ? {
        bg: is.backgroundColor, border: is.borderTopColor, color: is.color,
        w: ir.width, h: ir.height, attr: idle.getAttribute('data-op-composer-primary-action'),
        shellBg: voiceShell ? getComputedStyle(voiceShell).backgroundColor : null,
        pathFill: voicePath ? getComputedStyle(voicePath).fill : null,
        pathColor: voicePath ? getComputedStyle(voicePath).color : null
      } : null,
      modelStress: {
        width: model ? model.getBoundingClientRect().width : 0,
        height: model ? model.getBoundingClientRect().height : 0,
        accent: modelBefore?.backgroundColor || null,
        baseColor: model ? getComputedStyle(model).color : null,
        spanFont: monoSpan ? getComputedStyle(monoSpan).fontFamily : null,
        spanSize: monoSpan ? getComputedStyle(monoSpan).fontSize : null,
        spanColor: monoSpan ? getComputedStyle(monoSpan).color : null,
        spanRight: monoSpan ? monoSpan.getBoundingClientRect().right : null,
        tierColor: tierSpan ? getComputedStyle(tierSpan).color : null,
        tierWeight: tierSpan ? getComputedStyle(tierSpan).fontWeight : null,
        tierOpacity: tierSpan ? getComputedStyle(tierSpan).opacity : null,
        tierRight: tierSpan ? tierSpan.getBoundingClientRect().right : null,
        chevronColor: chevronSvg ? getComputedStyle(chevronSvg).color : null,
        chevronLeft: chevronSvg ? chevronSvg.getBoundingClientRect().left : null,
        matIconFont: matIcon ? getComputedStyle(matIcon).fontFamily : null,
        matIconLeft: matIcon ? matIcon.getBoundingClientRect().left : null
      },
      dictateStress: dictateSvg ? {
        fill: getComputedStyle(dictateSvg).fill,
        stroke: getComputedStyle(dictateSvg).stroke
      } : null
    };
  }, { sel: voiceOrMicSel, surfaceSel, modelSel: `${CARD[host]} ${s.model}`, dictateSel: s.dictate || null });
  assert.equal(sendState.send.attr, 'true');
  assert.ok(Math.abs(sendState.send.w - 32) <= 1 && Math.abs(sendState.send.h - 32) <= 1, `${label}: enabled Send is 32x32 circle (${sendState.send.w}x${sendState.send.h})`);
  assert.ok(parseFloat(sendState.send.radius) >= 999, `${label}: enabled Send is circular`);
  const sendRatio = contrastRatio(sendState.send.color, sendState.send.bg);
  assert.ok(sendRatio >= 4.5, `${label}: enabled Send contrast >= 4.5:1 (got ${sendRatio.toFixed(2)}:1)`);
  assert.equal(sendState.idle.attr, null, `${label}: Start Voice/Mic stays unmarked alongside Send`);
  assert.ok(sendState.modelStress.width >= 107.5, `${label}: stressed Model Capsule keeps >= 108px min-width (got ${sendState.modelStress.width}px)`);
  assert.ok(Math.abs(sendState.modelStress.height - 32) <= 1, `${label}: stressed Model Capsule keeps 32px height`);
  assert.doesNotMatch(sendState.modelStress.spanFont || '', /monospace/i, `${label}: Model Capsule inner span overrides host monospace font (${sendState.modelStress.spanFont})`);
  assert.equal(sendState.modelStress.spanSize, '13.5px', `${label}: Model Capsule inner span inherits 13.5px font size`);
  if (host === 'chatgpt') {
    assert.equal(sendState.modelStress.spanColor, sendState.modelStress.baseColor, `${label}: ChatGPT primary model segment keeps crisp capsule foreground`);
    assert.equal(sendState.modelStress.tierColor, sendState.modelStress.accent, `${label}: ChatGPT paired tier suffix ("Pro") receives --op-accent instead of host muted grey`);
    assert.ok(Number(sendState.modelStress.tierWeight) >= 600, `${label}: ChatGPT paired tier suffix is semibold`);
    assert.equal(sendState.modelStress.tierOpacity, '1', `${label}: ChatGPT paired tier suffix clears dimmed host opacity`);
    assert.notEqual(sendState.modelStress.chevronColor, sendState.modelStress.accent, `${label}: wrapped chevron span under data-selected-reasoning-effort stays neutral (never tinted accent)`);
    const chevronGap = sendState.modelStress.chevronLeft - sendState.modelStress.tierRight;
    assert.ok(chevronGap >= 4 && chevronGap <= 16, `${label}: wrapped chevron sits closely beside "Pro" without hollow gap (${chevronGap.toFixed(1)}px)`);
    assert.equal(sendState.idle.shellBg, 'rgba(0, 0, 0, 0)', `${label}: Start Voice inner host white shell is cleared to transparent`);
    assert.ok(Math.abs(sendState.idle.w - 32) <= 1 && Math.abs(sendState.idle.h - 32) <= 1, `${label}: stressed Start Voice stays 32x32 elevated circle`);
    assertNeutralColor(sendState.idle.bg, `${label}: stressed Start Voice keeps neutral elevated pill fill`);
    const stressedBg = compositeOver(sendState.idle.bg, sendState.surfaceBg);
    const stressedVoiceRatio = contrastRatioComposited(sendState.idle.pathFill, `rgb(${Math.round(stressedBg.r)}, ${Math.round(stressedBg.g)}, ${Math.round(stressedBg.b)})`);
    assert.ok(stressedVoiceRatio >= 4.5, `${label}: stressed inverted-black Start Voice SVG path reaches >= 4.5:1 contrast (got ${stressedVoiceRatio.toFixed(2)}:1, fill=${sendState.idle.pathFill})`);
    assert.equal(sendState.dictateStress.fill, 'none', `${label}: stroked dictate SVG remains fill:none alongside voice fill fix`);
  } else {
    assert.equal(sendState.idle.bg, 'rgba(0, 0, 0, 0)', `${label}: Gemini Mic stays transparent ghost button`);
    assert.match(sendState.modelStress.matIconFont || '', /Material Symbols Outlined/i, `${label}: Gemini mat-icon preserves icon font (${sendState.modelStress.matIconFont})`);
    const matGap = sendState.modelStress.matIconLeft - sendState.modelStress.spanRight;
    assert.ok(matGap >= 2 && matGap <= 16, `${label}: Gemini mat-icon sits closely right of model text without overlap or hollow gap (${matGap.toFixed(1)}px)`);
  }

  // Disabled Send -> subdued low-contrast neutral circle
  await page.evaluate(() => { document.getElementById('op-v044-test-send').disabled = true; });
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  const disabledSend = await page.evaluate(() => {
    const send = document.getElementById('op-v044-test-send');
    const ss = getComputedStyle(send);
    return { bg: ss.backgroundColor, color: ss.color, bgImage: ss.backgroundImage };
  });
  assert.notEqual(disabledSend.bg, sendState.send.bg, `${label}: disabled Send uses subdued neutral circle distinct from active Send`);
  assert.equal(disabledSend.bgImage, 'none', `${label}: disabled Send drops top sheen`);
  const disabledBg = parseRgba(disabledSend.bg);
  assert.ok(disabledBg && disabledBg.a <= 0.25, `${label}: disabled Send background is subdued low-opacity neutral (got ${disabledSend.bg})`);

  // Active Stop button -> 32x32 solid circle with >= 4.5:1 contrast
  await page.evaluate(({ host }) => {
    const trailing = document.querySelector('[data-op-composer-toolbar="true"]');
    const stop = document.createElement('button');
    stop.type = 'button';
    stop.id = 'op-v044-test-stop';
    stop.setAttribute(host === 'chatgpt' ? 'data-testid' : 'data-test-id', 'stop-button');
    stop.setAttribute('aria-label', host === 'chatgpt' ? 'Stop streaming' : 'Stop response');
    stop.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2"/></svg>';
    trailing.append(stop);
    ObsidianPrismRuntime.refresh();
  }, { host });
  await page.waitForFunction(() => document.getElementById('op-v044-test-stop')?.getAttribute('data-op-composer-primary-action') === 'true');
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  const stopState = await page.evaluate(() => {
    const stop = document.getElementById('op-v044-test-stop');
    const send = document.getElementById('op-v044-test-send');
    const ss = getComputedStyle(stop);
    const sr = stop.getBoundingClientRect();
    return {
      bg: ss.backgroundColor, color: ss.color, radius: ss.borderRadius, w: sr.width, h: sr.height,
      sendAttr: send.getAttribute('data-op-composer-primary-action')
    };
  });
  assert.ok(Math.abs(stopState.w - 32) <= 1 && Math.abs(stopState.h - 32) <= 1, `${label}: active Stop is 32x32 circle (${stopState.w}x${stopState.h})`);
  assert.ok(parseFloat(stopState.radius) >= 999, `${label}: active Stop is circular`);
  const stopRatio = contrastRatio(stopState.color, stopState.bg);
  assert.ok(stopRatio >= 4.5, `${label}: active Stop contrast >= 4.5:1 (got ${stopRatio.toFixed(2)}:1)`);
  assert.equal(stopState.sendAttr, null, `${label}: Send mark clears when Stop takes primary action`);

  // Clean up dynamic stress/action test nodes and restore exact original host nodes
  await page.evaluate(({ surfaceSel, voiceOrMicSel, modelSel }) => {
    document.getElementById('op-v044-test-send')?.remove();
    document.getElementById('op-v044-test-stop')?.remove();
    document.getElementById('op-v044-stress-style')?.remove();
    const surf = document.querySelector(surfaceSel);
    if (surf) {
      surf.classList.remove('op-v044-host-reset');
      if (!surf.getAttribute('class')) surf.removeAttribute('class');
    }
    const idleBtn = document.querySelector(voiceOrMicSel);
    if (idleBtn) {
      idleBtn.removeAttribute('data-composer-voice-start');
      idleBtn.classList.remove('op-v044-voice-pill');
      if (!idleBtn.getAttribute('class')) idleBtn.removeAttribute('class');
      if (window.__opSavedIdleChildren) {
        idleBtn.replaceChildren(...window.__opSavedIdleChildren);
        delete window.__opSavedIdleChildren;
      }
    }
    const modelBtn = document.querySelector(modelSel);
    if (modelBtn && window.__opSavedModelChildren) {
      modelBtn.replaceChildren(...window.__opSavedModelChildren);
      for (const span of modelBtn.querySelectorAll('.op-stress-mono')) {
        span.classList.remove('op-stress-mono');
        if (!span.getAttribute('class')) span.removeAttribute('class');
      }
      delete window.__opSavedModelChildren;
    }
    ObsidianPrismRuntime.refresh();
  }, { surfaceSel, voiceOrMicSel, modelSel: `${CARD[host]} ${s.model}` });
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

  if (!testPresetsAndGlow) return;

  // 3) Corner presets: sharp (6px/4px), balanced (12px/8px), soft (16px/10px)
  for (const [preset, cardRadius, attachRadius] of [['sharp', '6px', '4px'], ['soft', '16px', '10px'], ['balanced', '12px', '8px']]) {
    await patchConfig(page, { cornerStyle: preset });
    await page.waitForFunction(p => document.documentElement.getAttribute('data-op-corners') === p, preset);
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const radii = await page.evaluate(({ surfaceSel, attachSel }) => ({
      card: getComputedStyle(document.querySelector(surfaceSel)).borderRadius,
      attachment: getComputedStyle(document.querySelector(attachSel)).borderRadius
    }), { surfaceSel, attachSel: s.attachment });
    assert.equal(radii.card, cardRadius, `${label} corners=${preset}: card border-radius is ${cardRadius}`);
    assert.equal(radii.attachment, attachRadius, `${label} corners=${preset}: attachment border-radius is ${attachRadius}`);
  }

  // 4) Prismatic 1px ::before rim & focus border feedback (motion enabled vs glow off vs motion off vs reduced motion)
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await patchConfig(page, { motionLevel: 'subtle', composerGlow: true });
  await page.waitForFunction(() => document.documentElement.getAttribute('data-op-motion') === 'subtle' && document.documentElement.getAttribute('data-op-composer-glow') === 'true');
  await page.mouse.move(2, 2);
  await page.evaluate(() => document.activeElement?.blur?.());
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

  const readSurfaceState = () => page.evaluate(sel => {
    const el = document.querySelector(sel);
    const st = getComputedStyle(el);
    const bf = getComputedStyle(el, '::before');
    return {
      borderColor: st.borderTopColor,
      boxShadow: st.boxShadow,
      beforeContent: bf.content,
      beforeOpacity: bf.opacity,
      beforePointerEvents: bf.pointerEvents,
      beforeBgImage: bf.backgroundImage,
      beforeMaskComposite: bf.maskComposite || bf.webkitMaskComposite || ''
    };
  }, surfaceSel);

  const resting = await readSurfaceState();
  assert.equal(resting.beforeContent, 'none', `${label}: resting state with motion+glow enabled still renders no ::before prismatic rim`);

  await page.locator(surfaceSel).hover();
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  const hovered = await readSurfaceState();
  assert.equal(hovered.beforeContent, '""', `${label}: hovering with composerGlow=true renders 1px prismatic ::before rim`);
  assert.equal(hovered.beforePointerEvents, 'none', `${label}: prismatic ::before rim never blocks clicks`);
  assert.match(hovered.beforeBgImage, /gradient\(/, `${label}: prismatic ::before rim paints spectrum gradient`);
  assert.match(hovered.beforeMaskComposite, /exclude|xor/i, `${label}: prismatic ::before rim punches out interior`);
  assert.ok(parseFloat(hovered.beforeOpacity) > 0, `${label}: hovered prismatic ::before rim is visible`);

  await page.mouse.move(2, 2);
  await page.locator(`${CARD[host]} ${s.editor}`).click();
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  const focusedGlow = await readSurfaceState();
  assert.notEqual(focusedGlow.borderColor, resting.borderColor, `${label}: :focus-within blends accent into 1px border`);
  assert.doesNotMatch(focusedGlow.boxShadow, /0px\s+0px\s+0px\s+3px/, `${label}: :focus-within never paints a 3px outer ring`);
  assert.equal(focusedGlow.beforeContent, '""', `${label}: focused with composerGlow=true renders 1px prismatic ::before rim`);
  assert.equal(focusedGlow.beforeOpacity, '1', `${label}: focused prismatic ::before rim reaches full visibility`);

  await patchConfig(page, { composerGlow: false });
  await page.waitForFunction(() => document.documentElement.getAttribute('data-op-composer-glow') === 'false');
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  const focusedNoGlow = await readSurfaceState();
  assert.equal(focusedNoGlow.beforeContent, 'none', `${label}: composerGlow=false removes prismatic ::before rim on focus`);
  assert.notEqual(focusedNoGlow.borderColor, resting.borderColor, `${label}: composerGlow=false keeps calm static accent focus border`);

  await patchConfig(page, { composerGlow: true, motionLevel: 'off' });
  await page.waitForFunction(() => document.documentElement.getAttribute('data-op-motion') === 'off');
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  assert.equal((await readSurfaceState()).beforeContent, 'none', `${label}: motionLevel=off suppresses prismatic ::before rim`);

  await patchConfig(page, { motionLevel: 'subtle' });
  await page.waitForFunction(() => document.documentElement.getAttribute('data-op-motion') === 'subtle');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => document.documentElement.getAttribute('data-op-motion') === 'off');
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  assert.equal((await readSurfaceState()).beforeContent, 'none', `${label}: prefers-reduced-motion:reduce suppresses prismatic ::before rim`);

  await page.evaluate(() => document.activeElement?.blur?.());
  await page.mouse.move(2, 2);
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
}

/**
 * Verifies compact single-line height when the attachment header is empty (including an empty
 * wrapper node), tight internal spacing, multi-line growth, and non-collapsed attachment restore.
 */
async function assertCompactEmptyHeaderAndGrowth(page, host, label, screenshotPath = null) {
  const s = LIVE_SELECTORS[host];
  const headerSel = host === 'chatgpt' ? '.composer-header' : '.file-preview-container';
  await page.evaluate(({ headerSel }) => {
    const hdr = document.querySelector(headerSel);
    window.__savedHeaderNodes = hdr ? [...hdr.childNodes] : [];
    hdr?.replaceChildren();
    ObsidianPrismRuntime.refresh();
  }, { headerSel });
  await page.waitForFunction(sel => {
    const h = document.querySelector(sel);
    return h && h.getAttribute('data-op-composer-header-empty') === 'true' && h.getBoundingClientRect().height <= 0.5;
  }, headerSel);
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

  const measureState = () => page.evaluate(({ cardSel, headerSel, editorSel, addSel }) => {
    const card = document.querySelector(cardSel);
    const hdr = document.querySelector(headerSel);
    const ed = card.querySelector(editorSel);
    const add = card.querySelector(addSel);
    const c = card.getBoundingClientRect();
    const h = hdr.getBoundingClientRect();
    const e = ed.getBoundingClientRect();
    const a = add.getBoundingClientRect();
    const bt = parseFloat(getComputedStyle(card).borderTopWidth) || 0;
    return {
      cardH: Math.round(c.height * 10) / 10,
      headerH: Math.round(h.height * 10) / 10,
      editorH: Math.round(e.height * 10) / 10,
      topGap: Math.round((e.top - (c.top + bt)) * 10) / 10,
      toolbarGap: Math.round((a.top - e.bottom) * 10) / 10
    };
  }, { cardSel: CARD[host], headerSel, editorSel: s.editor, addSel: s.add });

  const single = await measureState();
  assert.ok(single.headerH <= 0.5, `${label}: empty attachment header collapses to 0px (got ${single.headerH}px)`);
  assert.ok(single.editorH >= 36, `${label}: single-line editor has comfortable >= 36px height (got ${single.editorH}px)`);
  assert.ok(single.cardH <= 108, `${label}: empty-header single-line composer card stays compact <= 108px (got ${single.cardH}px)`);
  assert.ok(single.topGap <= 16, `${label}: editor sits cleanly below top padding (${single.topGap}px <= 16px)`);
  assert.ok(single.toolbarGap >= 4 && single.toolbarGap <= 10, `${label}: balanced breathing gap between editor and toolbar (${single.toolbarGap}px)`);

  // Placeholder uses muted low-saturation palette token (--op-placeholder).
  const placeholderColors = await page.evaluate(({ host }) => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--op-placeholder)';
    document.body.append(probe);
    const expected = getComputedStyle(probe).color;
    probe.remove();
    const target = host === 'chatgpt'
      ? document.querySelector('#prompt-textarea p.placeholder')
      : document.querySelector('.ql-editor.ql-blank');
    const actual = target ? getComputedStyle(target, '::before').color : null;
    return { expected, actual };
  }, { host });
  assert.equal(placeholderColors.actual, placeholderColors.expected, `${label}: empty editor placeholder uses muted --op-placeholder`);

  // Empty wrapper inside header also collapses cleanly.
  await page.evaluate(sel => {
    const hdr = document.querySelector(sel);
    const wrapper = document.createElement('div');
    wrapper.id = 'prism-empty-hdr-wrapper';
    hdr.append(wrapper);
    ObsidianPrismRuntime.refresh();
  }, headerSel);
  await page.waitForFunction(sel => document.querySelector(sel)?.getBoundingClientRect().height <= 0.5, headerSel);
  const withEmptyWrapper = await measureState();
  assert.ok(withEmptyWrapper.headerH <= 0.5, `${label}: empty-wrapper header still collapses to 0px (got ${withEmptyWrapper.headerH}px)`);
  await page.evaluate(() => {
    document.getElementById('prism-empty-hdr-wrapper')?.remove();
    ObsidianPrismRuntime.refresh();
  });
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

  if (screenshotPath) {
    await page.screenshot({ path: screenshotPath, caret: 'initial' });
  }

  // Multi-line typing still expands editor & card naturally.
  const editor = page.locator(`${CARD[host]} ${s.editor}`);
  await editor.click();
  await page.keyboard.type('Line 1');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('Line 2');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('Line 3');
  const multi = await measureState();
  assert.ok(multi.editorH >= single.editorH + 16, `${label}: multi-line input expands editor (${single.editorH} -> ${multi.editorH})`);
  assert.ok(multi.cardH >= single.cardH + 16, `${label}: multi-line input expands card (${single.cardH} -> ${multi.cardH})`);
  await page.keyboard.press('Enter');
  await page.evaluate(() => { if (window.__hostComposer?.sends?.length) window.__hostComposer.sends.pop(); });
  await editor.evaluate(node => node.blur());

  // Restoring original attachment nodes un-collapses header above the editor.
  await page.evaluate(sel => {
    const hdr = document.querySelector(sel);
    hdr.replaceChildren(...(window.__savedHeaderNodes || []));
    delete window.__savedHeaderNodes;
    ObsidianPrismRuntime.refresh();
  }, headerSel);
  await page.waitForFunction(sel => !document.querySelector(sel)?.hasAttribute('data-op-composer-header-empty'), headerSel);
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  const restored = await controlGeometry(page, CARD[host], { attachment: s.attachment, editor: s.editor });
  assert.ok(restored.controls.attachment.bottom <= restored.controls.editor.top + 0.5, `${label}: restored attachment preview renders above editor`);
  return single;
}

/** Native input, IME composition, Enter / Shift+Enter, model menu and upload. Returns comparable results. */
async function exerciseComposer(page, host, label) {
  const s = LIVE_SELECTORS[host];
  const root = page.locator(CARD[host]);
  const editor = root.locator(s.editor);
  const before = await page.evaluate(() => ({ sends: __hostComposer.sends.length, uploads: __hostComposer.uploads }));
  await editor.click();
  await page.keyboard.type('First line');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('Second line');
  const draft = await editor.evaluate(node => ({ text: node.innerText.replace(/\n+$/, ''), focused: document.activeElement === node }));
  assert.equal(draft.focused, true, `${label}: native editor keeps focus while typing`);
  assert.equal(draft.text, 'First line\nSecond line', `${label}: Shift+Enter inserts a newline and does not send`);
  const composition = await editor.evaluate(node => {
    const seen = [];
    const remember = event => seen.push(event.type);
    node.addEventListener('compositionstart', remember); node.addEventListener('compositionend', remember);
    node.dispatchEvent(new CompositionEvent('compositionstart', { data: '运行', bubbles: true }));
    const composingEnter = new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true });
    node.dispatchEvent(composingEnter);
    node.dispatchEvent(new CompositionEvent('compositionend', { data: '运行指标', bubbles: true }));
    node.removeEventListener('compositionstart', remember); node.removeEventListener('compositionend', remember);
    return { text: node.innerText.replace(/\n+$/, ''), prevented: composingEnter.defaultPrevented, seen, sends: __hostComposer.sends.length };
  });
  assert.deepEqual(composition.seen, ['compositionstart', 'compositionend'], `${label}: IME composition events reach the native editor`);
  assert.equal(composition.prevented, false, `${label}: Enter during IME composition keeps native behaviour`);
  assert.equal(composition.sends, before.sends, `${label}: Enter during IME composition does not send`);
  assert.equal(composition.text, draft.text, `${label}: composition never rewrites the typed text`);
  await page.keyboard.press('Enter');
  const sent = await page.evaluate(() => __hostComposer.sends.at(-1));
  assert.equal(await page.evaluate(() => __hostComposer.sends.length), before.sends + 1, `${label}: Enter sends once`);
  assert.equal(sent, 'First line\nSecond line', `${label}: the sent draft keeps the Shift+Enter newline`);

  await root.locator(s.model).click();
  const menu = await page.evaluate(sel => {
    const anchor = document.querySelector(sel).getBoundingClientRect();
    const box = document.querySelector('#host-model-menu').getBoundingClientRect();
    return { dx: box.left - anchor.left, gap: anchor.top - box.bottom, inView: box.top >= 0 && box.left >= 0 && box.right <= innerWidth };
  }, `${CARD[host]} ${s.model}`);
  assert.ok(Math.abs(menu.dx) <= 0.5 && Math.abs(menu.gap - 8) <= 0.5 && menu.inView, `${label}: the model menu opens anchored to the Model Capsule (${JSON.stringify(menu)})`);
  await page.locator('#host-model-menu [role="menuitem"]', { hasText: 'Instant' }).click();
  assert.match(await root.locator(s.model).innerText(), /Instant/, `${label}: choosing a model in the native menu switches it`);
  await root.locator(s.model).click();
  await page.locator('#host-model-menu [role="menuitem"]', { hasText: 'High' }).click();
  assert.match(await root.locator(s.model).innerText(), /High/, `${label}: the model switches back`);

  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), root.locator(s.add).click()]);
  await chooser.setFiles({ name: 'two-row.txt', mimeType: 'text/plain', buffer: Buffer.from('offline') });
  await page.waitForFunction(count => __hostComposer.uploads === count, before.uploads + 1);
  assert.equal(await root.locator('[data-host-upload]').count(), 1, `${label}: the native upload button still adds an attachment preview`);
  const uploaded = await controlGeometry(page, CARD[host], { chip: '[data-host-upload]', editor: s.editor });
  assert.ok(uploaded.controls.chip.bottom <= uploaded.controls.editor.top + 0.5, `${label}: a new attachment preview appears above the editor`);
  await page.evaluate(() => { document.querySelector('[data-host-upload]').remove(); document.querySelector('#host-file-input').value = ''; });
  await editor.evaluate(node => node.blur());
  return { draft: draft.text, sent, composition: composition.seen, menu: { dx: menu.dx, gap: menu.gap } };
}

export async function checkTwoRowComposer(suite) {
  const { engine, artifacts } = suite;
  for (const host of ['chatgpt', 'gemini']) {
    await onLiveFixture(suite, host, { failure: `${host}-two-row-failure`, initial: { themeMode: 'dark' } }, async ({ page, errors }) => {
      if (host === 'chatgpt') {
        // Host CSS for ChatGPT's own multi-line state (the editor takes a full row natively).
        await page.addStyleTag({ content: '[data-composer-layout="multi-line"] [class*="composerGrid"]{grid-template-areas:"header header header" "primary primary primary" "leading footer trailing"}' });
      }
      await installHostBehaviour(page, host);
      await waitForShape(page, host, 'single-row', `${host} native`);
      const nativeSnapshot = await cardSnapshot(page, host, { geometry: true });
      const nativeBehaviour = await exerciseComposer(page, host, `${host} native`);
      assert.deepEqual(await cardSnapshot(page, host, { geometry: true }), nativeSnapshot, `${host}: exercising the native composer leaves it as it was`);
      await rememberHostNodes(page);

      await injectExtension(page, suite);

      for (const [theme, palette] of [['dark', 'warm'], ['dark', 'obsidian'], ['light', 'alabaster'], ['light', 'crystal']]) {
        const label = `${engine} ${host} ${theme} (${palette})`;
        const paletteKey = theme === 'dark' ? 'palette' : 'lightPreset';
        await patchConfig(page, { themeMode: theme, [paletteKey]: palette });
        await page.waitForFunction(([t, p]) =>
          document.documentElement.getAttribute('data-op-scheme') === t &&
          document.documentElement.getAttribute('data-op-effective-palette') === p,
          [theme, palette]);
        await waitForShape(page, host, 'two-row', label);
        await assertTwoRow(page, host, label);
        await assertOpticalStatesAndActions(page, host, label, { testPresetsAndGlow: palette === 'obsidian' || palette === 'crystal' });
        await assertHostNodesUnchanged(page, label);
        if (palette === 'obsidian') {
          // caret: 'initial' keeps Playwright from leaving an empty style attribute on the native editor.
          await page.screenshot({ path: path.join(artifacts, `${engine}-${host}-two-row-composer.png`), caret: 'initial' });
          assert.deepEqual(await exerciseComposer(page, host, label), nativeBehaviour, `${label}: input, IME, Enter/Shift+Enter, model menu and upload match native`);
          const compactShot = path.join(artifacts, `${engine}-${host}-compact-composer.png`);
          const compact = await assertCompactEmptyHeaderAndGrowth(page, host, label, compactShot);
          console.log(`PASS ${label} compact empty-header card: ${compact.cardH}px (topGap ${compact.topGap}px, toolbarGap ${compact.toolbarGap}px)`);
          if (host === 'chatgpt') {
            for (const state of ['multi-line', 'single-line']) {
              await page.locator(CARD.chatgpt).evaluate((node, state) => node.setAttribute('data-composer-layout', state), state);
              await waitForShape(page, host, 'two-row', `${label} host ${state}`);
              await assertTwoRow(page, host, `${label} host ${state}`);
            }
          }
          await assertHostNodesUnchanged(page, `${label} after interaction`);
        }
        if (palette === 'obsidian' || palette === 'crystal') {
          // composerRestyle off and Native Palette restore the native single-row grid with no residue.
          for (const [name, off, on] of [['composerRestyle off', { composerRestyle: false }, { composerRestyle: true }], ['Native Palette', { [paletteKey]: 'host' }, { [paletteKey]: palette }]]) {
            await patchConfig(page, off);
            await waitForShape(page, host, 'single-row', `${label} ${name}`);
            assert.deepEqual(await cardSnapshot(page, host), await stripGeometry(nativeSnapshot), `${label} ${name}: native grid restored without attribute or layout residue`);
            await patchConfig(page, on);
            await waitForShape(page, host, 'two-row', `${label} ${name} back on`);
          }
        }
      }

      // Negative case: a host redesign whose grid children use unknown area names keeps its native single row.
      const renamed = await page.addStyleTag({ content: RENAMED_AREAS[host] });
      await page.evaluate(() => ObsidianPrismRuntime.refresh());
      const renamedGrid = () => page.locator(LIVE_SELECTORS[host].composerGrid).evaluate(node => getComputedStyle(node).gridTemplateAreas.replace(/\s+/g, ' '));
      await page.waitForFunction(([selector, wanted]) => getComputedStyle(document.querySelector(selector)).gridTemplateAreas.replace(/\s+/g, ' ') === wanted,
        [LIVE_SELECTORS[host].composerGrid, RENAMED_TEMPLATE[host]], { timeout: 3000 }).catch(() => {});
      assert.equal(await renamedGrid(), RENAMED_TEMPLATE[host], `${engine} ${host}: an unrecognized host grid template is left untouched`);
      await waitForShape(page, host, 'single-row', `${engine} ${host} unknown grid areas`);
      await renamed.evaluate(node => node.remove());
      await page.evaluate(() => ObsidianPrismRuntime.refresh());
      await waitForShape(page, host, 'two-row', `${engine} ${host} known grid areas again`);

      // Site disable, extension disable and a permanent stop restore the exact native composer.
      for (const [name, off, on] of [['site disabled', { [SITE_SWITCH[host]]: false }, { [SITE_SWITCH[host]]: true }], ['extension disabled', { enabled: false }, { enabled: true }]]) {
        await patchConfig(page, off);
        await waitForShape(page, host, 'single-row', `${engine} ${host} ${name}`);
        assert.deepEqual(await cardSnapshot(page, host, { geometry: true }), nativeSnapshot, `${engine} ${host} ${name}: native composer restored exactly`);
        await patchConfig(page, on);
        await waitForShape(page, host, 'two-row', `${engine} ${host} ${name} re-enabled`);
      }
      await page.evaluate(() => ObsidianPrismRuntime.stop());
      await waitForShape(page, host, 'single-row', `${engine} ${host} stopped`);
      assert.deepEqual(await cardSnapshot(page, host, { geometry: true }), nativeSnapshot, `${engine} ${host} stopped: native composer restored exactly`);
      await assertHostNodesUnchanged(page, `${engine} ${host} stopped`);
      assert.deepEqual(errors, []);
      console.log(`PASS ${engine} ${host} two-row Composer Surface: geometry, host DOM order, native input/menu/upload, reversible in dark and light`);
    });
  }
  await checkPositionalChatGPTGrid(suite);
  await checkWrappedChatGPTTrailing(suite);
  await checkChatGPTWorkModelCapsule(suite);
  await checkChatGPTDotsComposer(suite);
  await checkChatGPTWorkUtilityDrawer(suite);
  await checkGeminiExpandedComposer(suite);
  await checkChatGPTFreeComposer(suite);
}

/**
 * Positional variant of the ChatGPT live fixture. The probe recorded only a three-column grid
 * "36px | input | trailing"; the area names in the fixture are inferred. Here the host grid has no
 * grid-template-areas: the attachment header spans the first row by line numbers and the leading, primary
 * and trailing children are placed by column order alone.
 */
const POSITIONAL_GRID = '[class*="composerGrid"]{grid-template-areas:none}[class*="composerGrid"] > *{grid-area:auto}[class*="composerGrid"] > .composer-header{grid-column:1 / -1}';

async function checkPositionalChatGPTGrid(suite) {
  const { engine } = suite;
  const host = 'chatgpt';
  await onLiveFixture(suite, host, { failure: 'chatgpt-two-row-positional-failure', initial: { themeMode: 'dark' } }, async ({ page, errors }) => {
    await page.addStyleTag({ content: POSITIONAL_GRID });
    const areas = () => page.locator(LIVE_SELECTORS.chatgpt.composerGrid).evaluate(node => getComputedStyle(node).gridTemplateAreas);
    assert.equal(await areas(), 'none', 'chatgpt positional: the host grid names no areas');
    await waitForShape(page, host, 'single-row', 'chatgpt positional native');
    const nativeSnapshot = await cardSnapshot(page, host, { geometry: true });
    await rememberHostNodes(page);

    await injectExtension(page, suite);
    const label = `${engine} chatgpt positional grid`;
    await waitForShape(page, host, 'two-row', label);
    await assertTwoRow(page, host, label);
    await assertHostNodesUnchanged(page, label);

    for (const [name, off, on] of [['composerRestyle off', { composerRestyle: false }, { composerRestyle: true }], ['Native Palette', { palette: 'host' }, { palette: 'obsidian' }]]) {
      await patchConfig(page, off);
      await waitForShape(page, host, 'single-row', `${label} ${name}`);
      assert.deepEqual(await cardSnapshot(page, host), stripGeometry(nativeSnapshot), `${label} ${name}: native grid restored without attribute or layout residue`);
      await patchConfig(page, on);
      await waitForShape(page, host, 'two-row', `${label} ${name} back on`);
    }

    // Negative case: a second control group after the editor makes the trailing slot ambiguous, so the
    // unrecognizable grid stays native. Removing it makes the slots recognizable again.
    await page.locator(LIVE_SELECTORS.chatgpt.composerGrid).evaluate(grid => {
      const extra = document.createElement('div');
      extra.id = 'host-extra-controls';
      extra.innerHTML = '<button type="button" aria-label="Extra tool">x</button>';
      grid.append(extra);
    });
    await page.evaluate(() => ObsidianPrismRuntime.refresh());
    await waitForShape(page, host, 'single-row', `${label} unrecognizable slots`);
    assert.equal(await areas(), 'none', `${label}: an unrecognizable positional grid keeps its native template`);
    await page.evaluate(() => document.getElementById('host-extra-controls').remove());
    await page.evaluate(() => ObsidianPrismRuntime.refresh());
    await waitForShape(page, host, 'two-row', `${label} recognizable again`);

    await patchConfig(page, { enabled: false });
    await waitForShape(page, host, 'single-row', `${label} extension disabled`);
    assert.deepEqual(await cardSnapshot(page, host, { geometry: true }), nativeSnapshot, `${label} extension disabled: native composer restored exactly`);
    await patchConfig(page, { enabled: true });
    await waitForShape(page, host, 'two-row', `${label} re-enabled`);
    await page.evaluate(() => ObsidianPrismRuntime.stop());
    await waitForShape(page, host, 'single-row', `${label} stopped`);
    assert.deepEqual(await cardSnapshot(page, host, { geometry: true }), nativeSnapshot, `${label} stopped: native composer restored exactly`);
    await assertHostNodesUnchanged(page, `${label} stopped`);
    assert.deepEqual(errors, []);
    console.log(`PASS ${label}: unnamed ChatGPT grid gets the two-row Composer Surface by structural slots, keeps host DOM order, restores exactly, and an unrecognizable grid stays native`);
  });
}

/**
 * Wrapped trailing & multiline stacked variants observed on live ChatGPT (2026-11-23):
 * 1) Single-line footer: unnamed 3-col grid where the trailing grid item has a pill background
 *    (`rounded-full`, `rgb(33, 33, 33)`) and wraps all controls inside a single inner flex row whose
 *    model branch carries `flex: 1 1 0%; justify-content: flex-end`.
 * 2) Multiline footer: `[primary, leading, trailing]` child order where trailing wraps controls
 *    inside `display: contents` + inner flex row.
 */
const WRAPPED_TRAILING_CSS = `
${POSITIONAL_GRID}
[data-composer-trailing-controls="true"]{justify-self:end;border-radius:9999px;background:rgb(33,33,33)}
.trailing-inner{display:flex;align-items:center;justify-content:flex-end;flex-shrink:0}
.trailing-picker-wrap{display:flex;min-width:0;flex:1 1 0%;justify-content:flex-end}
[data-composer-trailing-picker="true"]{padding:0 4px 0 0}
.trailing-actions-group{display:flex;flex-shrink:0;align-items:center;gap:4px}
`;

async function checkWrappedChatGPTTrailing(suite) {
  const { engine, artifacts } = suite;
  const host = 'chatgpt';

  // 1) Wrapped trailing single-line footer variant
  await onLiveFixture(suite, host, { failure: 'chatgpt-wrapped-trailing-failure', initial: { themeMode: 'dark' } }, async ({ page, errors }) => {
    await page.addStyleTag({ content: WRAPPED_TRAILING_CSS });
    await page.locator(LIVE_SELECTORS.chatgpt.composerGrid).evaluate(grid => {
      const expansion = document.createElement('div');
      expansion.setAttribute('data-composer-expansion-control', '');
      expansion.style.cssText = 'position:absolute;width:0;height:0';
      const trailing = grid.querySelector('.composer-trailing');
      trailing.setAttribute('data-composer-trailing-controls', 'true');
      const model = trailing.querySelector('button[aria-label="Select ChatGPT model"]');
      const dictate = trailing.querySelector('button[aria-label="Dictate"]');
      const voice = trailing.querySelector('button[aria-label="Start Voice"]');
      model.querySelector('span').textContent = 'Pro';

      const inner = document.createElement('div');
      inner.className = 'trailing-inner';
      const pickerWrap = document.createElement('div');
      pickerWrap.className = 'trailing-picker-wrap';
      const picker = document.createElement('div');
      picker.setAttribute('data-composer-trailing-picker', 'true');
      const popSpan = document.createElement('span');
      popSpan.append(model);
      picker.append(popSpan);
      pickerWrap.append(picker);

      const actionsGroup = document.createElement('div');
      actionsGroup.className = 'trailing-actions-group';
      actionsGroup.append(dictate, voice);

      inner.append(pickerWrap, actionsGroup);
      trailing.replaceChildren(inner);
      grid.insertBefore(expansion, trailing);
    });

    await waitForShape(page, host, 'single-row', 'chatgpt wrapped trailing native');
    const nativeSnapshot = await cardSnapshot(page, host, { geometry: true });
    await rememberHostNodes(page);

    await injectExtension(page, suite);
    for (const [theme, palette] of [['dark', 'obsidian'], ['light', 'crystal']]) {
      const label = `${engine} chatgpt wrapped trailing ${theme} (${palette})`;
      const paletteKey = theme === 'dark' ? 'palette' : 'lightPreset';
      await patchConfig(page, { themeMode: theme, [paletteKey]: palette });
      await page.waitForFunction(([t, p]) =>
        document.documentElement.getAttribute('data-op-scheme') === t &&
        document.documentElement.getAttribute('data-op-effective-palette') === p,
        [theme, palette]);
      await waitForShape(page, host, 'two-row', label);
      await assertTwoRow(page, host, label);
      await assertHostNodesUnchanged(page, label);

      const state = await page.locator(CARD.chatgpt).evaluate(() => {
        const shell = document.querySelector('[data-composer-trailing-controls]');
        const inner = document.querySelector('.trailing-inner');
        const pickerWrap = document.querySelector('.trailing-picker-wrap');
        const model = document.querySelector('button[aria-label="Select ChatGPT model"]');
        const sc = getComputedStyle(shell);
        return {
          shellBg: sc.backgroundColor,
          shellRadius: sc.borderTopLeftRadius,
          shellToolbarAttr: shell.getAttribute('data-op-composer-toolbar'),
          innerToolbarAttr: inner.getAttribute('data-op-composer-toolbar'),
          pickerWrapCapsuleItem: pickerWrap.getAttribute('data-op-model-capsule-item'),
          pickerWrapWidth: pickerWrap.getBoundingClientRect().width,
          modelWidth: model.getBoundingClientRect().width
        };
      });
      assert.equal(state.shellBg, 'rgba(0, 0, 0, 0)', `${label}: outer trailing shell clears native pill background`);
      assert.equal(state.shellRadius, '0px', `${label}: outer trailing shell clears pill border-radius`);
      assert.equal(state.shellToolbarAttr, null, `${label}: outer shell is not marked data-op-composer-toolbar`);
      assert.equal(state.innerToolbarAttr, 'true', `${label}: inner flex row is marked data-op-composer-toolbar`);
      assert.equal(state.pickerWrapCapsuleItem, 'true', `${label}: picker branch is marked data-op-model-capsule-item`);
      assert.ok(state.pickerWrapWidth < 180, `${label}: picker branch stays compact (${state.pickerWrapWidth}px), not stretched by flex-1`);
      assert.ok(state.modelWidth < 180, `${label}: Model Capsule button stays compact (${state.modelWidth}px)`);

      if (theme === 'dark' && palette === 'obsidian') {
        await page.evaluate(() => {
          const hdr = document.querySelector('.composer-header');
          window.__savedWrappedHdr = [...hdr.childNodes];
          hdr.replaceChildren();
          ObsidianPrismRuntime.refresh();
        });
        await page.waitForFunction(() => document.querySelector('.composer-header')?.getAttribute('data-op-composer-header-empty') === 'true');
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        const wrappedCompact = await page.evaluate(() => {
          const card = document.querySelector('[data-composer-layout]');
          const hdr = document.querySelector('.composer-header');
          return {
            cardH: Math.round(card.getBoundingClientRect().height * 10) / 10,
            hdrH: Math.round(hdr.getBoundingClientRect().height * 10) / 10,
            hdrEmptyAttr: hdr.getAttribute('data-op-composer-header-empty')
          };
        });
        assert.equal(wrappedCompact.hdrEmptyAttr, 'true', `${label}: empty header gets data-op-composer-header-empty`);
        assert.ok(wrappedCompact.hdrH <= 0.5, `${label}: empty header collapses to 0px (got ${wrappedCompact.hdrH}px)`);
        assert.ok(wrappedCompact.cardH <= 108, `${label}: wrapped compact card <= 108px (got ${wrappedCompact.cardH}px)`);
        await page.evaluate(() => {
          const hdr = document.querySelector('.composer-header');
          hdr.replaceChildren(...(window.__savedWrappedHdr || []));
          delete window.__savedWrappedHdr;
          ObsidianPrismRuntime.refresh();
        });
        await page.waitForFunction(() => !document.querySelector('.composer-header')?.hasAttribute('data-op-composer-header-empty'));
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        if (engine === 'chromium' && artifacts) {
          await page.locator(CARD.chatgpt).screenshot({ path: path.join(artifacts, `${engine}-chatgpt-wrapped-composer.png`), caret: 'initial' });
        }
      }
    }

    for (const [name, off, on] of [
      ['composerRestyle off', { composerRestyle: false }, { composerRestyle: true }],
      ['Native Palette', { lightPreset: 'host' }, { lightPreset: 'crystal' }]
    ]) {
      await patchConfig(page, off);
      await waitForShape(page, host, 'single-row', `${engine} chatgpt wrapped ${name}`);
      assert.deepEqual(await cardSnapshot(page, host), stripGeometry(nativeSnapshot), `${engine} chatgpt wrapped ${name}: native grid restored without attribute or layout residue`);
      await patchConfig(page, on);
      await waitForShape(page, host, 'two-row', `${engine} chatgpt wrapped ${name} back on`);
    }

    await patchConfig(page, { themeMode: 'dark', palette: 'obsidian' });
    await page.waitForFunction(() =>
      document.documentElement.getAttribute('data-op-scheme') === 'dark' &&
      document.documentElement.getAttribute('data-op-effective-palette') === 'obsidian'
    );
    await waitForShape(page, host, 'two-row', `${engine} chatgpt wrapped dark obsidian`);

    await patchConfig(page, { enabled: false });
    await waitForShape(page, host, 'single-row', `${engine} chatgpt wrapped extension disabled`);
    assert.deepEqual(await cardSnapshot(page, host, { geometry: true }), nativeSnapshot, `${engine} chatgpt wrapped extension disabled: native composer restored exactly`);
    await patchConfig(page, { enabled: true });
    await waitForShape(page, host, 'two-row', `${engine} chatgpt wrapped re-enabled`);
    await page.evaluate(() => ObsidianPrismRuntime.stop());
    await waitForShape(page, host, 'single-row', `${engine} chatgpt wrapped stopped`);
    assert.deepEqual(await cardSnapshot(page, host, { geometry: true }), nativeSnapshot, `${engine} chatgpt wrapped stopped: native composer restored exactly`);
    await assertHostNodesUnchanged(page, `${engine} chatgpt wrapped stopped`);
    assert.deepEqual(errors, []);
    console.log(`PASS ${engine} chatgpt wrapped trailing: outer pill cleared, compact left Pro capsule, right actions, reversible`);
  });

  // 2) Multiline stacked variant ([header, primary, leading, trailing] + display: contents)
  await onLiveFixture(suite, host, { failure: 'chatgpt-multiline-stacked-failure', initial: { themeMode: 'dark' } }, async ({ page, errors }) => {
    await page.addStyleTag({
      content: `${POSITIONAL_GRID}
      [class*="composerGrid"]{grid-template-columns:146px 0px minmax(0,1fr)}
      [class*="composerGrid"] > .composer-primary{grid-column:1 / -1;grid-row:2}
      [class*="composerGrid"] > .composer-leading{grid-column:1;grid-row:3}
      [class*="composerGrid"] > [data-composer-trailing-controls]{grid-column:3;grid-row:3;justify-self:end}
      .trailing-contents{display:contents}
      .trailing-multiline-row{display:flex;align-items:center;justify-content:flex-end;width:100%}
      .trailing-actions-group{display:flex;flex-shrink:0;align-items:center;gap:4px}`
    });
    await page.locator(LIVE_SELECTORS.chatgpt.composerGrid).evaluate(grid => {
      const header = grid.querySelector('.composer-header');
      const primary = grid.querySelector('.composer-primary');
      const leading = grid.querySelector('.composer-leading');
      const trailing = grid.querySelector('.composer-trailing');
      trailing.setAttribute('data-composer-trailing-controls', 'true');
      const model = trailing.querySelector('button[aria-label="Select ChatGPT model"]');
      const dictate = trailing.querySelector('button[aria-label="Dictate"]');
      const voice = trailing.querySelector('button[aria-label="Start Voice"]');
      model.querySelector('span').textContent = 'Pro';

      const contents = document.createElement('div');
      contents.className = 'trailing-contents';
      const row = document.createElement('div');
      row.className = 'trailing-multiline-row';
      const actions = document.createElement('div');
      actions.className = 'trailing-actions-group';
      actions.append(dictate, voice);
      row.append(model, actions);
      contents.append(row);
      trailing.replaceChildren(contents);
      grid.replaceChildren(header, primary, leading, trailing);
    });

    const nativeSnapshot = await cardSnapshot(page, host, { geometry: true });
    await rememberHostNodes(page);

    await injectExtension(page, suite);
    const label = `${engine} chatgpt multiline stacked`;
    await page.waitForFunction(() => document.querySelector('[data-op-composer-grid="true"]'));
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    await assertTwoRow(page, host, label);
    await assertHostNodesUnchanged(page, label);

    const multiState = await page.locator(CARD.chatgpt).evaluate(() => {
      const row = document.querySelector('.trailing-multiline-row');
      const model = document.querySelector('button[aria-label="Select ChatGPT model"]');
      return {
        rowToolbar: row.getAttribute('data-op-composer-toolbar'),
        modelItem: model.getAttribute('data-op-model-capsule-item'),
        modelWidth: model.getBoundingClientRect().width
      };
    });
    assert.equal(multiState.rowToolbar, 'true', `${label}: inner multiline row is marked data-op-composer-toolbar`);
    assert.equal(multiState.modelItem, 'true', `${label}: model button directly inside multiline row is marked data-op-model-capsule-item`);
    assert.ok(multiState.modelWidth < 180, `${label}: model capsule stays compact (${multiState.modelWidth}px)`);

    // Ambiguous extra control group keeps grid native.
    await page.locator(LIVE_SELECTORS.chatgpt.composerGrid).evaluate(grid => {
      const extra = document.createElement('div');
      extra.id = 'host-extra-controls';
      extra.innerHTML = '<button type="button" aria-label="Extra tool">x</button>';
      grid.append(extra);
    });
    await page.evaluate(() => ObsidianPrismRuntime.refresh());
    await page.waitForFunction(() => !document.querySelector('[data-op-composer-grid="true"]'));
    assert.equal(await page.locator(LIVE_SELECTORS.chatgpt.composerGrid).evaluate(n => getComputedStyle(n).gridTemplateAreas), 'none');
    await page.evaluate(() => document.getElementById('host-extra-controls').remove());
    await page.evaluate(() => ObsidianPrismRuntime.refresh());
    await page.waitForFunction(() => Boolean(document.querySelector('[data-op-composer-grid="true"]')));

    await page.evaluate(() => ObsidianPrismRuntime.stop());
    await page.waitForFunction(() => !document.querySelector('[data-op-composer-grid="true"]'));
    assert.deepEqual(await cardSnapshot(page, host, { geometry: true }), nativeSnapshot, `${label} stopped: native composer restored exactly`);
    await assertHostNodesUnchanged(page, `${label} stopped`);
    assert.deepEqual(errors, []);
    console.log(`PASS ${label}: [primary, leading, trailing] grid & display:contents trailing resolved and reversible`);
  });
}

function stripGeometry(snapshot) {
  return snapshot.map(({ tag, attrs, layout }) => ({ tag, attrs, layout }));
}

/**
 * v0.4.6 #58: ChatGPT Work Mode dual-segment Model Capsule (primary model label + 9 stacked animated
 * reasoning-effort slots). Verifies zero blurred-blob leakage across all 4 optical palettes, neutral
 * primary label vs accented semibold active effort tier, clean effort switching without ghosting,
 * read-only probe confirmation, and exact zero-residue restoration under every off switch.
 */
async function checkChatGPTWorkModelCapsule(suite) {
  const { engine, probeSource } = suite;
  const host = 'chatgpt';
  const s = LIVE_SELECTORS.chatgpt;

  await onLiveFixture(suite, host, { failure: 'chatgpt-work-model-capsule-failure', initial: { themeMode: 'dark' } }, async ({ page, errors }) => {
    await applyChatGPTWorkModelCapsule(page, { enabled: true, modelName: 'GPT-6.2 Sol', effort: 'medium' });
    await waitForShape(page, host, 'single-row', `${engine} chatgpt work native`);
    const nativeSnapshot = await cardSnapshot(page, host, { geometry: true });
    await rememberHostNodes(page);

    const inspectWorkCapsule = () => page.evaluate(sel => {
      const btn = document.querySelector(sel.model);
      const labelEl = document.querySelector(sel.workModelLabel);
      const slots = [...document.querySelectorAll(sel.workEffortSlots)];
      const chevron = btn?.querySelector('svg:last-of-type');
      const btnStyle = btn ? getComputedStyle(btn) : null;
      const beforeStyle = btn ? getComputedStyle(btn, '::before') : null;
      const labelStyle = labelEl ? getComputedStyle(labelEl) : null;
      const chevronStyle = chevron ? getComputedStyle(chevron) : null;
      const labelRect = labelEl?.getBoundingClientRect() || null;
      return {
        attr: btn?.getAttribute('data-op-model-capsule') || null,
        selectedEffort: btn?.getAttribute('data-selected-reasoning-effort') || null,
        baseColor: btnStyle?.color || null,
        baseWeight: btnStyle?.fontWeight || null,
        accent: beforeStyle?.backgroundColor || null,
        chevron: chevronStyle ? { color: chevronStyle.color, opacity: chevronStyle.opacity } : null,
        label: labelStyle ? {
          text: labelEl.textContent.trim(),
          color: labelStyle.color,
          fontWeight: labelStyle.fontWeight,
          fontSize: labelStyle.fontSize,
          fontFamily: labelStyle.fontFamily,
          opacity: labelStyle.opacity,
          right: labelRect.right
        } : null,
        slots: slots.map(slot => {
          const cs = getComputedStyle(slot);
          const r = slot.getBoundingClientRect();
          return {
            key: slot.getAttribute('data-reasoning-effort'),
            text: slot.textContent.trim(),
            ariaHidden: slot.getAttribute('aria-hidden'),
            opacity: cs.opacity,
            filter: cs.filter || 'none',
            color: cs.color,
            fontWeight: cs.fontWeight,
            left: r.left
          };
        })
      };
    }, s);

    const assertWorkEffortVisuals = (state, expectedKey, expectedText, label) => {
      assert.equal(state.attr, 'true', `${label}: Work Model Capsule carries data-op-model-capsule="true"`);
      assert.equal(state.selectedEffort, expectedKey, `${label}: selected effort attribute matches ${expectedKey}`);
      assert.equal(state.slots.length, 9, `${label}: all 9 host reasoning-effort slots remain intact`);
      assert.ok(state.label, `${label}: primary model label element exists`);
      assert.equal(state.label.text, 'GPT-6.2 Sol');
      assert.equal(state.label.color, state.baseColor, `${label}: primary model name keeps neutral capsule foreground (--op-capsule-fg)`);
      assert.notEqual(state.label.color, state.accent, `${label}: primary model name is NOT tinted accent`);
      assert.equal(Number(state.label.fontWeight), 500, `${label}: primary model name stays medium weight (500, not 600; got ${state.label.fontWeight})`);
      assert.equal(state.label.opacity, '1', `${label}: primary model name stays fully opaque`);
      assert.equal(state.label.fontSize, '13.5px', `${label}: primary model name uses 13.5px capsule typography`);
      assert.doesNotMatch(state.label.fontFamily || '', /monospace/i, `${label}: primary model name uses sans-serif UI font`);

      const active = state.slots.filter(slot => slot.key === expectedKey);
      const inactive = state.slots.filter(slot => slot.key !== expectedKey);
      assert.equal(active.length, 1, `${label}: exactly 1 active slot (${expectedKey})`);
      assert.equal(inactive.length, 8, `${label}: exactly 8 inactive slots`);

      const current = active[0];
      assert.equal(current.text, expectedText);
      assert.equal(current.ariaHidden, null, `${label}: active slot (${expectedKey}) is not aria-hidden`);
      assert.equal(parseFloat(current.opacity), 1, `${label}: active slot (${expectedKey}) computed opacity is 1 (got ${current.opacity})`);
      assert.ok(current.filter === 'none' || current.filter === 'blur(0px)', `${label}: active slot (${expectedKey}) has zero blur (got ${current.filter})`);
      assert.equal(current.color, state.accent, `${label}: active effort tier receives --op-accent`);
      assert.notEqual(current.color, state.baseColor, `${label}: active effort tier accent differs from neutral model label`);
      assert.equal(Number(current.fontWeight), 600, `${label}: active effort tier is semibold (600; got ${current.fontWeight})`);
      assert.ok(state.label.right <= current.left + 0.5, `${label}: primary model label sits left of active effort without overlap (${state.label.right} vs ${current.left})`);

      for (const slot of inactive) {
        assert.equal(slot.ariaHidden, 'true', `${label}: inactive slot ${slot.key} keeps aria-hidden="true"`);
        assert.equal(parseFloat(slot.opacity), 0, `${label}: inactive slot ${slot.key} stays strictly opacity 0 (no blurred blob; got ${slot.opacity})`);
      }

      assert.ok(state.chevron, `${label}: dropdown chevron exists`);
      assert.notEqual(state.chevron.color, state.accent, `${label}: dropdown chevron stays neutral`);
      assert.ok(parseFloat(state.chevron.opacity) <= 0.65, `${label}: resting chevron stays subdued (${state.chevron.opacity})`);
    };

    await injectExtension(page, suite);

    for (const [theme, palette] of [['dark', 'obsidian'], ['dark', 'warm'], ['light', 'crystal'], ['light', 'alabaster']]) {
      const label = `${engine} chatgpt work ${theme} (${palette})`;
      const paletteKey = theme === 'dark' ? 'palette' : 'lightPreset';
      await patchConfig(page, { themeMode: theme, [paletteKey]: palette });
      await page.waitForFunction(([t, p]) =>
        document.documentElement.getAttribute('data-op-scheme') === t &&
        document.documentElement.getAttribute('data-op-effective-palette') === p,
        [theme, palette]);
      await waitForShape(page, host, 'two-row', label);
      await assertTwoRow(page, host, label);
      assertWorkEffortVisuals(await inspectWorkCapsule(), 'medium', 'Medium', label);
      await assertHostNodesUnchanged(page, label);

      if (palette === 'obsidian') {
        const probe = await page.evaluate(src => (0, eval)(src), probeSource);
        const sample = probe.targets.modelCapsule.samples[0];
        assert.equal(sample.effortSlotCount, 9, `${label}: probe confirms 9 effort slots`);
        assert.equal(sample.visibleSlotCount, 1, `${label}: probe confirms strictly 1 visible effort slot`);
        assert.equal(sample.blurredVisibleSlotCount, 0, `${label}: probe confirms 0 visible blurred slots`);
        assert.equal(sample.ariaHiddenSlotCount, 8, `${label}: probe confirms 8 aria-hidden slots`);
        assert.equal(sample.isDualSegment, true, `${label}: probe confirms dual-segment capsule`);

        for (const [effortKey, effortLabel] of [['high', 'High'], ['extra-high', 'Extra High'], ['none', 'None'], ['medium', 'Medium']]) {
          await setChatGPTWorkReasoningEffort(page, effortKey);
          assertWorkEffortVisuals(await inspectWorkCapsule(), effortKey, effortLabel, `${label} switch -> ${effortLabel}`);
          await assertHostNodesUnchanged(page, `${label} switch -> ${effortLabel}`);
        }
      }

      if (palette === 'obsidian' || palette === 'crystal') {
        for (const [name, off, on] of [['composerRestyle off', { composerRestyle: false }, { composerRestyle: true }], ['Native Palette', { [paletteKey]: 'host' }, { [paletteKey]: palette }]]) {
          await patchConfig(page, off);
          await waitForShape(page, host, 'single-row', `${label} ${name}`);
          assert.deepEqual(await cardSnapshot(page, host), stripGeometry(nativeSnapshot), `${label} ${name}: Work capsule & composer restore cleanly without residue`);
          await patchConfig(page, on);
          await waitForShape(page, host, 'two-row', `${label} ${name} back on`);
          assertWorkEffortVisuals(await inspectWorkCapsule(), 'medium', 'Medium', `${label} ${name} back on`);
        }
      }
    }

    for (const [name, off, on] of [['site disabled', { enableChatGPT: false }, { enableChatGPT: true }], ['extension disabled', { enabled: false }, { enabled: true }]]) {
      await patchConfig(page, off);
      await waitForShape(page, host, 'single-row', `${engine} chatgpt work ${name}`);
      assert.deepEqual(await cardSnapshot(page, host, { geometry: true }), nativeSnapshot, `${engine} chatgpt work ${name}: exact native Work capsule restored`);
      await patchConfig(page, on);
      await waitForShape(page, host, 'two-row', `${engine} chatgpt work ${name} re-enabled`);
      assertWorkEffortVisuals(await inspectWorkCapsule(), 'medium', 'Medium', `${engine} chatgpt work ${name} re-enabled`);
    }

    await page.evaluate(() => ObsidianPrismRuntime.stop());
    await waitForShape(page, host, 'single-row', `${engine} chatgpt work stopped`);
    assert.deepEqual(await cardSnapshot(page, host, { geometry: true }), nativeSnapshot, `${engine} chatgpt work stopped: exact native Work capsule restored`);
    await assertHostNodesUnchanged(page, `${engine} chatgpt work stopped`);
    assert.deepEqual(errors, []);
    console.log(`PASS ${engine} chatgpt Work Model Capsule: zero blurred blob across 4 palettes, neutral model label + accented semibold active effort, clean effort switching & exact restore`);
  });
}

/**
 * v0.4.6 #59: ChatGPT Dots compact single-line optical Composer Surface & CSS Cascade Level 5 @layer border restoration.
 * Verifies 4-sided 1px solid border defeating host @layer components zero-border !important, focus accent border + 1px
 * prismatic ::before rim, 4 palettes, 3 radius presets, single-line 3-column proportions & multi-line growth, enabled vs
 * disabled Send hierarchy, zero DOM reparenting, keyboard/IME & + menu interaction, and exact zero-residue restoration.
 */
async function checkChatGPTDotsComposer(suite) {
  const { engine, artifacts } = suite;
  const host = 'chatgpt';
  const s = LIVE_SELECTORS.chatgpt;
  const palettes = [
    ['dark', 'palette', 'obsidian'],
    ['dark', 'palette', 'warm'],
    ['light', 'lightPreset', 'crystal'],
    ['light', 'lightPreset', 'alabaster']
  ];

  await onLiveFixture(suite, host, { failure: 'chatgpt-dots-composer-failure', initial: { themeMode: 'dark', palette: 'obsidian' } }, async ({ page, errors }) => {
    await applyChatGPTDotsView(page, { enabled: true, profileOpen: false, sendDisabled: false });
    const nativeSnapshot = await cardSnapshot(page, host, { geometry: true });
    await rememberHostNodes(page);

    // Install test-side host IME / Enter / Shift+Enter / + menu handlers without mutating composer DOM
    await page.evaluate(sel => {
      const editor = document.querySelector(sel.editor);
      const add = document.querySelector(sel.add);
      const state = window.__dotsComposerState = { sends: [], menuOpened: 0 };
      const empty = [...editor.childNodes].map(n => [n, [...n.childNodes]]);
      editor.addEventListener('keydown', event => {
        if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
        event.preventDefault();
        state.sends.push(editor.innerText.replace(/\n+$/, ''));
        for (const [node, children] of empty) node.replaceChildren(...children);
        editor.replaceChildren(...empty.map(([node]) => node));
      });
      add.addEventListener('click', () => {
        state.menuOpened++;
        document.getElementById('dots-add-menu')?.remove();
        const r = add.getBoundingClientRect();
        const menu = document.createElement('div');
        menu.id = 'dots-add-menu';
        menu.setAttribute('role', 'menu');
        menu.style.cssText = `position:fixed;left:${r.left}px;top:${r.top - 48}px;width:140px;height:40px;z-index:50`;
        menu.innerHTML = '<button type="button" role="menuitem">Attach file</button>';
        document.body.append(menu);
      });
    }, s);

    await injectExtension(page, suite);
    await page.waitForFunction(() => document.querySelector('[data-composer-layout]')?.getAttribute('data-op-composer-compact') === 'true');
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

    for (const [theme, key, palette] of palettes) {
      const label = `${engine} chatgpt Dots composer ${palette}`;
      await patchConfig(page, { themeMode: theme, [key]: palette, cornerStyle: 'balanced' });
      await page.waitForFunction(([t, p]) =>
        document.documentElement.getAttribute('data-op-scheme') === t &&
        document.documentElement.getAttribute('data-op-effective-palette') === p,
        [theme, palette]);
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

      const state = await page.locator(CARD.chatgpt).evaluate((card, sels) => {
        const cs = getComputedStyle(card);
        const grid = card.querySelector(sels.composerGrid);
        const gcs = getComputedStyle(grid);
        const add = card.querySelector(sels.add);
        const editor = card.querySelector(sels.editor);
        const dictate = card.querySelector(sels.dictate);
        const send = card.querySelector(sels.send);
        const box = el => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height, centerY: r.top + r.height / 2 }; };
        const read = (el, props) => Object.fromEntries(props.map(p => [p, getComputedStyle(el)[p]]));
        return {
          compactAttr: card.getAttribute('data-op-composer-compact'),
          compactGridAttr: grid.getAttribute('data-op-composer-compact-grid'),
          twoRowGridAttr: grid.getAttribute('data-op-composer-grid'),
          card: {
            rect: box(card),
            bg: cs.backgroundColor,
            bgImage: cs.backgroundImage,
            backdrop: cs.backdropFilter || cs.webkitBackdropFilter || 'none',
            borders: [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth],
            borderStyles: [cs.borderTopStyle, cs.borderRightStyle, cs.borderBottomStyle, cs.borderLeftStyle],
            borderColor: cs.borderTopColor,
            radius: cs.borderRadius,
            shadow: cs.boxShadow,
            outline: cs.outlineStyle
          },
          gridColumnsCount: gcs.gridTemplateColumns.trim().split(/\s+/).length,
          add: { rect: box(add), ...read(add, ['backgroundColor', 'borderTopWidth', 'borderTopColor', 'boxShadow', 'borderRadius', 'width', 'height', 'color']) },
          editor: { rect: box(editor) },
          dictate: { rect: box(dictate), primaryAttr: dictate.getAttribute('data-op-composer-primary-action'), ...read(dictate, ['backgroundColor', 'borderTopColor', 'width', 'height', 'color']) },
          send: { rect: box(send), primaryAttr: send.getAttribute('data-op-composer-primary-action'), ...read(send, ['backgroundColor', 'backgroundImage', 'borderRadius', 'width', 'height', 'color']) }
        };
      }, s);

      assert.equal(state.compactAttr, 'true', `${label}: marked data-op-composer-compact`);
      assert.equal(state.compactGridAttr, 'true', `${label}: grid marked data-op-composer-compact-grid`);
      assert.equal(state.twoRowGridAttr, null, `${label}: skips two-row data-op-composer-grid`);
      assert.equal(await page.locator('[data-op-composer-drawer="true"],[data-op-composer-drawer-surface="true"]').count(), 0, `${label}: Dots never marks Work Utility drawer`);
      assert.equal(state.gridColumnsCount, 3, `${label}: preserves 3-column single-line grid`);
      assert.deepEqual(state.card.borders, ['1px', '1px', '1px', '1px'], `${label}: @layer restores 1px borders on all four sides`);
      assert.deepEqual(state.card.borderStyles, ['solid', 'solid', 'solid', 'solid'], `${label}: @layer restores solid borders on all four sides`);
      const bg = parseRgba(state.card.bg);
      assert.ok(bg && bg.a >= 0.95, `${label}: opaque optical surface (${state.card.bg})`);
      assert.match(state.card.bgImage, /linear-gradient\(/, `${label}: top sheen gradient present`);
      assert.equal(state.card.backdrop, 'none', `${label}: no backdrop-filter`);
      assert.equal(state.card.outline, 'none', `${label}: no duplicate outline`);
      assert.equal(state.card.radius, '12px', `${label}: balanced 12px optical radius`);
      assert.match(state.card.shadow, /inset/, `${label}: top inset specular highlight present`);

      // Single-line proportions: comfortable height (44-58px, NOT ~92px two-row void), all controls on one row left-to-right.
      assert.ok(state.card.rect.height >= 42 && state.card.rect.height <= 60, `${label}: single-line compact height in 42-60px (got ${state.card.rect.height}px)`);
      assert.ok(Math.abs(state.add.rect.centerY - state.editor.rect.centerY) <= 4, `${label}: + aligns vertically with editor`);
      assert.ok(Math.abs(state.dictate.rect.centerY - state.editor.rect.centerY) <= 4, `${label}: dictate aligns vertically with editor`);
      assert.ok(Math.abs(state.send.rect.centerY - state.editor.rect.centerY) <= 4, `${label}: send aligns vertically with editor`);
      assert.ok(state.add.rect.right <= state.editor.rect.left + 1 && state.editor.rect.right <= state.dictate.rect.left + 1 && state.dictate.rect.right <= state.send.rect.left + 1, `${label}: horizontal order is + | editor | dictate | send`);

      // Control hierarchy: + elevated neutral 30x30, Dictate ghost 30x30, Send solid 32x32 >= 4.5:1
      assert.ok(Math.abs(state.add.rect.width - 30) <= 1 && Math.abs(state.add.rect.height - 30) <= 1, `${label}: + is 30x30 circle`);
      assert.equal(state.add.borderTopWidth, '1px', `${label}: + has 1px elevated border`);
      assertNeutralColor(state.add.backgroundColor, `${label}: + neutral fill`);
      assert.equal(state.dictate.primaryAttr, null, `${label}: dictate never marked primary action`);
      assert.equal(state.dictate.backgroundColor, 'rgba(0, 0, 0, 0)', `${label}: dictate is transparent ghost button`);
      assert.equal(state.send.primaryAttr, 'true', `${label}: send marked primary action`);
      assert.ok(Math.abs(state.send.rect.width - 32) <= 1 && Math.abs(state.send.rect.height - 32) <= 1, `${label}: send is 32x32 circle`);
      assert.ok(contrastRatio(state.send.color, state.send.backgroundColor) >= 4.5, `${label}: enabled send contrast >= 4.5:1`);

      // Disabled send state -> subdued low-opacity neutral circle
      await page.evaluate(sel => { document.querySelector(sel).disabled = true; }, s.send);
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      const dis = await page.locator(s.send).evaluate(el => ({ bg: getComputedStyle(el).backgroundColor, img: getComputedStyle(el).backgroundImage }));
      assert.notEqual(dis.bg, state.send.backgroundColor, `${label}: disabled send differs from enabled send`);
      assert.equal(dis.img, 'none', `${label}: disabled send drops sheen`);
      await page.evaluate(sel => { document.querySelector(sel).disabled = false; }, s.send);
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

      await assertHostNodesUnchanged(page, label);

      if (palette === 'obsidian' || palette === 'crystal') {
        // 3 radius presets: sharp (6px), balanced (12px), soft (16px)
        for (const [preset, expectedRadius] of [['sharp', '6px'], ['soft', '16px'], ['balanced', '12px']]) {
          await patchConfig(page, { cornerStyle: preset });
          await page.waitForFunction(p => document.documentElement.getAttribute('data-op-corners') === p, preset);
          await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
          const r = await page.locator(CARD.chatgpt).evaluate(el => getComputedStyle(el).borderRadius);
          assert.equal(r, expectedRadius, `${label} corners=${preset}: card borderRadius is ${expectedRadius}`);
        }
        // Focus accent border + 1px prismatic ::before rim (with motion enabled)
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await patchConfig(page, { motionLevel: 'subtle', composerGlow: true });
        await page.waitForFunction(() => document.documentElement.getAttribute('data-op-motion') === 'subtle' && document.documentElement.getAttribute('data-op-composer-glow') === 'true');
        await page.evaluate(() => document.activeElement?.blur?.());
        await page.mouse.move(2, 2);
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        const resting = await page.locator(CARD.chatgpt).evaluate(el => ({
          borderColor: getComputedStyle(el).borderTopColor,
          beforeContent: getComputedStyle(el, '::before').content
        }));
        assert.equal(resting.beforeContent, 'none', `${label}: resting Dots composer shows no prismatic rim`);
        await page.locator(s.editor).click();
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        const focused = await page.locator(CARD.chatgpt).evaluate(el => {
          const cs = getComputedStyle(el);
          const bf = getComputedStyle(el, '::before');
          return {
            borderWidth: cs.borderTopWidth,
            borderStyle: cs.borderTopStyle,
            borderColor: cs.borderTopColor,
            beforeContent: bf.content,
            beforeOpacity: bf.opacity,
            beforeBg: bf.backgroundImage
          };
        });
        assert.equal(focused.borderWidth, '1px', `${label}: focused border stays 1px`);
        assert.equal(focused.borderStyle, 'solid', `${label}: focused border stays solid`);
        assert.notEqual(focused.borderColor, resting.borderColor, `${label}: :focus-within shifts border color to accent mix`);
        assert.equal(focused.beforeContent, '""', `${label}: focused Dots composer renders 1px prismatic ::before rim`);
        assert.equal(focused.beforeOpacity, '1', `${label}: focused prismatic rim opacity is 1`);
        assert.match(focused.beforeBg, /linear-gradient\(/, `${label}: focused prismatic rim paints spectrum gradient`);
        await page.evaluate(() => document.activeElement?.blur?.());
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await patchConfig(page, { motionLevel: 'off' });
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

        if (palette === 'obsidian') {
          // Multi-line growth + IME / Shift+Enter / Enter + `+` menu interaction
          const singleH = await page.locator(CARD.chatgpt).evaluate(el => el.getBoundingClientRect().height);
          await page.locator(s.editor).click();
          await page.keyboard.type('First line');
          await page.keyboard.press('Shift+Enter');
          await page.keyboard.type('Second line');
          await page.keyboard.press('Shift+Enter');
          await page.keyboard.type('Third line');
          await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
          const multiH = await page.locator(CARD.chatgpt).evaluate(el => el.getBoundingClientRect().height);
          assert.ok(multiH >= singleH + 30, `${label}: multi-line input grows card smoothly (${singleH}px -> ${multiH}px)`);
          // IME composing Enter must NOT send
          await page.locator(s.editor).evaluate(el => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true })));
          assert.equal(await page.evaluate(() => window.__dotsComposerState.sends.length), 0, `${label}: IME composing Enter does not submit`);
          await page.keyboard.press('Enter');
          const sends = await page.evaluate(() => window.__dotsComposerState.sends);
          assert.equal(sends.length, 1, `${label}: Enter submits multi-line prompt`);
          assert.ok(sends[0].includes('First line') && sends[0].includes('Third line'), `${label}: submitted prompt preserves all lines`);
          // + menu interaction
          await page.locator(s.add).click();
          const menuOk = await page.evaluate(() => ({ count: window.__dotsComposerState.menuOpened, visible: Boolean(document.getElementById('dots-add-menu')) }));
          assert.deepEqual(menuOk, { count: 1, visible: true }, `${label}: + trigger opens menu cleanly`);
          await page.evaluate(() => document.getElementById('dots-add-menu')?.remove());
          await page.evaluate(() => document.activeElement?.blur?.());
          if (engine === 'chromium' && artifacts) {
            await page.locator(CARD.chatgpt).screenshot({ path: path.join(artifacts, `${engine}-chatgpt-dots-composer.png`), caret: 'initial' });
          }

          // Pasted attachment inside Dots compact grid (both named-area and unnamed grids) must span full width above the 3-column single-line row without reparenting.
          for (const unnamedGrid of [false, true]) {
            const attLabel = `${label} pasted-attachment (${unnamedGrid ? 'unnamed-grid' : 'named-grid'})`;
            await page.evaluate(({ cardSel, gridSel, unnamed }) => {
              const card = document.querySelector(cardSel);
              const grid = card.querySelector(gridSel);
              if (unnamed) {
                const st = document.createElement('style');
                st.id = 'dots-unnamed-grid-override';
                st.textContent = '.dots-footer-container [class*="composerGrid"]{grid-template-areas:none !important}.dots-footer-container .composer-leading,.dots-footer-container .composer-primary,.dots-footer-container .composer-trailing{grid-area:auto !important}';
                document.head.append(st);
              }
              const row = document.createElement('div');
              row.id = 'dots-pasted-attachments';
              row.style.cssText = 'display:flex;gap:8px;padding:2px 0';
              const tile = document.createElement('div');
              tile.className = 'file-tile_p4wt';
              tile.setAttribute('data-testid', 'file-attachment');
              tile.innerHTML = '<span>synthetic-architecture-diagram-v046.png</span><button type="button" aria-label="Remove file">×</button>';
              row.append(tile);
              grid.prepend(row);
              window.__dotsGridChildrenBefore = [...grid.children];
              window.ObsidianPrismRuntime?.refresh?.();
            }, { cardSel: CARD.chatgpt, gridSel: s.composerGrid, unnamed: unnamedGrid });
            await page.waitForFunction(unnamed => {
              const tile = document.querySelector('#dots-pasted-attachments [data-testid="file-attachment"]');
              const primaryOk = !unnamed || Boolean(document.querySelector('[data-op-composer-compact-grid="true"] > [data-op-composer-primary="true"]'));
              return tile?.getAttribute('data-op-composer-attachment') === 'true' && primaryOk;
            }, unnamedGrid);
            await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

            const attState = await page.locator(CARD.chatgpt).evaluate((card, sels) => {
              const grid = card.querySelector(sels.composerGrid);
              const row = grid.querySelector('#dots-pasted-attachments');
              const tile = row.querySelector('[data-testid="file-attachment"]');
              const add = card.querySelector(sels.add);
              const editor = card.querySelector(sels.editor);
              const dictate = card.querySelector(sels.dictate);
              const send = card.querySelector(sels.send);
              const box = el => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height, centerY: r.top + r.height / 2 }; };
              const nowChildren = [...grid.children];
              const sameOrder = nowChildren.length === window.__dotsGridChildrenBefore.length &&
                nowChildren.every((el, idx) => el === window.__dotsGridChildrenBefore[idx] && el.parentElement === grid);
              return {
                compactAttr: card.getAttribute('data-op-composer-compact'),
                compactGridAttr: grid.getAttribute('data-op-composer-compact-grid'),
                twoRowGridAttr: grid.getAttribute('data-op-composer-grid'),
                sameOrder,
                grid: box(grid),
                row: box(row),
                tile: box(tile),
                add: box(add),
                editor: box(editor),
                dictate: box(dictate),
                send: box(send)
              };
            }, s);

            assert.equal(attState.compactAttr, 'true', `${attLabel}: stays data-op-composer-compact`);
            assert.equal(attState.compactGridAttr, 'true', `${attLabel}: stays data-op-composer-compact-grid`);
            assert.equal(attState.twoRowGridAttr, null, `${attLabel}: never switches to two-row grid`);
            assert.equal(attState.sameOrder, true, `${attLabel}: zero DOM reparenting (ADR-0002)`);
            assert.ok(Math.abs(attState.row.left - attState.grid.left) <= 2 && Math.abs(attState.row.right - attState.grid.right) <= 2 && Math.abs(attState.row.width - attState.grid.width) <= 2,
              `${attLabel}: attachment row spans full grid width (${attState.row.width}px vs grid ${attState.grid.width}px)`);
            assert.ok(attState.row.bottom <= attState.editor.top + 1 && attState.row.bottom <= attState.add.top + 1,
              `${attLabel}: attachment row sits cleanly above single-line editor row`);
            assert.ok(attState.editor.left - attState.add.right >= 4 && attState.editor.left - attState.add.right <= 14,
              `${attLabel}: column 1 stays compact around + (gap ${attState.editor.left - attState.add.right}px, not blown out by ${attState.tile.width}px attachment)`);
            assert.ok(Math.abs(attState.add.centerY - attState.editor.centerY) <= 4 && Math.abs(attState.dictate.centerY - attState.editor.centerY) <= 4 && Math.abs(attState.send.centerY - attState.editor.centerY) <= 4,
              `${attLabel}: 3-column controls remain vertically aligned on one row`);
            assert.ok(attState.add.right <= attState.editor.left + 1 && attState.editor.right <= attState.dictate.left + 1 && attState.dictate.right <= attState.send.left + 1,
              `${attLabel}: horizontal order stays + | editor | dictate | send`);

            await page.evaluate(() => {
              document.getElementById('dots-pasted-attachments')?.remove();
              document.getElementById('dots-unnamed-grid-override')?.remove();
              delete window.__dotsGridChildrenBefore;
              window.ObsidianPrismRuntime?.refresh?.();
            });
            if (unnamedGrid) {
              await patchConfig(page, { composerRestyle: false });
              await page.waitForFunction(() => !document.querySelector('[data-op-composer-primary="true"]'));
              await patchConfig(page, { composerRestyle: true });
              await page.waitForFunction(() => document.querySelector('[data-composer-layout]')?.getAttribute('data-op-composer-compact') === 'true');
            }
            await page.waitForFunction(() => !document.querySelector('[data-op-composer-attachment="true"]'));
            await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
          }
        }
      }
    }

    // Complete zero-residue restoration across composerRestyle: false, Native Palette, site disable, extension disable, and stop()
    await patchConfig(page, { themeMode: 'dark', palette: 'obsidian', cornerStyle: 'balanced', composerRestyle: true });
    await page.waitForFunction(() => document.querySelector('[data-composer-layout]')?.getAttribute('data-op-composer-compact') === 'true');
    for (const [name, off, on] of [
      ['composerRestyle off', { composerRestyle: false }, { composerRestyle: true }],
      ['Native Palette', { palette: 'host' }, { palette: 'obsidian' }],
      ['site disabled', { enableChatGPT: false }, { enableChatGPT: true }],
      ['extension disabled', { enabled: false }, { enabled: true }]
    ]) {
      await patchConfig(page, off);
      await page.waitForFunction(() => !document.querySelector('[data-composer-layout]')?.hasAttribute('data-op-composer-compact'));
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      const restored = await page.locator(CARD.chatgpt).evaluate(el => {
        const cs = getComputedStyle(el);
        return { borderTop: cs.borderTopWidth, borderStyle: cs.borderTopStyle, height: Math.round(el.getBoundingClientRect().height) };
      });
      assert.equal(restored.borderTop, '0px', `${engine} chatgpt Dots ${name}: host @layer 0px border restores`);
      assert.equal(restored.borderStyle, 'none', `${engine} chatgpt Dots ${name}: host @layer none border style restores`);
      assert.ok(Math.abs(restored.height - 42) <= 2, `${engine} chatgpt Dots ${name}: native 42px single-line height restores (got ${restored.height}px)`);
      if (name === 'composerRestyle off') {
        assert.deepEqual(await cardSnapshot(page, host), stripGeometry(nativeSnapshot), `${engine} chatgpt Dots ${name}: native grid/attrs restored without residue`);
      } else {
        assert.deepEqual(await cardSnapshot(page, host, { geometry: true }), nativeSnapshot, `${engine} chatgpt Dots ${name}: native card restored exactly`);
      }
      await patchConfig(page, on);
      await page.waitForFunction(() => document.querySelector('[data-composer-layout]')?.getAttribute('data-op-composer-compact') === 'true');
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    }

    await page.evaluate(() => ObsidianPrismRuntime.stop());
    await page.waitForFunction(() => !document.querySelector('[data-composer-layout]')?.hasAttribute('data-op-composer-compact'));
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    assert.deepEqual(await cardSnapshot(page, host, { geometry: true }), nativeSnapshot, `${engine} chatgpt Dots stop(): native card restored exactly`);
    await assertHostNodesUnchanged(page, `${engine} chatgpt Dots stop()`);
    assert.deepEqual(errors, []);
    console.log(`PASS ${engine} chatgpt Dots compact single-line Composer Surface: @layer 1px borders, focus+rim, 4 palettes, 3 radii, multi-line/IME/+ menu, zero DOM reparenting & reversible`);
  });
}

/**
 * v0.4.7 #64: ChatGPT Work mode Utility drawer overlap elimination & Prism drawer surface.
 * Verifies zero overlap / zero visible gap across 4 palettes x 3 corner presets and variable host reach-up
 * (-12px / -20px / -32px / positioned+transformed), unoccluded card bottom 1px border & lower rounded corners
 * (computed style, hit-test & rendered pixels), Prism tonal surface with 1px side/bottom borders & 0px top border,
 * >= 4.5:1 button contrast, hover & keyboard :focus-visible, button clicks & unclipped popup menu, below-drawer
 * suggestion card clearance, zero DOM reparenting, zero marks on Home Chat, and exact zero-residue restoration.
 */
async function checkChatGPTWorkUtilityDrawer(suite) {
  const { engine } = suite;
  const host = 'chatgpt';
  const s = LIVE_SELECTORS.chatgpt;
  const palettes = [
    ['dark', 'palette', 'obsidian'],
    ['dark', 'palette', 'warm'],
    ['light', 'lightPreset', 'crystal'],
    ['light', 'lightPreset', 'alabaster']
  ];
  const corners = [
    ['sharp', 6],
    ['balanced', 12],
    ['soft', 16]
  ];

  await onLiveFixture(suite, host, { failure: 'chatgpt-work-drawer-failure', initial: { themeMode: 'dark', palette: 'obsidian' } }, async ({ page, errors }) => {
    await applyChatGPTWorkUtilityDrawer(page, { enabled: true });

    const nativeDrawer = await page.evaluate(({ cardSel, drawerSel, surfaceSel }) => {
      const card = document.querySelector(cardSel);
      const drawer = document.querySelector(drawerSel);
      const surface = document.querySelector(surfaceSel);
      const cr = card.getBoundingClientRect();
      const sr = surface.getBoundingClientRect();
      return {
        cardBottom: cr.bottom,
        surfaceTop: sr.top,
        overlap: Math.round((cr.bottom - sr.top) * 10) / 10,
        bg: getComputedStyle(surface).backgroundColor,
        hasDrawer: Boolean(drawer)
      };
    }, { cardSel: s.nextGenComposerLayout, drawerSel: s.workUtilityDrawer, surfaceSel: s.workUtilityDrawerSurface });
    assert.ok(nativeDrawer.hasDrawer && nativeDrawer.overlap >= 3, `${engine} chatgpt Work native baseline must reproduce drawer overlap (got ${nativeDrawer.overlap}px)`);

    const workSnapshot = opts => cardSnapshot(page, host, { ...opts, selector: s.nextGenComposerLayout });
    const nativeSnapshot = await workSnapshot({ geometry: true });
    await rememberHostNodes(page);

    await injectExtension(page, suite);
    await page.waitForFunction(({ drawerSel, surfaceSel }) =>
      document.querySelector(drawerSel)?.getAttribute('data-op-composer-drawer') === 'true' &&
      document.querySelector(surfaceSel)?.getAttribute('data-op-composer-drawer-surface') === 'true',
      { drawerSel: s.workUtilityDrawer, surfaceSel: s.workUtilityDrawerSurface });
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

    const metricsSummary = [];
    for (const [theme, key, palette] of palettes) {
      for (const [cornerPreset, radiusPx] of corners) {
        const label = `${engine} chatgpt Work drawer ${palette}/${cornerPreset}`;
        await patchConfig(page, { themeMode: theme, [key]: palette, cornerStyle: cornerPreset });
        await page.waitForFunction(([t, p, c]) =>
          document.documentElement.getAttribute('data-op-scheme') === t &&
          document.documentElement.getAttribute('data-op-effective-palette') === p &&
          document.documentElement.getAttribute('data-op-corners') === c,
          [theme, palette, cornerPreset]);
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

        const state = await page.evaluate(({ cardSel, drawerSel, surfaceSel, suggSel, radiusPx }) => {
          const card = document.querySelector(cardSel);
          const drawer = document.querySelector(drawerSel);
          const surface = document.querySelector(surfaceSel);
          const sugg = document.querySelector(suggSel);
          const box = el => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
          const cr = box(card);
          const dr = box(drawer);
          const sr = box(surface);
          const sgr = box(sugg);
          const ccs = getComputedStyle(card);
          const scs = getComputedStyle(surface);
          const pageBg = getComputedStyle(document.documentElement).backgroundColor;
          const bodyBg = getComputedStyle(document.body).backgroundColor;
          const btns = [...surface.querySelectorAll('button')].map(btn => {
            const bcs = getComputedStyle(btn);
            return { text: btn.textContent.trim(), color: bcs.color, bg: bcs.backgroundColor, rect: box(btn) };
          });
          const hitInfo = (x, y) => {
            const el = document.elementFromPoint(x, y);
            return {
              ok: Boolean(el && !drawer.contains(el)),
              x, y,
              tag: el?.tagName || null,
              cls: el?.className || ''
            };
          };
          const cx = cr.left + cr.width / 2;
          return {
            drawerAttr: drawer.getAttribute('data-op-composer-drawer'),
            surfaceAttr: surface.getAttribute('data-op-composer-drawer-surface'),
            card: {
              rect: cr,
              bg: ccs.backgroundColor,
              borderBottomWidth: ccs.borderBottomWidth,
              borderBottomStyle: ccs.borderBottomStyle,
              borderBottomColor: ccs.borderBottomColor,
              radiusBL: ccs.borderBottomLeftRadius,
              radiusBR: ccs.borderBottomRightRadius
            },
            drawer: { rect: dr },
            surface: {
              rect: sr,
              bg: scs.backgroundColor,
              bgImage: scs.backgroundImage,
              backdrop: scs.backdropFilter || scs.webkitBackdropFilter || 'none',
              borderTopWidth: scs.borderTopWidth,
              borderTopStyle: scs.borderTopStyle,
              borderRightWidth: scs.borderRightWidth,
              borderBottomWidth: scs.borderBottomWidth,
              borderLeftWidth: scs.borderLeftWidth,
              borderStyles: [scs.borderRightStyle, scs.borderBottomStyle, scs.borderLeftStyle],
              radii: [scs.borderTopLeftRadius, scs.borderTopRightRadius, scs.borderBottomRightRadius, scs.borderBottomLeftRadius],
              overflow: scs.overflow
            },
            suggestions: { rect: sgr },
            pageBg: pageBg && pageBg !== 'rgba(0, 0, 0, 0)' ? pageBg : bodyBg,
            buttons: btns,
            hitCardBottomBorder: hitInfo(cx, Math.round(cr.bottom) - 1),
            hitLowerLeftCorner: hitInfo(cr.left + Math.max(2, radiusPx / 2), Math.round(cr.bottom) - 2),
            hitLowerRightCorner: hitInfo(cr.right - Math.max(2, radiusPx / 2), Math.round(cr.bottom) - 2)
          };
        }, { cardSel: s.nextGenComposerLayout, drawerSel: s.workUtilityDrawer, surfaceSel: s.workUtilityDrawerSurface, suggSel: s.workSuggestions, radiusPx });

        assert.equal(state.drawerAttr, 'true', `${label}: drawer marked data-op-composer-drawer`);
        assert.equal(state.surfaceAttr, 'true', `${label}: drawer surface marked data-op-composer-drawer-surface`);

        const topDelta = Math.round((state.surface.rect.top - state.card.rect.bottom) * 10) / 10;
        assert.ok(topDelta >= -0.5 && topDelta <= 1.5, `${label}: drawer surface top (${state.surface.rect.top}) aligns cleanly to card bottom (${state.card.rect.bottom}) with zero overlap and zero gap (delta=${topDelta}px)`);
        const containerDelta = Math.round((state.drawer.rect.top - state.card.rect.bottom) * 10) / 10;
        assert.ok(containerDelta >= -0.5 && containerDelta <= 1.5, `${label}: drawer container top aligns cleanly to card bottom (delta=${containerDelta}px)`);

        const leftInset = Math.round((state.surface.rect.left - state.card.rect.left) * 10) / 10;
        const rightInset = Math.round((state.card.rect.right - state.surface.rect.right) * 10) / 10;
        const minInset = Math.max(12, radiusPx);
        assert.ok(leftInset >= minInset && rightInset >= minInset, `${label}: drawer inset (${leftInset}px / ${rightInset}px) >= ${minInset}px so lower ${radiusPx}px corners stay uncovered`);
        assert.ok(Math.abs(leftInset - rightInset) <= 1.5, `${label}: drawer horizontally centered (${leftInset}px vs ${rightInset}px)`);
        assert.ok(state.surface.rect.width < state.card.rect.width - 20, `${label}: drawer narrower than card (${state.surface.rect.width}px vs ${state.card.rect.width}px)`);

        assert.equal(state.card.borderBottomWidth, '1px', `${label}: card keeps 1px bottom border`);
        assert.equal(state.card.borderBottomStyle, 'solid', `${label}: card keeps solid bottom border`);
        assert.equal(state.card.radiusBL, `${radiusPx}px`, `${label}: card bottom-left radius matches ${cornerPreset}`);
        assert.equal(state.card.radiusBR, `${radiusPx}px`, `${label}: card bottom-right radius matches ${cornerPreset}`);
        assert.equal(state.hitCardBottomBorder.ok, true, `${label}: card bottom 1px border is unoccluded by drawer (cardBottom=${state.card.rect.bottom}, drawerTop=${state.drawer.rect.top}, surfaceTop=${state.surface.rect.top}, hit=${JSON.stringify(state.hitCardBottomBorder)})`);
        assert.equal(state.hitLowerLeftCorner.ok, true, `${label}: card lower-left corner is unoccluded by drawer (${JSON.stringify(state.hitLowerLeftCorner)})`);
        assert.equal(state.hitLowerRightCorner.ok, true, `${label}: card lower-right corner is unoccluded by drawer (${JSON.stringify(state.hitLowerRightCorner)})`);

        assert.notEqual(state.surface.bg, nativeDrawer.bg, `${label}: drawer surface uses Prism tone, not native host grey (${nativeDrawer.bg})`);
        const sBg = parseRgba(state.surface.bg);
        assert.ok(sBg && sBg.a >= 0.94, `${label}: opaque Prism drawer surface (${state.surface.bg})`);
        assert.match(state.surface.bgImage, /linear-gradient\(/, `${label}: subtle Prism drawer sheen gradient present`);
        assert.equal(state.surface.backdrop, 'none', `${label}: no backdrop-filter on drawer surface`);
        assert.equal(state.surface.borderTopWidth, '0px', `${label}: drawer surface has 0px top border`);
        assert.equal(state.surface.borderTopStyle, 'none', `${label}: drawer surface has no top border style`);
        assert.deepEqual([state.surface.borderRightWidth, state.surface.borderBottomWidth, state.surface.borderLeftWidth], ['1px', '1px', '1px'], `${label}: drawer surface has 1px side & bottom borders`);
        assert.deepEqual(state.surface.borderStyles, ['solid', 'solid', 'solid'], `${label}: drawer surface side & bottom borders are solid`);
        assert.deepEqual(state.surface.radii, ['0px', '0px', `${radiusPx}px`, `${radiusPx}px`], `${label}: drawer bottom radii track ${cornerPreset} (${radiusPx}px)`);
        assert.notEqual(state.surface.overflow, 'hidden', `${label}: drawer surface does not clip menus with overflow: hidden`);

        assert.ok(state.buttons.length === 4, `${label}: all 4 drawer buttons present`);
        for (const btn of state.buttons) {
          const ratio = contrastRatioComposited(btn.color, state.surface.bg, state.pageBg);
          assert.ok(ratio >= 4.5, `${label}: button "${btn.text}" contrast >= 4.5:1 (got ${ratio.toFixed(2)}:1)`);
        }

        const suggGap = Math.round((state.suggestions.rect.top - state.surface.rect.bottom) * 10) / 10;
        assert.ok(suggGap >= 8, `${label}: below-drawer suggestion cards stay clear of drawer (gap=${suggGap}px)`);

        // Rendered pixel verification: unoccluded card 1px bottom border, exposed lower corners, and Prism drawer surface != native #2f2f2f
        const samplePixels = async clip => {
          const rounded = { x: Math.max(0, Math.floor(clip.x)), y: Math.max(0, Math.floor(clip.y)), width: Math.max(1, Math.round(clip.width)), height: Math.max(1, Math.round(clip.height)) };
          return decodePNG(await page.screenshot({ clip: rounded, scale: 'css', type: 'png', animations: 'disabled', caret: 'initial' }));
        };
        const cr = state.card.rect;
        const sr = state.surface.rect;
        const sampleX = Math.round(sr.right - 6);
        const borderRowY = Math.round(cr.bottom) - 1;
        const stripTop = borderRowY - 5;
        const stripH = Math.max(24, Math.ceil(sr.bottom - stripTop) - 2);
        const strip = await samplePixels({ x: sampleX, y: stripTop, width: 1, height: stripH });
        const cardInteriorPx = strip.at(0, 1);
        const cardBorderPx = strip.at(0, borderRowY - stripTop);
        const drawerFillPx = strip.at(0, Math.min(stripH - 1, Math.round(sr.top) + Math.floor(sr.height / 2) - stripTop));
        const nativeGrey = { r: 47, g: 47, b: 47 };
        assert.ok(channelGap(drawerFillPx, nativeGrey) >= 14, `${label}: rendered drawer pixel rgb(${drawerFillPx.r},${drawerFillPx.g},${drawerFillPx.b}) differs from native host grey rgb(47,47,47)`);
        assert.ok(channelGap(cardBorderPx, cardInteriorPx) >= 6, `${label}: rendered card bottom 1px border rgb(${cardBorderPx.r},${cardBorderPx.g},${cardBorderPx.b}) is physically visible against card interior rgb(${cardInteriorPx.r},${cardInteriorPx.g},${cardInteriorPx.b})`);

        const cornerStrip = await samplePixels({ x: Math.floor(cr.left) + 2, y: Math.ceil(cr.bottom) + 4, width: 1, height: 1 });
        const canvasStrip = await samplePixels({ x: Math.max(4, Math.floor(cr.left) - 20), y: Math.ceil(cr.bottom) + 4, width: 1, height: 1 });
        assert.ok(channelGap(cornerStrip.at(0, 0), canvasStrip.at(0, 0)) <= 12, `${label}: area directly beneath lower-left card corner shows page canvas (inset drawer leaves rounded corner clear)`);

        await assertHostNodesUnchanged(page, label);
        if (cornerPreset === 'balanced') {
          metricsSummary.push(`${palette}:topDelta=${topDelta}px,inset=${leftInset}px,suggGap=${suggGap}px,borderGap=${channelGap(cardBorderPx, cardInteriorPx)}`);
        }
      }
    }

    // Variable host reach-up test: -12px, -20px, -32px, plus relative top + translateY (no hardcoded 20px!)
    await patchConfig(page, { themeMode: 'dark', palette: 'obsidian', cornerStyle: 'balanced' });
    await page.waitForFunction(() => document.documentElement.getAttribute('data-op-effective-palette') === 'obsidian' && document.documentElement.getAttribute('data-op-corners') === 'balanced');
    for (const [variant, css] of [
      ['reach-12', '.work-utility-drawer-inner{margin-top:-12px;padding-top:8px}'],
      ['reach-20', '.work-utility-drawer-inner{margin-top:-20px;padding-top:16px}'],
      ['reach-32', '.work-utility-drawer-inner{margin-top:-32px;padding-top:28px}'],
      ['reach-rel-transform', '.work-utility-drawer-inner{position:relative;top:-18px;transform:translateY(-10px);margin-top:-24px;padding-top:20px}'],
      ['reach-tw4-translate', '.work-utility-drawer-inner{translate:0 -24px;margin-top:0;padding-top:20px}.work-utility-drawer-surface{translate:0 -12px}']
    ]) {
      const tag = await page.addStyleTag({ content: css });
      await page.evaluate(() => ObsidianPrismRuntime.refresh());
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      const geom = await page.evaluate(({ cardSel, surfaceSel, suggSel }) => {
        const cr = document.querySelector(cardSel).getBoundingClientRect();
        const sr = document.querySelector(surfaceSel).getBoundingClientRect();
        const sgr = document.querySelector(suggSel).getBoundingClientRect();
        return { topDelta: Math.round((sr.top - cr.bottom) * 10) / 10, suggGap: Math.round((sgr.top - sr.bottom) * 10) / 10 };
      }, { cardSel: s.nextGenComposerLayout, surfaceSel: s.workUtilityDrawerSurface, suggSel: s.workSuggestions });
      assert.ok(geom.topDelta >= -0.5 && geom.topDelta <= 1.5, `${engine} chatgpt Work drawer ${variant}: zero overlap and zero gap (delta=${geom.topDelta}px)`);
      if (variant === 'reach-tw4-translate') {
        assert.equal(geom.topDelta, 0, `${engine} chatgpt Work drawer ${variant}: Tailwind v4 translate neutralised cleanly (topDelta=${geom.topDelta}px)`);
      }
      assert.ok(geom.suggGap >= 8, `${engine} chatgpt Work drawer ${variant}: suggestion cards remain clear (gap=${geom.suggGap}px)`);
      await tag.evaluate(node => node.remove());
    }

    // Hover, button clicks, unclipped popup menu, and keyboard Tab :focus-visible
    const firstBtn = page.locator(`${s.workUtilityDrawerSurface} button`).first();
    const restStyle = await firstBtn.evaluate(el => ({ bg: getComputedStyle(el).backgroundColor, color: getComputedStyle(el).color }));
    await firstBtn.hover();
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const hoverStyle = await firstBtn.evaluate(el => ({ bg: getComputedStyle(el).backgroundColor, color: getComputedStyle(el).color }));
    assert.notEqual(hoverStyle.bg, restStyle.bg, `${engine} chatgpt Work drawer: hover elevates drawer button background`);

    await firstBtn.click();
    await page.waitForFunction(sel => {
      const m = document.querySelector(sel);
      return Boolean(m && !m.hidden);
    }, s.workUtilityMenu);
    const menuCheck = await page.evaluate(sel => {
      const m = document.querySelector(sel);
      const r = m.getBoundingClientRect();
      const firstItem = m.querySelector('[role="menuitem"]');
      const ir = firstItem.getBoundingClientRect();
      const hit = document.elementFromPoint(ir.left + ir.width / 2, ir.top + ir.height / 2);
      return {
        inViewport: r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight && r.height > 20,
        hitOk: Boolean(hit && (hit === firstItem || firstItem.contains(hit)))
      };
    }, s.workUtilityMenu);
    assert.equal(menuCheck.inViewport, true, `${engine} chatgpt Work drawer: popup menu opens unclipped inside viewport`);
    assert.equal(menuCheck.hitOk, true, `${engine} chatgpt Work drawer: popup menu item is clickable`);
    await page.locator(`${s.workUtilityMenu} [role="menuitem"]`).first().click();

    for (const idx of [1, 2, 3]) {
      await page.locator(`${s.workUtilityDrawerSurface} button`).nth(idx).click();
    }
    const events = await page.evaluate(() => [...(window.__prismWorkDrawerEvents || [])]);
    assert.deepEqual(events, ['Choose project', 'menu:Project Alpha', 'Files', 'Plugins', 'Open desktop app'], `${engine} chatgpt Work drawer: all buttons and popup menu execute host handlers`);

    // Keyboard Tab reaches drawer button and triggers visible :focus-visible outline
    await page.locator(s.voice).focus();
    let reachedDrawerBtn = false;
    for (let step = 0; step < 8; step++) {
      await page.keyboard.press('Tab');
      const focused = await page.evaluate(sel => {
        const active = document.activeElement;
        const surface = document.querySelector(sel);
        if (!active || !surface?.contains(active)) return null;
        const cs = getComputedStyle(active);
        return { outlineWidth: cs.outlineWidth, outlineStyle: cs.outlineStyle, text: active.textContent.trim() };
      }, s.workUtilityDrawerSurface);
      if (focused) {
        assert.equal(focused.outlineStyle, 'solid', `${engine} chatgpt Work drawer: keyboard Tab triggers solid :focus-visible outline on "${focused.text}"`);
        assert.equal(focused.outlineWidth, '2px', `${engine} chatgpt Work drawer: keyboard Tab triggers 2px :focus-visible outline on "${focused.text}"`);
        reachedDrawerBtn = true;
        break;
      }
    }
    assert.equal(reachedDrawerBtn, true, `${engine} chatgpt Work drawer: keyboard Tab reaches drawer buttons`);
    await page.evaluate(() => document.activeElement?.blur?.());
    await page.mouse.move(2, 2);
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

    // Full zero-residue restoration across composerRestyle: false, Native Palette, site disable, extension disable, and stop()
    for (const [name, off, on] of [
      ['composerRestyle off', { composerRestyle: false }, { composerRestyle: true }],
      ['Native Palette', { palette: 'host' }, { palette: 'obsidian' }],
      ['site disabled', { enableChatGPT: false }, { enableChatGPT: true }],
      ['extension disabled', { enabled: false }, { enabled: true }]
    ]) {
      await patchConfig(page, off);
      await page.waitForFunction(() => document.querySelectorAll('[data-op-composer-drawer="true"],[data-op-composer-drawer-surface="true"]').length === 0);
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      const restored = await page.evaluate(({ cardSel, surfaceSel }) => {
        const cr = document.querySelector(cardSel).getBoundingClientRect();
        const surface = document.querySelector(surfaceSel);
        const sr = surface.getBoundingClientRect();
        return { bg: getComputedStyle(surface).backgroundColor, overlap: Math.round((cr.bottom - sr.top) * 10) / 10 };
      }, { cardSel: s.nextGenComposerLayout, surfaceSel: s.workUtilityDrawerSurface });
      assert.equal(restored.bg, nativeDrawer.bg, `${engine} chatgpt Work drawer ${name}: restores native host grey`);
      assert.ok(restored.overlap >= 3, `${engine} chatgpt Work drawer ${name}: restores native host geometry (overlap=${restored.overlap}px)`);
      if (name === 'composerRestyle off') {
        assert.deepEqual(await workSnapshot(), stripGeometry(nativeSnapshot), `${engine} chatgpt Work drawer ${name}: zero attribute/layout residue`);
      } else {
        assert.deepEqual(await workSnapshot({ geometry: true }), nativeSnapshot, `${engine} chatgpt Work drawer ${name}: native card + drawer restored exactly`);
      }
      await patchConfig(page, on);
      await page.waitForFunction(sel => document.querySelector(sel)?.getAttribute('data-op-composer-drawer') === 'true', s.workUtilityDrawer);
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    }

    await page.evaluate(() => ObsidianPrismRuntime.stop());
    await page.waitForFunction(() => document.querySelectorAll('[data-op-composer-drawer="true"],[data-op-composer-drawer-surface="true"]').length === 0);
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    assert.deepEqual(await workSnapshot({ geometry: true }), nativeSnapshot, `${engine} chatgpt Work drawer stop(): native card + drawer restored exactly`);
    await assertHostNodesUnchanged(page, `${engine} chatgpt Work drawer stop()`);
    assert.deepEqual(errors, []);
    console.log(`PASS ${engine} chatgpt Work Utility drawer: 4 palettes x 3 corners, variable reach-up, pixel/hit border check, menu/Tab, reversible (${metricsSummary.join(' | ')})`);
  });

  // Negative live check: next-gen Home Chat (without Work drawer) never receives drawer marks
  await onLiveFixture(suite, host, { failure: 'chatgpt-home-chat-no-drawer-failure', initial: { themeMode: 'dark', palette: 'obsidian' } }, async ({ page, errors }) => {
    await applyChatGPTNextGenHome(page, { enabled: true, withWorkDrawer: false });
    await injectExtension(page, suite);
    await page.waitForFunction(sel => document.querySelector(sel)?.getAttribute('data-op-composer-surface') === 'true', s.nextGenComposerLayout);
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    assert.equal(await page.locator('[data-op-composer-drawer="true"],[data-op-composer-drawer-surface="true"]').count(), 0, `${engine} chatgpt next-gen Home Chat: zero Work drawer marks`);
    await page.evaluate(() => ObsidianPrismRuntime.stop());
    assert.deepEqual(errors, []);
  });
}

/**
 * 2026-12-07 Gemini expanded/attachment composer regression guard: verifies that host
 * `container-type: inline-size` on `.leading-actions-wrapper.has-model-picker`, nested
 * `simplified-input-menu` / `.simplified-input-menu-container` start margins, and wrapped
 * `.model-picker-container > bard-mode-switcher > .pill-ui-logo-container` (`inset-inline-start: 0.625rem`)
 * never collapse column 1 to 0px or overlap `+` with `Model Capsule`, while staying aligned with toolbox chips,
 * narrow/wide widths, single-line <-> expanded transitions, and zero-residue reversibility.
 */
async function checkGeminiExpandedComposer(suite) {
  const { engine, artifacts } = suite;
  const host = 'gemini';
  const s = LIVE_SELECTORS.gemini;

  const readExpandedMetrics = page => page.evaluate(({ addSel, modelSel }) => {
    const field = document.querySelector('input-area-v2 .text-input-field');
    const leading = field?.querySelector('.leading-actions-wrapper');
    const trailing = field?.querySelector('.trailing-actions-wrapper');
    const modelItem = field?.querySelector('.model-picker-container');
    const switcher = field?.querySelector('bard-mode-switcher');
    const pillLogo = field?.querySelector('.pill-ui-logo-container');
    const addBtn = field?.querySelector(addSel);
    const modelBtn = field?.querySelector(modelSel);
    const chip = field?.querySelector('.toolbox-drawer-item-button');
    const round = n => Math.round(n * 10) / 10;
    const box = el => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: round(r.left), right: round(r.right), top: round(r.top), bottom: round(r.bottom), width: round(r.width), height: round(r.height), centerX: round((r.left + r.right) / 2), centerY: round((r.top + r.bottom) / 2) };
    };
    const fcs = field ? getComputedStyle(field) : null;
    const lcs = leading ? getComputedStyle(leading) : null;
    const swcs = switcher ? getComputedStyle(switcher) : null;
    const firstCol = fcs ? parseFloat((fcs.gridTemplateColumns || '').trim().split(/\s+/)[0]) : NaN;
    const cardBox = box(field);
    const cardInnerLeft = field ? round(cardBox.left + parseFloat(fcs.borderLeftWidth) + parseFloat(fcs.paddingLeft)) : NaN;
    const addBox = box(addBtn);
    const modelBox = box(modelBtn);
    const chipBox = box(chip);
    const hitMatches = (x, y, target) => {
      if (!target) return false;
      const hit = document.elementFromPoint(x, y);
      return Boolean(hit && (hit === target || target.contains(hit)));
    };
    return {
      card: cardBox,
      cardInnerLeft,
      firstCol: round(firstCol),
      gridCols: fcs?.gridTemplateColumns || '',
      leading: box(leading),
      leadingContainerType: lcs?.containerType || '',
      trailing: box(trailing),
      modelItem: box(modelItem),
      modelItemAttr: modelItem?.getAttribute('data-op-model-capsule-item') || null,
      switcherDisplay: swcs?.display || '',
      switcherMarginStart: swcs?.marginInlineStart || '',
      pillLogo: box(pillLogo),
      add: addBox,
      model: modelBox,
      chip: chipBox,
      gapAddToModel: addBox && modelBox ? round(modelBox.left - addBox.right) : NaN,
      gapChipToModel: chipBox && modelBox ? round(modelBox.left - chipBox.right) : NaN,
      hitAddCenter: addBox ? hitMatches(addBox.centerX, addBox.centerY, addBtn) : false,
      hitAddRightThird: addBox ? hitMatches(addBox.left + addBox.width * 0.78, addBox.centerY, addBtn) : false,
      hitModelCenter: modelBox ? hitMatches(modelBox.centerX, modelBox.centerY, modelBtn) : false,
      hitChipCenter: chipBox ? hitMatches(chipBox.centerX, chipBox.centerY, chip) : null
    };
  }, { addSel: s.add, modelSel: s.model });

  await onLiveFixture(suite, host, { failure: 'gemini-expanded-composer-failure', initial: { themeMode: 'dark' } }, async ({ page, errors }) => {
    await applyGeminiExpandedComposer(page, { enabled: true, withToolboxChip: false });

    // Native baseline before extension: container-type: inline-size sits inside native 1fr leading tracks with no overlap.
    const nativeMetrics = await readExpandedMetrics(page);
    assert.equal(nativeMetrics.leadingContainerType, 'inline-size', `${engine} gemini expanded native: leading-actions-wrapper uses container-type: inline-size`);
    assert.ok(nativeMetrics.leading.width > 200, `${engine} gemini expanded native: leading track occupies native 1fr width (got ${nativeMetrics.leading.width}px)`);
    assert.ok(nativeMetrics.gapAddToModel > 100, `${engine} gemini expanded native: + and model button do not overlap (gap=${nativeMetrics.gapAddToModel}px)`);

    const nativeSnapshot = await cardSnapshot(page, host, { geometry: true });
    await rememberHostNodes(page);

    await injectExtension(page, suite);

    for (const [theme, palette] of [['dark', 'warm'], ['dark', 'obsidian'], ['light', 'alabaster'], ['light', 'crystal']]) {
      const label = `${engine} gemini expanded ${theme} (${palette})`;
      const paletteKey = theme === 'dark' ? 'palette' : 'lightPreset';
      await patchConfig(page, { themeMode: theme, [paletteKey]: palette });
      await page.waitForFunction(([t, p]) =>
        document.documentElement.getAttribute('data-op-scheme') === t &&
        document.documentElement.getAttribute('data-op-effective-palette') === p,
        [theme, palette]);
      await waitForShape(page, host, 'two-row', label);

      const m = await readExpandedMetrics(page);
      assert.equal(m.leadingContainerType, 'normal', `${label}: inline-size containment neutralized`);
      assert.ok(m.leading.width >= 29.5, `${label}: leading-actions-wrapper does not collapse to 0px (got ${m.leading.width}px)`);
      assert.ok(m.firstCol >= 29.5, `${label}: grid first column preserves + width (got ${m.gridCols})`);
      assert.ok(m.gapAddToModel >= 6 && m.gapAddToModel <= 10, `${label}: zero overlap and crisp ~8px gap between + and Model Capsule (got ${m.gapAddToModel}px)`);
      assert.ok(Math.abs(m.add.left - m.cardInnerLeft) <= 2, `${label}: + aligns flush with card inner left edge (${m.add.left} vs ${m.cardInnerLeft})`);
      assert.ok(Math.abs(m.add.centerY - m.model.centerY) <= 3, `${label}: + and Model Capsule align vertically (diff=${Math.abs(m.add.centerY - m.model.centerY)}px)`);
      assert.equal(m.modelItemAttr, 'true', `${label}: .model-picker-container carries data-op-model-capsule-item`);
      assert.ok(m.switcherDisplay === 'flex' || m.switcherDisplay === 'inline-flex', `${label}: wrapped bard-mode-switcher receives flex alignment (got ${m.switcherDisplay})`);
      assert.equal(m.switcherMarginStart, '0px', `${label}: wrapped bard-mode-switcher clears margin-inline-start`);
      assert.ok(Math.abs(m.pillLogo.left - m.modelItem.left) <= 0.5, `${label}: .pill-ui-logo-container clears 0.625rem inset-inline-start shift (${m.pillLogo.left} vs ${m.modelItem.left})`);
      assert.ok(m.model.right <= m.modelItem.right + 0.5, `${label}: Model Capsule stays inside .model-picker-container box (${m.model.right} vs ${m.modelItem.right})`);
      assert.equal(m.hitAddCenter, true, `${label}: + center is clickable`);
      assert.equal(m.hitAddRightThird, true, `${label}: + right third (former 18px overlap zone) hits + without Model Capsule occlusion`);
      assert.equal(m.hitModelCenter, true, `${label}: Model Capsule center is clickable`);
      await assertHostNodesUnchanged(page, label);

      if (palette === 'obsidian') {
        await page.screenshot({ path: path.join(artifacts, `${engine}-gemini-expanded-composer.png`), caret: 'initial' });
      }
    }

    // Narrow 360px and wide preset checks (obsidian) without mutating host node structure.
    await patchConfig(page, { themeMode: 'dark', palette: 'obsidian', contentWidth: 'wide' });
    await page.waitForFunction(() =>
      document.documentElement.getAttribute('data-op-effective-palette') === 'obsidian' &&
      document.documentElement.getAttribute('data-op-content-width') === 'wide');
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const wideM = await readExpandedMetrics(page);
    assert.ok(wideM.card.width > 700, `${engine} gemini expanded wide: composer widens under wide preset (got ${wideM.card.width}px)`);
    assert.ok(wideM.gapAddToModel >= 6 && wideM.gapAddToModel <= 10, `${engine} gemini expanded wide: gap stays ~8px (got ${wideM.gapAddToModel}px)`);
    assert.equal(wideM.hitAddRightThird, true, `${engine} gemini expanded wide: + right third stays clickable`);

    await patchConfig(page, { contentWidth: 'standard' });
    await page.waitForFunction(() => document.documentElement.getAttribute('data-op-content-width') === 'standard');
    await page.evaluate(() => { document.querySelector('.input-area-container').style.maxWidth = '360px'; });
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const narrowM = await readExpandedMetrics(page);
    assert.ok(narrowM.card.width <= 362, `${engine} gemini expanded narrow: composer constrained to 360px (got ${narrowM.card.width}px)`);
    assert.ok(narrowM.leading.width >= 29.5 && narrowM.add.width >= 29.5, `${engine} gemini expanded narrow: + never collapses below 30px`);
    assert.ok(narrowM.gapAddToModel >= 6 && narrowM.gapAddToModel <= 10, `${engine} gemini expanded narrow: gap stays ~8px (got ${narrowM.gapAddToModel}px)`);
    assert.ok(narrowM.model.right <= narrowM.card.right + 1 && narrowM.trailing.right <= narrowM.card.right + 1, `${engine} gemini expanded narrow: controls stay inside card`);
    await page.evaluate(() => {
      const box = document.querySelector('.input-area-container');
      box.style.removeProperty('max-width');
      if (!box.getAttribute('style')?.trim()) box.removeAttribute('style');
    });
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

    // Full zero-residue restoration across every off switch and stop().
    for (const [name, off, on] of [
      ['composerRestyle off', { composerRestyle: false }, { composerRestyle: true }],
      ['Native Palette', { palette: 'host' }, { palette: 'obsidian' }],
      ['site disabled', { enableGemini: false }, { enableGemini: true }],
      ['extension disabled', { enabled: false }, { enabled: true }]
    ]) {
      await patchConfig(page, off);
      await page.waitForFunction(() => getComputedStyle(document.querySelector('input-area-v2 .leading-actions-wrapper')).containerType === 'inline-size');
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      const restored = await readExpandedMetrics(page);
      assert.equal(restored.leadingContainerType, 'inline-size', `${engine} gemini expanded ${name}: restores native container-type: inline-size`);
      assert.ok(restored.leading.width > 200, `${engine} gemini expanded ${name}: restores native leading 1fr width`);
      if (name === 'composerRestyle off' || name === 'Native Palette') {
        assert.deepEqual(await cardSnapshot(page, host), await stripGeometry(nativeSnapshot), `${engine} gemini expanded ${name}: zero attribute/layout residue`);
      } else {
        assert.deepEqual(await cardSnapshot(page, host, { geometry: true }), nativeSnapshot, `${engine} gemini expanded ${name}: exact native geometry restored`);
      }
      await patchConfig(page, on);
      await waitForShape(page, host, 'two-row', `${engine} gemini expanded ${name} back on`);
    }

    await page.evaluate(() => ObsidianPrismRuntime.stop());
    await page.waitForFunction(() => getComputedStyle(document.querySelector('input-area-v2 .leading-actions-wrapper')).containerType === 'inline-size');
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    assert.equal(await page.locator('[data-op-composer-grid="true"],[data-op-composer-add="true"],[data-op-model-capsule="true"],[data-op-model-capsule-item="true"]').count(), 0, `${engine} gemini expanded stop(): zero composer marks left`);
    assert.deepEqual(await cardSnapshot(page, host, { geometry: true }), nativeSnapshot, `${engine} gemini expanded stop(): exact native composer restored`);
    await assertHostNodesUnchanged(page, `${engine} gemini expanded stop()`);
    assert.deepEqual(errors, []);
  });

  // Toolbox chip coexistence & single-line <-> expanded horizontal stability check.
  await onLiveFixture(suite, host, { failure: 'gemini-expanded-chip-failure', initial: { themeMode: 'dark', palette: 'obsidian' } }, async ({ page, errors }) => {
    await injectExtension(page, suite);
    await waitForShape(page, host, 'two-row', `${engine} gemini single-line baseline`);
    const singleM = await readExpandedMetrics(page);
    const singleOffset = Math.round((singleM.add.left - singleM.cardInnerLeft) * 10) / 10;

    await applyGeminiExpandedComposer(page, { enabled: true, withToolboxChip: false });
    await page.evaluate(() => ObsidianPrismRuntime.refresh());
    await page.waitForFunction(() => document.querySelector('input-area-v2 .model-picker-container')?.getAttribute('data-op-model-capsule-item') === 'true');
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const expNoChip = await readExpandedMetrics(page);
    const expOffset = Math.round((expNoChip.add.left - expNoChip.cardInnerLeft) * 10) / 10;
    assert.ok(Math.abs(expOffset - singleOffset) <= 1, `${engine} gemini single<->expanded: + stays horizontally stable (${singleOffset}px vs ${expOffset}px)`);
    assert.ok(expNoChip.gapAddToModel >= 6 && expNoChip.gapAddToModel <= 10, `${engine} gemini expanded after toggle: gap stays ~8px (${expNoChip.gapAddToModel}px)`);

    await applyGeminiExpandedComposer(page, { enabled: true, withToolboxChip: true });
    await page.evaluate(() => ObsidianPrismRuntime.refresh());
    await page.waitForFunction(() =>
      document.querySelector('input-area-v2 .model-picker-container')?.getAttribute('data-op-model-capsule-item') === 'true' &&
      document.querySelector('input-area-v2 .toolbox-drawer-item-button')?.getAttribute('data-op-composer-chip') === 'true');
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    for (const [label, maxW] of [['660px with toolbox chip', null], ['360px narrow with toolbox chip', '360px']]) {
      await page.evaluate(w => {
        const box = document.querySelector('.input-area-container');
        if (w) box.style.maxWidth = w;
        else box.style.removeProperty('max-width');
      }, maxW);
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      const cm = await readExpandedMetrics(page);
      assert.ok(cm.leading.width > 100, `${engine} gemini expanded ${label}: leading column expands for + and chip (got ${cm.leading.width}px)`);
      assert.ok(cm.add.width >= 29.5, `${engine} gemini expanded ${label}: + keeps full 30px width`);
      assert.ok(cm.chip.left >= cm.add.right - 0.5, `${engine} gemini expanded ${label}: chip sits right of +`);
      assert.ok(cm.gapChipToModel >= 6, `${engine} gemini expanded ${label}: Model Capsule sits clear of chip (gap=${cm.gapChipToModel}px)`);
      assert.ok(cm.model.right <= cm.card.right + 1 && cm.trailing.right <= cm.card.right + 1, `${engine} gemini expanded ${label}: controls stay inside card`);
      assert.equal(cm.hitAddCenter, true, `${engine} gemini expanded ${label}: + is clickable`);
      assert.equal(cm.hitChipCenter, true, `${engine} gemini expanded ${label}: toolbox chip is clickable`);
      assert.equal(cm.hitModelCenter, true, `${engine} gemini expanded ${label}: Model Capsule is clickable`);
    }

    await page.evaluate(() => ObsidianPrismRuntime.stop());
    assert.deepEqual(errors, []);
    console.log(`PASS ${engine} gemini expanded composer: container-type neutralized, 4 palettes, 8px gap, hit-test, toolbox chip, narrow/wide, reversible`);
  });
}

/**
 * 2026-12-07 ChatGPT Free single-line composer regression guard: verifies that unclassified text-labeled
 * trailing toolbar buttons (such as `Think` / `思考`, without legacy `composer-mode-pill` testid and without
 * a Model Capsule) are never crushed to 30px or overlapped with `Dictate` (including `.sr-only` text) or
 * `Start Voice`, preserve compact single-line proportions, support pressed active state, frame-0 CSS safety,
 * narrow/wide widths, 2-chip two-row upgrade, hit-testing, and exact zero-residue restoration.
 */
async function checkChatGPTFreeComposer(suite) {
  const { engine, artifacts } = suite;
  const host = 'chatgpt';
  const s = LIVE_SELECTORS.chatgpt;

  const readFreeMetrics = page => page.evaluate(sel => {
    const card = document.querySelector(sel.composer);
    const grid = card?.querySelector(sel.composerGrid);
    const header = grid?.querySelector('.composer-header');
    const add = card?.querySelector(sel.add);
    const editor = card?.querySelector(sel.editor);
    const think = card?.querySelector('.composer-trailing button[aria-pressed]');
    const chips = [...(card?.querySelectorAll('.composer-trailing .free-composer-pill') || [])];
    const dictate = card?.querySelector(sel.dictate);
    const voice = card?.querySelector(sel.voice);
    const round = n => Math.round(n * 10) / 10;
    const box = el => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: round(r.left), right: round(r.right), top: round(r.top), bottom: round(r.bottom), width: round(r.width), height: round(r.height), centerX: round((r.left + r.right) / 2), centerY: round((r.top + r.bottom) / 2) };
    };
    const hitMatches = (x, y, target) => {
      if (!target) return false;
      const hit = document.elementFromPoint(x, y);
      return Boolean(hit && (hit === target || target.contains(hit)));
    };
    const cardStyle = card ? getComputedStyle(card) : null;
    const thinkStyle = think ? getComputedStyle(think) : null;
    const dictateStyle = dictate ? getComputedStyle(dictate) : null;
    const voiceStyle = voice ? getComputedStyle(voice) : null;
    const addStyle = add ? getComputedStyle(add) : null;
    const thinkBox = box(think);
    const dictateBox = box(dictate);
    const voiceBox = box(voice);
    return {
      compactAttr: card?.getAttribute('data-op-composer-compact') || null,
      compactGridAttr: grid?.getAttribute('data-op-composer-compact-grid') || null,
      twoRowGridAttr: grid?.getAttribute('data-op-composer-grid') || null,
      headerEmptyAttr: header?.getAttribute('data-op-composer-header-empty') || null,
      headerHeight: header ? round(header.getBoundingClientRect().height) : 0,
      card: box(card),
      cardBg: cardStyle?.backgroundColor || '',
      pageBg: getComputedStyle(document.body).backgroundColor || 'rgb(14, 14, 17)',
      add: { box: box(add), bg: addStyle?.backgroundColor || '', width: addStyle?.width || '' },
      editor: box(editor),
      think: think ? {
        box: thinkBox,
        chipAttr: think.getAttribute('data-op-composer-chip') || null,
        pressed: think.getAttribute('aria-pressed') || null,
        scrollWidth: think.scrollWidth,
        clientWidth: think.clientWidth,
        bg: thinkStyle.backgroundColor,
        borderColor: thinkStyle.borderTopColor,
        color: thinkStyle.color,
        paddingLeft: thinkStyle.paddingLeft,
        paddingRight: thinkStyle.paddingRight,
        whiteSpace: thinkStyle.whiteSpace,
        height: thinkStyle.height,
        hitLeft: hitMatches(thinkBox.left + 6, thinkBox.centerY, think),
        hitCenter: hitMatches(thinkBox.centerX, thinkBox.centerY, think),
        hitRightEdge: hitMatches(thinkBox.right - 4, thinkBox.centerY, think)
      } : null,
      chipBoxes: chips.map(c => ({ text: c.textContent.trim(), attr: c.getAttribute('data-op-composer-chip'), box: box(c) })),
      dictate: dictate ? {
        box: dictateBox,
        chipAttr: dictate.getAttribute('data-op-composer-chip') || null,
        bg: dictateStyle.backgroundColor,
        borderColor: dictateStyle.borderTopColor,
        hitLeftEdge: hitMatches(dictateBox.left + 3, dictateBox.centerY, dictate),
        hitCenter: hitMatches(dictateBox.centerX, dictateBox.centerY, dictate)
      } : null,
      voice: voice ? {
        box: voiceBox,
        chipAttr: voice.getAttribute('data-op-composer-chip') || null,
        bg: voiceStyle.backgroundColor,
        borderColor: voiceStyle.borderTopColor,
        hitCenter: hitMatches(voiceBox.centerX, voiceBox.centerY, voice)
      } : null
    };
  }, s);

  await onLiveFixture(suite, host, { failure: 'chatgpt-free-composer-failure', initial: { themeMode: 'dark' } }, async ({ page, errors }) => {
    await applyChatGPTFreeComposer(page, { enabled: true, thinkLabel: 'Think', thinkPressed: false, withEmptyHeader: true });

    const nativeM = await readFreeMetrics(page);
    assert.ok(nativeM.think && nativeM.dictate && nativeM.voice, `${engine} chatgpt Free native: Think, Dictate, and Start Voice exist`);
    assert.ok(nativeM.think.box.right <= nativeM.dictate.box.left + 0.5, `${engine} chatgpt Free native: Think sits left of Dictate without overlap`);

    const nativeSnapshot = await cardSnapshot(page, host, { geometry: true });
    await rememberHostNodes(page);

    await injectExtension(page, suite);

    for (const [theme, palette] of [['dark', 'obsidian'], ['dark', 'warm'], ['light', 'crystal'], ['light', 'alabaster']]) {
      const label = `${engine} chatgpt Free ${theme} (${palette})`;
      const paletteKey = theme === 'dark' ? 'palette' : 'lightPreset';
      await patchConfig(page, { themeMode: theme, [paletteKey]: palette });
      await page.waitForFunction(([t, p]) =>
        document.documentElement.getAttribute('data-op-scheme') === t &&
        document.documentElement.getAttribute('data-op-effective-palette') === p &&
        document.querySelector('[data-composer-layout]')?.getAttribute('data-op-composer-compact') === 'true',
        [theme, palette]);
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

      const m = await readFreeMetrics(page);
      assert.equal(m.compactAttr, 'true', `${label}: stays compact single-line`);
      assert.equal(m.compactGridAttr, 'true', `${label}: grid stays compact single-line`);
      assert.equal(m.twoRowGridAttr, null, `${label}: skips hollow two-row grid`);
      assert.equal(m.headerEmptyAttr, 'true', `${label}: empty header marked data-op-composer-header-empty`);
      assert.ok(m.headerHeight <= 0.5, `${label}: empty header collapses to 0px (got ${m.headerHeight}px)`);

      assert.equal(m.think.chipAttr, 'true', `${label}: Think button receives data-op-composer-chip="true"`);
      assert.ok(m.think.box.width > 50, `${label}: Think is not crushed to 30px (got ${m.think.box.width}px)`);
      assert.ok(m.think.box.width >= m.think.scrollWidth - 1, `${label}: Think content does not overflow its box (${m.think.box.width} vs scrollWidth ${m.think.scrollWidth})`);
      assert.ok(Math.abs(m.think.box.height - 30) <= 1, `${label}: Think height is 30px (got ${m.think.box.height}px)`);
      assert.equal(m.think.paddingLeft, '11px', `${label}: Think left padding is 11px`);
      assert.equal(m.think.paddingRight, '11px', `${label}: Think right padding is 11px`);
      assert.equal(m.think.whiteSpace, 'nowrap', `${label}: Think stays single-line nowrap`);

      const thinkRatio = contrastRatioComposited(m.think.color, m.think.bg, m.cardBg);
      assert.ok(thinkRatio >= 4.5, `${label}: Think label contrast >= 4.5:1 (got ${thinkRatio.toFixed(2)}:1)`);

      const gapThinkDictate = Math.round((m.dictate.box.left - m.think.box.right) * 10) / 10;
      const gapDictateVoice = Math.round((m.voice.box.left - m.dictate.box.right) * 10) / 10;
      assert.ok(gapThinkDictate >= 4, `${label}: zero overlap between Think and Dictate (gap=${gapThinkDictate}px)`);
      assert.ok(gapDictateVoice >= 4, `${label}: crisp gap between Dictate and Start Voice (gap=${gapDictateVoice}px)`);
      assert.ok(m.add.box.right < m.editor.left && m.editor.right <= m.think.box.left + 0.5, `${label}: order is + | editor | Think | Dictate | Voice`);
      assert.ok(Math.abs(m.think.box.centerY - m.dictate.box.centerY) <= 3 && Math.abs(m.dictate.box.centerY - m.voice.box.centerY) <= 3, `${label}: trailing buttons align vertically`);
      assert.ok(m.think.box.left >= m.card.left && m.voice.box.right <= m.card.right + 1, `${label}: all trailing controls stay inside card`);

      assert.equal(m.think.hitLeft, true, `${label}: Think left edge clickable`);
      assert.equal(m.think.hitCenter, true, `${label}: Think center clickable`);
      assert.equal(m.think.hitRightEdge, true, `${label}: Think right edge ("k" zone) hits Think without Dictate occlusion`);
      assert.equal(m.dictate.hitLeftEdge, true, `${label}: Dictate left edge hits Dictate without Think occlusion`);
      assert.equal(m.dictate.hitCenter, true, `${label}: Dictate center clickable`);
      assert.equal(m.voice.hitCenter, true, `${label}: Start Voice center clickable`);

      assert.equal(m.dictate.chipAttr, null, `${label}: Dictate with .sr-only text is NOT marked as chip`);
      assert.ok(Math.abs(m.dictate.box.width - 30) <= 1 && Math.abs(m.dictate.box.height - 30) <= 1, `${label}: Dictate stays 30x30 ghost circle`);
      assert.equal(m.dictate.bg, 'rgba(0, 0, 0, 0)', `${label}: Dictate stays transparent ghost`);
      assert.equal(m.voice.chipAttr, null, `${label}: icon-only Start Voice is NOT marked as chip`);
      assert.ok(Math.abs(m.voice.box.width - 32) <= 1 && Math.abs(m.voice.box.height - 32) <= 1, `${label}: Start Voice stays 32x32 circular pill`);
      assert.ok(Math.abs(m.add.box.width - 30) <= 1 && Math.abs(m.add.box.height - 30) <= 1, `${label}: + stays 30x30 circular pill`);

      // Pressed/active toggle state check
      await page.evaluate(() => document.querySelector('.composer-trailing button[aria-pressed]')?.setAttribute('aria-pressed', 'true'));
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      const activeM = await readFreeMetrics(page);
      assert.notEqual(activeM.think.bg, m.think.bg, `${label}: pressed Think visibly shifts background to accent tint`);
      assert.notEqual(activeM.think.borderColor, m.think.borderColor, `${label}: pressed Think visibly shifts border to accent tint`);
      const activeRatio = contrastRatioComposited(activeM.think.color, activeM.think.bg, activeM.cardBg);
      assert.ok(activeRatio >= 4.5, `${label}: pressed Think text contrast >= 4.5:1 (got ${activeRatio.toFixed(2)}:1)`);
      assert.ok(activeM.dictate.box.left - activeM.think.box.right >= 4, `${label}: pressed Think keeps zero overlap with Dictate`);
      await page.evaluate(() => document.querySelector('.composer-trailing button[aria-pressed]')?.setAttribute('aria-pressed', 'false'));
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

      await assertHostNodesUnchanged(page, label);

      if (engine === 'chromium' && palette === 'obsidian' && artifacts) {
        await page.locator(CARD.chatgpt).screenshot({ path: path.join(artifacts, `${engine}-chatgpt-free-composer.png`), caret: 'initial' });
      }
    }

    // Frame-0 CSS safety: even before JS marks data-op-composer-chip, Layer-1 `width: auto` prevents 30px crush/overlap.
    await patchConfig(page, { themeMode: 'dark', palette: 'obsidian' });
    await page.waitForFunction(() => document.documentElement.getAttribute('data-op-effective-palette') === 'obsidian');
    const frame0 = await page.evaluate(sel => {
      const think = document.querySelector('.composer-trailing button[aria-pressed]');
      const dictate = document.querySelector(sel.dictate);
      const had = think.getAttribute('data-op-composer-chip');
      think.removeAttribute('data-op-composer-chip');
      const tr = think.getBoundingClientRect();
      const dr = dictate.getBoundingClientRect();
      const sw = think.scrollWidth;
      if (had !== null) think.setAttribute('data-op-composer-chip', had);
      return { thinkW: Math.round(tr.width * 10) / 10, scrollW: sw, gap: Math.round((dr.left - tr.right) * 10) / 10 };
    }, s);
    assert.ok(frame0.gap >= 4 && frame0.thinkW >= frame0.scrollW - 1, `${engine} chatgpt Free frame-0 CSS fallback: zero overlap before chip marking (w=${frame0.thinkW}, scrollW=${frame0.scrollW}, gap=${frame0.gap}px)`);

    // Narrow 360px and wide preset checks without altering host DOM structure.
    await patchConfig(page, { contentWidth: 'wide' });
    await page.waitForFunction(() => document.documentElement.getAttribute('data-op-content-width') === 'wide');
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const wideM = await readFreeMetrics(page);
    assert.ok(wideM.card.width > 800, `${engine} chatgpt Free wide: card widens under wide preset (got ${wideM.card.width}px)`);
    assert.ok(wideM.dictate.box.left - wideM.think.box.right >= 4, `${engine} chatgpt Free wide: zero overlap`);

    await patchConfig(page, { contentWidth: 'standard' });
    await page.waitForFunction(() => document.documentElement.getAttribute('data-op-content-width') === 'standard');
    await page.evaluate(() => { document.querySelector('.composer-column').style.maxWidth = '360px'; });
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const narrowM = await readFreeMetrics(page);
    assert.ok(narrowM.card.width <= 362, `${engine} chatgpt Free narrow: card constrained to 360px (got ${narrowM.card.width}px)`);
    assert.ok(narrowM.dictate.box.left - narrowM.think.box.right >= 4, `${engine} chatgpt Free narrow: zero overlap (gap=${narrowM.dictate.box.left - narrowM.think.box.right}px)`);
    assert.ok(narrowM.editor.width >= 80, `${engine} chatgpt Free narrow: editor keeps usable width (got ${narrowM.editor.width}px)`);
    assert.ok(narrowM.voice.box.right <= narrowM.card.right + 1, `${engine} chatgpt Free narrow: controls stay inside card`);
    await page.evaluate(() => {
      const col = document.querySelector('.composer-column');
      col.style.removeProperty('max-width');
      if (!col.getAttribute('style')?.trim()) col.removeAttribute('style');
    });
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

    // Full zero-residue restoration across every off switch and stop().
    for (const [name, off, on] of [
      ['composerRestyle off', { composerRestyle: false }, { composerRestyle: true }],
      ['Native Palette', { palette: 'host' }, { palette: 'obsidian' }],
      ['site disabled', { enableChatGPT: false }, { enableChatGPT: true }],
      ['extension disabled', { enabled: false }, { enabled: true }]
    ]) {
      await patchConfig(page, off);
      await page.waitForFunction(() => !document.querySelector('[data-op-composer-chip="true"],[data-op-composer-compact="true"],[data-op-composer-compact-grid="true"]'));
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      if (name === 'composerRestyle off' || name === 'Native Palette') {
        assert.deepEqual(await cardSnapshot(page, host), stripGeometry(nativeSnapshot), `${engine} chatgpt Free ${name}: zero attribute/layout residue`);
      } else {
        assert.deepEqual(await cardSnapshot(page, host, { geometry: true }), nativeSnapshot, `${engine} chatgpt Free ${name}: exact native composer restored`);
      }
      await patchConfig(page, on);
      await page.waitForFunction(() => document.querySelector('[data-composer-layout]')?.getAttribute('data-op-composer-compact') === 'true');
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    }

    await page.evaluate(() => ObsidianPrismRuntime.stop());
    await page.waitForFunction(() => !document.querySelector('[data-op-composer-chip="true"],[data-op-composer-compact="true"],[data-op-composer-compact-grid="true"]'));
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    assert.deepEqual(await cardSnapshot(page, host, { geometry: true }), nativeSnapshot, `${engine} chatgpt Free stop(): exact native composer restored`);
    await assertHostNodesUnchanged(page, `${engine} chatgpt Free stop()`);
    assert.deepEqual(errors, []);
  });

  // Localized CJK ("思考") + direct text node + 2 trailing chips (Think + Search -> two-row upgrade)
  await onLiveFixture(suite, host, { failure: 'chatgpt-free-variants-failure', initial: { themeMode: 'dark', palette: 'obsidian' } }, async ({ page, errors }) => {
    await applyChatGPTFreeComposer(page, { enabled: true, thinkLabel: '思考', directTextNode: true, withEmptyHeader: true });
    await injectExtension(page, suite);
    await page.waitForFunction(() => document.querySelector('.composer-trailing button[aria-pressed]')?.getAttribute('data-op-composer-chip') === 'true');
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const cjkM = await readFreeMetrics(page);
    assert.equal(cjkM.compactAttr, 'true', `${engine} chatgpt Free CJK: stays compact single-line`);
    assert.equal(cjkM.think.chipAttr, 'true', `${engine} chatgpt Free CJK direct text node: marked data-op-composer-chip`);
    assert.ok(cjkM.dictate.box.left - cjkM.think.box.right >= 4, `${engine} chatgpt Free CJK: zero overlap with Dictate`);
    assert.equal(cjkM.think.hitRightEdge, true, `${engine} chatgpt Free CJK: right edge clickable`);

    await applyChatGPTFreeComposer(page, { enabled: true, thinkLabel: 'Think', extraTrailingChip: 'Search', withEmptyHeader: true });
    await page.evaluate(() => ObsidianPrismRuntime.refresh());
    await page.waitForFunction(() => document.querySelector('[data-op-composer-grid="true"]') && document.querySelectorAll('[data-op-composer-chip="true"]').length === 2);
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const twoChipM = await readFreeMetrics(page);
    assert.equal(twoChipM.compactAttr, null, `${engine} chatgpt Free 2-chip: upgrades out of compact single-line`);
    assert.equal(twoChipM.twoRowGridAttr, 'true', `${engine} chatgpt Free 2-chip: uses two-row grid`);
    assert.equal(twoChipM.chipBoxes.length, 2, `${engine} chatgpt Free 2-chip: both trailing pills present`);
    assert.ok(twoChipM.chipBoxes[0].box.right <= twoChipM.chipBoxes[1].box.left - 4, `${engine} chatgpt Free 2-chip: Think clears Search`);
    assert.ok(twoChipM.chipBoxes[1].box.right <= twoChipM.dictate.box.left - 4, `${engine} chatgpt Free 2-chip: Search clears Dictate`);
    assert.ok(twoChipM.editor.bottom <= twoChipM.chipBoxes[0].box.top + 0.5, `${engine} chatgpt Free 2-chip: editor sits cleanly above toolbar row`);

    await page.evaluate(() => ObsidianPrismRuntime.stop());
    assert.deepEqual(errors, []);
    console.log(`PASS ${engine} chatgpt Free composer: Think chip & CJK direct-text zero overlap, 4 palettes, pressed state, frame-0 CSS safety, narrow/wide, 2-chip two-row, reversible`);
  });
}
