/**
 * v0.3.1 #21: Content Width Presets on the probe-derived live fixtures, with the extension injected.
 * Everything is measured as the reader sees it: the rendered assistant paragraph, the Gemini markdown
 * blocks, the User Turn, the Composer Surface card and the Conversation Rail geometry.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { onLiveFixture, injectExtension, patchConfig, settle, applyChatGPTThreadFooter, applyChatGPTDotsView, toggleChatGPTDotsProfilePanel, applyChatGPTNextGenHome, applyChatGPTWorkUtilityDrawer, LIVE_SELECTORS, NATIVE_BASELINES } from './live-fixtures.mjs';
import { MAIN_SELECTORS, paragraphWidth, setMainWidth } from './measure.mjs';

const MIN_STEP = 120; // spec: adjacent presets differ by at least 120px
const MIDPOINT_TOLERANCE = 1; // px: wide equals (standard + full) / 2 within subpixel rounding
const WIDE_CAP = 1200;
const SITE_FLAG = { chatgpt: 'enableChatGPT', gemini: 'enableGemini' };

async function setPreset(page, preset) {
  await patchConfig(page, { contentWidth: preset });
  await page.waitForFunction(value => document.documentElement.getAttribute('data-op-content-width') === value, preset);
  await settle(page);
}
async function cyclePreset(page, expected) {
  await page.locator('.op-width-toggle').click();
  await page.waitForFunction(value => document.documentElement.getAttribute('data-op-content-width') === value && document.querySelector('.op-width-toggle')?.getAttribute('data-width-preset') === value, expected);
  await settle(page);
}

/** What the reader sees: paragraph, User Turns, attachment, composer card boxes, the rail, and Gemini's per-block widths. */
async function measure(page, host) {
  const s = LIVE_SELECTORS[host];
  const paragraph = await paragraphWidth(page, s.paragraph);
  const boxes = await page.evaluate(({ host, s }) => {
    const boxOf = node => {
      if (!node) return null;
      const r = node.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
    };
    const rect = selector => boxOf(document.querySelector(selector));
    const bubbles = [...document.querySelectorAll(s.userBubble)];
    const out = {
      composer: rect(s.composer),
      rail: rect('#op-rail-root'),
      main: rect(s.main),
      userBubbleLong: boxOf(bubbles[0]),
      userBubbleShort: boxOf(bubbles[bubbles.length - 1]),
      userAttachment: host === 'gemini' ? rect('user-query-file-carousel, user-query [class*="file-preview"]') : null
    };
    if (host === 'chatgpt') {
      out.transcriptColumn = rect(s.column);
      out.composerColumn = rect(s.composerColumn) || rect(s.threadComposerBackdrop);
    }
    if (host === 'gemini') {
      out.blocks = [...document.querySelectorAll(`${s.assistant} > *`)].map(node => { const r = node.getBoundingClientRect(); return { tag: node.localName, width: r.width, left: r.left, right: r.right }; });
      out.userQuery = rect(s.column);
      out.inputArea = rect(s.inputAreaContainer);
      out.footer = rect('.response-footer');
    }
    return out;
  }, { host, s });
  return { paragraph, ...boxes };
}

/**
 * A table keeps its intrinsic width (it is not stretched like a paragraph), so its growth shows only when its
 * content is wide: this fills one cell with a long line, measures the rendered table, and restores the cell.
 */
async function longTableWidth(page) {
  return page.locator(`${LIVE_SELECTORS.gemini.assistant} > table`).evaluate(table => {
    const cell = table.querySelector('td');
    const original = cell.innerHTML;
    cell.textContent = 'Long table cell '.repeat(40);
    const r = table.getBoundingClientRect();
    cell.innerHTML = original;
    return { width: r.width, left: r.left, right: r.right };
  });
}

function assertUserTurnProportions(label, native, std, wide, full, { isVp1707 = false } = {}) {
  const [u0, u1, u2] = [std, wide, full].map(m => m.userBubbleLong.width);
  assert.ok(u0 < u1 && u1 < u2, `${label}: long User Turn strictly widens standard (${u0}) < wide (${u1}) < full (${u2})`);
  if (isVp1707) {
    assert.ok(u2 > 820, `${label}: full long User Turn (${u2}) breaks old 820px and 458px/540px caps`);
  }
  for (const [name, m] of [['wide', wide], ['full', full]]) {
    const readingWidth = m.paragraph.box;
    assert.ok(m.userBubbleLong.width <= readingWidth * 0.8 + 2, `${label} ${name}: long User Turn (${m.userBubbleLong.width}) stays <= 80% of reading column (${readingWidth * 0.8 + 2})`);
    assert.ok(m.userBubbleLong.width >= readingWidth * 0.72, `${label} ${name}: long User Turn (${m.userBubbleLong.width}) tracks ~80% of reading column (>= ${readingWidth * 0.72})`);
    assert.ok(Math.abs(m.userBubbleLong.right - m.paragraph.right) <= 2, `${label} ${name}: long User Turn right (${m.userBubbleLong.right}) aligns with reading column right (${m.paragraph.right})`);
    assert.ok(m.userBubbleLong.left >= m.main.left - 0.5, `${label} ${name}: long User Turn stays inside main area`);

    assert.ok(Math.abs(m.userBubbleShort.width - std.userBubbleShort.width) <= 2 && m.userBubbleShort.width < 400, `${label} ${name}: short User Turn (${m.userBubbleShort.width}) stays compact (vs ${std.userBubbleShort.width})`);
    assert.ok(Math.abs(m.userBubbleShort.right - m.paragraph.right) <= 2, `${label} ${name}: short User Turn right (${m.userBubbleShort.right}) aligns with reading column right (${m.paragraph.right})`);

    if (m.userAttachment) {
      assert.ok(m.userAttachment.left >= m.paragraph.left - 1 && m.userAttachment.right <= m.paragraph.right + 1, `${label} ${name}: User Turn attachment aligns inside widened column`);
      assert.ok(Math.abs(m.userAttachment.right - m.paragraph.right) <= 2, `${label} ${name}: User Turn attachment right (${m.userAttachment.right}) aligns with column right (${m.paragraph.right})`);
      if (m.rail) assert.ok(m.userAttachment.right <= m.rail.left + 0.5, `${label} ${name}: User Turn attachment clears Conversation Rail`);
    }
  }
  assert.ok(full.userBubbleLong.right <= full.rail.left + 0.5, `${label}: full long User Turn (right ${full.userBubbleLong.right}) clears rail (left ${full.rail.left})`);
  assert.ok(full.userBubbleShort.right <= full.rail.left + 0.5, `${label}: full short User Turn (right ${full.userBubbleShort.right}) clears rail (left ${full.rail.left})`);
  assert.ok(Math.abs(std.userBubbleLong.width - native.userBubbleLong.width) <= 1, `${label}: standard restores native long User Turn (${std.userBubbleLong.width} vs ${native.userBubbleLong.width})`);
  assert.ok(Math.abs(std.userBubbleShort.width - native.userBubbleShort.width) <= 1, `${label}: standard restores native short User Turn (${std.userBubbleShort.width} vs ${native.userBubbleShort.width})`);
}

/**
 * ChatGPT variant without the inferred composer limiter: the composer column keeps its native 48rem cap from
 * its own CSS, but no element under #thread-bottom carries the "--thread-content-max-width" class token that
 * the primary composer width rule targets. The composer must still follow the reading column.
 */
async function removeInferredComposerLimiter(page) {
  const left = await page.evaluate(() => {
    for (const node of document.querySelectorAll('#thread-bottom [class*="--thread-content-max-width"]')) {
      node.className = [...node.classList].filter(name => !name.includes('--thread-content-max-width')).join(' ');
    }
    return document.querySelectorAll('#thread-bottom [class*="--thread-content-max-width"]').length;
  });
  assert.equal(left, 0, 'chatgpt variant: the inferred composer limiter class is absent');
}

async function unwrapComposerFormInDom(page) {
  await page.addStyleTag({ content: '#thread-bottom > form[data-chatgpt-composer]{max-width:var(--thread-content-max-width,48rem);margin-inline:auto}' });
  const unwrapped = await page.evaluate(() => {
    const col = document.querySelector('#thread-bottom > .composer-column');
    if (!col) return false;
    col.replaceWith(...col.childNodes);
    return Boolean(document.querySelector('#thread-bottom > form[data-chatgpt-composer]')) && !document.querySelector('.composer-column');
  });
  assert.equal(unwrapped, true, 'chatgpt variant: form[data-chatgpt-composer] is directly under #thread-bottom');
}

async function nestComposerWrapperInDom(page) {
  const nested = await page.evaluate(() => {
    const col = document.querySelector('#thread-bottom > .composer-column');
    if (!col) return false;
    const shell = document.createElement('div');
    shell.className = 'nested-dock-shell';
    col.before(shell);
    shell.append(col);
    return Boolean(document.querySelector('#thread-bottom > .nested-dock-shell > .composer-column > form[data-chatgpt-composer]'));
  });
  assert.equal(nested, true, 'chatgpt variant: .composer-column is nested inside an intermediate wrapper under #thread-bottom');
}

async function applyGeminiNestedNativeCap(page) {
  await page.addStyleTag({
    content: [
      'chat-window { --bard-chat-window-content-width-default: 744px; --bard-chat-window-content-width: 708px; }',
      '.query-content { display: flex; flex-direction: column; align-items: flex-end; gap: 8px; width: 100%; max-width: 588px; }',
      '.user-query-bubble-container { display: flex; justify-content: flex-end; width: 100%; max-width: 520px; }',
      '.query-text, .query-text-line { max-width: 458px; }',
      'user-query-file-carousel { display: flex; justify-content: flex-end; gap: 8px; max-width: 100%; }',
      '.input-area-outer-cap { width: 100%; max-width: 744px; margin-inline: auto; }',
      '.input-area-inner-cap { width: 100%; max-width: 700px; margin-inline: auto; }',
      'input-area-v2 { max-width: 660px; margin-inline: auto; }'
    ].join('\n')
  });
  const applied = await page.evaluate(() => {
    const containers = [...document.querySelectorAll('user-query .user-query-container')];
    for (let i = 0; i < containers.length; i++) {
      const container = containers[i];
      const bubble = container.querySelector('.user-query-bubble-with-background');
      if (!bubble) return false;
      const queryContent = document.createElement('div');
      queryContent.className = 'query-content';
      const bubbleContainer = document.createElement('div');
      bubbleContainer.className = 'user-query-bubble-container';
      bubble.before(queryContent);
      if (i === 0) {
        const carousel = document.createElement('user-query-file-carousel');
        const chip = document.createElement('div');
        chip.className = 'file-preview-chip';
        const label = document.createElement('span');
        label.textContent = 'synthetic-attachment.png';
        chip.append(label);
        carousel.append(chip);
        queryContent.append(carousel);
      }
      bubbleContainer.append(bubble);
      queryContent.append(bubbleContainer);
    }
    const inputAreaContainer = document.querySelector('input-container > .input-area-container');
    if (!inputAreaContainer) return false;
    const outerCap = document.createElement('div');
    outerCap.className = 'input-area-outer-cap';
    const innerCap = document.createElement('div');
    innerCap.className = 'input-area-inner-cap';
    inputAreaContainer.before(outerCap);
    outerCap.append(innerCap);
    innerCap.append(inputAreaContainer);
    return Boolean(
      document.querySelector('user-query .query-content > .user-query-bubble-container > .user-query-bubble-with-background') &&
      document.querySelector('user-query user-query-file-carousel') &&
      document.querySelector('input-container > .input-area-outer-cap > .input-area-inner-cap > .input-area-container > input-area-v2')
    );
  });
  assert.equal(applied, true, 'gemini variant: nested user-turn caps, attachment carousel, and two-level outer input wrappers applied');
}

async function applyChatGPTNestedNativeCap(page) {
  await page.addStyleTag({
    content: [
      '.user-bubble-outer-cap { display: flex; justify-content: flex-end; width: 100%; max-width: var(--user-chat-width, 70%); }',
      '.user-bubble-inner-cap { display: flex; justify-content: flex-end; width: 100%; max-width: 540px; }',
      '.nested-dock-shell { width: 100%; max-width: 48rem; margin-inline: auto; }'
    ].join('\n')
  });
  await nestComposerWrapperInDom(page);
  const applied = await page.evaluate(() => {
    const bubbles = [...document.querySelectorAll('[data-user-message-bubble="true"]')];
    if (bubbles.length < 2) return false;
    for (const bubble of bubbles) {
      const outer = document.createElement('div');
      outer.className = 'user-bubble-outer-cap';
      const inner = document.createElement('div');
      inner.className = 'user-bubble-inner-cap';
      bubble.before(outer);
      outer.append(inner);
      inner.append(bubble);
    }
    return Boolean(
      document.querySelector('[data-content-search-unit-key$=":user"] .user-bubble-outer-cap > .user-bubble-inner-cap > [data-user-message-bubble="true"]') &&
      document.querySelector('#thread-bottom > .nested-dock-shell > .composer-column > form[data-chatgpt-composer]')
    );
  });
  assert.equal(applied, true, 'chatgpt variant: nested bubble caps and capped .nested-dock-shell applied');
}

async function checkHost(suite, host, { withoutComposerLimiter = false, unwrapComposerForm = false, nestComposerWrapper = false, nestedNativeCap = false, threadFooter = false } = {}) {
  const { engine, artifacts } = suite;
  const variant = withoutComposerLimiter ? ' (no inferred composer limiter)' : unwrapComposerForm ? ' (direct form under #thread-bottom)' : nestComposerWrapper ? ' (nested wrapper under #thread-bottom)' : nestedNativeCap ? ' (nested native-cap)' : threadFooter ? ' (live Thread Footer)' : '';
  const failureTag = withoutComposerLimiter ? '-variant' : unwrapComposerForm ? '-direct-form' : nestComposerWrapper ? '-nested-wrapper' : nestedNativeCap ? '-nested-cap' : threadFooter ? '-thread-footer' : '';
  await onLiveFixture(suite, host, { failure: `${host}-live-width${failureTag}-failure` }, async ({ page, errors }) => {
    if (threadFooter) await applyChatGPTThreadFooter(page);
    if (withoutComposerLimiter) await removeInferredComposerLimiter(page);
    if (unwrapComposerForm) await unwrapComposerFormInDom(page);
    if (nestComposerWrapper) await nestComposerWrapperInDom(page);
    if (nestedNativeCap) {
      if (host === 'gemini') await applyGeminiNestedNativeCap(page);
      else await applyChatGPTNestedNativeCap(page);
    }
    // Native widths before the extension exists.
    const native = await measure(page, host);
    await injectExtension(page, suite, { waitFor: '.op-width-toggle' });
    const sizes = [
      { key: 'vp1707', label: 'viewport 1707', minStep: MIN_STEP, apply: () => page.setViewportSize({ width: 1707, height: 900 }) },
      { key: 'vp1280', label: 'viewport 1280', minStep: 70, apply: () => page.setViewportSize({ width: 1280, height: 900 }) },
      { key: 'main1280', label: 'main 1280', minStep: MIN_STEP, apply: () => setMainWidth(page, MAIN_SELECTORS[host], 1280) },
      { key: 'main1100', label: 'main 1100', minStep: MIN_STEP, apply: () => setMainWidth(page, MAIN_SELECTORS[host], 1100) }
    ];
    for (const size of sizes) {
      await size.apply();
      await settle(page);
      const label = `${engine} ${host}${variant} @${size.label}`;
      const std = await measure(page, host);
      assert.ok(Math.abs(std.paragraph.box - native.paragraph.box) <= 1, `${label}: standard keeps the native paragraph width (${std.paragraph.box} vs ${native.paragraph.box})`);
      assert.ok(Math.abs(std.composer.width - native.composer.width) <= 1, `${label}: standard keeps the native composer width`);
      assert.ok(Math.abs(std.userBubbleLong.width - native.userBubbleLong.width) <= 1, `${label}: standard keeps the native long User Turn width (${std.userBubbleLong.width} vs ${native.userBubbleLong.width})`);
      assert.ok(Math.abs(std.userBubbleShort.width - native.userBubbleShort.width) <= 1, `${label}: standard keeps the native short User Turn width (${std.userBubbleShort.width} vs ${native.userBubbleShort.width})`);
      // The Bottom Dock cycle (v0.3.0 contract) drives standard -> wide -> full.
      await cyclePreset(page, 'wide');
      const wide = await measure(page, host);
      if (host === 'gemini') wide.longTable = await longTableWidth(page);
      await cyclePreset(page, 'full');
      const full = await measure(page, host);
      if (host === 'gemini') full.longTable = await longTableWidth(page);
      if (!withoutComposerLimiter && !unwrapComposerForm && !nestComposerWrapper && !nestedNativeCap && !threadFooter && ['vp1707', 'main1280', 'main1100'].includes(size.key)) {
        await page.screenshot({ path: path.join(artifacts, `${engine}-${host}-live-width-full-${size.key}.png`) });
      }

      const [p0, p1, p2] = [std, wide, full].map(m => m.paragraph.box);
      assert.ok(p1 - p0 >= size.minStep, `${label}: wide paragraph (${p1}) is at least ${size.minStep}px wider than standard (${p0})`);
      assert.ok(p2 - p1 >= size.minStep, `${label}: full paragraph (${p2}) is at least ${size.minStep}px wider than wide (${p1})`);
      assert.ok(Math.abs(p1 - (p0 + p2) / 2) <= MIDPOINT_TOLERANCE, `${label}: wide paragraph (${p1}) is the midpoint of standard and full (${(p0 + p2) / 2}) within ${MIDPOINT_TOLERANCE}px`);
      assert.ok(p1 <= WIDE_CAP, `${label}: wide paragraph (${p1}) is at most ${WIDE_CAP}px`);
      assert.ok(wide.paragraph.text > p1 * 0.8 && full.paragraph.text > p2 * 0.8, `${label}: the long paragraph's lines actually fill the wider column`);
      assertUserTurnProportions(label, native, std, wide, full, { isVp1707: size.key === 'vp1707' });
      // The Composer Surface (and ChatGPT .composer-column when present) follows the column.
      for (const [name, m] of [['wide', wide], ['full', full]]) {
        const grow = m.paragraph.box - p0, composerGrow = m.composer.width - std.composer.width;
        if (host === 'chatgpt' && nestedNativeCap) {
          assert.ok(composerGrow >= grow - 2, `${label} ${name}: ComposerLayoutRoot breaks native 48rem nested cap and grows with column (composer +${composerGrow}, paragraph +${grow})`);
        } else {
          assert.ok(Math.abs(composerGrow - grow) <= 2, `${label} ${name}: ComposerLayoutRoot grows with the column (composer +${composerGrow}, paragraph +${grow})`);
        }
        if (host === 'chatgpt') {
          assert.ok(Math.abs(m.composer.width - m.paragraph.box) <= 2, `${label} ${name}: ComposerLayoutRoot width (${m.composer.width}) matches paragraph (${m.paragraph.box})`);
          assert.ok(Math.abs(m.composer.left - m.paragraph.left) <= 2, `${label} ${name}: ComposerLayoutRoot left (${m.composer.left}) aligns with paragraph (${m.paragraph.left})`);
          if (m.composerColumn) {
            const colGrow = m.composerColumn.width - std.composerColumn.width;
            if (nestedNativeCap) assert.ok(colGrow >= grow - 2, `${label} ${name}: .composer-column uncapped and grows (column +${colGrow}, paragraph +${grow})`);
            else assert.ok(Math.abs(colGrow - grow) <= 2, `${label} ${name}: .composer-column grows with the column (column +${colGrow}, paragraph +${grow})`);
            assert.ok(Math.abs(m.composerColumn.width - m.transcriptColumn.width) <= 2, `${label} ${name}: .composer-column (${m.composerColumn.width}) matches transcript column (${m.transcriptColumn.width})`);
            assert.ok(Math.abs(m.composerColumn.left - m.transcriptColumn.left) <= 2, `${label} ${name}: .composer-column left (${m.composerColumn.left}) aligns with transcript column (${m.transcriptColumn.left})`);
          }
        }
      }
      // Full: neither the body nor the composer overlaps the Conversation Rail; both stay inside the main area.
      assert.ok(full.rail, `${label}: the Conversation Rail is shown`);
      assert.ok(full.paragraph.right <= full.rail.left + 0.5, `${label}: full paragraph (right ${full.paragraph.right}) clears the rail (left ${full.rail.left})`);
      assert.ok(full.composer.right <= full.rail.left + 0.5, `${label}: full composer (right ${full.composer.right}) clears the rail (left ${full.rail.left})`);
      assert.ok(full.paragraph.left >= full.main.left && full.composer.left >= full.main.left, `${label}: full column stays inside the main area`);
      if (host === 'gemini') {
        const base = NATIVE_BASELINES.gemini;
        for (const [name, m] of [['wide', wide], ['full', full]]) {
          for (const block of m.blocks) {
            assert.ok(Math.abs(block.width - base.block) > 0.5 && Math.abs(block.width - base.inputArea) > 0.5, `${label} ${name}: no ${block.tag} block left at ${base.block}/${base.inputArea}px (got ${block.width})`);
            if (['p', 'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'blockquote', 'code-block'].includes(block.tag)) {
              assert.ok(Math.abs(block.width - m.paragraph.box) <= 0.5, `${label} ${name}: ${block.tag} grows with the paragraph (${block.width} vs ${m.paragraph.box})`);
            } else if (block.tag === 'table') {
              // Tables stay intrinsic (a short table is not stretched) but never leave the reading column.
              assert.ok(block.left >= m.paragraph.left - 0.5 && block.right <= m.paragraph.right + 0.5, `${label} ${name}: a short table stays inside the reading column (${block.left}-${block.right} vs ${m.paragraph.left}-${m.paragraph.right})`);
            }
          }
          assert.ok(m.blocks.some(block => block.tag === 'table'), `${label} ${name}: the reply has a table`);
          const table = m.longTable;
          assert.ok(Math.abs(table.width - m.paragraph.box) <= 0.5 && Math.abs(table.left - m.paragraph.left) <= 0.5, `${label} ${name}: a table with wide content grows to the reading column (${table.width} at ${table.left} vs ${m.paragraph.box} at ${m.paragraph.left})`);
          assert.ok(Math.abs(m.userQuery.width - m.paragraph.box) <= 0.5, `${label} ${name}: User Turn follows the column (${m.userQuery.width})`);
          assert.ok(Math.abs(m.footer.width - m.paragraph.box) <= 0.5, `${label} ${name}: response footer follows the column (${m.footer.width})`);
          assert.ok(Math.abs((m.inputArea.width - base.inputArea) - (m.paragraph.box - base.block)) <= 0.5, `${label} ${name}: input area grows with the column (${m.inputArea.width})`);
        }
      }
      // Back to standard through the dock: native within 1px.
      await cyclePreset(page, 'standard');
      const back = await measure(page, host);
      assert.ok(Math.abs(back.paragraph.box - native.paragraph.box) <= 1, `${label}: back to standard restores the native paragraph width`);
      assert.ok(Math.abs(back.composer.width - native.composer.width) <= 1, `${label}: back to standard restores the native composer width`);
      assert.ok(Math.abs(back.userBubbleLong.width - native.userBubbleLong.width) <= 1, `${label}: back to standard restores the native long User Turn width`);
      assert.ok(Math.abs(back.userBubbleShort.width - native.userBubbleShort.width) <= 1, `${label}: back to standard restores the native short User Turn width`);
    }

    // Native Palette (palette: 'host') preserves wide/full User Turn and Composer Surface widening.
    await page.setViewportSize({ width: 1707, height: 900 });
    await patchConfig(page, { palette: 'host', contentWidth: 'standard' }, () => document.documentElement.getAttribute('data-op-effective-palette') === 'host' && document.documentElement.getAttribute('data-op-content-width') === 'standard');
    const hostStd = await measure(page, host);
    await setPreset(page, 'wide');
    const hostWide = await measure(page, host);
    await setPreset(page, 'full');
    const hostFull = await measure(page, host);
    const hostLabel = `${engine} ${host}${variant} Native Palette @viewport 1707`;
    assertUserTurnProportions(hostLabel, native, hostStd, hostWide, hostFull, { isVp1707: true });
    assert.ok(hostStd.composer.width < hostWide.composer.width && hostWide.composer.width < hostFull.composer.width, `${hostLabel}: Composer Surface widens across standard < wide < full`);
    if (host === 'chatgpt') {
      assert.ok(Math.abs(hostFull.composer.width - hostFull.paragraph.box) <= 2, `${hostLabel}: full composer aligns with reading column`);
    } else {
      assert.ok(Math.abs((hostFull.inputArea.width - NATIVE_BASELINES.gemini.inputArea) - (hostFull.paragraph.box - NATIVE_BASELINES.gemini.block)) <= 0.5, `${hostLabel}: full Gemini input area aligns with reading column`);
    }
    await patchConfig(page, { palette: 'obsidian', contentWidth: 'standard' }, () => document.documentElement.getAttribute('data-op-effective-palette') === 'obsidian' && document.documentElement.getAttribute('data-op-content-width') === 'standard');

    // Disabling the site or the extension in full restores native widths within 1px with zero residue.
    for (const off of [{ [SITE_FLAG[host]]: false }, { enabled: false }]) {
      await setPreset(page, 'full');
      await patchConfig(page, off);
      await page.waitForFunction(() => !document.documentElement.hasAttribute('data-op-enabled'));
      await settle(page);
      const residue = await page.evaluate(() => ({
        opAttrs: [...document.documentElement.attributes].map(a => a.name).filter(name => name.startsWith('data-op-')),
        ownedCount: document.querySelectorAll('[data-op-owned]').length,
        readingWidthVar: document.documentElement.style.getPropertyValue('--op-reading-width'),
        readingShiftVar: document.documentElement.style.getPropertyValue('--op-reading-shift')
      }));
      assert.deepEqual(residue, { opAttrs: [], ownedCount: 0, readingWidthVar: '', readingShiftVar: '' }, `${engine} ${host}: zero residual attributes or root reading vars after disable`);
      const restored = await measure(page, host);
      const what = Object.keys(off)[0] === 'enabled' ? 'disabling the extension' : 'disabling the site';
      assert.ok(Math.abs(restored.paragraph.box - native.paragraph.box) <= 1, `${engine} ${host}: ${what} restores the native paragraph width (${restored.paragraph.box})`);
      assert.ok(Math.abs(restored.composer.width - native.composer.width) <= 1, `${engine} ${host}: ${what} restores the native composer width (${restored.composer.width})`);
      assert.ok(Math.abs(restored.userBubbleLong.width - native.userBubbleLong.width) <= 1, `${engine} ${host}: ${what} restores the native long User Turn width (${restored.userBubbleLong.width})`);
      assert.ok(Math.abs(restored.userBubbleShort.width - native.userBubbleShort.width) <= 1, `${engine} ${host}: ${what} restores the native short User Turn width (${restored.userBubbleShort.width})`);
      await patchConfig(page, { enabled: true, [SITE_FLAG[host]]: true, contentWidth: 'standard' });
      await page.waitForFunction(() => document.documentElement.getAttribute('data-op-enabled') === 'true');
    }

    // Below a 900px viewport wide and full fall back smoothly without horizontal scrolling.
    await page.setViewportSize({ width: 860, height: 900 });
    for (const preset of ['wide', 'full']) {
      await setPreset(page, preset);
      const overflow = await page.evaluate(selector => {
        const scroller = document.querySelector(selector);
        return { doc: document.documentElement.scrollWidth > window.innerWidth, scroller: scroller.scrollWidth > scroller.clientWidth + 1 };
      }, LIVE_SELECTORS[host].scroller);
      assert.equal(overflow.doc, false, `${engine} ${host} ${preset}: no document horizontal scroll below 900px`);
      assert.equal(overflow.scroller, false, `${engine} ${host} ${preset}: no conversation horizontal scroll below 900px`);
      const narrow = await measure(page, host);
      const narrowReadingWidth = Math.max(narrow.paragraph.box, narrow.main.width - 32);
      assert.ok(narrow.userBubbleLong.width > 0 && narrow.userBubbleLong.width <= narrowReadingWidth * 0.8 + 2 && narrow.userBubbleLong.left >= narrow.paragraph.left - 1 && narrow.userBubbleLong.right <= narrow.paragraph.right + 2, `${engine} ${host} ${preset} narrow: long User Turn (${narrow.userBubbleLong.width}) fits <= 80% of reading column (${narrowReadingWidth * 0.8 + 2}) and stays inside column`);
      assert.ok(Math.abs(narrow.userBubbleShort.width - native.userBubbleShort.width) <= 2 && narrow.userBubbleShort.width < 400, `${engine} ${host} ${preset} narrow: short User Turn (${narrow.userBubbleShort.width}) stays compact`);
    }
    assert.deepEqual(errors, []);
    console.log(`PASS ${engine} ${host}${variant} live fixture: Content Width Presets at viewport 1707/1280 and main 1280/1100 (midpoint, user turn short/long scaling, composer/column sync, native palette, rail clear, native restore, <900px fallback)`);
  });
}

export async function checkLiveWidthPresets(options) {
  for (const host of ['chatgpt', 'gemini']) await checkHost(options, host);
  await checkHost(options, 'chatgpt', { threadFooter: true });
  await checkHost(options, 'chatgpt', { withoutComposerLimiter: true });
  await checkHost(options, 'chatgpt', { unwrapComposerForm: true });
  await checkHost(options, 'chatgpt', { nestComposerWrapper: true });
  await checkHost(options, 'gemini', { nestedNativeCap: true });
  await checkHost(options, 'chatgpt', { nestedNativeCap: true });
  await checkChatGPTDotsWidth(options);
  await checkChatGPTHomeAndWorkWidth(options);
  await checkComposerInlineSizeGuarantee(options);
}

/**
 * v0.4.6 #59: ChatGPT Dots Content Width Presets with right profile side panel closed AND open.
 * Verifies standard < wide <= full alignment between Dots message column & Composer Surface,
 * zero overlap/clipping against the expanded 360px right profile panel, Native Palette widening,
 * and zero-residue disable/stop restoration.
 */
async function checkChatGPTDotsWidth(suite) {
  const { engine } = suite;
  const s = LIVE_SELECTORS.chatgpt;

  const measureDots = async page => {
    const paragraph = await paragraphWidth(page, s.paragraph);
    const boxes = await page.evaluate(sels => {
      const box = el => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
      };
      const panelEl = document.querySelector(sels.dotsProfilePanel);
      const panelVisible = Boolean(panelEl && !panelEl.hidden && getComputedStyle(panelEl).display !== 'none');
      return {
        main: box(document.querySelector(sels.main)),
        threadCol: box(document.querySelector(sels.dotsThreadColumn)),
        composerWrap: box(document.querySelector(sels.dotsComposerWrapper)),
        composer: box(document.querySelector(sels.composer)),
        rail: box(document.querySelector('#op-rail-root')),
        panel: panelVisible ? box(panelEl) : null,
        overflowX: document.documentElement.scrollWidth > window.innerWidth
      };
    }, s);
    return { paragraph, ...boxes };
  };

  await onLiveFixture(suite, 'chatgpt', { failure: 'chatgpt-dots-width-failure', mainWidth: 1280, initial: { contentWidth: 'standard' } }, async ({ page, errors }) => {
    await applyChatGPTDotsView(page, { enabled: true, profileOpen: false });
    const nativeClosed = await measureDots(page);
    await injectExtension(page, suite, { waitFor: '.op-width-toggle' });
    await settle(page);

    const dotsSummary = {};
    // 1) Right profile side panel CLOSED at main 1280 and viewport 1707: standard < wide < full, aligned & rail-clear
    for (const [labelKey, applySize] of [
      ['main1280', () => setMainWidth(page, MAIN_SELECTORS.chatgpt, 1280)],
      ['vp1707', () => page.setViewportSize({ width: 1707, height: 900 })]
    ]) {
      await applySize();
      await setPreset(page, 'standard');
      const std = await measureDots(page);
      await setPreset(page, 'wide');
      const wide = await measureDots(page);
      await setPreset(page, 'full');
      const full = await measureDots(page);
      if (labelKey === 'vp1707') {
        dotsSummary.closed = `${Math.round(std.composer.width * 10) / 10}/${Math.round(wide.composer.width * 10) / 10}/${Math.round(full.composer.width * 10) / 10}`;
      }
      const label = `${engine} chatgpt Dots width closed @${labelKey}`;
      assert.ok(std.paragraph.box < wide.paragraph.box && wide.paragraph.box < full.paragraph.box, `${label}: paragraph strictly widens (${std.paragraph.box} < ${wide.paragraph.box} < ${full.paragraph.box})`);
      assert.ok(std.composer.width < wide.composer.width && wide.composer.width < full.composer.width, `${label}: composer strictly widens (${std.composer.width} < ${wide.composer.width} < ${full.composer.width})`);
      for (const [pName, m] of [['standard', std], ['wide', wide], ['full', full]]) {
        assert.ok(Math.abs(m.composer.width - m.paragraph.box) <= 2, `${label} ${pName}: composer width (${m.composer.width}) matches paragraph (${m.paragraph.box})`);
        assert.ok(Math.abs(m.composer.left - m.paragraph.left) <= 2, `${label} ${pName}: composer left (${m.composer.left}) aligns with paragraph (${m.paragraph.left})`);
        assert.equal(m.overflowX, false, `${label} ${pName}: zero horizontal overflow`);
      }
      assert.ok(full.paragraph.right <= full.rail.left + 0.5 && full.composer.right <= full.rail.left + 0.5, `${label}: full clears Conversation Rail`);
    }

    // 2) Right profile side panel OPEN at main 1280, viewport 1707, and narrow viewport 1280: aligned & zero panel overlap
    await toggleChatGPTDotsProfilePanel(page, true);
    for (const [labelKey, applySize, strictWideStep] of [
      ['main1280', () => setMainWidth(page, MAIN_SELECTORS.chatgpt, 1280), true],
      ['vp1707', () => page.setViewportSize({ width: 1707, height: 900 }), true],
      ['vp1280', () => page.setViewportSize({ width: 1280, height: 900 }), false]
    ]) {
      await applySize();
      await setPreset(page, 'standard');
      const std = await measureDots(page);
      await setPreset(page, 'wide');
      const wide = await measureDots(page);
      await setPreset(page, 'full');
      const full = await measureDots(page);
      if (labelKey === 'vp1707') {
        dotsSummary.open = `${Math.round(std.composer.width * 10) / 10}/${Math.round(wide.composer.width * 10) / 10}/${Math.round(full.composer.width * 10) / 10}`;
      }
      const label = `${engine} chatgpt Dots width profile-open @${labelKey}`;
      if (strictWideStep) {
        assert.ok(std.paragraph.box < wide.paragraph.box && wide.paragraph.box < full.paragraph.box, `${label}: paragraph widens standard (${std.paragraph.box}) < wide (${wide.paragraph.box}) < full (${full.paragraph.box})`);
        assert.ok(std.composer.width < wide.composer.width && wide.composer.width < full.composer.width, `${label}: composer widens standard (${std.composer.width}) < wide (${wide.composer.width}) < full (${full.composer.width})`);
      } else {
        assert.ok(std.paragraph.box <= wide.paragraph.box + 0.5 && wide.paragraph.box <= full.paragraph.box + 0.5, `${label}: monotonic widths in tight 660px pane`);
      }
      for (const [pName, m] of [['standard', std], ['wide', wide], ['full', full]]) {
        assert.ok(m.panel, `${label} ${pName}: right profile panel is visible`);
        assert.ok(Math.abs(m.composer.width - m.paragraph.box) <= 2, `${label} ${pName}: composer width (${m.composer.width}) matches paragraph (${m.paragraph.box})`);
        assert.ok(Math.abs(m.composer.left - m.paragraph.left) <= 2, `${label} ${pName}: composer left (${m.composer.left}) aligns with paragraph (${m.paragraph.left})`);
        assert.ok(m.paragraph.right <= m.panel.left + 0.5, `${label} ${pName}: paragraph (${m.paragraph.right}) clears profile panel (${m.panel.left})`);
        assert.ok(m.composer.right <= m.panel.left + 0.5, `${label} ${pName}: composer (${m.composer.right}) clears profile panel (${m.panel.left})`);
        assert.ok(m.paragraph.left >= m.main.left - 0.5 && m.composer.left >= m.main.left - 0.5, `${label} ${pName}: column stays inside main`);
        assert.equal(m.overflowX, false, `${label} ${pName}: zero horizontal overflow`);
      }
    }

    // 3) Closing profile panel restores full closed width dynamically; Native Palette keeps widening & avoidance; disable/stop restore native 48rem
    await setMainWidth(page, MAIN_SELECTORS.chatgpt, 1280);
    await setPreset(page, 'full');
    const openFull = await measureDots(page);
    await toggleChatGPTDotsProfilePanel(page, false);
    const reclosedFull = await measureDots(page);
    assert.ok(reclosedFull.composer.width >= openFull.composer.width + 250, `${engine} chatgpt Dots: closing profile panel expands full width (${openFull.composer.width} -> ${reclosedFull.composer.width})`);

    await toggleChatGPTDotsProfilePanel(page, true);
    await patchConfig(page, { palette: 'host', contentWidth: 'full' }, () => document.documentElement.getAttribute('data-op-effective-palette') === 'host');
    const hostOpenFull = await measureDots(page);
    assert.ok(hostOpenFull.composer.width > 768 && hostOpenFull.composer.right <= hostOpenFull.panel.left + 0.5, `${engine} chatgpt Dots Native Palette: preserves widening & profile panel clearance`);

    await toggleChatGPTDotsProfilePanel(page, false);
    await patchConfig(page, { palette: 'obsidian', enabled: false }, () => !document.documentElement.hasAttribute('data-op-enabled'));
    const disabled = await measureDots(page);
    assert.ok(Math.abs(disabled.composer.width - nativeClosed.composer.width) <= 1, `${engine} chatgpt Dots disable: restores native 48rem width`);
    await patchConfig(page, { enabled: true, contentWidth: 'full' }, () => document.documentElement.getAttribute('data-op-enabled') === 'true');
    await page.evaluate(() => ObsidianPrismRuntime.stop());
    await settle(page);
    const stopped = await measureDots(page);
    assert.ok(Math.abs(stopped.composer.width - nativeClosed.composer.width) <= 1, `${engine} chatgpt Dots stop(): restores native 48rem width`);
    assert.deepEqual(errors, []);
    console.log(`PASS ${engine} chatgpt Dots Content Width Presets (@vp1707 closed=${dotsSummary.closed} open=${dotsSummary.open}, aligned, Native Palette & clean restore)`);
  });
}

function expectedChatGPTReadingWidth(preset, mainWidth, viewportWidth) {
  if (preset === 'standard') return NATIVE_BASELINES.chatgpt.paragraph;
  if (viewportWidth < 900) return Math.max(0, mainWidth - 32);
  const native = NATIVE_BASELINES.chatgpt.paragraph;
  const full = Math.max(mainWidth - 20 - 56, Math.min(native, mainWidth - 32));
  return preset === 'full' ? full : Math.min(WIDE_CAP, (native + full) / 2, full);
}

/**
 * v0.4.7 #63: Next-gen ChatGPT Home Chat and Work Utility drawer fixtures across standard/wide/full.
 * Verifies the tightened Dots width bridge never collapses Home Chat or Work composer wrappers,
 * Composer Surface tracks min(readingWidth, availableColWidth) within <= 2px, stays horizontally
 * centered (and aligned with Work suggestions), keeps the editor focusable/typable, preserves
 * widening under Native Palette and composerRestyle: false, and restores cleanly on disable/stop().
 */
async function checkChatGPTHomeAndWorkWidth(suite) {
  const { engine } = suite;
  const s = LIVE_SELECTORS.chatgpt;

  const measureNextGen = page => page.evaluate(sels => {
    const box = el => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
    };
    const main = document.querySelector(sels.main);
    const form = document.querySelector(sels.nextGenHomeForm);
    const composer = document.querySelector(sels.nextGenComposerLayout);
    const stage = main?.querySelector('.nextgen-home-stage');
    const stageRect = stage ? stage.getBoundingClientRect() : null;
    const stageCs = stage ? getComputedStyle(stage) : null;
    const availableColWidth = stageRect && stageCs
      ? stageRect.width - (parseFloat(stageCs.paddingLeft) || 0) - (parseFloat(stageCs.paddingRight) || 0)
      : (main ? main.getBoundingClientRect().width - 40 : 0);
    const mainRect = box(main);
    const compRect = box(composer);
    const suggRect = box(document.querySelector(sels.workSuggestions));
    const readingVar = document.documentElement.style.getPropertyValue('--op-reading-width').trim();
    return {
      viewportWidth: window.innerWidth,
      main: mainRect,
      availableColWidth,
      composer: compRect,
      formParent: box(form?.parentElement),
      suggestions: suggRect,
      centerOffsetPx: mainRect && compRect
        ? Math.abs((compRect.left + compRect.width / 2) - (mainRect.left + mainRect.width / 2))
        : Infinity,
      readingWidthVar: readingVar ? parseFloat(readingVar) : null,
      compactMarks: document.querySelectorAll('[data-op-composer-compact], [data-op-composer-compact-grid]').length,
      surfaceMarks: document.querySelectorAll('[data-op-composer-surface]').length,
      overflowX: document.documentElement.scrollWidth > window.innerWidth
    };
  }, s);

  const readResidue = page => page.evaluate(() => ({
    opAttrs: document.documentElement.getAttributeNames().filter(name => name.startsWith('data-op-')),
    ownedCount: document.querySelectorAll('[data-op-owned]').length,
    surfaceMarks: document.querySelectorAll('[data-op-composer-surface], [data-op-composer-grid], [data-op-composer-compact], [data-op-composer-compact-grid], [data-op-composer-drawer], [data-op-composer-drawer-surface]').length,
    readingWidthVar: document.documentElement.style.getPropertyValue('--op-reading-width'),
    readingShiftVar: document.documentElement.style.getPropertyValue('--op-reading-shift'),
    composerMinWidthVar: document.documentElement.style.getPropertyValue('--op-composer-min-width')
  }));

  const verifyEditorTyping = async (page, label) => {
    const editor = page.locator(s.nextGenEditor);
    await editor.click();
    await page.keyboard.type('Prism width typing check');
    const typed = await editor.evaluate(el => ({
      active: document.activeElement === el || el.contains(document.activeElement),
      text: (el.textContent || '').trim()
    }));
    assert.equal(typed.active, true, `${label}: editor receives focus`);
    assert.ok(typed.text.includes('Prism width typing check'), `${label}: editor accepts typing (got "${typed.text}")`);
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
    await page.keyboard.press('Backspace');
  };

  for (const mode of [
    { key: 'home', label: 'next-gen Home Chat', apply: page => applyChatGPTNextGenHome(page, { enabled: true, withChatGPTComposerAttr: true }), hasSuggestions: false },
    { key: 'work', label: 'next-gen Work', apply: page => applyChatGPTWorkUtilityDrawer(page, { enabled: true }), hasSuggestions: true }
  ]) {
    await onLiveFixture(suite, 'chatgpt', { failure: `chatgpt-${mode.key}-width-failure`, initial: { contentWidth: 'standard' } }, async ({ page, errors }) => {
      await mode.apply(page);
      const native = await measureNextGen(page);
      assert.ok(Math.abs(native.composer.width - NATIVE_BASELINES.chatgpt.paragraph) <= 1, `${engine} ${mode.label}: native card starts at 768px (got ${native.composer.width})`);

      await injectExtension(page, suite, { waitFor: '.op-width-toggle' });
      await settle(page);

      const summary = {};
      for (const size of [
        { key: 'vp1707', label: 'viewport 1707', apply: () => page.setViewportSize({ width: 1707, height: 900 }), strictStep: true },
        { key: 'main1280', label: 'main 1280', apply: () => setMainWidth(page, MAIN_SELECTORS.chatgpt, 1280), strictStep: true },
        { key: 'vp1280', label: 'viewport 1280', apply: () => page.setViewportSize({ width: 1280, height: 900 }), strictStep: false },
        { key: 'vp860', label: 'viewport 860', apply: () => page.setViewportSize({ width: 860, height: 900 }), strictStep: false }
      ]) {
        await size.apply();
        await settle(page);
        const byPreset = {};
        for (const preset of ['standard', 'wide', 'full']) {
          await setPreset(page, preset);
          const m = await measureNextGen(page);
          byPreset[preset] = m;
          const label = `${engine} chatgpt ${mode.label} ${preset} @${size.label}`;
          const expectedReading = expectedChatGPTReadingWidth(preset, m.main.width, m.viewportWidth);
          const expectedWidth = Math.min(expectedReading, m.availableColWidth);
          if (preset !== 'standard') {
            assert.ok(Math.abs(m.readingWidthVar - expectedReading) <= 0.5, `${label}: --op-reading-width (${m.readingWidthVar}) matches spec (${expectedReading})`);
          }
          assert.ok(Math.abs(m.composer.width - expectedWidth) <= 2, `${label}: Composer Surface width (${m.composer.width}) equals min(readingWidth=${expectedReading}, availableColWidth=${m.availableColWidth}) = ${expectedWidth} within <=2px`);
          assert.ok(m.centerOffsetPx <= 2, `${label}: Composer Surface horizontally centered in main (offset ${m.centerOffsetPx}px)`);
          assert.ok(m.composer.left >= m.main.left - 0.5 && m.composer.right <= m.main.right + 0.5, `${label}: Composer Surface stays inside main`);
          assert.equal(m.compactMarks, 0, `${label}: two-row mode has zero Dots compact marks`);
          assert.equal(m.overflowX, false, `${label}: zero horizontal document overflow`);
          if (mode.hasSuggestions) {
            assert.ok(m.suggestions, `${label}: Work suggestions container is visible`);
            assert.ok(Math.abs(m.composer.width - m.suggestions.width) <= 2, `${label}: Composer Surface width (${m.composer.width}) aligns with Work suggestions (${m.suggestions.width})`);
            assert.ok(Math.abs(m.composer.left - m.suggestions.left) <= 2, `${label}: Composer Surface left (${m.composer.left}) aligns with Work suggestions (${m.suggestions.left})`);
          }
        }
        if (size.strictStep) {
          assert.ok(byPreset.standard.composer.width + MIN_STEP <= byPreset.wide.composer.width && byPreset.wide.composer.width + MIN_STEP <= byPreset.full.composer.width,
            `${engine} chatgpt ${mode.label} @${size.label}: standard (${byPreset.standard.composer.width}) < wide (${byPreset.wide.composer.width}) < full (${byPreset.full.composer.width}) by >=${MIN_STEP}px`);
        }
        if (size.key === 'vp1707') {
          summary.vp1707 = {
            std: Math.round(byPreset.standard.composer.width * 10) / 10,
            wide: Math.round(byPreset.wide.composer.width * 10) / 10,
            full: Math.round(byPreset.full.composer.width * 10) / 10
          };
          for (const preset of ['wide', 'full']) {
            await setPreset(page, preset);
            await verifyEditorTyping(page, `${engine} chatgpt ${mode.label} ${preset} @vp1707`);
          }
        }
      }

      // Native Palette and composerRestyle: false keep wide/full widening & centering without collapse.
      await page.setViewportSize({ width: 1707, height: 900 });
      for (const [variantLabel, patch, expectSurfaceMarks] of [
        ['Native Palette', { palette: 'host', composerRestyle: true }, 0],
        ['composerRestyle: false', { palette: 'obsidian', composerRestyle: false }, 0]
      ]) {
        await patchConfig(page, { ...patch, contentWidth: 'standard' }, () => document.documentElement.getAttribute('data-op-content-width') === 'standard');
        const widths = [];
        for (const preset of ['standard', 'wide', 'full']) {
          await setPreset(page, preset);
          const m = await measureNextGen(page);
          const expected = Math.min(expectedChatGPTReadingWidth(preset, m.main.width, m.viewportWidth), m.availableColWidth);
          assert.ok(Math.abs(m.composer.width - expected) <= 2, `${engine} ${mode.label} ${variantLabel} ${preset}: width ${m.composer.width} vs ${expected}`);
          assert.ok(m.centerOffsetPx <= 2, `${engine} ${mode.label} ${variantLabel} ${preset}: centered (offset ${m.centerOffsetPx}px)`);
          assert.equal(m.surfaceMarks, expectSurfaceMarks, `${engine} ${mode.label} ${variantLabel} ${preset}: surface marks count`);
          widths.push(m.composer.width);
        }
        assert.ok(widths[0] < widths[1] && widths[1] < widths[2], `${engine} ${mode.label} ${variantLabel}: widens standard < wide < full (${widths.join(' < ')})`);
      }

      await patchConfig(page, { palette: 'obsidian', composerRestyle: true, contentWidth: 'full' }, () => document.documentElement.getAttribute('data-op-effective-palette') === 'obsidian' && document.documentElement.getAttribute('data-op-content-width') === 'full');

      // Site disable, extension disable, and stop() leave zero residue and restore native 768px centered card.
      for (const [offLabel, offPatch] of [['site disable', { enableChatGPT: false }], ['extension disable', { enabled: false }]]) {
        await setPreset(page, 'full');
        await patchConfig(page, offPatch, () => !document.documentElement.hasAttribute('data-op-enabled'));
        assert.deepEqual(await readResidue(page), { opAttrs: [], ownedCount: 0, surfaceMarks: 0, readingWidthVar: '', readingShiftVar: '', composerMinWidthVar: '' }, `${engine} ${mode.label} ${offLabel}: zero residue`);
        const restored = await measureNextGen(page);
        assert.ok(Math.abs(restored.composer.width - native.composer.width) <= 1, `${engine} ${mode.label} ${offLabel}: restores native width (${restored.composer.width} vs ${native.composer.width})`);
        assert.ok(restored.centerOffsetPx <= 1.5, `${engine} ${mode.label} ${offLabel}: stays centered (offset ${restored.centerOffsetPx}px)`);
        await patchConfig(page, { enabled: true, enableChatGPT: true, contentWidth: 'full' }, () => document.documentElement.getAttribute('data-op-enabled') === 'true');
      }

      await setPreset(page, 'standard');
      const stdMinWidthVar = await page.evaluate(() => document.documentElement.style.getPropertyValue('--op-composer-min-width'));
      assert.equal(stdMinWidthVar, '', `${engine} ${mode.label} standard: zero --op-composer-min-width residue at normal width`);

      await setPreset(page, 'full');
      await page.evaluate(() => ObsidianPrismRuntime.stop());
      await settle(page);
      assert.deepEqual(await readResidue(page), { opAttrs: [], ownedCount: 0, surfaceMarks: 0, readingWidthVar: '', readingShiftVar: '', composerMinWidthVar: '' }, `${engine} ${mode.label} stop(): zero residue`);
      const stopped = await measureNextGen(page);
      assert.ok(Math.abs(stopped.composer.width - native.composer.width) <= 1, `${engine} ${mode.label} stop(): restores native width (${stopped.composer.width} vs ${native.composer.width})`);
      assert.ok(stopped.centerOffsetPx <= 1.5, `${engine} ${mode.label} stop(): stays centered (offset ${stopped.centerOffsetPx}px)`);

      assert.deepEqual(errors, []);
      console.log(`PASS ${engine} chatgpt ${mode.label} Content Width Presets (@vp1707 std=${summary.vp1707.std} wide=${summary.vp1707.wide} full=${summary.vp1707.full}, centered, typing, Native Palette, composerRestyle:false, zero-residue disable/stop)`);
    });
  }

  // Ego next-gen Home variant without legacy data-chatgpt-composer attribute also widens cleanly across standard/wide/full.
  await onLiveFixture(suite, 'chatgpt', { failure: 'chatgpt-home-no-attr-width-failure', initial: { contentWidth: 'standard' } }, async ({ page, errors }) => {
    await applyChatGPTNextGenHome(page, { enabled: true, withChatGPTComposerAttr: false });
    await injectExtension(page, suite, { waitFor: '.op-width-toggle' });
    await page.setViewportSize({ width: 1707, height: 900 });
    await settle(page);
    const widths = [];
    for (const preset of ['standard', 'wide', 'full']) {
      await setPreset(page, preset);
      const m = await measureNextGen(page);
      const expected = Math.min(expectedChatGPTReadingWidth(preset, m.main.width, m.viewportWidth), m.availableColWidth);
      assert.ok(Math.abs(m.composer.width - expected) <= 2, `${engine} chatgpt next-gen Home (no data-chatgpt-composer) ${preset}: width ${m.composer.width} vs ${expected}`);
      assert.ok(m.centerOffsetPx <= 2, `${engine} chatgpt next-gen Home (no data-chatgpt-composer) ${preset}: centered (offset ${m.centerOffsetPx}px)`);
      widths.push(m.composer.width);
    }
    assert.ok(widths[0] < widths[1] && widths[1] < widths[2], `${engine} chatgpt next-gen Home (no data-chatgpt-composer): widens standard < wide < full`);
    assert.deepEqual(errors, []);
  });

  // v0.4.7 review (#63): Active-thread Work inside [class*="--thread-content-responsive-max-width"] (with turns
  // and Work Model Capsule, without transcriptContent/Thread Footer) aligns turns & composer symmetrically across
  // standard/wide/full with zero 18px asymmetric shift.
  await onLiveFixture(suite, 'chatgpt', { failure: 'chatgpt-active-work-width-failure', initial: { contentWidth: 'standard' } }, async ({ page, errors }) => {
    await applyChatGPTWorkUtilityDrawer(page, { enabled: true });
    await page.evaluate(() => {
      const stage = document.querySelector('.nextgen-home-stage');
      const heading = stage?.querySelector('.nextgen-home-heading');
      const sugg = stage?.querySelector('.nextgen-home-suggestions');
      const form = stage?.querySelector('form[data-composer-placement="home"]');
      if (heading) heading.remove();
      if (sugg) sugg.remove();
      if (form) form.setAttribute('data-composer-placement', 'thread');
      if (stage) stage.style.justifyContent = 'flex-start';

      const thread = document.createElement('div');
      thread.className = 'work-active-thread-col';
      thread.style.cssText = 'width:100%;max-width:var(--thread-content-responsive-max-width,48rem);margin:16px auto 20px;display:flex;flex-direction:column';
      const turn = document.createElement('div');
      turn.setAttribute('data-turn-key', 'work-active-turn-1');
      const md = document.createElement('div');
      md.setAttribute('data-markdown-text-style', 'assistant-message');
      const p = document.createElement('p');
      p.textContent = 'Synthetic active-thread Work reply long enough to span the full responsive reading column cleanly across standard, wide, and full width presets without shifting away from the Work composer.';
      md.append(p);
      turn.append(md);
      thread.append(turn);
      stage.prepend(thread);
    });

    await injectExtension(page, suite, { waitFor: '.op-width-toggle' });
    await settle(page);

    for (const [sizeLabel, applySize] of [
      ['vp1707', () => page.setViewportSize({ width: 1707, height: 900 })],
      ['main1280', () => setMainWidth(page, MAIN_SELECTORS.chatgpt, 1280)]
    ]) {
      await applySize();
      await settle(page);
      const byPreset = {};
      for (const preset of ['standard', 'wide', 'full']) {
        await setPreset(page, preset);
        const m = await page.evaluate(() => {
          const box = el => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width }; };
          const p = document.querySelector('.work-active-thread-col [data-markdown-text-style="assistant-message"] > p');
          const c = document.querySelector('form[data-chatgpt-composer] > [data-composer-layout="multiline"]');
          return {
            paragraph: box(p),
            composer: box(c),
            compactMarks: document.querySelectorAll('[data-op-composer-compact], [data-op-composer-compact-grid]').length,
            overflowX: document.documentElement.scrollWidth > window.innerWidth
          };
        });
        byPreset[preset] = m;
        const label = `${engine} chatgpt active-thread Work ${preset} @${sizeLabel}`;
        assert.ok(Math.abs(m.composer.width - m.paragraph.width) <= 2, `${label}: composer width (${m.composer.width}) matches active turn width (${m.paragraph.width})`);
        assert.ok(Math.abs(m.composer.left - m.paragraph.left) <= 2, `${label}: composer left (${m.composer.left}) aligns with active turn left (${m.paragraph.left}) with zero asymmetric shift`);
        assert.equal(m.compactMarks, 0, `${label}: zero Dots compact marks`);
        assert.equal(m.overflowX, false, `${label}: zero horizontal overflow`);
      }
      assert.ok(
        byPreset.standard.paragraph.width + MIN_STEP <= byPreset.wide.paragraph.width &&
        byPreset.wide.paragraph.width + MIN_STEP <= byPreset.full.paragraph.width,
        `${engine} chatgpt active-thread Work @${sizeLabel}: turns widen standard < wide < full`
      );
      assert.ok(
        byPreset.standard.composer.width + MIN_STEP <= byPreset.wide.composer.width &&
        byPreset.wide.composer.width + MIN_STEP <= byPreset.full.composer.width,
        `${engine} chatgpt active-thread Work @${sizeLabel}: composer widens standard < wide < full`
      );
    }
    assert.deepEqual(errors, []);
    console.log(`PASS ${engine} chatgpt active-thread Work Content Width Presets: turns & composer widen and align symmetrically across standard/wide/full`);
  });
}

/**
 * v0.4.7 #63: Composer Surface inline-size guarantee under shrink-to-fit ancestors for BOTH
 * two-row (next-gen Home Chat with container-type: inline-size grid) and compact (Dots single-line)
 * modes. Even if an ancestor becomes shrink-to-fit, the card stays usable (>= 280px), never
 * collapses to padding/border, never overflows a narrower container, and keeps the editor typable.
 */
async function checkComposerInlineSizeGuarantee(suite) {
  const { engine } = suite;
  const s = LIVE_SELECTORS.chatgpt;

  // 1) Two-row mode under shrink-to-fit flex-column ancestor (both wide and constrained 340px column).
  await onLiveFixture(suite, 'chatgpt', { failure: 'chatgpt-tworow-shrink-to-fit-failure', initial: { contentWidth: 'wide' } }, async ({ page, errors }) => {
    await applyChatGPTNextGenHome(page, { enabled: true, withChatGPTComposerAttr: true });
    await injectExtension(page, suite, { waitFor: '.op-width-toggle' });
    await page.setViewportSize({ width: 1707, height: 900 });
    await setPreset(page, 'wide');

    const before = await page.evaluate(sel => document.querySelector(sel).getBoundingClientRect().width, s.nextGenComposerLayout);
    assert.ok(before >= 1000, `${engine} two-row shrink-to-fit: starts widened (got ${before})`);

    const wideStress = await page.evaluate(({ formSel, cardSel, editorSel }) => {
      const form = document.querySelector(formSel);
      const wrap = form.parentElement;
      const col = wrap.closest('.nextgen-composer-column');
      wrap.style.marginRight = 'auto';
      wrap.style.width = 'fit-content';
      const card = document.querySelector(cardSel);
      const editor = document.querySelector(editorSel);
      const cardRect = card.getBoundingClientRect();
      const colRect = col.getBoundingClientRect();
      const edRect = editor.getBoundingClientRect();
      return {
        cardWidth: Math.round(cardRect.width * 10) / 10,
        cardRight: cardRect.right,
        colRight: colRect.right,
        editorWidth: Math.round(edRect.width * 10) / 10,
        overflowX: document.documentElement.scrollWidth > window.innerWidth
      };
    }, { formSel: s.nextGenHomeForm, cardSel: s.nextGenComposerLayout, editorSel: s.nextGenEditor });

    assert.ok(wideStress.cardWidth >= 280, `${engine} two-row shrink-to-fit: card refuses to collapse below 280px (got ${wideStress.cardWidth})`);
    assert.ok(wideStress.cardRight <= wideStress.colRight + 0.5, `${engine} two-row shrink-to-fit: card does not overflow column`);
    assert.ok(wideStress.editorWidth >= 180, `${engine} two-row shrink-to-fit: editor stays usable width (got ${wideStress.editorWidth})`);
    assert.equal(wideStress.overflowX, false, `${engine} two-row shrink-to-fit: zero horizontal document overflow`);

    await page.locator(s.nextGenEditor).click();
    await page.keyboard.type('Shrink check');
    const typed = await page.locator(s.nextGenEditor).evaluate(el => (el.textContent || '').trim());
    assert.ok(typed.includes('Shrink check'), `${engine} two-row shrink-to-fit: editor accepts typing`);
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
    await page.keyboard.press('Backspace');

    const narrowStress = await page.evaluate(({ formSel, cardSel }) => {
      const form = document.querySelector(formSel);
      const col = form.parentElement.closest('.nextgen-composer-column');
      col.style.maxWidth = '340px';
      const cardRect = document.querySelector(cardSel).getBoundingClientRect();
      const colRect = col.getBoundingClientRect();
      return {
        cardWidth: Math.round(cardRect.width * 10) / 10,
        colWidth: Math.round(colRect.width * 10) / 10,
        cardRight: cardRect.right,
        colRight: colRect.right
      };
    }, { formSel: s.nextGenHomeForm, cardSel: s.nextGenComposerLayout });
    assert.ok(narrowStress.cardWidth >= 280 && narrowStress.cardWidth <= narrowStress.colWidth + 0.5, `${engine} two-row narrow shrink-to-fit: card (${narrowStress.cardWidth}) stays >=280px without overflowing 340px column (${narrowStress.colWidth})`);
    assert.ok(narrowStress.cardRight <= narrowStress.colRight + 0.5, `${engine} two-row narrow shrink-to-fit: right edge inside column`);

    // 220px (<280px) constrained column: must NEVER overflow column even under shrink-to-fit, and restores cleanly.
    await page.evaluate(({ formSel }) => {
      const form = document.querySelector(formSel);
      const col = form.parentElement.closest('.nextgen-composer-column');
      col.style.maxWidth = '220px';
      window.ObsidianPrismRuntime.refresh();
    }, { formSel: s.nextGenHomeForm });
    await page.waitForFunction(() => document.documentElement.style.getPropertyValue('--op-composer-min-width') === '220px', null, { timeout: 3000 });
    await settle(page);
    const col220 = await page.evaluate(({ formSel, cardSel }) => {
      const form = document.querySelector(formSel);
      const col = form.parentElement.closest('.nextgen-composer-column');
      const cardRect = document.querySelector(cardSel).getBoundingClientRect();
      const colRect = col.getBoundingClientRect();
      return {
        cardWidth: Math.round(cardRect.width * 10) / 10,
        colWidth: Math.round(colRect.width * 10) / 10,
        cardRight: cardRect.right,
        colRight: colRect.right,
        minWidthVar: document.documentElement.style.getPropertyValue('--op-composer-min-width'),
        overflowX: document.documentElement.scrollWidth > window.innerWidth
      };
    }, { formSel: s.nextGenHomeForm, cardSel: s.nextGenComposerLayout });
    assert.equal(col220.minWidthVar, '220px', `${engine} two-row 220px narrow column: --op-composer-min-width computed as 220px`);
    assert.ok(col220.cardWidth <= col220.colWidth + 0.5, `${engine} two-row 220px narrow column: card (${col220.cardWidth}) never overflows 220px column (${col220.colWidth})`);
    assert.ok(col220.cardRight <= col220.colRight + 0.5, `${engine} two-row 220px narrow column: right edge stays inside column`);
    assert.equal(col220.overflowX, false, `${engine} two-row 220px narrow column: zero horizontal overflow`);

    // Restore wide column -> --op-composer-min-width clears and shrink-to-fit card returns to >=280px.
    await page.evaluate(({ formSel }) => {
      const form = document.querySelector(formSel);
      const wrap = form.parentElement;
      const col = wrap.closest('.nextgen-composer-column');
      col.style.maxWidth = '';
      wrap.style.marginRight = '';
      wrap.style.width = '';
      window.ObsidianPrismRuntime.refresh();
    }, { formSel: s.nextGenHomeForm });
    await page.waitForFunction(() => document.documentElement.style.getPropertyValue('--op-composer-min-width') === '', null, { timeout: 3000 });
    await settle(page);

    // Sibling right side panel outside <main> at >960px viewport (1020x900: 260px sidebar + 200px main + 560px sibling aside -> 160px column).
    await page.setViewportSize({ width: 1020, height: 900 });
    await page.evaluate(() => {
      const mainCol = document.querySelector('.main-column');
      const main = document.querySelector('main');
      mainCol.style.flexDirection = 'row';
      main.style.minWidth = '0';
      const siblingAside = document.createElement('aside');
      siblingAside.id = 'prism-test-sibling-panel';
      siblingAside.setAttribute('role', 'complementary');
      siblingAside.setAttribute('aria-label', 'Sibling side panel');
      siblingAside.style.cssText = 'flex:0 0 560px;width:560px;height:100%;background:#161616';
      mainCol.append(siblingAside);
    });
    await page.waitForFunction(() => {
      const v = document.documentElement.style.getPropertyValue('--op-composer-min-width');
      return Boolean(v) && parseFloat(v) <= 165;
    }, null, { timeout: 3000 });
    await settle(page);
    const siblingStress = await page.evaluate(({ cardSel, mainSel }) => {
      const cardRect = document.querySelector(cardSel).getBoundingClientRect();
      const mainRect = document.querySelector(mainSel).getBoundingClientRect();
      const panelRect = document.querySelector('#prism-test-sibling-panel').getBoundingClientRect();
      return {
        cardWidth: Math.round(cardRect.width * 10) / 10,
        cardRight: cardRect.right,
        mainWidth: Math.round(mainRect.width * 10) / 10,
        mainRight: mainRect.right,
        panelLeft: panelRect.left,
        minWidthVar: document.documentElement.style.getPropertyValue('--op-composer-min-width'),
        overflowX: document.documentElement.scrollWidth > window.innerWidth
      };
    }, { cardSel: s.nextGenComposerLayout, mainSel: s.main });
    assert.ok(siblingStress.cardRight <= siblingStress.mainRight + 0.5 && siblingStress.cardRight <= siblingStress.panelLeft + 0.5,
      `${engine} sibling right side panel @1020px: card (${siblingStress.cardWidth}px, right=${siblingStress.cardRight}) stays inside 200px main (${siblingStress.mainRight}) and clears sibling panel (${siblingStress.panelLeft})`);
    assert.equal(siblingStress.overflowX, false, `${engine} sibling right side panel @1020px: zero horizontal overflow`);

    // Remove sibling panel and verify <=540px narrow viewport (500x900) with open 260px sidebar (main=240px -> 200px column) never overflows.
    await page.evaluate(() => {
      document.querySelector('#prism-test-sibling-panel')?.remove();
      document.querySelector('.main-column').style.flexDirection = '';
      document.querySelector('main').style.minWidth = '';
    });
    await page.setViewportSize({ width: 500, height: 900 });
    await page.waitForFunction(() => {
      const v = document.documentElement.style.getPropertyValue('--op-composer-min-width');
      return Boolean(v) && parseFloat(v) <= 205;
    }, null, { timeout: 3000 });
    await settle(page);
    const vp500Stress = await page.evaluate(({ cardSel, mainSel }) => {
      const cardRect = document.querySelector(cardSel).getBoundingClientRect();
      const mainRect = document.querySelector(mainSel).getBoundingClientRect();
      return {
        cardWidth: Math.round(cardRect.width * 10) / 10,
        cardRight: cardRect.right,
        mainRight: mainRect.right,
        minWidthVar: document.documentElement.style.getPropertyValue('--op-composer-min-width'),
        overflowX: document.documentElement.scrollWidth > window.innerWidth
      };
    }, { cardSel: s.nextGenComposerLayout, mainSel: s.main });
    assert.ok(vp500Stress.cardRight <= vp500Stress.mainRight + 0.5, `${engine} 500px viewport with 260px sidebar: card (${vp500Stress.cardWidth}px, right=${vp500Stress.cardRight}) stays inside main (${vp500Stress.mainRight})`);
    assert.equal(vp500Stress.overflowX, false, `${engine} 500px viewport with 260px sidebar: zero horizontal overflow`);

    // Verify disable & stop() clear --op-composer-min-width even while constrained.
    await patchConfig(page, { enabled: false }, () => !document.documentElement.hasAttribute('data-op-enabled'));
    assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--op-composer-min-width')), '', `${engine} narrow viewport disable: clears --op-composer-min-width`);
    await patchConfig(page, { enabled: true }, () => document.documentElement.getAttribute('data-op-enabled') === 'true');
    await settle(page);
    await page.evaluate(() => ObsidianPrismRuntime.stop());
    await settle(page);
    assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--op-composer-min-width')), '', `${engine} narrow viewport stop(): clears --op-composer-min-width`);

    assert.deepEqual(errors, []);
    console.log(`PASS ${engine} chatgpt two-row Composer Surface shrink-to-fit & narrow-column guarantee (shrink=${wideStress.cardWidth}px, 340px-col=${narrowStress.cardWidth}px, 220px-col=${col220.cardWidth}px, sibling-panel@1020=${siblingStress.cardWidth}px, vp500=${vp500Stress.cardWidth}px)`);
  });

  // 2) Compact mode (Dots single-line) under shrink-to-fit flex-column ancestor.
  await onLiveFixture(suite, 'chatgpt', { failure: 'chatgpt-compact-shrink-to-fit-failure', mainWidth: 1280, initial: { contentWidth: 'standard' } }, async ({ page, errors }) => {
    await applyChatGPTDotsView(page, { enabled: true, profileOpen: false });
    await injectExtension(page, suite, { waitFor: '.op-width-toggle' });
    await setPreset(page, 'standard');

    const compactStress = await page.evaluate(({ wrapSel, cardSel, editorSel }) => {
      const wrap = document.querySelector(wrapSel);
      const outer = wrap.parentElement;
      outer.style.display = 'flex';
      outer.style.flexDirection = 'column';
      outer.style.alignItems = 'flex-start';
      wrap.style.width = 'auto';
      wrap.style.marginInline = '0';
      const card = document.querySelector(cardSel);
      const editor = document.querySelector(editorSel);
      const cardRect = card.getBoundingClientRect();
      const outerRect = outer.getBoundingClientRect();
      const edRect = editor.getBoundingClientRect();
      return {
        isCompact: card.getAttribute('data-op-composer-compact') === 'true',
        hasCompactGrid: Boolean(card.querySelector('[data-op-composer-compact-grid="true"]')),
        cardWidth: Math.round(cardRect.width * 10) / 10,
        cardRight: cardRect.right,
        outerRight: outerRect.right,
        editorWidth: Math.round(edRect.width * 10) / 10,
        overflowX: document.documentElement.scrollWidth > window.innerWidth
      };
    }, { wrapSel: s.dotsComposerWrapper, cardSel: s.composer, editorSel: s.editor });

    assert.equal(compactStress.isCompact, true, `${engine} compact shrink-to-fit: compact single-line mode active`);
    assert.equal(compactStress.hasCompactGrid, true, `${engine} compact shrink-to-fit: compact grid active`);
    assert.ok(compactStress.cardWidth >= 280, `${engine} compact shrink-to-fit: card refuses to collapse below 280px (got ${compactStress.cardWidth})`);
    assert.ok(compactStress.cardRight <= compactStress.outerRight + 0.5, `${engine} compact shrink-to-fit: card does not overflow outer dock`);
    assert.ok(compactStress.editorWidth >= 120, `${engine} compact shrink-to-fit: compact editor stays usable width (got ${compactStress.editorWidth})`);
    assert.equal(compactStress.overflowX, false, `${engine} compact shrink-to-fit: zero horizontal document overflow`);

    await page.locator(s.editor).click();
    await page.keyboard.type('Compact shrink check');
    const typed = await page.locator(s.editor).evaluate(el => (el.textContent || '').trim());
    assert.ok(typed.includes('Compact shrink check'), `${engine} compact shrink-to-fit: editor accepts typing`);
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
    await page.keyboard.press('Backspace');

    assert.deepEqual(errors, []);
    console.log(`PASS ${engine} chatgpt compact Composer Surface shrink-to-fit guarantee (card=${compactStress.cardWidth}px, editor=${compactStress.editorWidth}px)`);
  });
}
