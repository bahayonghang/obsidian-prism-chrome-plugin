/**
 * Probe-derived ("live") fixtures: native baselines without the extension, and probe privacy.
 * The fixtures reproduce the 2026-11-22 structure probe facts in .trellis/research/live-host-dom.md.
 * Later tickets reuse LIVE_SELECTORS, openLiveFixture and the helpers in measure.mjs.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { LIVE_FIXTURE_URLS, MAIN_SELECTORS, setMainWidth, paragraphWidth, sampleBelow, headingStyles, controlGeometry, regionStats } from './measure.mjs';

/** Real host selectors in the live fixtures (no fixture-only markers). */
export const LIVE_SELECTORS = {
  chatgpt: {
    main: MAIN_SELECTORS.chatgpt,
    scroller: '[data-prism-test-scroller]',
    column: '[class*="transcriptContent"]',
    assistant: '[data-markdown-text-style="assistant-message"]',
    paragraph: '[data-markdown-text-style="assistant-message"] > p',
    userBubble: '[data-user-message-bubble="true"]',
    bottomDock: '#thread-bottom-container',
    composerColumn: '.composer-column',
    composerForm: 'form[data-chatgpt-composer]',
    composer: '[data-composer-layout]',
    composerGrid: '[data-composer-layout] [class*="composerGrid"]',
    editor: '#prompt-textarea',
    add: 'button[aria-label="Add files and more"]',
    model: 'button[aria-label="Select ChatGPT model"]',
    dictate: 'button[aria-label="Dictate"]',
    voice: 'button[aria-label="Start Voice"]',
    send: 'button[data-testid="send-button"]',
    attachment: '[class*="composerGrid"] [class*="file-tile"]',
    belowSpacer: '.composer-below-spacer',
    // v0.4.3 #41 / v0.4.4 #46 thread-footer variant: structural selectors (no host hash classes).
    threadFooter: '[data-prism-test-scroller] > :has([data-thread-scroll-footer="true"])',
    threadScrollFooter: '[data-thread-scroll-footer="true"]',
    threadComposerBackdrop: '[data-thread-composer-backdrop="true"]',
    threadFooterDisclaimer: '[data-prism-test-scroller] > :has([data-thread-scroll-footer="true"]) [class*="disclaimer"]',
    threadFooterSpacer: '[data-thread-composer-backdrop="true"] + div:empty',
    outerThreadWrappers: 'main [class*="--thread-content-"]',
    disclaimer: '#thread-bottom [class*="disclaimer"]',
    cornerFloat: '.host-corner-help',
    // v0.4.6 #57 Work Mode Model Capsule & Dots View structural selectors (no data-fixture-* or hashed classes).
    workModelLabel: 'button[data-selected-reasoning-effort] [data-model-selector-label]',
    workEffortViewport: 'button[data-selected-reasoning-effort] span:has(> [data-reasoning-effort])',
    workEffortSlots: 'button[data-selected-reasoning-effort] [data-reasoning-effort]',
    dotsThreadColumn: '.dots-thread-column',
    dotsComposerWrapper: '.dots-composer-wrapper',
    dotsFooter: '.dots-footer-container',
    dotsFooterBackdrop: '.dots-footer-gradient-backdrop',
    dotsCanvasShells: '.dots-canvas-shell',
    dotsBottomWrap: '.dots-composer-bottom-wrap',
    dotsProfilePanel: 'main aside[role="complementary"]',
    // v0.4.7 #62 next-gen Home Chat & Work Utility drawer structural selectors (no data-fixture-* or hashed classes).
    nextGenHomeForm: 'form[data-composer-placement="home"]',
    nextGenComposerLayout: 'form[data-composer-placement="home"] > [data-composer-layout="multiline"]',
    nextGenComposerBody: 'form[data-composer-placement="home"] [data-composer-body][data-composer-layout="multiline"]',
    nextGenComposerGrid: 'form[data-composer-placement="home"] [data-composer-rows="stacked"][data-composer-footer-responsive]',
    nextGenEditor: 'form[data-composer-placement="home"] [contenteditable="true"][role="textbox"]',
    nextGenLeading: 'form[data-composer-placement="home"] [data-composer-leading-controls]',
    nextGenExpansion: 'form[data-composer-placement="home"] [data-composer-expansion-control]',
    nextGenTrailing: 'form[data-composer-placement="home"] [data-composer-trailing-controls]',
    workUtilityDrawer: 'form[data-composer-placement="home"] > [data-composer-layout="multiline"] > :has([role="group"])',
    workUtilityDrawerSurface: 'form[data-composer-placement="home"] > [data-composer-layout="multiline"] [role="group"]',
    workUtilityMenu: '[role="menu"][aria-label="Choose project"]',
    workSuggestions: 'main section[aria-label="Suggestions"]'
  },
  gemini: {
    main: MAIN_SELECTORS.gemini,
    scroller: '[data-prism-test-scroller]',
    column: 'user-query',
    assistant: 'model-response .md-content',
    paragraph: 'model-response .md-content > p',
    userBubble: '.user-query-bubble-with-background',
    inputGradient: 'input-container.input-gradient',
    inputAreaContainer: '.input-area-container',
    composer: 'input-area-v2',
    composerGrid: '.text-input-field',
    editor: '.ql-editor',
    add: 'button[aria-label="Open upload file menu"]',
    model: 'button[aria-label^="Open mode picker"]',
    mic: 'button[aria-label="Microphone"]',
    attachment: '.text-input-field .file-preview-chip',
    footer: 'model-response message-actions',
    disclaimer: 'hallucination-disclaimer',
    cornerFloat: '.host-corner-help'
  }
};

/** Native values recorded by the structure probe (2026-11-22). */
export const NATIVE_BASELINES = {
  chatgpt: { column: 808, paragraph: 768, threadVariable: '48rem', gridFirstColumn: '36px', h2: { fontSize: 18, fontWeight: 600 }, h3: { fontSize: 16, fontWeight: 600 } },
  gemini: { block: 708, userQuery: 708, inputArea: 660, gridAreas: '"file-preview file-preview file-preview" "leading-actions text-input trailing-actions"', gradientHeight: 133, h2: { fontSize: 24, fontWeight: 380 }, h3: { fontSize: 20, fontWeight: 470 } }
};

/** Opens a live fixture in a fresh context at the requested main-area width (default 1280). */
export async function openLiveFixture(browser, host, { interceptFixtures, mainWidth = 1280, colorScheme = 'dark', initScript } = {}) {
  const context = await browser.newContext({ viewport: { width: mainWidth + 400, height: 900 }, deviceScaleFactor: 1, colorScheme, reducedMotion: 'reduce' });
  await interceptFixtures(context);
  if (initScript) await context.addInitScript(...initScript);
  const page = await context.newPage();
  await page.goto(LIVE_FIXTURE_URLS[host]);
  await setMainWidth(page, MAIN_SELECTORS[host], mainWidth);
  return { context, page };
}

/** Waits two animation frames so style and layout changes are painted. */
export const settle = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

/**
 * Toggles composable ChatGPT bottom-dock reproduction variants on chatgpt-live.html using realistic
 * host classes and DOM elements (no data-fixture-* hooks). Omitted flags default to false so callers
 * can switch between combinations or pass {} to restore the default native fixture.
 */
export async function applyChatGPTBottomVariants(page, variants = {}) {
  const opts = {
    containerFadeAfter: Boolean(variants.containerFadeAfter),
    overlayHostAfter: Boolean(variants.overlayHostAfter),
    sharpEdgeShadow: Boolean(variants.sharpEdgeShadow),
    outerSpacersAndVtDisclaimer: Boolean(variants.outerSpacersAndVtDisclaimer),
    stickyInScroller: Boolean(variants.stickyInScroller)
  };
  await page.evaluate(v => {
    const parent = document.querySelector('.composer-parent');
    const scroller = document.querySelector('[data-prism-test-scroller]');
    const dock = document.querySelector('#thread-bottom-container');
    if (!parent || !dock) return;

    if (v.stickyInScroller) {
      dock.style.position = 'sticky';
      dock.style.bottom = '0px';
      if (scroller && dock.parentElement !== scroller) scroller.append(dock);
    } else {
      dock.style.removeProperty('position');
      dock.style.removeProperty('bottom');
      if (!dock.getAttribute('style')?.trim()) dock.removeAttribute('style');
      if (scroller && dock.parentElement === scroller) scroller.after(dock);
    }

    let fadeContainer = dock.querySelector(':scope > .content-fade-container.content-fade');
    if (v.containerFadeAfter) {
      if (!fadeContainer) {
        fadeContainer = document.createElement('div');
        fadeContainer.className = 'content-fade-container content-fade';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'scroll-to-bottom-btn';
        btn.setAttribute('aria-label', 'Scroll to bottom');
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('aria-hidden', 'true');
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', 'M12 5v14m0 0-6-6m6 6 6-6');
        svg.append(path);
        btn.append(svg);
        fadeContainer.append(btn);
        dock.prepend(fadeContainer);
      }
    } else {
      fadeContainer?.remove();
    }

    dock.classList.toggle('has-host-after', v.overlayHostAfter);
    dock.classList.toggle('has-sharp-edge-shadow', v.sharpEdgeShadow);

    let outerSpacer = parent.querySelector(':scope > .dock-outer-spacer');
    let outerDisclaimer = parent.querySelector(':scope > .disclaimer-outer-wrap');
    if (v.outerSpacersAndVtDisclaimer) {
      if (!outerSpacer) {
        outerSpacer = document.createElement('div');
        outerSpacer.className = 'dock-outer-spacer';
      }
      if (!outerDisclaimer) {
        outerDisclaimer = document.createElement('div');
        outerDisclaimer.className = 'disclaimer-outer-wrap';
        outerDisclaimer.textContent = 'Offline external disclaimer. Synthetic placeholder notice.';
      }
      const anchor = dock.parentElement === parent ? dock : scroller;
      if (anchor) anchor.after(outerSpacer, outerDisclaimer);
      else parent.append(outerSpacer, outerDisclaimer);
    } else {
      outerSpacer?.remove();
      outerDisclaimer?.remove();
    }
  }, opts);
  await settle(page);
}

/** v0.4.3 #41 live thread footer (2026-11-24 facts): ancestors between the composer form and the painted footer. */
export const THREAD_FOOTER_DEPTH = 21;

/**
 * Rebuilds the 2026-11-24 live ChatGPT footer & outer app-shell wrappers on chatgpt-live.html (`enabled: false`
 * restores the default DOM): wraps [data-prism-test-scroller] in three non-scrolling flex app-shell wrappers carrying
 * Tailwind `--thread-content-*` custom-property classes, detaches #thread-bottom-container, and moves
 * form[data-chatgpt-composer] into an absolutely positioned Thread Footer inside the scroll container that paints
 * the band with anchor-positioned ::before/::after. Inside sit [data-thread-scroll-footer="true"] (24px ::after inset),
 * [data-thread-composer-backdrop="true"] (live 808px width limiter), an empty spacer, and an inner disclaimer shell.
 */
export async function applyChatGPTThreadFooter(page, { enabled = true } = {}) {
  await page.evaluate(({ enabled, threadFooter }) => {
    const scroller = document.querySelector('[data-prism-test-scroller]');
    const composerParent = document.querySelector('.composer-parent');
    const form = document.querySelector('form[data-chatgpt-composer]');
    const layout = form.querySelector('[data-composer-layout]');
    const store = window.__prismThreadFooterFixture || (window.__prismThreadFooterFixture = {});
    document.querySelector(threadFooter)?.remove();
    if (store.outerRoot && store.outerRoot.isConnected && composerParent) {
      composerParent.prepend(scroller);
      store.outerRoot.remove();
      store.outerRoot = null;
    }
    if (store.dock && !store.dock.isConnected) {
      store.dock.querySelector('.composer-column').prepend(form);
      scroller.after(store.dock);
    }
    layout.removeAttribute('data-composer-body');
    if (!enabled) return;
    store.dock = document.querySelector('#thread-bottom-container');

    // Wrap scroller in realistic non-scrolling outer app-shell flex wrappers carrying --thread-content-* classes.
    const outer1 = document.createElement('div');
    outer1.className = 'app-shell-main-content [--thread-content-top-inset:0px] thread-outer-shell_v4';
    const outer2 = document.createElement('div');
    outer2.className = '[--thread-content-responsive-max-width:48rem] thread-outer-shell_v4';
    const scrollLayout = document.createElement('div');
    scrollLayout.className = 'group/thread-scroll-layout [--thread-content-x:initial] thread-scroll-layout_v4';
    scroller.replaceWith(outer1);
    outer1.append(outer2);
    outer2.append(scrollLayout);
    scrollLayout.append(scroller);
    store.outerRoot = outer1;

    const wrap = (parent, count) => {
      for (let i = 0; i < count; i++) {
        const next = document.createElement('div');
        next.className = 'thread-footer-contents_k2';
        parent.append(next);
        parent = next;
      }
      return parent;
    };
    const footer = document.createElement('div');
    footer.className = 'thread-footer_A8ZvKV';
    const scrollFooter = document.createElement('div');
    scrollFooter.setAttribute('data-thread-scroll-footer', 'true');
    scrollFooter.className = 'after:block after:h-(--thread-composer-bottom-inset)';
    wrap(footer, 5).append(scrollFooter);
    const backdrop = document.createElement('div');
    backdrop.setAttribute('data-thread-composer-backdrop', 'true');
    backdrop.setAttribute('data-pip-obstacle', 'thread-footer');
    const spacer = document.createElement('div');
    spacer.className = 'thread-footer-spacer_v4';
    const disclaimer = document.createElement('div');
    disclaimer.className = 'disclaimer_v7rk thread-footer-disclaimer_v4';
    disclaimer.textContent = 'Offline layout fixture. Replies here are synthetic placeholders.';
    wrap(scrollFooter, 4).append(backdrop, spacer, disclaimer);
    const shell = document.createElement('div');
    shell.className = 'thread-composer-shell_v4';
    wrap(backdrop, 4).append(shell);
    wrap(shell, 5).append(form);
    layout.setAttribute('data-composer-body', '');
    store.dock.remove();
    scroller.append(footer);
  }, { enabled, threadFooter: LIVE_SELECTORS.chatgpt.threadFooter });
  await settle(page);
}

/** v0.4.6 #57: all 9 ChatGPT Work reasoning effort slots rendered inside the animated viewport. */
export const CHATGPT_WORK_REASONING_EFFORTS = [
  { key: 'none', label: 'None' },
  { key: 'minimal', label: 'Minimal' },
  { key: 'light', label: 'Light' },
  { key: 'medium', label: 'Medium' },
  { key: 'high', label: 'High' },
  { key: 'extra-high', label: 'Extra High' },
  { key: 'max', label: 'Max' },
  { key: 'ultra', label: 'Ultra' },
  { key: 'persistent', label: 'Persistent' }
];

function resolveWorkEffort(effort) {
  const raw = String(effort || 'medium').trim().toLowerCase();
  const normalized = raw === 'xhigh' || raw === 'extra high' ? 'extra-high' : raw;
  const hit = CHATGPT_WORK_REASONING_EFFORTS.find(item => item.key === normalized || item.label.toLowerCase() === raw);
  if (!hit) throw new Error(`Unknown Work reasoning effort "${effort}"`);
  return hit;
}

/**
 * Shared browser-side helper populating a ChatGPT Work 9-slot `[data-reasoning-effort]` Model Capsule button in place.
 * Reused by `applyChatGPTWorkModelCapsule` (with original DOM snapshot for restore) and `applyChatGPTNextGenHome`.
 */
async function populateWorkModelCapsule(page, { modelName = 'GPT-6.2 Sol', effort = 'medium', saveOriginal = false } = {}) {
  const active = resolveWorkEffort(effort);
  await page.evaluate(({ modelName, activeKey, efforts, modelSelector, saveOriginal }) => {
    const button = document.querySelector(modelSelector);
    if (!button) return;
    if (saveOriginal) {
      const store = window.__prismWorkModelFixture || (window.__prismWorkModelFixture = {});
      if (!store.saved) {
        store.saved = {
          effortAttr: button.getAttribute('data-selected-reasoning-effort'),
          children: [...button.childNodes].map(node => node.cloneNode(true))
        };
      }
    }
    button.setAttribute('data-selected-reasoning-effort', activeKey);
    const directWrap = document.createElement('span');
    // Non-selector hashed class token used solely to verify probe redaction never leaks hashed classes.
    directWrap.className = 'workCapsuleWrap__a8K2m9';

    const labelEl = document.createElement('span');
    labelEl.setAttribute('data-model-selector-label', 'true');
    labelEl.textContent = modelName;

    const viewport = document.createElement('span');
    for (const item of efforts) {
      const slot = document.createElement('span');
      slot.setAttribute('data-reasoning-effort', item.key);
      slot.textContent = item.label;
      if (item.key === activeKey) {
        slot.style.opacity = '1';
        slot.style.filter = 'blur(0px)';
      } else {
        slot.setAttribute('aria-hidden', 'true');
        slot.style.opacity = '0';
        slot.style.filter = 'blur(4px)';
      }
      viewport.append(slot);
    }

    const chevron = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    chevron.setAttribute('viewBox', '0 0 24 24');
    chevron.setAttribute('aria-hidden', 'true');
    const chevronPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    chevronPath.setAttribute('d', 'm6 9 6 6 6-6');
    chevron.append(chevronPath);

    directWrap.append(labelEl, viewport);
    button.replaceChildren(directWrap, chevron);
  }, { modelName, activeKey: active.key, efforts: CHATGPT_WORK_REASONING_EFFORTS, modelSelector: LIVE_SELECTORS.chatgpt.model, saveOriginal });
  return active;
}

/**
 * Rebuilds the 2026-11-30 ChatGPT Work Mode Model Capsule on chatgpt-live.html (`enabled: false` restores the
 * default single-segment High button): button carries `data-selected-reasoning-effort`, and its direct child
 * `<span>` wraps both an independent `[data-model-selector-label]` (e.g. "GPT-6.2 Sol") and a reasoning effort
 * viewport stacking all 9 `[data-reasoning-effort]` nodes (8 inactive nodes carry `aria-hidden="true"` and inline
 * `opacity: 0; filter: blur(4px)`, 1 active node carries inline `opacity: 1; filter: blur(0px)`).
 */
export async function applyChatGPTWorkModelCapsule(page, { enabled = true, modelName = 'GPT-6.2 Sol', effort = 'medium' } = {}) {
  if (!enabled) {
    await page.evaluate(modelSelector => {
      const button = document.querySelector(modelSelector);
      const saved = window.__prismWorkModelFixture?.saved;
      if (!button || !saved) return;
      if (saved.effortAttr === null) button.removeAttribute('data-selected-reasoning-effort');
      else button.setAttribute('data-selected-reasoning-effort', saved.effortAttr);
      button.replaceChildren(...saved.children.map(node => node.cloneNode(true)));
    }, LIVE_SELECTORS.chatgpt.model);
    await settle(page);
    return resolveWorkEffort(effort);
  }
  const active = await populateWorkModelCapsule(page, { modelName, effort, saveOriginal: true });
  await settle(page);
  return active;
}

/**
 * Switches the active reasoning effort slot in place on an active ChatGPT Work Mode Model Capsule fixture.
 * Accepts effort keys ('medium', 'extra-high', 'xhigh', ...) or display labels ('Medium', 'Extra High', ...).
 */
export async function setChatGPTWorkReasoningEffort(page, effort) {
  const active = resolveWorkEffort(effort);
  await page.evaluate(({ activeKey, modelSelector }) => {
    const button = document.querySelector(modelSelector);
    if (!button) return;
    button.setAttribute('data-selected-reasoning-effort', activeKey);
    for (const slot of button.querySelectorAll('[data-reasoning-effort]')) {
      const isMatch = slot.getAttribute('data-reasoning-effort') === activeKey;
      if (isMatch) {
        slot.removeAttribute('aria-hidden');
        slot.style.opacity = '1';
        slot.style.filter = 'blur(0px)';
      } else {
        slot.setAttribute('aria-hidden', 'true');
        slot.style.opacity = '0';
        slot.style.filter = 'blur(4px)';
      }
    }
  }, { activeKey: active.key, modelSelector: LIVE_SELECTORS.chatgpt.model });
  await settle(page);
  return active;
}

/**
 * Rebuilds the 2026-11-30 ChatGPT Dots View on chatgpt-live.html (`enabled: false` restores the default fixture):
 * - Injects a `<style>` with `@layer components` zero-border `!important` rule on the composer surface.
 * - Replaces `.composer-parent` with 3 nested opaque dark canvas shells inside Primary Surface (`main`),
 *   a flex-column message scroller carrying a bottom fade mask, a 48rem message column, an overlaid footer
 *   holding a 78px full-width opaque sibling gradient black band (sibling, not ancestor) plus a 48rem
 *   composer wrapper and 12px extra bottom wrapper (~16.6px composer bottom gap), and a toggleable right
 *   profile side panel (`aside[role="complementary"]`).
 * - Transforms the composer into the native 42px single-line 3-column grid (`+`, editor, dictate + send)
 *   with NO Model Capsule.
 */
export async function applyChatGPTDotsView(page, { enabled = true, profileOpen = false, sendDisabled = false } = {}) {
  await page.evaluate(({ enabled, profileOpen, sendDisabled }) => {
    const main = document.querySelector('main');
    const scroller = document.querySelector('[data-prism-test-scroller]');
    const form = document.querySelector('form[data-chatgpt-composer]');
    const layout = form?.querySelector('[data-composer-layout]');
    const grid = form?.querySelector('[class*="composerGrid"]');
    const store = window.__prismDotsFixture || (window.__prismDotsFixture = {});

    const restore = () => {
      if (store.layerStyle?.isConnected) store.layerStyle.remove();
      store.layerStyle = null;
      if (!store.active) return;
      const { composerParent, transcript, dock, headerNode, trailingChildren, composerExtraClass } = store;
      if (composerExtraClass && layout) layout.classList.remove(composerExtraClass);
      if (scroller) {
        scroller.classList.remove('dots-message-scroller');
        const dotsCol = scroller.querySelector('.dots-thread-column');
        if (dotsCol && transcript) {
          transcript.append(...dotsCol.childNodes);
          dotsCol.remove();
          scroller.append(transcript);
        }
      }
      if (grid && headerNode && !headerNode.isConnected) grid.prepend(headerNode);
      const trailing = grid?.querySelector('.composer-trailing');
      if (trailing && trailingChildren) trailing.replaceChildren(...trailingChildren);
      if (dock && form) dock.querySelector('.composer-column')?.prepend(form);
      if (composerParent && scroller && dock) {
        composerParent.replaceChildren(scroller, dock);
      }
      store.workspace?.remove();
      if (composerParent && !composerParent.isConnected && main) main.append(composerParent);
      store.workspace = null;
      store.active = false;
    };

    restore();
    if (!enabled || !main || !scroller || !form || !layout || !grid) return;

    const composerParent = document.querySelector('.composer-parent');
    const transcript = scroller.querySelector('[class*="transcriptContent"]');
    const dock = document.querySelector('#thread-bottom-container');
    const headerNode = grid.querySelector('.composer-header');
    const trailing = grid.querySelector('.composer-trailing');
    if (!composerParent || !transcript || !dock || !trailing) return;

    store.composerParent = composerParent;
    store.transcript = transcript;
    store.dock = dock;
    store.headerNode = headerNode;
    store.trailingChildren = [...trailing.childNodes];
    // Non-selector hashed class token used solely to verify probe redaction never leaks hashed classes.
    store.composerExtraClass = 'dotsComposerCard__x9k2m7';

    // Inject real @layer components zero-border !important rule matching Dots composer surface.
    const layerStyle = document.createElement('style');
    layerStyle.textContent = [
      '/* 2026-11-30 ChatGPT Dots host @layer components zero-border override. */',
      '@layer components {',
      '  .dots-footer-container form[data-chatgpt-composer] [data-composer-layout] {',
      '    border: 0 none transparent !important;',
      '  }',
      '}'
    ].join('\n');
    document.head.append(layerStyle);
    store.layerStyle = layerStyle;

    // Remove attachment header & Model Capsule; keep native single-line 3-column grid (+, editor, dictate + send).
    headerNode?.remove();
    const dictateBtn = trailing.querySelector('button[aria-label="Dictate"]') || document.createElement('button');
    const sendBtn = document.createElement('button');
    sendBtn.type = 'button';
    sendBtn.setAttribute('data-testid', 'send-button');
    sendBtn.setAttribute('aria-label', 'Send prompt');
    sendBtn.disabled = Boolean(sendDisabled);
    const sendSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    sendSvg.setAttribute('viewBox', '0 0 24 24');
    sendSvg.setAttribute('aria-hidden', 'true');
    const sendPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    sendPath.setAttribute('d', 'M12 19V5m0 0-6 6m6-6 6 6');
    sendSvg.append(sendPath);
    sendBtn.append(sendSvg);
    trailing.replaceChildren(dictateBtn, sendBtn);
    layout.classList.add(store.composerExtraClass);

    // Move turns into Dots 48rem message column inside flex-column scroller with bottom fade mask.
    const dotsThreadCol = document.createElement('div');
    dotsThreadCol.className = 'dots-thread-column';
    dotsThreadCol.append(...transcript.childNodes);
    transcript.remove();
    scroller.classList.add('dots-message-scroller');
    scroller.append(dotsThreadCol);

    // Build 3 nested opaque dark canvas shells inside Primary Surface.
    const workspace = document.createElement('div');
    workspace.className = 'dots-workspace-layout';
    const shell1 = document.createElement('div');
    shell1.className = 'dots-canvas-shell dots-canvas-shell-1 [--thread-content-responsive-max-width:48rem] dotsCanvasShell__b7M4q2';
    const shell2 = document.createElement('div');
    shell2.className = 'dots-canvas-shell dots-canvas-shell-2';
    const shell3 = document.createElement('div');
    shell3.className = 'dots-canvas-shell dots-canvas-shell-3';

    // Build Dots footer container with 78px full-width opaque sibling gradient black band (sibling, not ancestor).
    const footer = document.createElement('div');
    footer.className = 'dots-footer-container';
    const siblingBand = document.createElement('div');
    siblingBand.className = 'dots-footer-gradient-backdrop dotsGradientBand_8a4c2e9f';
    const composerOuter = document.createElement('div');
    composerOuter.className = 'dots-composer-outer';
    const composerWrapper = document.createElement('div');
    composerWrapper.className = 'dots-composer-wrapper';
    composerWrapper.append(form);
    const bottomWrap = document.createElement('div');
    bottomWrap.className = 'dots-composer-bottom-wrap';
    composerOuter.append(composerWrapper, bottomWrap);
    footer.append(siblingBand, composerOuter);

    shell3.append(scroller, footer);
    shell2.append(shell3);
    shell1.append(shell2);

    // Toggleable right profile side panel reproducing horizontal shift/footprint.
    const profilePanel = document.createElement('aside');
    profilePanel.className = 'dots-profile-panel dotsProfileRail__c4D9p1';
    profilePanel.setAttribute('role', 'complementary');
    profilePanel.setAttribute('aria-label', 'Profile panel');
    profilePanel.hidden = !profileOpen;
    const panelTitle = document.createElement('h2');
    panelTitle.className = 'dots-profile-title';
    panelTitle.textContent = 'Workspace profile';
    const panelActions = document.createElement('div');
    panelActions.className = 'dots-profile-actions';
    for (const label of ['Overview', 'Files']) {
      const actionBtn = document.createElement('button');
      actionBtn.type = 'button';
      actionBtn.textContent = label;
      panelActions.append(actionBtn);
    }
    profilePanel.append(panelTitle, panelActions);

    workspace.append(shell1, profilePanel);
    dock.remove();
    composerParent.replaceWith(workspace);
    store.workspace = workspace;
    store.active = true;
  }, { enabled, profileOpen, sendDisabled });
  await settle(page);
}

/** Toggles the ChatGPT Dots right profile side panel open (`true`), closed (`false`), or inverted (omitted). */
export async function toggleChatGPTDotsProfilePanel(page, open) {
  const result = await page.evaluate(({ open, panelSelector }) => {
    const panel = document.querySelector(panelSelector);
    if (!panel) return { found: false, open: false };
    const nextOpen = typeof open === 'boolean' ? open : panel.hidden;
    panel.hidden = !nextOpen;
    return { found: true, open: nextOpen };
  }, { open, panelSelector: LIVE_SELECTORS.chatgpt.dotsProfilePanel });
  await settle(page);
  return result;
}

/**
 * Rebuilds the 2026-11-30 v0.4.7 #62 next-gen ChatGPT Home Chat variant on chatgpt-live.html (`enabled: false`
 * restores the default conversation fixture):
 * - Home State (zero turns) inside `main [class*="--thread-content-responsive-max-width"]`.
 * - Vertical flex column grandparent -> multiple `display: contents` wrappers -> vertical flex parent
 *   (no explicit `width: 100%`, relying on flex `align-items: stretch`) ->
 *   `form[data-composer-placement="home"][data-chatgpt-composer]` ->
 *   `[data-composer-layout="multiline"]` (`role="presentation"`, `position: relative; z-index: 10`) ->
 *   `[data-composer-body][data-composer-layout="multiline"]` ->
 *   `[data-composer-rows="stacked"][data-composer-footer-responsive]` (`container-type: inline-size`) with
 *   `[data-composer-leading-controls]`, main editor (no `#prompt-textarea`), `[data-composer-expansion-control]`,
 *   and `[data-composer-trailing-controls]` (including `Model Capsule`).
 * - Optionally mounts the Work dual-segment `Model Capsule`, direct-child Utility drawer (`role="group"` toolbar
 *   with clickable buttons + popup menu trigger, inner wrapper reaching up 20px so the opaque host-grey
 *   bottom-rounded `0 0 16px 16px` surface sits 4px above card border-box bottom natively / 5px under Prism's
 *   1px border), and suggestion cards below the drawer.
 */
export async function applyChatGPTNextGenHome(page, {
  enabled = true,
  withChatGPTComposerAttr = true,
  workModelCapsule = false,
  withWorkDrawer = false,
  modelName = 'GPT-6.2 Sol',
  effort = 'medium'
} = {}) {
  await page.evaluate(({ enabled, withChatGPTComposerAttr, withWorkDrawer }) => {
    const main = document.querySelector('main');
    const store = window.__prismNextGenHomeFixture || (window.__prismNextGenHomeFixture = {});

    const restore = () => {
      store.menu?.remove();
      store.menu = null;
      if (store.shell?.isConnected && store.composerParent) {
        store.shell.replaceWith(store.composerParent);
      } else if (store.shell?.isConnected) {
        store.shell.remove();
      }
      store.shell = null;
      store.active = false;
      delete window.__prismWorkDrawerEvents;
    };

    restore();
    if (!enabled || !main) return;
    const composerParent = main.querySelector('.composer-parent');
    if (!composerParent) return;
    store.composerParent = composerParent;

    const svgEl = (paths, viewBox = '0 0 24 24') => {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', viewBox);
      svg.setAttribute('aria-hidden', 'true');
      for (const spec of paths) {
        const node = document.createElementNS('http://www.w3.org/2000/svg', spec.tag);
        for (const [k, v] of Object.entries(spec.attrs)) node.setAttribute(k, v);
        svg.append(node);
      }
      return svg;
    };

    const wrapContents = (parent, count, prefix) => {
      let cur = parent;
      for (let i = 0; i < count; i++) {
        const next = document.createElement('div');
        // Non-selector hashed class token used solely to verify probe redaction never leaks hashed classes.
        next.className = `nextgen-contents-wrap ${prefix}__a1B2c${i}d9`;
        cur.append(next);
        cur = next;
      }
      return cur;
    };

    const shell = document.createElement('div');
    shell.className = 'nextgen-resp-shell [--thread-content-responsive-max-width:48rem] nextgenRespShell__q8M2z4';
    const stage = document.createElement('div');
    stage.className = 'nextgen-home-stage';

    const heading = document.createElement('h1');
    heading.className = 'nextgen-home-heading';
    heading.textContent = withWorkDrawer ? 'Work workspace' : 'What can I help with?';
    stage.append(heading);

    const column = document.createElement('div');
    column.className = 'nextgen-composer-column';
    wrapContents(stage, 5, 'stageContents').append(column);

    const flexWrap = document.createElement('div');
    flexWrap.className = 'flex flex-col nextgen-composer-flex-wrap nextgenFlexWrap__x7K9m2';
    wrapContents(column, 5, 'colContents').append(flexWrap);

    const form = document.createElement('form');
    form.setAttribute('data-composer-placement', 'home');
    if (withChatGPTComposerAttr) form.setAttribute('data-chatgpt-composer', '');
    form.setAttribute('data-type', 'unified-composer');

    const layout = document.createElement('div');
    layout.setAttribute('data-composer-layout', 'multiline');
    layout.setAttribute('data-composer-dark', 'true');
    layout.setAttribute('role', 'presentation');
    layout.className = 'nextgenCard__f4N8p2';

    const bodyShell = document.createElement('div');
    bodyShell.setAttribute('data-composer-body', '');
    bodyShell.setAttribute('data-composer-layout', 'multiline');

    const grid = document.createElement('div');
    grid.setAttribute('data-composer-rows', 'stacked');
    grid.setAttribute('data-composer-footer-responsive', '');

    const leading = document.createElement('div');
    leading.setAttribute('data-composer-leading-controls', '');
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.setAttribute('aria-label', 'Add files and more');
    addBtn.append(svgEl([{ tag: 'path', attrs: { d: 'M12 5v14M5 12h14' } }]));
    leading.append(addBtn);

    const primary = document.createElement('div');
    primary.className = 'nextgen-composer-primary';
    const editor = document.createElement('div');
    editor.setAttribute('contenteditable', 'true');
    editor.setAttribute('role', 'textbox');
    editor.setAttribute('translate', 'no');
    editor.className = 'ProseMirror';
    editor.setAttribute('data-placeholder', 'Ask anything');
    const p = document.createElement('p');
    p.setAttribute('data-placeholder', 'Ask anything');
    p.className = 'placeholder';
    const br = document.createElement('br');
    br.className = 'ProseMirror-trailingBreak';
    p.append(br);
    editor.append(p);
    primary.append(editor);

    const expansion = document.createElement('div');
    expansion.setAttribute('data-composer-expansion-control', '');

    const trailing = document.createElement('div');
    trailing.setAttribute('data-composer-trailing-controls', '');

    const modelBtn = document.createElement('button');
    modelBtn.type = 'button';
    modelBtn.setAttribute('aria-label', 'Select ChatGPT model');
    modelBtn.setAttribute('aria-haspopup', 'menu');
    modelBtn.setAttribute('data-selected-reasoning-effort', 'high');
    const tier = document.createElement('span');
    tier.textContent = 'High';
    modelBtn.append(tier, svgEl([{ tag: 'path', attrs: { d: 'm6 9 6 6 6-6' } }]));

    const dictateBtn = document.createElement('button');
    dictateBtn.type = 'button';
    dictateBtn.setAttribute('aria-label', 'Dictate');
    dictateBtn.append(svgEl([
      { tag: 'rect', attrs: { x: '9', y: '3', width: '6', height: '11', rx: '3' } },
      { tag: 'path', attrs: { d: 'M5 11a7 7 0 0 0 14 0M12 18v3' } }
    ]));

    const voiceBtn = document.createElement('button');
    voiceBtn.type = 'button';
    voiceBtn.setAttribute('aria-label', 'Start Voice');
    voiceBtn.setAttribute('data-composer-voice-start', 'true');
    voiceBtn.append(svgEl([{ tag: 'path', attrs: { d: 'M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4' } }]));

    trailing.append(modelBtn, dictateBtn, voiceBtn);
    grid.append(leading, primary, expansion, trailing);
    bodyShell.append(grid);
    layout.append(bodyShell);

    if (withWorkDrawer) {
      window.__prismWorkDrawerEvents = [];
      const drawer = document.createElement('div');
      drawer.className = 'work-utility-drawer workDrawer__k7M3p9';
      const drawerInner = document.createElement('div');
      drawerInner.className = 'work-utility-drawer-inner workDrawerInner__p2Q8w4';
      const drawerSurface = document.createElement('div');
      drawerSurface.className = 'work-utility-drawer-surface workDrawerSurface__m5R9n1';
      drawerSurface.setAttribute('role', 'group');
      drawerSurface.setAttribute('aria-label', 'Workspace tools');

      const menu = document.createElement('div');
      menu.className = 'work-utility-menu';
      menu.setAttribute('role', 'menu');
      menu.setAttribute('aria-label', 'Choose project');
      menu.hidden = true;
      for (const project of ['Project Alpha', 'Project Beta']) {
        const item = document.createElement('button');
        item.type = 'button';
        item.setAttribute('role', 'menuitem');
        item.textContent = project;
        item.addEventListener('click', () => {
          window.__prismWorkDrawerEvents.push(`menu:${project}`);
          menu.hidden = true;
          projectBtn.setAttribute('aria-expanded', 'false');
        });
        menu.append(item);
      }
      document.body.append(menu);
      store.menu = menu;

      const projectBtn = document.createElement('button');
      projectBtn.type = 'button';
      projectBtn.setAttribute('aria-haspopup', 'menu');
      projectBtn.setAttribute('aria-expanded', 'false');
      projectBtn.textContent = 'Choose project';
      projectBtn.addEventListener('click', () => {
        const opening = menu.hidden;
        if (opening) {
          const r = projectBtn.getBoundingClientRect();
          menu.style.left = `${Math.round(r.left)}px`;
          menu.style.top = `${Math.round(r.bottom + 6)}px`;
        }
        menu.hidden = !opening;
        projectBtn.setAttribute('aria-expanded', String(opening));
        window.__prismWorkDrawerEvents.push('Choose project');
      });
      drawerSurface.append(projectBtn);

      for (const label of ['Files', 'Plugins', 'Open desktop app']) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = label;
        btn.addEventListener('click', () => {
          window.__prismWorkDrawerEvents.push(label);
        });
        drawerSurface.append(btn);
      }
      drawerInner.append(drawerSurface);
      drawer.append(drawerInner);
      layout.append(drawer);

      const suggestions = document.createElement('section');
      suggestions.className = 'nextgen-home-suggestions';
      suggestions.setAttribute('aria-label', 'Suggestions');
      for (const text of ['Draft weekly summary', 'Review workspace files', 'Compare rollout notes']) {
        const card = document.createElement('div');
        card.className = 'nextgen-suggestion-card';
        card.textContent = text;
        suggestions.append(card);
      }
      stage.append(suggestions);
    }

    form.append(layout);
    flexWrap.append(form);
    shell.append(stage);
    composerParent.replaceWith(shell);
    store.shell = shell;
    store.active = true;
  }, {
    enabled,
    withChatGPTComposerAttr,
    withWorkDrawer
  });
  if (enabled && workModelCapsule) {
    await populateWorkModelCapsule(page, { modelName, effort, saveOriginal: false });
  }
  await settle(page);
}

/**
 * Rebuilds the 2026-11-30 v0.4.7 #62 ChatGPT Work Utility drawer variant on chatgpt-live.html (`enabled: false`
 * restores the default conversation fixture).
 */
export async function applyChatGPTWorkUtilityDrawer(page, { enabled = true, modelName = 'GPT-6.2 Sol', effort = 'medium' } = {}) {
  await applyChatGPTNextGenHome(page, {
    enabled,
    withChatGPTComposerAttr: true,
    workModelCapsule: true,
    withWorkDrawer: true,
    modelName,
    effort
  });
}

/**
 * Rebuilds the 2026-12-07 live Gemini `lm-input-redesign` expanded / attachment composer structure on
 * gemini-live.html (`enabled: false` restores the default single-line fixture): removes `.simplified-input-area`,
 * applies `.height-expanded-past-single-line.with-toolbox-drawer` with the native 3-column two-row grid and
 * `container-type: inline-size` on `.leading-actions-wrapper.has-model-picker`, wraps `+` inside
 * `simplified-input-menu > .simplified-input-menu-container` (plus optional `toolbox-drawer` chip), and wraps
 * `bard-mode-switcher` inside `.model-picker-container` with `.pill-ui-logo-container.under-input.gem-menu-redesign`
 * (`inset-inline-start: 0.625rem`) and `button.input-area-switch` (`margin-right: 4px`).
 */
export async function applyGeminiExpandedComposer(page, { enabled = true, withToolboxChip = false } = {}) {
  await page.evaluate(({ enabled, withToolboxChip }) => {
    const field = document.querySelector('input-area-v2 .text-input-field');
    const leading = field?.querySelector('.leading-actions-wrapper');
    const trailing = field?.querySelector('.trailing-actions-wrapper');
    const switcher = trailing?.querySelector('bard-mode-switcher');
    if (!field || !leading || !trailing || !switcher) return;

    const store = window.__prismGeminiExpandedFixture || (window.__prismGeminiExpandedFixture = {});
    const restore = () => {
      if (!store.active) return;
      store.styleEl?.remove();
      store.styleEl = null;
      if (store.addBtn && leading) {
        leading.replaceChildren(store.addBtn);
      }
      if (store.modelBtn && switcher) {
        store.modelBtn.className = store.savedModelBtnClass;
        switcher.replaceChildren(store.modelBtn);
      }
      if (store.modelPickerWrap && store.modelPickerWrap.isConnected) {
        store.modelPickerWrap.replaceWith(switcher);
      }
      field.className = store.savedFieldClass;
      leading.className = store.savedLeadingClass;
      trailing.className = store.savedTrailingClass;
      store.modelPickerWrap = null;
      store.active = false;
    };

    restore();
    if (!enabled) return;

    const addBtn = leading.querySelector('button');
    const modelBtn = switcher.querySelector('button');
    if (!addBtn || !modelBtn) return;

    store.addBtn = addBtn;
    store.modelBtn = modelBtn;
    store.savedFieldClass = field.className;
    store.savedLeadingClass = leading.className;
    store.savedTrailingClass = trailing.className;
    store.savedModelBtnClass = modelBtn.className;

    field.classList.remove('simplified-input-area');
    field.classList.add('height-expanded-past-single-line', 'with-toolbox-drawer');
    leading.classList.add('has-model-picker');
    trailing.classList.add('with-model-picker');
    modelBtn.classList.add('input-area-switch');

    const sim = document.createElement('simplified-input-menu');
    sim.className = 'simplified-input-menu';
    const simc = document.createElement('div');
    simc.className = 'simplified-input-menu-container';
    const addSpan = document.createElement('span');
    addSpan.append(addBtn);
    const drawer = document.createElement('toolbox-drawer');
    const drawerContainer = document.createElement('div');
    drawerContainer.className = 'toolbox-drawer-container';
    if (withToolboxChip) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'toolbox-drawer-item-button';
      chip.textContent = 'Deep Research';
      drawerContainer.append(chip);
    }
    drawer.append(drawerContainer);
    simc.append(addSpan, drawer);
    sim.append(simc);
    leading.replaceChildren(sim);

    const modelPickerWrap = document.createElement('div');
    modelPickerWrap.className = 'model-picker-container';
    switcher.replaceWith(modelPickerWrap);
    modelPickerWrap.append(switcher);

    const pillLogo = document.createElement('div');
    pillLogo.className = 'pill-ui-logo-container gem-menu-redesign under-input';
    pillLogo.setAttribute('role', 'group');
    pillLogo.append(modelBtn);
    switcher.replaceChildren(pillLogo);

    const styleEl = document.createElement('style');
    styleEl.textContent = `
      .text-input-field.with-toolbox-drawer:not(.simplified-input-area) {
        display: grid;
        grid-template: "file-preview file-preview file-preview" "text-input text-input text-input" "leading-actions leading-actions trailing-actions" 1fr / minmax(0px, 1fr) minmax(0px, 1fr) auto;
        column-gap: 8px;
      }
      .text-input-field.with-toolbox-drawer:not(.simplified-input-area) .leading-actions-wrapper {
        container-type: inline-size;
        display: flex;
        align-items: end;
        gap: 8px;
      }
      simplified-input-menu {
        display: block;
        min-width: 0px;
      }
      .simplified-input-menu-container {
        display: flex;
        align-items: center;
        margin-inline-start: 0.375rem;
      }
      .simplified-input-menu-container > span {
        display: flex;
        align-items: center;
      }
      toolbox-drawer {
        display: block;
        min-width: 0%;
      }
      .toolbox-drawer-container {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .toolbox-drawer-container:not(:empty) {
        margin-inline-start: 8px;
      }
      .model-picker-container {
        display: flex;
        align-items: center;
        min-width: 10px;
        min-height: 10px;
      }
      .pill-ui-logo-container.under-input.gem-menu-redesign {
        display: flex;
        flex-direction: column;
        gap: 0px;
        position: relative;
        inset-inline-start: 0.625rem;
      }
      button.input-area-switch {
        margin-right: 4px;
      }
    `;
    document.head.append(styleEl);

    store.styleEl = styleEl;
    store.modelPickerWrap = modelPickerWrap;
    store.active = true;
  }, { enabled, withToolboxChip });
  await settle(page);
}

/**
 * Rebuilds the ChatGPT Free Home single-line composer on chatgpt-live.html (`enabled: false` restores the default
 * conversation fixture): Home State (zero turns), no Model Capsule, optional empty attachment header, `+` leading,
 * `Ask ChatGPT` editor, and trailing `[Think (icon + visible label, no legacy composer-chip testid)]` + `Dictate`
 * (with `.sr-only` text) + `Start Voice` (or `Send`), plus optional second trailing chip.
 */
export async function applyChatGPTFreeComposer(page, {
  enabled = true,
  thinkLabel = 'Think',
  thinkPressed = false,
  directTextNode = false,
  extraTrailingChip = null,
  withEmptyHeader = true,
  withSendButton = false
} = {}) {
  await page.evaluate(({ enabled, thinkLabel, thinkPressed, directTextNode, extraTrailingChip, withEmptyHeader, withSendButton }) => {
    const transcript = document.querySelector('[class*="transcriptContent"]');
    const grid = document.querySelector('[class*="composerGrid"]');
    const header = grid?.querySelector('.composer-header');
    const editor = document.querySelector('#prompt-textarea');
    const trailing = grid?.querySelector('.composer-trailing');
    const store = window.__prismChatGPTFreeFixture || (window.__prismChatGPTFreeFixture = {});

    const restore = () => {
      if (store.styleEl?.isConnected) store.styleEl.remove();
      store.styleEl = null;
      if (!store.active) return;
      if (transcript && store.transcriptChildren) transcript.replaceChildren(...store.transcriptChildren);
      if (header && store.headerChildren) header.replaceChildren(...store.headerChildren);
      if (editor && store.editorPlaceholder != null) {
        editor.setAttribute('data-placeholder', store.editorPlaceholder);
        const p = editor.querySelector('p');
        if (p) p.setAttribute('data-placeholder', store.editorPlaceholder);
      }
      if (trailing && store.trailingChildren) trailing.replaceChildren(...store.trailingChildren);
      store.active = false;
    };

    restore();
    if (!enabled || !transcript || !grid || !editor || !trailing) return;

    store.transcriptChildren = [...transcript.childNodes];
    store.headerChildren = header ? [...header.childNodes] : null;
    store.editorPlaceholder = editor.getAttribute('data-placeholder');
    store.trailingChildren = [...trailing.childNodes];

    const svgEl = (paths, viewBox = '0 0 24 24') => {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', viewBox);
      svg.setAttribute('aria-hidden', 'true');
      for (const spec of paths) {
        const node = document.createElementNS('http://www.w3.org/2000/svg', spec.tag);
        for (const [k, v] of Object.entries(spec.attrs)) node.setAttribute(k, v);
        svg.append(node);
      }
      return svg;
    };

    // Home State: zero conversation turns
    transcript.replaceChildren();
    if (header && withEmptyHeader) header.replaceChildren();

    editor.setAttribute('data-placeholder', 'Ask ChatGPT');
    const placeholderP = editor.querySelector('p');
    if (placeholderP) placeholderP.setAttribute('data-placeholder', 'Ask ChatGPT');

    const makeTextBtn = (label, { pressed = null, direct = false } = {}) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'free-composer-pill';
      if (pressed !== null) btn.setAttribute('aria-pressed', String(Boolean(pressed)));
      btn.append(svgEl([
        { tag: 'circle', attrs: { cx: '12', cy: '12', r: '8' } },
        { tag: 'path', attrs: { d: 'M12 4v16' } }
      ]));
      if (direct) {
        btn.append(document.createTextNode(label));
      } else {
        const span = document.createElement('span');
        span.textContent = label;
        btn.append(span);
      }
      return btn;
    };

    const thinkBtn = makeTextBtn(thinkLabel, { pressed: thinkPressed, direct: directTextNode });
    const dictateBtn = document.createElement('button');
    dictateBtn.type = 'button';
    dictateBtn.setAttribute('aria-label', 'Dictate');
    dictateBtn.append(
      svgEl([
        { tag: 'rect', attrs: { x: '9', y: '3', width: '6', height: '11', rx: '3' } },
        { tag: 'path', attrs: { d: 'M5 11a7 7 0 0 0 14 0M12 18v3' } }
      ]),
      (() => {
        const sr = document.createElement('span');
        sr.className = 'sr-only';
        sr.textContent = 'Dictate';
        return sr;
      })()
    );

    const rightBtn = document.createElement('button');
    rightBtn.type = 'button';
    if (withSendButton) {
      rightBtn.setAttribute('data-testid', 'send-button');
      rightBtn.setAttribute('aria-label', 'Send prompt');
      rightBtn.append(svgEl([{ tag: 'path', attrs: { d: 'M12 19V5m0 0-6 6m6-6 6 6' } }]));
    } else {
      rightBtn.setAttribute('aria-label', 'Start Voice');
      rightBtn.setAttribute('data-composer-voice-start', 'true');
      rightBtn.append(svgEl([{ tag: 'path', attrs: { d: 'M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4' } }]));
    }

    const trailingItems = [thinkBtn];
    if (extraTrailingChip) trailingItems.push(makeTextBtn(extraTrailingChip));
    trailingItems.push(dictateBtn, rightBtn);
    trailing.replaceChildren(...trailingItems);

    const styleEl = document.createElement('style');
    styleEl.textContent = `
      .composer-trailing .free-composer-pill {
        width: auto;
        min-width: 0;
        height: 36px;
        padding: 0 10px;
        gap: 6px;
        white-space: nowrap;
        border-radius: 9999px;
        color: var(--text-secondary);
        font-size: 14px;
        line-height: 20px;
      }
      .composer-trailing .free-composer-pill[aria-pressed="true"] {
        background: rgba(59, 130, 246, 0.18);
        color: #60a5fa;
      }
    `;
    document.head.append(styleEl);

    store.styleEl = styleEl;
    store.active = true;
  }, { enabled, thinkLabel, thinkPressed, directTextNode, extraTrailingChip, withEmptyHeader, withSendButton });
  await settle(page);
}

/** Sample regions around the Dots Composer Surface for pixel verification of the 78px opaque sibling band & canvas shells. */
export async function dotsRegions(page) {
  return page.evaluate(({ composerSel, backdropSel, mainSel }) => {
    const box = node => { const r = node.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
    const composer = box(document.querySelector(composerSel));
    const backdrop = box(document.querySelector(backdropSel));
    const main = box(document.querySelector(mainSel));
    const x = Math.max(main.left + 16, composer.left - 48);
    const width = Math.min(24, Math.max(8, composer.left - 8 - x));
    const belowGap = backdrop.bottom - composer.bottom;
    const belowHeight = Math.min(10, Math.max(2, Math.floor(belowGap - 4)));
    return {
      composer, backdrop, main,
      left: { x, y: Math.round(composer.bottom - 10), width, height: 6 },
      below: { x: Math.round(composer.left + 24), y: Math.round(composer.bottom + 3), width: 24, height: belowHeight },
      above: { x, y: Math.round(backdrop.top - 36), width, height: 8 }
    };
  }, {
    composerSel: LIVE_SELECTORS.chatgpt.composer,
    backdropSel: LIVE_SELECTORS.chatgpt.dotsFooterBackdrop,
    mainSel: LIVE_SELECTORS.chatgpt.main
  });
}

/**
 * Runs `body({ page, context, errors })` on a live fixture and always closes the context. `suite` is the shared
 * live-fixture bundle from browser-smoke.mjs ({ browser, engine, interceptFixtures, fixtureBridge, styles,
 * scripts, artifacts }); without a fixtureBridge the page runs bare (native baselines). Page errors collect
 * in `errors`; a failure saves `<engine>-<failure>.png` before rethrowing.
 */
export async function onLiveFixture(suite, host, { failure, initial, colorScheme, mainWidth } = {}, body) {
  const { browser, engine, interceptFixtures, fixtureBridge, artifacts } = suite;
  const initScript = fixtureBridge ? [fixtureBridge, { kind: engine === 'firefox' ? 'firefox' : 'chrome', initial }] : undefined;
  const { context, page } = await openLiveFixture(browser, host, { interceptFixtures, colorScheme, mainWidth, initScript });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    return await body({ page, context, errors });
  } catch (error) {
    if (!page.isClosed()) await page.screenshot({ path: path.join(artifacts, `${engine}-${failure}.png`) }).catch(() => {});
    throw error;
  } finally { await context.close(); }
}

/** Injects the extension styles and scripts (as the content script would) and waits for the runtime. */
export async function injectExtension(page, { styles, stylesByHost, scripts }, { waitFor } = {}) {
  const host = page.url().includes('gemini.google.com') ? 'gemini' : 'chatgpt';
  const hostStyles = stylesByHost?.[host] || styles;
  // Mirror manifest.json: document_start styles (prism-tokens, common, host-*) load ahead of host
  // <style> tags (including host @layer components); document_idle styles (temml-local.css) append after.
  const startCount = hostStyles.length > 1 ? hostStyles.length - 1 : hostStyles.length;
  const startStyles = hostStyles.slice(0, startCount);
  const idleStyles = hostStyles.slice(startCount);
  if (startStyles.length) {
    await page.evaluate(cssList => {
      const head = document.head || document.documentElement;
      const anchor = head.firstChild;
      for (const content of cssList) {
        const style = document.createElement('style');
        style.textContent = content;
        head.insertBefore(style, anchor);
      }
    }, startStyles);
  }
  for (const content of idleStyles) await page.addStyleTag({ content });
  for (const content of scripts) await page.addScriptTag({ content });
  await page.waitForFunction(() => window.ObsidianPrismRuntime?.diagnostics().enabled);
  if (waitFor) await page.waitForSelector(waitFor);
}

/** Patches the stored config through the fixture bridge; with `ready`, waits for it and for a painted frame. */
export async function patchConfig(page, values, ready) {
  await page.evaluate(patch => __prismFixture.patch(patch), values);
  if (ready) {
    await page.waitForFunction(ready);
    await settle(page);
  }
}

const near = (actual, expected, tolerance, label) => assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: expected ${expected}±${tolerance}, got ${actual}`);
const normalize = value => String(value).replace(/\s+/g, ' ').trim();

async function assertNativeWidths(page, host, mainWidth) {
  const s = LIVE_SELECTORS[host], base = NATIVE_BASELINES[host];
  const label = `${host} native @main ${mainWidth}`;
  const paragraph = await paragraphWidth(page, s.paragraph);
  if (host === 'chatgpt') {
    const column = await page.locator(s.column).evaluate(node => node.getBoundingClientRect().width);
    near(column, base.column, 0.5, `${label} transcript column`);
    near(paragraph.box, base.paragraph, 0.5, `${label} paragraph box`);
    const composerCol = await page.locator(s.composerColumn).evaluate(node => ({
      width: node.getBoundingClientRect().width,
      hasLiteralToken: [...node.classList].some(token => token.includes('--thread-content-max-width')),
      inheritedVar: getComputedStyle(node).getPropertyValue('--thread-content-max-width').trim()
    }));
    assert.equal(composerCol.hasLiteralToken, false, `${label}: composer column has no literal --thread-content-max-width class token`);
    assert.equal(composerCol.inheritedVar, base.threadVariable, `${label}: composer column inherits ${base.threadVariable}`);
    near(composerCol.width, base.column, 0.5, `${label} composer column`);
    const composerWidth = await page.locator(s.composer).evaluate(node => node.getBoundingClientRect().width);
    near(composerWidth, base.paragraph, 0.5, `${label} composer`);
  } else {
    near(paragraph.box, base.block, 0.5, `${label} paragraph box`);
    const blocks = await page.locator(`${s.assistant} > *`).evaluateAll(nodes => nodes.map(node => {
      const box = getComputedStyle(node).display === 'inline' && node.firstElementChild ? node.firstElementChild : node;
      return { tag: node.localName, width: box.getBoundingClientRect().width };
    }));
    assert.ok(blocks.length >= 8, `${label}: markdown has headings, lists, quote, table and code blocks`);
    for (const block of blocks) assert.ok(block.width <= base.block + 0.5, `${label}: ${block.tag} block (${block.width}) is capped at ${base.block}px`);
    near(await page.locator(s.column).first().evaluate(node => node.getBoundingClientRect().width), base.userQuery, 0.5, `${label} user-query`);
    near(await page.locator(s.inputAreaContainer).evaluate(node => node.getBoundingClientRect().width), base.inputArea, 0.5, `${label} input area`);
  }
  assert.ok(paragraph.text > paragraph.box * 0.8 && paragraph.text <= paragraph.box + 0.5, `${label}: long paragraph wraps across its rendered width (${paragraph.text}/${paragraph.box})`);
  return paragraph.box;
}

async function assertNativeComposer(page, host) {
  const s = LIVE_SELECTORS[host], base = NATIVE_BASELINES[host];
  const grid = await page.locator(s.composerGrid).evaluate(node => {
    const style = getComputedStyle(node);
    return { display: style.display, columns: style.gridTemplateColumns, areas: style.gridTemplateAreas };
  });
  assert.equal(grid.display, 'grid', `${host}: native composer row is a grid`);
  if (host === 'chatgpt') {
    const tracks = grid.columns.split(' ');
    assert.equal(tracks.length, 3, `chatgpt: composer grid has three columns, got "${grid.columns}"`);
    assert.equal(tracks[0], base.gridFirstColumn, 'chatgpt: leading column is 36px');
  } else {
    assert.equal(normalize(grid.areas), base.gridAreas, 'gemini: composer grid areas');
  }
  const geometry = await controlGeometry(page, s.composerGrid, { editor: s.editor, add: s.add, model: s.model });
  const { editor, add, model } = geometry.controls;
  assert.ok(editor && add && model, `${host}: editor, add and model controls exist`);
  near(add.centerY, editor.centerY, 10, `${host}: native single-row add button shares the editor row`);
  near(model.centerY, editor.centerY, 10, `${host}: native single-row model button shares the editor row`);
  assert.ok(add.right <= editor.left + 0.5 && editor.right <= model.left + 0.5, `${host}: native order is add | editor | model`);
  assert.equal(await page.locator(s.attachment).count(), 1, `${host}: attachment preview chip inside the composer grid`);
}

async function assertNativeBelowComposer(page, host) {
  const s = LIVE_SELECTORS[host];
  const below = await sampleBelow(page, s.composer, { offsetX: 6, offsetY: 6 });
  if (host === 'gemini') {
    const layer = await page.locator(s.inputGradient).evaluate((node, { mainSel, areaSel }) => {
      const style = getComputedStyle(node);
      const before = getComputedStyle(node, '::before');
      const after = getComputedStyle(node, '::after');
      const rect = node.getBoundingClientRect();
      const mainRect = document.querySelector(mainSel).getBoundingClientRect();
      const areaRect = document.querySelector(areaSel).getBoundingClientRect();
      return {
        classes: [...node.classList],
        position: style.position,
        image: style.backgroundImage,
        beforeImage: before.backgroundImage,
        afterBg: after.backgroundColor,
        height: rect.height,
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
        mainWidth: mainRect.width,
        leftWing: areaRect.left - rect.left,
        rightWing: rect.right - areaRect.right,
        leftSample: { x: Math.round(rect.left + (areaRect.left - rect.left) / 2) - 8, y: Math.round(areaRect.top + areaRect.height / 2) - 4, width: 16, height: 8 },
        rightSample: { x: Math.round(areaRect.right + (rect.right - areaRect.right) / 2) - 8, y: Math.round(areaRect.top + areaRect.height / 2) - 4, width: 16, height: 8 },
        aboveSample: { x: Math.round(rect.left + (areaRect.left - rect.left) / 2) - 8, y: Math.round(rect.top - 28), width: 16, height: 8 }
      };
    }, { mainSel: s.main, areaSel: s.inputAreaContainer });
    assert.ok(
      layer.classes.includes('input-gradient-overlay') && layer.classes.includes('edge-to-edge'),
      `gemini: native input-container reproduces full-width edge-to-edge gradient overlay classes (${layer.classes.join(' ')})`
    );
    assert.equal(layer.position, 'absolute', 'gemini: native input gradient is absolutely positioned');
    assert.match(layer.image, /linear-gradient/, 'gemini: native input layer paints a gradient');
    assert.match(layer.beforeImage, /linear-gradient/, 'gemini: native input layer ::before paints a gradient');
    assert.equal(layer.afterBg, 'rgb(19, 19, 20)', 'gemini: native input layer ::after paints near-black base');
    // ~133px without attachments (probe); the fixture's attachment row makes it taller.
    assert.ok(layer.height >= NATIVE_BASELINES.gemini.gradientHeight - 2, `gemini: native input gradient is at least ~133px tall, got ${layer.height}`);
    near(layer.width, layer.mainWidth, 1, 'gemini: edge-to-edge input-container spans full chat-window width');
    assert.ok(layer.leftWing >= 200 && layer.rightWing >= 200, `gemini: narrow 660px input area leaves wide left/right wings (${layer.leftWing}/${layer.rightWing}px)`);
    const { r, g, b, a } = below.pixel;
    assert.ok(a === 255 && Math.max(r, g, b) <= 32, `gemini: native paint below the composer is opaque near-black, got rgba(${r},${g},${b},${a})`);

    // Prove without extension that the native dark gradient band occludes both left/right wings and below the composer.
    await page.locator(s.main).evaluate((main, top) => {
      const probe = document.createElement('div');
      probe.id = 'prism-native-wing-probe';
      probe.style.cssText = `position:fixed;left:0;right:0;top:${Math.round(top - 48)}px;bottom:0;z-index:0;pointer-events:none;background:#ffffff`;
      main.prepend(probe);
    }, layer.top);
    try {
      await settle(page);
      const aboveMean = (await regionStats(page, layer.aboveSample)).mean;
      const leftMean = (await regionStats(page, layer.leftSample)).mean;
      const rightMean = (await regionStats(page, layer.rightSample)).mean;
      const belowProbe = await sampleBelow(page, s.composer, { offsetX: 6, offsetY: 6 });
      assert.ok(Math.min(aboveMean.r, aboveMean.g, aboveMean.b) >= 245, `gemini native probe above input-container stays unoccluded (${JSON.stringify(aboveMean)})`);
      for (const [wingName, mean] of [['left wing', leftMean], ['right wing', rightMean]]) {
        assert.ok(Math.max(mean.r, mean.g, mean.b) <= 32, `gemini native ${wingName} paints opaque dark gradient band (${JSON.stringify(mean)})`);
      }
      assert.ok(Math.max(belowProbe.pixel.r, belowProbe.pixel.g, belowProbe.pixel.b) <= 32, `gemini native below composer paints opaque dark gradient band (${JSON.stringify(belowProbe.pixel)})`);
    } finally {
      await page.evaluate(() => document.getElementById('prism-native-wing-probe')?.remove());
      await settle(page);
    }
  } else {
    const dock = await page.evaluate(({ bottomDock, scroller, composer, belowSpacer }) => {
      const dockNode = document.querySelector(bottomDock);
      const scrollerNode = document.querySelector(scroller);
      const composerNode = document.querySelector(composer);
      const spacerNode = document.querySelector(belowSpacer);
      const dockStyle = getComputedStyle(dockNode);
      const before = getComputedStyle(dockNode, '::before');
      const dockRect = dockNode.getBoundingClientRect();
      const scrollerRect = scrollerNode.getBoundingClientRect();
      const composerRect = composerNode.getBoundingClientRect();
      const spacerRect = spacerNode?.getBoundingClientRect();
      return {
        position: dockStyle.position,
        backgroundColor: dockStyle.backgroundColor,
        dockTop: dockRect.top,
        scrollerBottom: scrollerRect.bottom,
        beforeContent: before.content,
        beforeImage: before.backgroundImage,
        beforeMask: before.maskImage || 'none',
        beforeWebkitMask: before.webkitMaskImage || 'none',
        bottomGap: window.innerHeight - composerRect.bottom,
        spacerHeight: spacerRect ? spacerRect.height : 0
      };
    }, { bottomDock: s.bottomDock, scroller: s.scroller, composer: s.composer, belowSpacer: s.belowSpacer });
    assert.equal(dock.position, 'relative', 'chatgpt: bottom dock sits in normal flex flow');
    assert.ok(dock.dockTop >= dock.scrollerBottom - 1, `chatgpt: bottom dock (${dock.dockTop}) follows scroller (${dock.scrollerBottom})`);
    assert.ok(dock.backgroundColor && !/rgba\(0, 0, 0, 0\)|transparent/.test(dock.backgroundColor), `chatgpt: bottom dock paints an opaque backdrop (${dock.backgroundColor})`);
    assert.ok(dock.beforeContent && dock.beforeContent !== 'none', 'chatgpt: bottom dock paints a ::before fade');
    assert.match(dock.beforeImage, /linear-gradient/, 'chatgpt: bottom dock ::before paints a gradient');
    assert.ok(/linear-gradient/.test(dock.beforeMask) || /linear-gradient/.test(dock.beforeWebkitMask), 'chatgpt: bottom dock ::before carries a fade mask');
    assert.ok(dock.bottomGap >= 58, `chatgpt: native bottom gap below ComposerLayoutRoot is >= 58px, got ${dock.bottomGap}`);
    assert.ok(dock.spacerHeight >= 20, `chatgpt: native spacer below composer form is visible (${dock.spacerHeight}px)`);
    const { r, g, b, a } = below.pixel;
    const [er, eg, eb] = dock.backgroundColor.match(/\d+/g).map(Number);
    assert.ok(a === 255 && Math.abs(r - er) <= 2 && Math.abs(g - eg) <= 2 && Math.abs(b - eb) <= 2, `chatgpt: below-composer pixel matches opaque dock surface (${dock.backgroundColor}, got rgba(${r},${g},${b},${a}))`);
  }
  const corner = await page.locator(s.cornerFloat).evaluate(node => {
    const style = getComputedStyle(node);
    const r = node.getBoundingClientRect();
    return {
      position: style.position,
      display: style.display,
      visibility: style.visibility,
      opacity: parseFloat(style.opacity),
      width: r.width,
      height: r.height,
      rightGap: window.innerWidth - r.right,
      bottomGap: window.innerHeight - r.bottom
    };
  });
  assert.equal(corner.position, 'fixed', `${host}: corner float button uses fixed positioning`);
  assert.ok(corner.display !== 'none' && corner.visibility === 'visible' && corner.opacity > 0 && corner.width > 0 && corner.height > 0, `${host}: corner float button is visible`);
  assert.ok(corner.rightGap >= 0 && corner.rightGap <= 64 && corner.bottomGap >= 0 && corner.bottomGap <= 64, `${host}: corner float button sits in bottom-right corner`);
}

async function assertNativeHeadings(page, host) {
  const styles = await headingStyles(page, LIVE_SELECTORS[host].assistant);
  for (const tag of ['h1', 'h2', 'h3', 'h4']) assert.ok(styles[tag], `${host}: fixture has an ${tag}`);
  for (const tag of ['h2', 'h3']) {
    assert.equal(styles[tag].fontSize, NATIVE_BASELINES[host][tag].fontSize, `${host} native ${tag} size`);
    assert.equal(styles[tag].fontWeight, NATIVE_BASELINES[host][tag].fontWeight, `${host} native ${tag} weight`);
  }
}

/** Text (>= 6 chars, typed draft included) and session/message ids on the page that the probe must never emit. */
function probeSecrets(page) {
  return page.evaluate(() => {
    const texts = new Set();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.nodeValue.trim();
      if (text.length >= 6 && !node.parentElement.closest('style,script')) texts.add(text);
    }
    const ids = new Set();
    for (const element of document.querySelectorAll('*')) {
      for (const name of element.getAttributeNames()) {
        const value = element.getAttribute(name);
        if (name === 'id' && /\d{3,}/.test(value)) ids.add(value);
        for (const match of value.matchAll(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\b[rc]_[0-9a-f]{8,}\b/gi)) ids.add(match[0]);
      }
      for (const name of ['aria-label', 'title', 'placeholder', 'data-placeholder', 'alt']) if (element.getAttribute(name)?.length >= 6) texts.add(element.getAttribute(name));
    }
    return { texts: [...texts], ids: [...ids] };
  });
}

async function assertProbePrivacy(page, host, probeSource) {
  const s = LIVE_SELECTORS[host];
  const canary = 'PRISM-CANARY-DRAFT-7351';
  await page.locator(s.editor).click();
  await page.keyboard.type(canary);
  const secrets = await probeSecrets(page);
  assert.ok(secrets.texts.some(text => text.includes(canary)), 'canary draft was typed into the native editor');
  assert.ok(secrets.texts.includes('Help and shortcuts'), `${host}: corner float aria-label is included in privacy checks`);
  assert.ok(secrets.ids.length >= 3, `${host}: fixture carries session/message ids to redact`);
  const result = await page.evaluate(source => (0, eval)(source), probeSource);
  const json = JSON.stringify(result);
  assert.equal(result.site, host);
  for (const text of secrets.texts) assert.equal(json.includes(text), false, `${host}: probe output leaked text "${text.slice(0, 40)}"`);
  for (const id of secrets.ids) assert.equal(json.includes(id), false, `${host}: probe output leaked id "${id}"`);
  assert.equal(json.includes('prism-live-fixture'), false, `${host}: probe output omits the page path`);
  // The probe reproduces the recorded live facts on the fixture.
  const first = name => result.targets[name]?.samples?.[0];
  if (host === 'chatgpt') {
    const keys = result.targets.searchUnits.samples.map(sample => sample.data['data-content-search-unit-key']);
    assert.ok(keys.some(key => /^\[id\]:\d+:user$/.test(key)) && keys.some(key => /^\[id\]:\d+:assistant$/.test(key)), `chatgpt: ids are redacted while the role suffix survives (${keys})`);
    assert.equal(first('turns').data['data-turn-key'], '[id]', 'chatgpt: turn keys are redacted');
    assert.equal(first('transcript').style['--thread-content-max-width'], '48rem');
    assert.ok(result.targets.composerGrids.samples.some(sample => sample.style.gridTemplateColumns.startsWith('36px ')), 'chatgpt: probe sees the 36px composer grid');
    assert.equal(first('composerLayout').data['data-composer-layout'], 'single-line');
    assert.equal(result.targets.legacyTurns.count, 0, 'chatgpt: no legacy turn markers in the live fixture');
    assert.ok(result.targets.composerAncestors.samples.length >= 8, `chatgpt: composerAncestors captures deep ancestor chain (got ${result.targets.composerAncestors.samples.length})`);
    assert.ok(result.targets.composerAncestors.samples.some(sample => sample.classes.includes('page')), 'chatgpt: composerAncestors captures .page');
    assert.ok(result.targets.composerAncestors.samples.some(sample => sample.tag === 'body'), 'chatgpt: composerAncestors captures body');
    const dockSample = result.targets.composerAncestors.samples.find(sample => sample.classes.includes('content-fade_b9xk'));
    assert.ok(dockSample, 'chatgpt: composerAncestors captures #thread-bottom-container');
    assert.equal(dockSample.style.position, 'relative');
    assert.ok(!/rgba\(0, 0, 0, 0\)|transparent/.test(dockSample.style.backgroundColor), 'chatgpt: bottom dock reports opaque background');
    assert.equal(dockSample.pseudos?.before?.hasContent, true, 'chatgpt: bottom dock ::before pseudo is captured');
    assert.match(dockSample.pseudos.before.backgroundImage, /linear-gradient/);
    assert.ok(/linear-gradient/.test(dockSample.pseudos.before.maskImage || '') || /linear-gradient/.test(dockSample.pseudos.before.webkitMaskImage || ''), 'chatgpt: bottom dock ::before mask is captured');
    const colSample = result.targets.composerAncestors.samples.find(sample => sample.classes.includes('composer-column'));
    assert.ok(colSample, 'chatgpt: composerAncestors captures .composer-column');
    assert.equal(colSample.classes.some(token => token.includes('--thread-content-max-width')), false);
    assert.equal(colSample.style['--thread-content-max-width'], '48rem');
    const mainSample = result.targets.composerAncestors.samples.find(sample => sample.tag === 'main');
    assert.equal(mainSample?.style['--thread-content-max-width'], '48rem', 'chatgpt: main ancestor defines --thread-content-max-width');
    assert.equal(result.targets.composerSiblings.count, 2, 'chatgpt: composerSiblings captures spacer and disclaimer');
    const [spacer, disclaimer] = result.targets.composerSiblings.samples;
    assert.ok(spacer.classes.includes('composer-below-spacer') && spacer.childCount === 0 && spacer.hasInteractive === false && spacer.rect.height >= 20, 'chatgpt: empty below-composer spacer captured');
    assert.ok(disclaimer.classes.includes('disclaimer_v7rk') && disclaimer.hasInteractive === false && disclaimer.style.minHeight === '44px' && disclaimer.rect.height >= 44, 'chatgpt: disclaimer sibling captured');
    assert.equal(result.targets.cornerFloats.count, 1, 'chatgpt: cornerFloats captures the host corner help button');
    assert.ok(result.targets.cornerFloats.samples[0].classes.includes('host-corner-help') && result.targets.cornerFloats.samples[0].style.position === 'fixed' && result.targets.cornerFloats.samples[0].hasAriaLabel === true);
    assert.ok(result.targets.userBubbleAncestors.samples.length >= 4, `chatgpt: userBubbleAncestors captures ancestor chain (got ${result.targets.userBubbleAncestors.samples.length})`);
    assert.ok(result.targets.userBubbleAncestors.samples.some(sample => sample.classes.includes('user-turn')), 'chatgpt: userBubbleAncestors captures .user-turn');
    assert.ok(result.targets.userBubbleAncestors.samples.some(sample => sample.data['data-turn-key'] === '[id]'), 'chatgpt: userBubbleAncestors captures [data-turn-key]');
    const bubbleTranscript = result.targets.userBubbleAncestors.samples.find(sample => sample.classes.some(token => token.startsWith('transcriptContent')));
    assert.ok(bubbleTranscript, 'chatgpt: userBubbleAncestors captures transcriptContent');
    assert.equal(bubbleTranscript.style['--thread-content-max-width'], '48rem');
    assert.equal(bubbleTranscript.style['--user-chat-width'], '70%');
    assert.ok(result.targets.sidebarActive.count >= 2, `chatgpt: sidebarActive captures active rail/row items (got ${result.targets.sidebarActive.count})`);
    assert.ok(result.targets.sidebarActive.samples.some(sample => sample.role === 'group' && sample.rect.height === 36), 'chatgpt: sidebarActive captures 36px active row');
  } else {
    assert.equal(result.targets.sidebarActive.count, 1, 'gemini: sidebarActive captures the active conversation row');
    assert.equal(first('sidebarActive').tag, 'a');
    assert.equal(first('sidebarActive').pseudos?.before?.hasContent, true, 'gemini: sidebarActive captures host state-layer ::before');
    assert.equal(first('markdownBlocks').style.maxWidth, '708px');
    assert.equal(normalize(first('textInputField').style.gridTemplateAreas), NATIVE_BASELINES.gemini.gridAreas);
    assert.equal(first('inputContainer').style.position, 'absolute');
    assert.equal(first('inputContainer').style.minHeight, '133px');
    assert.ok(result.targets.inputAncestors.samples.length >= 5, `gemini: inputAncestors captures deep ancestor chain (got ${result.targets.inputAncestors.samples.length})`);
    assert.ok(result.targets.userBubbleAncestors.samples.length >= 4, `gemini: userBubbleAncestors captures ancestor chain (got ${result.targets.userBubbleAncestors.samples.length})`);
    assert.ok(result.targets.userBubbleAncestors.samples.some(sample => sample.tag === 'user-query'), 'gemini: userBubbleAncestors captures user-query');
    assert.ok(result.targets.userBubbleAncestors.samples.some(sample => sample.classes.includes('user-query-container')), 'gemini: userBubbleAncestors captures .user-query-container');
    assert.ok(result.targets.userBubbleAncestors.samples.some(sample => sample.tag === 'chat-window' && sample.style['--bard-chat-window-content-width-default'] === '744px' && sample.style['--bard-chat-window-content-width'] === '708px'), 'gemini: userBubbleAncestors captures chat-window width vars');
    assert.ok(result.targets.userQueryText.count >= 2, 'gemini: userQueryText captures query text containers');
    assert.ok(result.targets.userQueryText.samples.some(sample => sample.classes.includes('query-text')), 'gemini: userQueryText captures .query-text');
    assert.ok(result.targets.userQueryText.samples.some(sample => sample.classes.includes('query-text-line')), 'gemini: userQueryText captures .query-text-line');
    assert.ok(result.targets.inputAreaChildren.count >= 2, 'gemini: inputAreaChildren captures input-area children');
    assert.ok(result.targets.inputAreaChildren.samples.some(sample => sample.tag === 'input-area-v2'), 'gemini: inputAreaChildren captures input-area-v2');
    assert.ok(result.targets.inputAreaChildren.samples.some(sample => sample.classes.includes('text-input-field')), 'gemini: inputAreaChildren captures .text-input-field');
    const weights = Object.fromEntries(result.targets.headings.samples.map(sample => [sample.tag, Number(sample.style.fontWeight)]));
    assert.equal(weights.h2, 380);
    assert.equal(weights.h3, 470);
    assert.equal(result.targets.inputSiblings.count, 1, 'gemini: inputSiblings captures disclaimer');
    assert.equal(result.targets.inputSiblings.samples[0].tag, 'hallucination-disclaimer');
    assert.equal(result.targets.inputSiblings.samples[0].hasInteractive, false);
    assert.equal(result.targets.cornerFloats.count, 1, 'gemini: cornerFloats captures the host corner help button');
    assert.ok(result.targets.cornerFloats.samples[0].classes.includes('host-corner-help') && result.targets.cornerFloats.samples[0].style.position === 'fixed' && result.targets.cornerFloats.samples[0].hasAriaLabel === true);
  }
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
  await page.keyboard.press('Backspace');
  return result;
}

const nearRgb = (pixel, target, tolerance, label) => {
  assert.equal(pixel.a, 255, `${label}: expected opaque pixel, got alpha=${pixel.a}`);
  assert.ok(
    Math.abs(pixel.r - target[0]) <= tolerance && Math.abs(pixel.g - target[1]) <= tolerance && Math.abs(pixel.b - target[2]) <= tolerance,
    `${label}: expected rgb(${target.join(',')})±${tolerance}, got rgba(${pixel.r},${pixel.g},${pixel.b},${pixel.a})`
  );
};

async function checkChatGPTBottomVariantBaselines(suite) {
  const { engine, probeSource } = suite;
  await onLiveFixture({ ...suite, fixtureBridge: undefined }, 'chatgpt', { failure: 'chatgpt-bottom-variant-failure' }, async ({ page, errors }) => {
    await applyChatGPTBottomVariants(page, {
      containerFadeAfter: true,
      overlayHostAfter: true,
      sharpEdgeShadow: true,
      outerSpacersAndVtDisclaimer: true
    });
    await page.locator(LIVE_SELECTORS.chatgpt.scroller).evaluate(node => { node.scrollTop = node.scrollHeight; });
    await settle(page);

    const result = await assertProbePrivacy(page, 'chatgpt', probeSource);

    const fadeContainer = result.targets.contentFades.samples.find(s => s.classes.includes('content-fade-container'));
    assert.ok(fadeContainer, 'chatgpt variant: contentFades captures .content-fade-container');
    assert.ok(fadeContainer.children.includes('button.scroll-to-bottom-btn'), 'chatgpt variant: .content-fade-container is non-empty');
    assert.equal(fadeContainer.pseudos?.after?.hasContent, true, 'chatgpt variant: .content-fade-container::after captured');
    assert.match(fadeContainer.pseudos.after.backgroundImage, /linear-gradient/);
    assert.ok(/linear-gradient/.test(fadeContainer.pseudos.after.maskImage || '') || /linear-gradient/.test(fadeContainer.pseudos.after.webkitMaskImage || ''), 'chatgpt variant: .content-fade-container::after mask captured');

    const dockSample = result.targets.composerAncestors.samples.find(s => s.classes.includes('content-fade_b9xk'));
    assert.equal(dockSample.pseudos?.after?.hasContent, true, 'chatgpt variant: host dock ::after captured');
    assert.match(dockSample.pseudos.after.backgroundImage, /linear-gradient/);
    assert.match(dockSample.pseudos.after.boxShadow, /43, 39, 56/);
    assert.match(dockSample.style.boxShadow, /43, 39, 56/);
    assert.match(dockSample.style['--sharp-edge-bottom-shadow'], /#2b2738/i);
    assert.equal(dockSample.style['--sharp-edge-bottom-shadow-placeholder-content'], '[text]');
    assert.equal(dockSample.style['--sharp-edge-top-shadow'], '0 2px 0 0 #2b2738');
    assert.ok(dockSample.style['--composer-surface-primary'], 'chatgpt variant: --composer-surface-primary collected');
    assert.ok(dockSample.rect.viewportBottomOffset >= 50, `chatgpt variant: dock lifted above viewport bottom (${dockSample.rect.viewportBottomOffset}px)`);

    assert.equal(result.targets.dockSiblings.count, 2, 'chatgpt variant: dockSiblings captures external spacer and disclaimer');
    const [outerSpacer, outerDisclaimer] = result.targets.dockSiblings.samples;
    assert.ok(outerSpacer.classes.includes('dock-outer-spacer') && outerSpacer.childCount === 0 && outerSpacer.rect.height >= 24, 'chatgpt variant: external empty spacer captured');
    assert.ok(outerDisclaimer.classes.includes('disclaimer-outer-wrap') && parseFloat(outerDisclaimer.style.marginTop) < 0 && outerDisclaimer.rect.height >= 36, 'chatgpt variant: external negative-margin disclaimer captured');
    const supportsVt = await page.evaluate(() => typeof CSS !== 'undefined' && CSS.supports('view-transition-name', 'disclaimer-shell'));
    if (supportsVt) assert.equal(outerDisclaimer.style.viewTransitionName, 'disclaimer-shell', 'chatgpt variant: viewTransitionName captured');
    assert.ok(result.targets.disclaimerShells.samples.some(s => s.classes.includes('disclaimer-outer-wrap')), 'chatgpt variant: disclaimerShells captures .disclaimer-outer-wrap');

    assert.ok(result.bottomOffsets.dockBottomOffset >= 50, `chatgpt variant: dockBottomOffset >= 50 (got ${result.bottomOffsets.dockBottomOffset})`);
    assert.ok(result.bottomOffsets.composerBottomOffset >= 115, `chatgpt variant: composerBottomOffset >= 115 (got ${result.bottomOffsets.composerBottomOffset})`);

    const belowComposer = await sampleBelow(page, LIVE_SELECTORS.chatgpt.composer, { offsetX: 6, offsetY: 6 });
    nearRgb(belowComposer.pixel, [45, 42, 58], 4, `${engine} chatgpt variant below composer band`);

    const belowDock = await sampleBelow(page, LIVE_SELECTORS.chatgpt.bottomDock, { offsetX: 6, offsetY: 6 });
    nearRgb(belowDock.pixel, [43, 39, 56], 3, `${engine} chatgpt variant sharp-edge bottom shadow`);

    // Verify containerFadeAfter and sharpEdgeShadow also reproduce independently when overlayHostAfter is off.
    await applyChatGPTBottomVariants(page, { containerFadeAfter: true, outerSpacersAndVtDisclaimer: true });
    const belowFadeOnly = await sampleBelow(page, LIVE_SELECTORS.chatgpt.composer, { offsetX: 6, offsetY: 6 });
    nearRgb(belowFadeOnly.pixel, [45, 42, 58], 4, `${engine} chatgpt containerFadeAfter-only band`);

    await applyChatGPTBottomVariants(page, { sharpEdgeShadow: true, outerSpacersAndVtDisclaimer: true });
    const belowShadowOnly = await sampleBelow(page, LIVE_SELECTORS.chatgpt.composer, { offsetX: 6, offsetY: 6 });
    nearRgb(belowShadowOnly.pixel, [43, 39, 56], 3, `${engine} chatgpt sharpEdgeShadow-only band`);

    await applyChatGPTBottomVariants(page, { stickyInScroller: true, overlayHostAfter: true });
    const stickyState = await page.locator(LIVE_SELECTORS.chatgpt.bottomDock).evaluate(node => ({
      inScroller: Boolean(node.closest('[data-prism-test-scroller]')),
      position: getComputedStyle(node).position
    }));
    assert.deepEqual(stickyState, { inScroller: true, position: 'sticky' }, 'chatgpt variant: stickyInScroller moves dock into scroller');

    await applyChatGPTBottomVariants(page, {});
    const resetState = await page.locator(LIVE_SELECTORS.chatgpt.bottomDock).evaluate(node => ({
      inScroller: Boolean(node.closest('[data-prism-test-scroller]')),
      position: getComputedStyle(node).position,
      extraCount: document.querySelectorAll('.content-fade-container, .dock-outer-spacer, .disclaimer-outer-wrap').length
    }));
    assert.deepEqual(resetState, { inScroller: false, position: 'relative', extraCount: 0 }, 'chatgpt variant: {} restores default native DOM');

    assert.deepEqual(errors, []);
    console.log(`PASS ${engine} chatgpt bottom reproduction-variant baselines and probe privacy`);
  });
}

/**
 * v0.4.3 #41 sample areas around the Composer Surface on the live thread-footer variant (CSS px, viewport space):
 * `left` is a strip 16–40px left of the composer just above its bottom edge (the ::before gradient is nearly opaque
 * there), `below` the same columns under the composer's bottom edge inside the ::after slab, and `above` the same columns
 * above the footer, which show the page background behind the conversation. The columns stay clear of the Composer
 * Surface's own shadow.
 */
export async function threadFooterRegions(page) {
  return page.evaluate(threadFooter => {
    const box = node => { const r = node.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
    const composer = box(document.querySelector('[data-composer-layout]'));
    const footer = box(document.querySelector(threadFooter));
    const main = box(document.querySelector('main'));
    const dock = document.querySelector('#op-bottom-dock');
    const dockTop = dock ? dock.getBoundingClientRect().top : Infinity;
    let x = Math.max(main.left + 20, composer.left - 40);
    let width = Math.min(24, composer.left - 4 - x);
    if (width < 8) {
      // Full-width preset shifts the column left to reserve space for the Conversation Rail on the right;
      // sample the right wing inside the footer's 16px inset (below the corner help button).
      x = composer.right + 12;
      width = Math.min(24, main.right - 20 - x);
    }
    const gap = footer.bottom - composer.bottom;
    const belowPad = gap >= 16 ? 4 : 1;
    const belowHeight = Math.min(16, Math.max(1, Math.floor(gap - belowPad * 2)));
    return {
      composer, footer,
      left: { x, y: composer.bottom - 5, width, height: 4 },
      below: { x, y: composer.bottom + belowPad, width, height: belowHeight },
      above: { x, y: Math.min(composer.top, footer.top, dockTop) - 32, width, height: 8 }
    };
  }, LIVE_SELECTORS.chatgpt.threadFooter);
}

/** The 2026-11-24 ChatGPT thread footer reproduces the opaque band & >= 64px native bottom gap; the probe reports its depth privately. */
async function checkChatGPTThreadFooterBaseline(suite) {
  const { engine, probeSource } = suite;
  await onLiveFixture({ ...suite, fixtureBridge: undefined }, 'chatgpt', { failure: 'chatgpt-thread-footer-baseline-failure' }, async ({ page, errors }) => {
    const original = await page.locator(LIVE_SELECTORS.chatgpt.composer).evaluate(node => node.getBoundingClientRect().toJSON());
    await applyChatGPTThreadFooter(page);
    await page.locator(LIVE_SELECTORS.chatgpt.scroller).evaluate(node => { node.scrollTop = node.scrollHeight; });
    await settle(page);
    const shape = await page.evaluate(({ threadFooter, threadScrollFooter, threadComposerBackdrop, outerThreadWrappers, threadFooterDisclaimer, threadFooterSpacer }) => {
      const footer = document.querySelector(threadFooter);
      const scrollFooter = document.querySelector(threadScrollFooter);
      const backdrop = document.querySelector(threadComposerBackdrop);
      const form = document.querySelector('form[data-chatgpt-composer]');
      const composer = document.querySelector('[data-composer-layout]');
      const outerWrappers = [...document.querySelectorAll(outerThreadWrappers)];
      const disclaimer = document.querySelector(threadFooterDisclaimer);
      const spacer = document.querySelector(threadFooterSpacer);
      let depth = 0, noBox = 0;
      for (let node = form.parentElement; node !== footer; node = node.parentElement) {
        depth++;
        if (getComputedStyle(node).display === 'contents') noBox++;
      }
      const style = getComputedStyle(footer);
      return {
        depth, noBox, position: style.position, zIndex: style.zIndex,
        inScroller: footer.parentElement.matches('[data-prism-test-scroller]'),
        legacyDock: document.querySelectorAll('#thread-bottom-container,#thread-bottom').length,
        outerWrapperCount: outerWrappers.length,
        outerWrapperPaddings: outerWrappers.map(el => getComputedStyle(el).paddingBottom),
        scrollFooterAfterHeight: Math.round(parseFloat(getComputedStyle(scrollFooter, '::after').height) || 0),
        backdropWidth: Math.round(backdrop.getBoundingClientRect().width),
        disclaimerHeight: disclaimer ? Math.round(disclaimer.getBoundingClientRect().height) : 0,
        spacerHeight: spacer ? Math.round(spacer.getBoundingClientRect().height) : 0,
        viewportBottomGap: Math.round((window.innerHeight - composer.getBoundingClientRect().bottom) * 10) / 10
      };
    }, LIVE_SELECTORS.chatgpt);
    assert.deepEqual(
      { depth: shape.depth, noBox: shape.noBox, position: shape.position, zIndex: shape.zIndex, inScroller: shape.inScroller, legacyDock: shape.legacyDock },
      { depth: THREAD_FOOTER_DEPTH, noBox: 18, position: 'absolute', zIndex: '20', inScroller: true, legacyDock: 0 },
      'chatgpt thread footer: absolutely positioned child of the scroll container, 21 ancestors above the form, 18 without a box'
    );
    assert.equal(shape.outerWrapperCount, 3, 'chatgpt thread footer: three outer non-scrolling flex wrappers carry --thread-content-* classes');
    assert.deepEqual(shape.outerWrapperPaddings, ['0px', '0px', '0px'], 'chatgpt thread footer: outer wrappers natively have 0px bottom padding');
    assert.equal(shape.scrollFooterAfterHeight, 24, 'chatgpt thread footer: [data-thread-scroll-footer]::after inset is 24px');
    assert.equal(shape.backdropWidth, 808, 'chatgpt thread footer: [data-thread-composer-backdrop] is the 808px live width limiter');
    assert.ok(shape.disclaimerHeight >= 32 && shape.spacerHeight >= 10, `chatgpt thread footer: inner disclaimer (${shape.disclaimerHeight}px) and spacer (${shape.spacerHeight}px) exist natively`);
    assert.ok(shape.viewportBottomGap >= 64, `${engine} chatgpt thread footer native: Composer Surface bottom gap >= 64px (got ${shape.viewportBottomGap}px)`);

    const regions = await threadFooterRegions(page);
    assert.ok(regions.left.width >= 8 && regions.below.height >= 4, `chatgpt thread footer: sample areas exist (${JSON.stringify(regions)})`);
    for (const name of ['left', 'below']) {
      const { mean } = await regionStats(page, regions[name]);
      for (const channel of ['r', 'g', 'b']) near(mean[channel], 14, 3, `${engine} chatgpt thread footer native ${name} of composer is the opaque footer surface #0e0e0e (${channel})`);
    }
    const above = (await regionStats(page, regions.above)).mean;
    for (const channel of ['r', 'g', 'b']) near(above[channel], 33, 3, `${engine} chatgpt thread footer native background above the composer is #212121 (${channel})`);

    await page.locator(LIVE_SELECTORS.chatgpt.editor).click();
    await page.keyboard.type('PRISM-CANARY-DRAFT-7351');
    const secrets = await probeSecrets(page);
    assert.ok(secrets.ids.length >= 3, 'chatgpt thread footer: fixture carries session/message ids to redact');
    const result = await page.evaluate(source => (0, eval)(source), probeSource);
    const json = JSON.stringify(result);
    for (const text of secrets.texts) assert.equal(json.includes(text), false, `chatgpt thread footer: probe output leaked text "${text.slice(0, 40)}"`);
    for (const id of secrets.ids) assert.equal(json.includes(id), false, `chatgpt thread footer: probe output leaked id "${id}"`);
    assert.equal(json.includes('prism-live-fixture'), false, 'chatgpt thread footer: probe output omits the page path');
    assert.equal(result.bottomOffsets.dockBottomOffset, 0, 'chatgpt thread footer: bottomOffsets.dockBottomOffset resolves from Thread Footer');
    assert.equal(result.bottomOffsets.threadFooterBottomOffset, 0, 'chatgpt thread footer: bottomOffsets.threadFooterBottomOffset resolves from Thread Footer');
    assert.ok(result.bottomOffsets.composerBottomOffset >= 64, `chatgpt thread footer: bottomOffsets.composerBottomOffset >= 64 (got ${result.bottomOffsets.composerBottomOffset})`);
    assert.ok(result.targets.outerWrappers.count >= 3, 'chatgpt thread footer: probe captures outer --thread-content-* wrappers');
    assert.equal(result.targets.scrollerOverlap.found, true, 'chatgpt thread footer: probe captures scrollerOverlap');
    assert.equal(result.targets.scrollerOverlap.scroller.containsFooter, true);
    const footer = result.targets.composerFooter;
    assert.equal(footer.count, 1, 'chatgpt thread footer: probe finds the painted footer');
    assert.deepEqual(footer.chains.form, { ancestors: THREAD_FOOTER_DEPTH + 1, noBox: 18 }, 'chatgpt thread footer: probe counts the form chain and its boxless wrappers');
    assert.ok(footer.chains.editor.ancestors > footer.chains.composerLayout.ancestors && footer.chains.composerLayout.ancestors > footer.chains.form.ancestors, 'chatgpt thread footer: editor > Composer Surface > form depth');
    assert.ok(footer.markers.scrollFooter > footer.markers.composerBackdrop, 'chatgpt thread footer: probe locates both host markers');
    assert.equal(footer.scrollFooter?.pseudos?.after?.height, '24px', 'chatgpt thread footer: probe captures 24px ::after inset on [data-thread-scroll-footer]');
    assert.equal(footer.composerBackdrop?.style['--thread-content-max-width'], '48rem', 'chatgpt thread footer: probe captures --thread-content-max-width on [data-thread-composer-backdrop]');
    assert.ok(footer.internalDisclaimers.length >= 1, 'chatgpt thread footer: probe captures internal footer disclaimer');
    const [sample] = footer.samples;
    assert.equal(sample.anchor.anchorScope, '--thread-composer');
    assert.equal(footer.formAnchor.anchorName, '--thread-composer');
    assert.match(sample.pseudos.before.backgroundImage, /linear-gradient/);
    assert.equal(sample.pseudos.after.backgroundColor, 'rgb(14, 14, 14)');
    assert.equal(sample.pseudos.before.insetInlineStart, '16px');
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
    await page.keyboard.press('Backspace');

    await applyChatGPTThreadFooter(page, { enabled: false });
    const restored = await page.evaluate(({ threadFooter, outerThreadWrappers }) => ({
      footers: document.querySelectorAll(`${threadFooter},[data-composer-body]`).length,
      outerWrappers: document.querySelectorAll(outerThreadWrappers).length,
      dockHasForm: Boolean(document.querySelector('#thread-bottom-container .composer-column > form[data-chatgpt-composer]'))
    }), LIVE_SELECTORS.chatgpt);
    assert.deepEqual(restored, { footers: 0, outerWrappers: 0, dockHasForm: true }, 'chatgpt thread footer: { enabled: false } restores the default fixture');
    const back = await page.locator(LIVE_SELECTORS.chatgpt.composer).evaluate(node => node.getBoundingClientRect().toJSON());
    assert.deepEqual(back, original, 'chatgpt thread footer: the default composer geometry returns');
    assert.deepEqual(errors, []);
    console.log(`PASS ${engine} chatgpt thread-footer variant baseline: opaque band, ${shape.viewportBottomGap}px native gap, ${THREAD_FOOTER_DEPTH}-ancestor chain, outer wrappers & private probe report`);
  });
}

/** v0.4.6 #57: ChatGPT Work Mode Model Capsule native baseline & probe privacy (without extension). */
async function checkChatGPTWorkModelCapsuleBaseline(suite) {
  const { engine, probeSource } = suite;
  await onLiveFixture({ ...suite, fixtureBridge: undefined }, 'chatgpt', { failure: 'chatgpt-work-model-baseline-failure' }, async ({ page, errors }) => {
    const original = await page.locator(LIVE_SELECTORS.chatgpt.model).evaluate(node => ({
      effort: node.getAttribute('data-selected-reasoning-effort'),
      text: node.textContent.trim(),
      slots: node.querySelectorAll('[data-reasoning-effort]').length,
      labels: node.querySelectorAll('[data-model-selector-label]').length
    }));
    await applyChatGPTWorkModelCapsule(page, { enabled: true, modelName: 'GPT-6.2 Sol', effort: 'medium' });

    const inspectWorkCapsule = () => page.evaluate(({ model, workModelLabel, workEffortViewport, workEffortSlots }) => {
      const btn = document.querySelector(model);
      const label = document.querySelector(workModelLabel);
      const viewport = document.querySelector(workEffortViewport);
      const slots = [...document.querySelectorAll(workEffortSlots)];
      const directChild = [...btn.children].find(ch => ch.contains(label) && ch.contains(viewport));
      const labelStyle = getComputedStyle(label);
      const vpRect = viewport.getBoundingClientRect();
      return {
        selectedEffort: btn.getAttribute('data-selected-reasoning-effort'),
        directChildTag: directChild?.localName || null,
        directChildWrapsBoth: Boolean(directChild),
        labelText: label.textContent.trim(),
        labelColor: labelStyle.color,
        labelFontWeight: Number(labelStyle.fontWeight),
        labelOpacity: parseFloat(labelStyle.opacity),
        viewportWidth: vpRect.width,
        viewportLeft: vpRect.left,
        slots: slots.map(slot => {
          const cs = getComputedStyle(slot);
          const r = slot.getBoundingClientRect();
          return {
            key: slot.getAttribute('data-reasoning-effort'),
            text: slot.textContent.trim(),
            ariaHidden: slot.getAttribute('aria-hidden'),
            opacity: parseFloat(cs.opacity),
            filter: cs.filter,
            inlineOpacity: slot.style.opacity,
            inlineFilter: slot.style.filter,
            leftDelta: Math.abs(r.left - vpRect.left),
            topDelta: Math.abs(r.top - vpRect.top)
          };
        })
      };
    }, LIVE_SELECTORS.chatgpt);

    const mediumState = await inspectWorkCapsule();
    assert.equal(mediumState.selectedEffort, 'medium', 'Work baseline: active effort attr is medium');
    assert.equal(mediumState.directChildTag, 'span', 'Work baseline: direct child wrapping model label + effort viewport is <span>');
    assert.equal(mediumState.directChildWrapsBoth, true, 'Work baseline: single direct child wraps both primary model label and effort viewport');
    assert.equal(mediumState.labelText, 'GPT-6.2 Sol', 'Work baseline: independent primary model selector label renders GPT-6.2 Sol');
    assert.equal(mediumState.labelColor, 'rgb(236, 236, 236)', 'Work baseline: primary model label keeps neutral foreground #ececec');
    assert.equal(mediumState.labelOpacity, 1);
    assert.equal(mediumState.slots.length, 9, 'Work baseline: all 9 reasoning effort slots exist in viewport');
    assert.deepEqual(
      mediumState.slots.map(slot => slot.text),
      CHATGPT_WORK_REASONING_EFFORTS.map(item => item.label),
      'Work baseline: effort slot labels match the 9 live reasoning efforts'
    );

    const assertEffortSlotStates = (state, expectedKey, expectedLabel) => {
      const visible = state.slots.filter(slot => slot.opacity > 0);
      const hidden = state.slots.filter(slot => slot.opacity === 0);
      assert.equal(visible.length, 1, `Work baseline (${expectedKey}): exactly 1 effort slot is visible`);
      assert.equal(hidden.length, 8, `Work baseline (${expectedKey}): exactly 8 effort slots have opacity 0`);
      const active = visible[0];
      assert.equal(active.key, expectedKey);
      assert.equal(active.text, expectedLabel);
      assert.equal(active.ariaHidden, null, `Work baseline (${expectedKey}): active slot has no aria-hidden="true"`);
      assert.equal(active.opacity, 1);
      assert.ok(active.filter === 'none' || active.filter === 'blur(0px)', `Work baseline (${expectedKey}): active slot has zero blur (got ${active.filter})`);
      assert.equal(active.inlineOpacity, '1');
      assert.equal(active.inlineFilter, 'blur(0px)');
      for (const slot of hidden) {
        assert.equal(slot.ariaHidden, 'true', `Work baseline (${expectedKey}): inactive slot ${slot.key} has aria-hidden="true"`);
        assert.equal(slot.opacity, 0, `Work baseline (${expectedKey}): inactive slot ${slot.key} has computed opacity 0`);
        assert.equal(slot.filter, 'blur(4px)', `Work baseline (${expectedKey}): inactive slot ${slot.key} retains blur(4px)`);
        assert.equal(slot.inlineOpacity, '0');
        assert.equal(slot.inlineFilter, 'blur(4px)');
        assert.ok(slot.leftDelta <= 1.5 && slot.topDelta <= 2, `Work baseline (${expectedKey}): inactive slot ${slot.key} stacks over viewport (dLeft=${slot.leftDelta}, dTop=${slot.topDelta})`);
      }
    };
    assertEffortSlotStates(mediumState, 'medium', 'Medium');

    // Verify helper switches active effort cleanly for Ticket #58 reuse.
    await setChatGPTWorkReasoningEffort(page, 'extra-high');
    const extraHighState = await inspectWorkCapsule();
    assert.equal(extraHighState.selectedEffort, 'extra-high');
    assertEffortSlotStates(extraHighState, 'extra-high', 'Extra High');

    // Run full read-only probe privacy + Work Model Capsule structural checks.
    const probeResult = await assertProbePrivacy(page, 'chatgpt', probeSource);
    const probeJson = JSON.stringify(probeResult);
    for (const secret of ['GPT-6.2 Sol', 'Extra High', 'Persistent', 'Minimal', 'Medium', 'workCapsuleWrap__a8K2m9']) {
      assert.equal(probeJson.includes(secret), false, `Work baseline probe omits "${secret}"`);
    }
    const capsule = probeResult.targets.modelCapsule;
    assert.equal(capsule.count, 1, 'Work probe captures Model Capsule');
    assert.equal(capsule.samples[0].selectedEffort, 'extra-high');
    assert.equal(capsule.samples[0].effortSlotCount, 9);
    assert.equal(capsule.samples[0].visibleSlotCount, 1);
    assert.equal(capsule.samples[0].blurredVisibleSlotCount, 0);
    assert.equal(capsule.samples[0].ariaHiddenSlotCount, 8);
    assert.equal(capsule.samples[0].hasSeparateModelLabel, true);
    assert.equal(capsule.samples[0].hasEffortViewport, true);
    assert.equal(capsule.samples[0].labelAndViewportSeparated, true);
    assert.equal(capsule.samples[0].directChildWrapsBoth, true);
    assert.equal(capsule.samples[0].isDualSegment, true);
    assert.equal(capsule.samples[0].modelLabel.style.color, 'rgb(236, 236, 236)');

    // Restoring { enabled: false } returns the exact default single-segment High button.
    await applyChatGPTWorkModelCapsule(page, { enabled: false });
    const restored = await page.locator(LIVE_SELECTORS.chatgpt.model).evaluate(node => ({
      effort: node.getAttribute('data-selected-reasoning-effort'),
      text: node.textContent.trim(),
      slots: node.querySelectorAll('[data-reasoning-effort]').length,
      labels: node.querySelectorAll('[data-model-selector-label]').length
    }));
    assert.deepEqual(restored, original, 'Work baseline: { enabled: false } restores default single-segment High model button');
    assert.deepEqual(errors, []);
    console.log(`PASS ${engine} chatgpt Work Model Capsule native baseline (9 stacked slots, 1 visible, effort switch & private probe)`);
  });
}

/** v0.4.6 #57: ChatGPT Dots View native baseline & probe privacy (without extension). */
async function checkChatGPTDotsViewBaseline(suite) {
  const { engine, probeSource } = suite;
  await onLiveFixture({ ...suite, fixtureBridge: undefined }, 'chatgpt', { failure: 'chatgpt-dots-view-baseline-failure' }, async ({ page, errors }) => {
    const originalComposerRect = await page.locator(LIVE_SELECTORS.chatgpt.composer).evaluate(node => node.getBoundingClientRect().toJSON());
    await applyChatGPTDotsView(page, { enabled: true, profileOpen: false });
    await page.locator(LIVE_SELECTORS.chatgpt.scroller).evaluate(node => { node.scrollTop = node.scrollHeight; });
    await settle(page);

    // 1. Composer surface: @layer components zero-border !important, 42px single-line 3-column grid, NO Model Capsule, ~16.6px bottom gap.
    const shape = await page.evaluate(s => {
      const composer = document.querySelector(s.composer);
      const grid = document.querySelector(s.composerGrid);
      const scroller = document.querySelector(s.scroller);
      const threadCol = document.querySelector(s.dotsThreadColumn);
      const composerWrap = document.querySelector(s.dotsComposerWrapper);
      const footer = document.querySelector(s.dotsFooter);
      const backdrop = document.querySelector(s.dotsFooterBackdrop);
      const bottomWrap = document.querySelector(s.dotsBottomWrap);
      const shells = [...document.querySelectorAll(s.dotsCanvasShells)];
      const cs = getComputedStyle(composer);
      const gcs = getComputedStyle(grid);
      const scs = getComputedStyle(scroller);
      const bcs = getComputedStyle(backdrop);
      const cRect = composer.getBoundingClientRect();
      const bRect = backdrop.getBoundingClientRect();
      const fRect = footer.getBoundingClientRect();
      const mainRect = document.querySelector(s.main).getBoundingClientRect();
      return {
        borders: {
          topW: cs.borderTopWidth, topS: cs.borderTopStyle,
          rightW: cs.borderRightWidth, rightS: cs.borderRightStyle,
          bottomW: cs.borderBottomWidth, bottomS: cs.borderBottomStyle,
          leftW: cs.borderLeftWidth, leftS: cs.borderLeftStyle
        },
        cardHeight: Math.round(cRect.height * 10) / 10,
        cardWidth: Math.round(cRect.width * 10) / 10,
        bottomGap: Math.round((window.innerHeight - cRect.bottom) * 10) / 10,
        bottomWrapHeight: Math.round(bottomWrap.getBoundingClientRect().height * 10) / 10,
        gridDisplay: gcs.display,
        gridColumnsCount: gcs.gridTemplateColumns.split(/\s+/).length,
        gridFirstTrack: gcs.gridTemplateColumns.split(/\s+/)[0],
        modelCapsuleCount: document.querySelectorAll(s.model).length,
        hasAdd: Boolean(composer.querySelector(s.add)),
        hasEditor: Boolean(composer.querySelector(s.editor)),
        hasDictate: Boolean(composer.querySelector(s.dictate)),
        hasSend: Boolean(composer.querySelector(s.send)),
        backdropIsSibling: backdrop.parentElement === footer && !backdrop.contains(composer) && !composer.contains(backdrop),
        backdropHeight: Math.round(bRect.height * 10) / 10,
        backdropWidth: Math.round(bRect.width * 10) / 10,
        footerWidth: Math.round(fRect.width * 10) / 10,
        backdropBgImage: bcs.backgroundImage,
        shellCount: shells.length,
        shellsNested: shells.length === 3 && shells[0].contains(shells[1]) && shells[1].contains(shells[2]) && shells[2].contains(scroller),
        shellBackgrounds: shells.map(el => getComputedStyle(el).backgroundColor),
        scrollerDisplay: scs.display,
        scrollerFlexDirection: scs.flexDirection,
        scrollerMask: scs.maskImage || 'none',
        scrollerWebkitMask: scs.webkitMaskImage || 'none',
        scrollerOverflows: scroller.scrollHeight > scroller.clientHeight + 1,
        threadColWidth: Math.round(threadCol.getBoundingClientRect().width * 10) / 10,
        composerWrapWidth: Math.round(composerWrap.getBoundingClientRect().width * 10) / 10,
        mainWidth: Math.round(mainRect.width * 10) / 10
      };
    }, LIVE_SELECTORS.chatgpt);

    assert.deepEqual(
      shape.borders,
      { topW: '0px', topS: 'none', rightW: '0px', rightS: 'none', bottomW: '0px', bottomS: 'none', leftW: '0px', leftS: 'none' },
      'Dots native: @layer components forces 0px none border on all four sides'
    );
    // Falsifiability check: an unlayered !important 1px solid border MUST lose to host @layer components !important.
    const unlayeredOutcome = await page.evaluate(sel => {
      const style = document.createElement('style');
      style.textContent = `${sel} { border: 1px solid rgb(255, 255, 255) !important; }`;
      document.head.append(style);
      const cs = getComputedStyle(document.querySelector(sel));
      const out = { width: cs.borderTopWidth, style: cs.borderTopStyle };
      style.remove();
      return out;
    }, LIVE_SELECTORS.chatgpt.composer);
    assert.deepEqual(unlayeredOutcome, { width: '0px', style: 'none' }, 'Dots native: @layer components !important beats unlayered !important border');

    near(shape.cardHeight, 42, 2, 'Dots native single-line composer height');
    near(shape.cardWidth, 768, 1, 'Dots native composer width (48rem)');
    near(shape.bottomWrapHeight, 12, 0.5, 'Dots native extra bottom wrapper height');
    near(shape.bottomGap, 16.6, 1.2, 'Dots native composer bottom gap');
    assert.equal(shape.gridDisplay, 'grid');
    assert.equal(shape.gridColumnsCount, 3, 'Dots native composer is a 3-column grid');
    assert.equal(shape.gridFirstTrack, '36px');
    assert.equal(shape.modelCapsuleCount, 0, 'Dots native composer has NO Model Capsule');
    assert.equal(shape.hasAdd && shape.hasEditor && shape.hasDictate && shape.hasSend, true, 'Dots native composer has +, editor, dictate, and send');

    // Verify native single-line geometry (+, editor, dictate, send share one row left-to-right).
    const geo = await controlGeometry(page, LIVE_SELECTORS.chatgpt.composerGrid, {
      add: LIVE_SELECTORS.chatgpt.add,
      editor: LIVE_SELECTORS.chatgpt.editor,
      dictate: LIVE_SELECTORS.chatgpt.dictate,
      send: LIVE_SELECTORS.chatgpt.send
    });
    near(geo.controls.add.centerY, geo.controls.editor.centerY, 6, 'Dots native: + aligns with editor row');
    near(geo.controls.dictate.centerY, geo.controls.editor.centerY, 6, 'Dots native: dictate aligns with editor row');
    near(geo.controls.send.centerY, geo.controls.editor.centerY, 6, 'Dots native: send aligns with editor row');
    assert.ok(geo.controls.add.right <= geo.controls.editor.left + 1 && geo.controls.editor.right <= geo.controls.dictate.left + 1 && geo.controls.dictate.right <= geo.controls.send.left + 1, 'Dots native order is + | editor | dictate | send');

    // 2. Sibling 78px opaque gradient black band (sibling, not ancestor) + 3 nested opaque dark canvas shells.
    assert.equal(shape.backdropIsSibling, true, 'Dots native: 78px gradient band is a sibling inside footer, not a composer ancestor');
    near(shape.backdropHeight, 78, 0.5, 'Dots native: sibling gradient band height is 78px');
    near(shape.backdropWidth, shape.mainWidth, 1, 'Dots native: sibling gradient band spans full main width');
    assert.match(shape.backdropBgImage, /linear-gradient/, 'Dots native: sibling band paints gradient');
    assert.equal(shape.shellCount, 3, 'Dots native: 3 nested canvas shells inside Primary Surface');
    assert.equal(shape.shellsNested, true, 'Dots native: 3 canvas shells are strictly nested around scroller');
    assert.deepEqual(shape.shellBackgrounds, ['rgb(24, 24, 24)', 'rgb(29, 29, 29)', 'rgb(33, 33, 33)'], 'Dots native: all 3 nested canvas shells paint opaque dark backgrounds');

    // Pixel verification: left & below composer show opaque #0e0e0e (rgb 14) sibling band; above shows Shell 3 #212121 (rgb 33).
    const regions = await dotsRegions(page);
    for (const name of ['left', 'below']) {
      const { mean } = await regionStats(page, regions[name]);
      for (const ch of ['r', 'g', 'b']) near(mean[ch], 14, 3, `${engine} Dots native ${name} of composer shows opaque 78px gradient black band (${ch})`);
    }
    const aboveMean = (await regionStats(page, regions.above)).mean;
    for (const ch of ['r', 'g', 'b']) near(aboveMean[ch], 33, 3, `${engine} Dots native above footer shows opaque Shell 3 dark canvas (${ch})`);

    // 3. Flex-column scroller with bottom fade mask & genuine flex-shrink collapse physics on unguarded ::after.
    assert.equal(shape.scrollerDisplay, 'flex');
    assert.equal(shape.scrollerFlexDirection, 'column');
    assert.equal(shape.scrollerOverflows, true, 'Dots native: flex-column scroller overflows vertically');
    assert.ok(/linear-gradient/.test(shape.scrollerMask) || /linear-gradient/.test(shape.scrollerWebkitMask), 'Dots native: scroller carries bottom fade mask');
    const flexCollapseCheck = await page.evaluate(scrollerSel => {
      const style = document.createElement('style');
      style.textContent = `${scrollerSel}::after { content: ""; display: block; height: 96px; }`;
      document.head.append(style);
      const after = getComputedStyle(document.querySelector(scrollerSel), '::after');
      const result = { height: parseFloat(after.height), flexShrink: after.flexShrink };
      style.remove();
      return result;
    }, LIVE_SELECTORS.chatgpt.scroller);
    assert.equal(flexCollapseCheck.height, 0, 'Dots native: flex-column scroller squashes unguarded ::after clearance to 0px');

    // 4. 48rem width limiters on message column & composer wrapper.
    const para = await paragraphWidth(page, LIVE_SELECTORS.chatgpt.paragraph);
    near(shape.threadColWidth, 808, 1, 'Dots native: message column limited to 48rem + 40px (808px)');
    near(para.box, 768, 1, 'Dots native: assistant paragraph limited to 48rem (768px)');
    near(shape.composerWrapWidth, 808, 1, 'Dots native: composer wrapper limited to 48rem + 40px (808px)');

    // 5. Probe privacy & Dots structural report with right profile side panel CLOSED.
    const runDotsProbe = async () => {
      await page.locator(LIVE_SELECTORS.chatgpt.editor).click();
      await page.keyboard.type('PRISM-CANARY-DRAFT-7351');
      const secrets = await probeSecrets(page);
      assert.ok(secrets.texts.some(t => t.includes('PRISM-CANARY-DRAFT-7351')));
      assert.ok(secrets.ids.length >= 3);
      const result = await page.evaluate(source => (0, eval)(source), probeSource);
      const json = JSON.stringify(result);
      for (const text of secrets.texts) assert.equal(json.includes(text), false, `Dots probe leaked text "${text.slice(0, 40)}"`);
      for (const id of secrets.ids) assert.equal(json.includes(id), false, `Dots probe leaked id "${id}"`);
      for (const leaked of ['prism-live-fixture', 'dotsComposerCard__x9k2m7', 'dotsGradientBand_8a4c2e9f', 'dotsCanvasShell__b7M4q2', 'dotsProfileRail__c4D9p1']) {
        assert.equal(json.includes(leaked), false, `Dots probe leaked "${leaked}"`);
      }
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
      await page.keyboard.press('Backspace');
      return result;
    };

    const closedProbe = await runDotsProbe();
    assert.equal(closedProbe.targets.modelCapsule.count, 0, 'Dots probe reports 0 Model Capsule buttons');
    assert.equal(closedProbe.bottomOffsets.dockBottomOffset, 0);
    near(closedProbe.bottomOffsets.composerBottomOffset, 16.6, 1.2, 'Dots probe composerBottomOffset');
    const dotsClosed = closedProbe.targets.dotsView;
    assert.equal(dotsClosed.composerBorder.hasVisibleBorder, false);
    assert.equal(dotsClosed.composerBorder.cascade.zeroBorderLayer, 'components');
    assert.equal(dotsClosed.composerBorder.cascade.layeredZeroBorderActive, true);
    assert.equal(dotsClosed.composerBorder.hasModelCapsule, false);
    assert.equal(dotsClosed.footerSiblingBackdrop.count, 1);
    near(dotsClosed.footerSiblingBackdrop.samples[0].rect.height, 78, 0.5, 'Dots probe sibling gradient band height');
    assert.equal(dotsClosed.opaqueCanvasShells.count, 3);
    assert.equal(dotsClosed.scrollerLayout.isFlexColumn, true);
    assert.equal(dotsClosed.scrollerLayout.hasFadeMask, true);
    assert.equal(dotsClosed.profileSidePanel.open, false);
    assert.equal(dotsClosed.profileSidePanel.rightInsetPx, 0);
    near(dotsClosed.profileSidePanel.composerCenterShiftPx, 0, 1, 'Dots closed profile panel shift');

    // 6. Right profile side panel toggle reproduces horizontal shift & footprint.
    const beforePanel = await page.evaluate(s => ({
      composerLeft: document.querySelector(s.composer).getBoundingClientRect().left,
      threadLeft: document.querySelector(s.dotsThreadColumn).getBoundingClientRect().left
    }), LIVE_SELECTORS.chatgpt);

    const openedToggle = await toggleChatGPTDotsProfilePanel(page, true);
    assert.deepEqual(openedToggle, { found: true, open: true });
    const afterPanel = await page.evaluate(s => ({
      panelWidth: document.querySelector(s.dotsProfilePanel).getBoundingClientRect().width,
      panelLeft: document.querySelector(s.dotsProfilePanel).getBoundingClientRect().left,
      composerLeft: document.querySelector(s.composer).getBoundingClientRect().left,
      composerRight: document.querySelector(s.composer).getBoundingClientRect().right,
      threadLeft: document.querySelector(s.dotsThreadColumn).getBoundingClientRect().left
    }), LIVE_SELECTORS.chatgpt);
    near(afterPanel.panelWidth, 360, 1, 'Dots right profile panel width');
    near(beforePanel.composerLeft - afterPanel.composerLeft, 180, 1.5, 'Dots opening profile panel shifts composer left by half panel width');
    near(beforePanel.threadLeft - afterPanel.threadLeft, 180, 1.5, 'Dots opening profile panel shifts message column left by half panel width');
    assert.ok(afterPanel.composerRight <= afterPanel.panelLeft + 0.5, 'Dots composer clears open profile panel');

    const openProbe = await runDotsProbe();
    assert.equal(openProbe.targets.dotsView.profileSidePanel.open, true);
    near(openProbe.targets.dotsView.profileSidePanel.rightInsetPx, 360, 1, 'Dots probe open profile rightInsetPx');
    near(openProbe.targets.dotsView.profileSidePanel.conversationWidth, 920, 1, 'Dots probe open profile conversationWidth');
    near(openProbe.targets.dotsView.profileSidePanel.composerCenterShiftPx, -180, 1.5, 'Dots probe open profile composerCenterShiftPx');
    assert.equal(openProbe.targets.dotsView.profileSidePanel.composerClearsPanel, true);

    await toggleChatGPTDotsProfilePanel(page, false);
    const reclosedLeft = await page.locator(LIVE_SELECTORS.chatgpt.composer).evaluate(node => node.getBoundingClientRect().left);
    near(reclosedLeft, beforePanel.composerLeft, 1, 'Dots closing profile panel restores composer horizontal position');

    // 7. Restoring { enabled: false } cleanly returns the default ChatGPT fixture.
    await applyChatGPTDotsView(page, { enabled: false });
    const restored = await page.evaluate(s => ({
      dotsNodes: document.querySelectorAll('.dots-workspace-layout, .dots-footer-container, .dots-profile-panel').length,
      hasDefaultDock: Boolean(document.querySelector('#thread-bottom-container .composer-column > form[data-chatgpt-composer]')),
      hasModelCapsule: Boolean(document.querySelector(s.model)),
      hasAttachment: Boolean(document.querySelector(s.attachment)),
      composerRect: document.querySelector(s.composer).getBoundingClientRect().toJSON()
    }), LIVE_SELECTORS.chatgpt);
    assert.equal(restored.dotsNodes, 0, 'Dots { enabled: false } leaves zero Dots nodes');
    assert.equal(restored.hasDefaultDock, true, 'Dots { enabled: false } restores default #thread-bottom-container');
    assert.equal(restored.hasModelCapsule, true, 'Dots { enabled: false } restores Model Capsule');
    assert.equal(restored.hasAttachment, true, 'Dots { enabled: false } restores attachment header');
    assert.deepEqual(restored.composerRect, originalComposerRect, 'Dots { enabled: false } restores default composer geometry');

    assert.deepEqual(errors, []);
    console.log(`PASS ${engine} chatgpt Dots view native baseline (@layer 0px border, 42px single-line, 78px sibling band, 3 opaque shells, flex scroller, profile shift & private probe)`);
  });
}

/** v0.4.7 #62: Next-gen ChatGPT Home Chat native baseline & probe privacy (without extension). */
async function checkChatGPTNextGenHomeBaseline(suite) {
  const { engine, probeSource } = suite;
  await onLiveFixture({ ...suite, fixtureBridge: undefined }, 'chatgpt', { failure: 'chatgpt-nextgen-home-baseline-failure' }, async ({ page, errors }) => {
    const originalComposerRect = await page.locator(LIVE_SELECTORS.chatgpt.composer).evaluate(node => node.getBoundingClientRect().toJSON());
    await applyChatGPTNextGenHome(page, { enabled: true });

    const shape = await page.evaluate(s => {
      const main = document.querySelector(s.main);
      const form = document.querySelector(s.nextGenHomeForm);
      const layout = document.querySelector(s.nextGenComposerLayout);
      const grid = document.querySelector(s.nextGenComposerGrid);
      const editor = document.querySelector(s.nextGenEditor);
      const mainRect = main.getBoundingClientRect();
      const cardRect = layout.getBoundingClientRect();
      const layoutCs = getComputedStyle(layout);
      const gridCs = getComputedStyle(grid);
      const formParentCs = getComputedStyle(form.parentElement);
      return {
        turnsCount: document.querySelectorAll('[data-turn-key], [data-content-search-unit-key], [data-user-message-bubble], [data-markdown-text-style]').length,
        hasPromptTextareaId: Boolean(document.getElementById('prompt-textarea')),
        hasChatGPTComposerAttr: form.hasAttribute('data-chatgpt-composer'),
        placement: form.getAttribute('data-composer-placement'),
        layoutRole: layout.getAttribute('role'),
        layoutPosition: layoutCs.position,
        layoutZIndex: layoutCs.zIndex,
        gridDisplay: gridCs.display,
        hasLeading: Boolean(grid.querySelector('[data-composer-leading-controls]')),
        hasExpansion: Boolean(grid.querySelector('[data-composer-expansion-control]')),
        hasTrailing: Boolean(grid.querySelector('[data-composer-trailing-controls]')),
        hasModelCapsule: Boolean(grid.querySelector(s.model)),
        hasEditor: Boolean(editor),
        formParentDisplay: formParentCs.display,
        formParentFlexDirection: formParentCs.flexDirection,
        cardWidth: Math.round(cardRect.width * 10) / 10,
        centerOffsetPx: Math.round(Math.abs((cardRect.left + cardRect.width / 2) - (mainRect.left + mainRect.width / 2)) * 10) / 10
      };
    }, LIVE_SELECTORS.chatgpt);

    assert.equal(shape.turnsCount, 0, 'next-gen Home baseline: zero conversation turns (Home State)');
    assert.equal(shape.hasPromptTextareaId, false, 'next-gen Home baseline: no legacy #prompt-textarea id');
    assert.equal(shape.hasChatGPTComposerAttr, true);
    assert.equal(shape.placement, 'home');
    assert.equal(shape.layoutRole, 'presentation');
    assert.equal(shape.layoutPosition, 'relative');
    assert.equal(shape.layoutZIndex, '10');
    assert.equal(shape.gridDisplay, 'grid');
    assert.equal(shape.hasLeading && shape.hasExpansion && shape.hasTrailing && shape.hasModelCapsule && shape.hasEditor, true, 'next-gen Home baseline: leading, editor, expansion, trailing, and Model Capsule present');
    assert.equal(shape.formParentDisplay, 'flex');
    assert.equal(shape.formParentFlexDirection, 'column');
    near(shape.cardWidth, 768, 1, `${engine} next-gen Home native card width (48rem)`);
    assert.ok(shape.centerOffsetPx <= 1.5, `${engine} next-gen Home native card horizontally centered in main (offset ${shape.centerOffsetPx}px)`);

    // Probe privacy, full ancestor walk to main, and exact data-op-* invariance on native page.
    await page.locator(LIVE_SELECTORS.chatgpt.nextGenEditor).click();
    await page.keyboard.type('PRISM-CANARY-NEXTGEN-7351');
    const secrets = await probeSecrets(page);
    assert.ok(secrets.texts.some(t => t.includes('PRISM-CANARY-NEXTGEN-7351')));
    assert.ok(secrets.ids.length >= 3);
    const probeResult = await page.evaluate(source => (0, eval)(source), probeSource);
    const lingeringRootAttrs = await page.evaluate(() => document.documentElement.getAttributeNames().filter(name => name.startsWith('data-op-')));
    assert.deepEqual(lingeringRootAttrs, [], 'next-gen Home native probe leaves zero data-op-* attributes on <html>');
    const json = JSON.stringify(probeResult);
    for (const text of secrets.texts) assert.equal(json.includes(text), false, `next-gen Home probe leaked text "${text.slice(0, 40)}"`);
    for (const id of secrets.ids) assert.equal(json.includes(id), false, `next-gen Home probe leaked id "${id}"`);
    for (const leaked of ['prism-live-fixture', 'nextgenRespShell__q8M2z4', 'nextgenFlexWrap__x7K9m2', 'nextgenCard__f4N8p2', 'stageContents__a1B2c0d9', 'colContents__a1B2c0d9']) {
      assert.equal(json.includes(leaked), false, `next-gen Home probe leaked "${leaked}"`);
    }

    const chain = probeResult.targets.composerSurfaceAncestors;
    assert.equal(chain.found, true);
    assert.equal(chain.reachedMain, true);
    assert.equal(chain.contentsCount, 10, 'next-gen Home probe captures all 10 display: contents layers');
    assert.equal(chain.totalCount, 16, 'next-gen Home probe walks all 16 ancestors up to main without truncation');
    assert.equal(chain.chain[1].style.flexDirection, 'column', 'next-gen Home probe captures vertical flex parent of form');
    const ab = probeResult.targets.composerWidthAB;
    assert.equal(ab.found, true);
    assert.equal(ab.contentWidth, null);
    assert.deepEqual(ab.compactMarks, { surface: 0, grid: 0 });
    near(ab.widths.current, 768, 1, 'next-gen Home probe currentWidth');
    near(ab.widths.composerRestyleOff, 768, 1, 'next-gen Home probe composerRestyleOff');
    near(ab.widths.extensionOff, 768, 1, 'next-gen Home probe extensionOff');
    assert.equal(probeResult.targets.workUtilityDrawer.found, false, 'next-gen Home Chat has no Work Utility drawer');

    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
    await page.keyboard.press('Backspace');

    await applyChatGPTNextGenHome(page, { enabled: false });
    const restoredRect = await page.locator(LIVE_SELECTORS.chatgpt.composer).evaluate(node => node.getBoundingClientRect().toJSON());
    assert.deepEqual(restoredRect, originalComposerRect, 'next-gen Home { enabled: false } restores default fixture geometry');
    assert.deepEqual(errors, []);
    console.log(`PASS ${engine} chatgpt next-gen Home Chat native baseline (768px centered, 10 display:contents layers, private probe & A/B invariance)`);
  });
}

/** v0.4.7 #62: Next-gen ChatGPT Work Utility drawer native baseline & probe privacy (without extension). */
async function checkChatGPTWorkUtilityDrawerBaseline(suite) {
  const { engine, probeSource } = suite;
  await onLiveFixture({ ...suite, fixtureBridge: undefined }, 'chatgpt', { failure: 'chatgpt-work-drawer-baseline-failure' }, async ({ page, errors }) => {
    const originalComposerRect = await page.locator(LIVE_SELECTORS.chatgpt.composer).evaluate(node => node.getBoundingClientRect().toJSON());
    await applyChatGPTWorkUtilityDrawer(page, { enabled: true, modelName: 'GPT-6.2 Sol', effort: 'medium' });

    const shape = await page.evaluate(s => {
      const main = document.querySelector(s.main);
      const layout = document.querySelector(s.nextGenComposerLayout);
      const drawer = document.querySelector(s.workUtilityDrawer);
      const drawerInner = drawer?.firstElementChild;
      const surface = document.querySelector(s.workUtilityDrawerSurface);
      const suggestions = document.querySelector(s.workSuggestions);
      const buttons = [...surface.querySelectorAll('button')];
      const mainRect = main.getBoundingClientRect();
      const cardRect = layout.getBoundingClientRect();
      const innerRect = drawerInner.getBoundingClientRect();
      const surfRect = surface.getBoundingClientRect();
      const suggRect = suggestions.getBoundingClientRect();
      const drawerCs = getComputedStyle(drawer);
      const surfCs = getComputedStyle(surface);
      const slots = [...document.querySelectorAll(s.workEffortSlots)];
      return {
        cardWidth: Math.round(cardRect.width * 10) / 10,
        cardBottom: Math.round(cardRect.bottom * 10) / 10,
        centerOffsetPx: Math.round(Math.abs((cardRect.left + cardRect.width / 2) - (mainRect.left + mainRect.width / 2)) * 10) / 10,
        drawerIsDirectChild: drawer.parentElement === layout,
        drawerPosition: drawerCs.position,
        drawerZIndex: drawerCs.zIndex,
        innerReachUpPx: Math.round((cardRect.bottom - innerRect.top) * 10) / 10,
        surfaceTop: Math.round(surfRect.top * 10) / 10,
        surfaceBottom: Math.round(surfRect.bottom * 10) / 10,
        surfaceOverlapPx: Math.round((cardRect.bottom - surfRect.top) * 10) / 10,
        surfaceBg: surfCs.backgroundColor,
        surfaceRadius: surfCs.borderRadius,
        hasRoleGroup: surface.getAttribute('role') === 'group',
        buttonLabels: buttons.map(b => b.textContent.trim()),
        minButtonTop: Math.round(Math.min(...buttons.map(b => b.getBoundingClientRect().top)) * 10) / 10,
        suggestionsTop: Math.round(suggRect.top * 10) / 10,
        workSlotCount: slots.length,
        workVisibleSlots: slots.filter(el => parseFloat(getComputedStyle(el).opacity) > 0).length
      };
    }, LIVE_SELECTORS.chatgpt);

    near(shape.cardWidth, 768, 1, `${engine} Work drawer native card width`);
    assert.ok(shape.centerOffsetPx <= 1.5, `${engine} Work drawer native card centered in main`);
    assert.equal(shape.drawerIsDirectChild, true, 'Work drawer is a direct child of [data-composer-layout]');
    assert.equal(shape.drawerPosition, 'absolute');
    assert.equal(shape.drawerZIndex, '0');
    near(shape.innerReachUpPx, 20, 1, 'Work drawer inner wrapper reaches up 20px');
    near(shape.surfaceOverlapPx, 4, 1, 'Work drawer surface top sits 4px above borderless native card bottom');
    assert.equal(shape.surfaceBg, 'rgb(47, 47, 47)', 'Work drawer surface paints opaque host grey');
    assert.equal(shape.surfaceRadius, '0px 0px 16px 16px', 'Work drawer surface uses 0 0 16px 16px bottom radii');
    assert.equal(shape.hasRoleGroup, true);
    assert.deepEqual(shape.buttonLabels, ['Choose project', 'Files', 'Plugins', 'Open desktop app']);
    assert.ok(shape.surfaceBottom >= shape.cardBottom + 36, 'Work drawer extends visibly below card');
    assert.ok(shape.minButtonTop >= shape.cardBottom + 4, 'Work drawer buttons sit cleanly below card bottom');
    assert.ok(shape.suggestionsTop >= shape.surfaceBottom + 8, 'Suggestion cards sit cleanly below Work drawer with zero overlap');
    assert.equal(shape.workSlotCount, 9);
    assert.equal(shape.workVisibleSlots, 1);

    // Interactive baseline: drawer buttons and popup menu work natively.
    await page.locator(`${LIVE_SELECTORS.chatgpt.workUtilityDrawerSurface} button`, { hasText: 'Choose project' }).click();
    assert.equal(await page.locator(LIVE_SELECTORS.chatgpt.workUtilityMenu).isVisible(), true, 'Choose project opens popup menu');
    await page.locator(`${LIVE_SELECTORS.chatgpt.workUtilityMenu} button`, { hasText: 'Project Alpha' }).click();
    assert.equal(await page.locator(LIVE_SELECTORS.chatgpt.workUtilityMenu).isVisible(), false, 'Selecting menu item closes popup menu');
    await page.locator(`${LIVE_SELECTORS.chatgpt.workUtilityDrawerSurface} button`, { hasText: 'Files' }).click();
    const events = await page.evaluate(() => window.__prismWorkDrawerEvents);
    assert.deepEqual(events, ['Choose project', 'menu:Project Alpha', 'Files']);

    // Probe privacy & Work Utility drawer geometry/stacking report.
    await page.locator(LIVE_SELECTORS.chatgpt.nextGenEditor).click();
    await page.keyboard.type('PRISM-CANARY-WORKDRAWER-7351');
    const secrets = await probeSecrets(page);
    assert.ok(secrets.texts.some(t => t.includes('PRISM-CANARY-WORKDRAWER-7351')));
    const probeResult = await page.evaluate(source => (0, eval)(source), probeSource);
    const lingeringRootAttrs = await page.evaluate(() => document.documentElement.getAttributeNames().filter(name => name.startsWith('data-op-')));
    assert.deepEqual(lingeringRootAttrs, [], 'Work drawer native probe leaves zero data-op-* attributes on <html>');
    const json = JSON.stringify(probeResult);
    for (const text of secrets.texts) assert.equal(json.includes(text), false, `Work drawer probe leaked text "${text.slice(0, 40)}"`);
    for (const id of secrets.ids) assert.equal(json.includes(id), false, `Work drawer probe leaked id "${id}"`);
    for (const leaked of ['prism-live-fixture', 'workDrawer__k7M3p9', 'workDrawerInner__p2Q8w4', 'workDrawerSurface__m5R9n1', 'workCapsuleWrap__a8K2m9', 'Workspace tools', 'Choose project', 'Open desktop app', 'Draft weekly summary', 'GPT-6.2 Sol']) {
      assert.equal(json.includes(leaked), false, `Work drawer probe leaked "${leaked}"`);
    }

    const d = probeResult.targets.workUtilityDrawer;
    assert.equal(d.found, true);
    assert.equal(d.position, 'absolute');
    assert.equal(d.zIndex, '0');
    assert.equal(d.hasRoleGroup, true);
    assert.equal(d.buttonCount, 4);
    near(d.overlapPx, 4, 1, 'Work drawer native probe overlapPx');
    near(d.topDeltaPx, -4, 1, 'Work drawer native probe topDeltaPx');
    assert.equal(d.overlapsCardBottom, true);

    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
    await page.keyboard.press('Backspace');

    await applyChatGPTWorkUtilityDrawer(page, { enabled: false });
    assert.equal(await page.locator(LIVE_SELECTORS.chatgpt.workUtilityMenu).count(), 0, 'Work drawer { enabled: false } removes popup menu');
    const restoredRect = await page.locator(LIVE_SELECTORS.chatgpt.composer).evaluate(node => node.getBoundingClientRect().toJSON());
    assert.deepEqual(restoredRect, originalComposerRect, 'Work drawer { enabled: false } restores default fixture geometry');
    assert.deepEqual(errors, []);
    console.log(`PASS ${engine} chatgpt Work Utility drawer native baseline (768px card, 20px reach-up / 4px lip, clickable toolbar & menu, suggestions clear, private probe)`);
  });
}

/** Native baselines on the probe-derived fixtures, measured without the extension, plus probe privacy. */
export async function checkLiveFixtureBaselines(suite) {
  const { engine, probeSource, artifacts } = suite;
  for (const host of ['chatgpt', 'gemini']) {
    // Native baselines run without the fixture bridge.
    await onLiveFixture({ ...suite, fixtureBridge: undefined }, host, { failure: `${host}-live-failure` }, async ({ page, errors }) => {
      const widths = [];
      for (const mainWidth of [1280, 1100]) {
        await setMainWidth(page, MAIN_SELECTORS[host], mainWidth);
        widths.push(await assertNativeWidths(page, host, mainWidth));
      }
      assert.equal(widths[0], widths[1], `${host}: native reading width does not depend on main width above the cap`);
      await assertNativeComposer(page, host);
      await page.locator(LIVE_SELECTORS[host].scroller).evaluate(node => { node.scrollTop = node.scrollHeight; });
      await assertNativeBelowComposer(page, host);
      await assertNativeHeadings(page, host);
      await page.screenshot({ path: path.join(artifacts, `${engine}-${host}-live-native.png`) });
      await assertProbePrivacy(page, host, probeSource);
      assert.deepEqual(errors, []);
      console.log(`PASS ${engine} ${host} live fixture native baselines (main 1280/1100) and read-only probe privacy`);
    });
  }
  await checkChatGPTBottomVariantBaselines(suite);
  await checkChatGPTThreadFooterBaseline(suite);
  await checkChatGPTWorkModelCapsuleBaseline(suite);
  await checkChatGPTDotsViewBaseline(suite);
  await checkChatGPTNextGenHomeBaseline(suite);
  await checkChatGPTWorkUtilityDrawerBaseline(suite);
}
