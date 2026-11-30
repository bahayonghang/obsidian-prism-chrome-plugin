/*
 * Obsidian Prism read-only structure probe (developer tool, GPL-3.0-only).
 *
 * Not part of any release package: scripts/build.py packages an explicit allowlist that excludes tools/.
 *
 * What it does: evaluates in the current ChatGPT or Gemini page and returns one JSON-serializable object that
 * describes the structure the extension depends on: tags, class tokens, data-* attributes, roles, element sizes
 * and a fixed list of computed styles (width/max-width, position, background color/image, mask, font family/
 * size/weight, grid columns/rows/areas, flex direction) plus a few host CSS variables.
 *
 * Privacy rules enforced by the code:
 *   - It never reads text nodes, input values, aria-label, title, alt, placeholder, href or src.
 *   - Element ids are never emitted. data-* values keep only short identifier-like tokens; id-like tokens
 *     (UUIDs, long hex/digit runs, long mixed tokens) become "[id]", URLs become "[url]", free text becomes "[text]".
 *   - Class tokens that look like ids are replaced by "[id]"; url(...) inside computed styles becomes url([url]).
 *   - The page path and query are never emitted, only the hostname.
 *   Review the output before sharing it anyway, and never commit raw output from a signed-in page; record only
 *   the derived facts (as in .trellis/research/live-host-dom.md).
 *
 * Run it from DevTools: open a conversation, paste this whole file into the Console and press Enter. The
 *   console shows the result object; `copy(JSON.stringify($_, null, 2))` copies it.
 * Run it from ego-browser (or any CDP/Playwright evaluate): evaluate the whole file text as a script in the
 *   conversation tab; the completion value is the result object.
 * Options: before running, optionally set `globalThis.__PRISM_PROBE_OPTIONS__ = { samples: 3, targets: { name:
 *   'css selector' } }` to change the per-target sample count or add/override target selectors.
 */
(function prismStructureProbe(options) {
  'use strict';
  const SAMPLE_LIMIT = Math.max(1, Math.min(20, Number(options.samples) || 3));
  const DISCLAIMER_SELECTOR = '[class*="disclaimer"], [data-testid*="disclaimer"], [style*="view-transition-name"]';
  const SIDEBAR_ACTIVE_SELECTOR = '[aria-current="page"], [aria-current="true"], [aria-selected="true"], [data-active="true"]';
  const TARGETS = {
    chatgpt: {
      sidebar: '#stage-slideover-sidebar, nav',
      sidebarActive: { sidebarActive: '#stage-slideover-sidebar, nav', limit: 8 },
      main: 'main',
      transcript: '[class*="transcriptContent"]',
      turns: '[data-turn-key]',
      virtualizedTurns: '[data-virtualized-turn]',
      searchUnits: '[data-content-search-unit-key]',
      assistantMarkdown: '[data-markdown-text-style]',
      assistantBlocks: '[data-markdown-text-style] > *',
      headings: '[data-markdown-text-style] :is(h1, h2, h3, h4)',
      userBubbles: '[data-user-message-bubble]',
      userBubbleAncestors: { ancestorsOf: '[data-user-message-bubble]', depth: 8 },
      legacyTurns: '[data-message-author-role], article[data-turn], [data-testid^="conversation-turn-"], .agent-turn',
      composerForm: 'form[data-chatgpt-composer], form[data-composer-placement]',
      composerLayout: '[data-composer-layout]',
      composerGrids: { selector: 'form[data-chatgpt-composer] *, form[data-composer-placement] *, [data-composer-layout] *', where: 'grid' },
      composerButtons: { composerButtons: 'form[data-chatgpt-composer] button, form[data-composer-placement] button', limit: 12 },
      composerAncestors: { ancestorsOf: 'form[data-chatgpt-composer], form[data-composer-placement]', depth: 12 },
      composerSurfaceAncestors: { composerSurfaceAncestors: true },
      composerWidthAB: { composerWidthAB: true },
      workUtilityDrawer: { workUtilityDrawer: true },
      composerSiblings: { siblingsAfter: 'form[data-chatgpt-composer], form[data-composer-placement]' },
      contentFades: { selector: '[class*="content-fade"], .content-fade, [class*="fade-mask"]', limit: 12 },
      threadBottomSiblings: { siblingsAfter: '#thread-bottom' },
      dockSiblings: { siblingsAfter: '#thread-bottom-container' },
      disclaimerShells: { selector: DISCLAIMER_SELECTOR, limit: 12 },
      outerWrappers: { outerWrappers: '[class*="--thread-content-"]', limit: 12 },
      threadScrollFooter: '[data-thread-scroll-footer]',
      threadComposerBackdrop: '[data-thread-composer-backdrop]',
      scrollFooterSiblings: { siblingsAfter: '[data-thread-scroll-footer]' },
      composerBackdropSiblings: { siblingsAfter: '[data-thread-composer-backdrop]' },
      scrollerOverlap: { scrollerOverlap: { composer: ['[data-composer-layout]', 'form[data-chatgpt-composer]', 'form[data-composer-placement]'], footer: '#thread-bottom-container' } },
      cornerFloats: { cornerFloats: true },
      composerFooter: {
        paintedFooter: {
          form: 'form[data-chatgpt-composer], form[data-composer-placement]',
          composerLayout: 'form[data-chatgpt-composer] [data-composer-layout], form[data-composer-placement] [data-composer-layout]',
          editor: 'form[data-chatgpt-composer] [contenteditable="true"], form[data-composer-placement] [contenteditable="true"]'
        },
        markers: { scrollFooter: '[data-thread-scroll-footer]', composerBackdrop: '[data-thread-composer-backdrop]' }
      },
      modelCapsule: { modelCapsule: true },
      dotsView: { dotsView: true }
    },
    gemini: {
      sidebar: 'bard-sidenav, side-navigation-v2, mat-sidenav',
      sidebarActive: { sidebarActive: 'bard-sidenav, side-navigation-v2, mat-sidenav', limit: 8 },
      chatWindow: 'chat-window',
      extendedGridScope: '.enable-extended-and-xl-grid',
      userQueries: 'user-query',
      userBubbles: '.user-query-bubble-with-background',
      userBubbleAncestors: { ancestorsOf: '.user-query-bubble-with-background', depth: 8 },
      userQueryText: 'user-query .query-text, user-query .query-text-line, .user-query-bubble-with-background > *',
      modelResponses: 'model-response',
      markdown: '.md-content, .markdown',
      markdownBlocks: '.md-content > *',
      headings: 'model-response :is(h1, h2, h3, h4)',
      responseFooters: 'message-actions',
      disclaimers: 'hallucination-disclaimer, .hallucination-disclaimer',
      inputContainer: 'input-container, .input-gradient',
      inputArea: 'input-area-v2',
      inputAreaContainer: '.input-area-container',
      inputAreaChildren: '.input-area-container > *, input-area-v2 > *',
      textInputField: '.text-input-field',
      composerGrids: { selector: 'input-area-v2 *', where: 'grid' },
      composerButtons: { composerButtons: 'input-area-v2 button', limit: 12 },
      filePreviews: 'input-area-v2 [class*="file-preview"]',
      inputAncestors: { ancestorsOf: 'input-area-v2', depth: 10 },
      inputSiblings: { siblingsAfter: '.input-area-container' },
      cornerFloats: { cornerFloats: true }
    }
  };
  const STYLE_KEYS = [
    'display', 'position', 'overflowY', 'boxSizing', 'width', 'minWidth', 'maxWidth', 'height', 'minHeight',
    'marginTop', 'marginBottom', 'marginLeft', 'marginRight',
    'paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom', 'top', 'bottom', 'zIndex', 'opacity', 'filter', 'transform',
    'color', 'backgroundColor', 'backgroundImage', 'boxShadow',
    'borderTopWidth', 'borderTopStyle', 'borderTopColor', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
    'borderRadius', 'maskImage', 'webkitMaskImage', 'backdropFilter',
    'fill', 'stroke',
    'viewTransitionName',
    'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing',
    'gridTemplateColumns', 'gridTemplateRows', 'gridTemplateAreas', 'gridArea', 'flexDirection', 'flexShrink', 'alignItems', 'justifyContent'
  ];
  const PSEUDO_STYLE_KEYS = [
    'display', 'position', 'height', 'top', 'bottom', 'left', 'right', 'zIndex', 'opacity', 'flexShrink',
    'backgroundColor', 'backgroundImage', 'boxShadow', 'maskImage', 'webkitMaskImage', 'backdropFilter'
  ];
  // v0.4.3 #41: anchor positioning of the painted footer and its pseudo-elements (keyword/length values only).
  const ANCHOR_STYLE_KEYS = ['anchorName', 'anchorScope', 'positionAnchor', 'positionArea', 'insetInlineStart', 'insetInlineEnd', 'insetBlockStart', 'insetBlockEnd', 'width'];
  const INTERACTIVE_SELECTOR = 'a[href],button,[role="button"],input,textarea,select';
  const CORNER_EXCLUDED_SELF = 'main, [role="main"]';
  const CORNER_EXCLUDED_ANCESTOR = 'dialog, [role="dialog"], [aria-modal="true"], [data-op-owned], form[data-chatgpt-composer], form[data-composer-placement], input-area-v2, input-container';
  const CUSTOM_PROPERTIES = [
    '--thread-content-max-width',
    '--thread-content-responsive-max-width',
    '--thread-body-max-width',
    '--thread-content-top-inset',
    '--thread-content-x',
    '--thread-composer-bottom-inset',
    '--user-chat-width',
    '--bard-chat-window-content-width-default',
    '--bard-chat-window-content-width',
    '--sharp-edge-bottom-shadow',
    '--sharp-edge-bottom-shadow-placeholder-content',
    '--sharp-edge-top-shadow',
    '--sharp-edge-top-shadow-placeholder-content',
    '--composer-surface-primary',
    '--main-surface-primary',
    '--sidebar-surface-primary',
    '--gem-sys-color--surface',
    '--gem-sys-color--on-surface',
    '--text-primary',
    '--text-inverted',
    '--icon-primary',
    '--icon-inverted'
  ];
  const SUBTREE_STYLE_KEYS = ['display', 'color', 'backgroundColor', 'fill', 'stroke', 'opacity', 'filter', 'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing'];
  const VALUE_REDACTED_STYLES = new Set(['viewTransitionName']);
  const CSS_UNIT_NUMBER = /^\d+(?:px|em|rem|vh|vw|vmin|vmax|ch|ex|pt|pc|in|cm|mm|deg|rad|turn|ms|s|fr)$/i;
  const BOTTOM_SELECTORS = {
    chatgpt: { dock: '#thread-bottom-container', composer: '[data-composer-layout]' },
    gemini: { dock: 'input-container', composer: 'input-area-v2' }
  };

  // UUIDs, long hex runs and anything with a 5+ digit run are treated as identifiers.
  const ID_LIKE = /^(?:.*[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}.*|.*[0-9a-f]{12,}.*|.*\d{5,}.*)$/i;
  // Data values additionally treat long mixed letter/digit tokens (e.g. "r_5f2c9a81") as identifiers.
  const MIXED_ID = /^(?=.*\d)(?=.*[a-z])[a-z0-9_]{8,}$/i;
  // Hashed bundler / CSS-module class tokens (8+ mixed alphanumeric segment or __ + 6+ mixed alphanumeric hash).
  const HASHED_CLASS = /(?:(?:^|[_-])(?=[A-Za-z0-9]*\d)(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9]{8,}|__(?=[A-Za-z0-9]*\d)(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9]{6,})$/;
  const NON_ZERO_BLUR = /blur\(\s*(?!0(?:px|em|rem|%)?\s*\))/i;
  const SHORT_TOKEN = /^[A-Za-z0-9_.-]{0,32}$/;
  function redactToken(token) {
    if (!token) return token;
    if (ID_LIKE.test(token) || MIXED_ID.test(token)) return '[id]';
    return SHORT_TOKEN.test(token) ? token : '[text]';
  }
  function redactValue(value) {
    if (value === '') return '';
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) || /^(\/|\.\/|\?|#|data:|blob:)/i.test(value)) return '[url]';
    if (/^url\(/i.test(value)) return 'url([url])';
    // Structured keys such as "<conversation>:<turn>:<role>" keep their non-id segments.
    return value.split(':').map(redactToken).join(':');
  }
  function redactClass(token) {
    if (/[[\]:()]/.test(token)) {
      return redactStyle(token)
        .replace(/(['"])[^'"]+\1/g, (_, quote) => `${quote}[text]${quote}`)
        .replace(/[A-Za-z0-9_-]*\d{5,}[A-Za-z0-9_-]*/g, '[id]');
    }
    return ID_LIKE.test(token) || HASHED_CLASS.test(token) ? '[id]' : token;
  }
  function redactStyle(value) {
    return String(value)
      .replace(/url\((['"]?)[^)]*\1\)/g, 'url([url])')
      .replace(/#[0-9a-f]{3,8}\b|\.[0-9]+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[A-Za-z0-9_]{8,}/gi, token => {
        if (token[0] === '#' || token[0] === '.') return token;
        if (token.includes('-')) return '[id]';
        if (CSS_UNIT_NUMBER.test(token) || /^(?:matrix|rotate|translate|perspective)3d$/i.test(token)) return token;
        return /[0-9a-f]{12,}/i.test(token) || MIXED_ID.test(token) ? '[id]' : token;
      });
  }

  function descriptor(element) {
    const classes = [...element.classList].slice(0, 16).map(redactClass);
    return element.localName + classes.map(token => '.' + token).join('');
  }
  function data(element) {
    const out = {};
    for (const name of element.getAttributeNames()) {
      if (name.startsWith('data-')) out[name] = redactValue(element.getAttribute(name));
    }
    return out;
  }
  const round = number => (Math.round(number * 10) / 10) || 0;
  function rect(element) {
    const box = element.getBoundingClientRect();
    const bottom = box.bottom ?? (box.y + box.height);
    return {
      x: round(box.x),
      y: round(box.y),
      width: round(box.width),
      height: round(box.height),
      bottom: round(bottom),
      viewportBottomOffset: round(innerHeight - bottom)
    };
  }
  function elementBottomOffset(node) {
    if (!node) return null;
    const box = node.getBoundingClientRect();
    return round(innerHeight - (box.bottom ?? (box.y + box.height)));
  }
  function bottomOffset(selector) {
    return elementBottomOffset(selector ? document.querySelector(selector) : null);
  }
  function styles(element) {
    const computed = getComputedStyle(element);
    const out = {};
    for (const key of STYLE_KEYS) {
      const value = computed[key];
      if (value !== undefined && value !== '') {
        out[key] = VALUE_REDACTED_STYLES.has(key) ? redactValue(String(value)) : redactStyle(value);
      }
    }
    for (const property of CUSTOM_PROPERTIES) {
      const value = computed.getPropertyValue(property).trim();
      if (value) {
        out[property] = property.endsWith('-placeholder-content') ? redactValue(value) : redactStyle(value);
      }
    }
    return out;
  }
  // Copies the set, non-empty `keys` of a computed style into `out`, each value redacted.
  function readRedactedStyles(computed, keys, out = {}) {
    for (const key of keys) {
      const value = computed[key];
      if (value !== undefined && value !== '') out[key] = redactStyle(value);
    }
    return out;
  }
  // A pseudo-element is generated only when its computed `content` is neither `none` nor `normal`.
  function hasPseudoContent(computed) {
    const content = computed.content;
    return Boolean(content && content !== 'none' && content !== 'normal');
  }
  function anchorStyles(element, pseudo) {
    return readRedactedStyles(getComputedStyle(element, pseudo), ANCHOR_STYLE_KEYS);
  }
  function pseudoStyles(element, pseudo, extraKeys = []) {
    const computed = getComputedStyle(element, pseudo);
    return readRedactedStyles(computed, [...PSEUDO_STYLE_KEYS, ...extraKeys], { hasContent: hasPseudoContent(computed) });
  }
  function describe(element) {
    const ancestors = [];
    for (let node = element.parentElement; node && node !== document.documentElement && ancestors.length < 4; node = node.parentElement) {
      ancestors.push(descriptor(node));
    }
    const before = pseudoStyles(element, '::before');
    const after = pseudoStyles(element, '::after');
    const out = {
      tag: element.localName,
      classes: [...element.classList].slice(0, 16).map(redactClass),
      data: data(element),
      role: element.getAttribute('role') || null,
      hasAriaLabel: element.hasAttribute('aria-label'),
      contentEditable: element.isContentEditable || undefined,
      rect: rect(element),
      style: styles(element),
      ancestors,
      children: [...element.children].slice(0, 12).map(descriptor)
    };
    if (before.hasContent || after.hasContent) out.pseudos = { before, after };
    return out;
  }
  function collectCornerFloats() {
    const root = document.body || document.documentElement;
    if (!root) return [];
    const candidates = [];
    for (const node of root.querySelectorAll('*')) {
      if (node.matches(CORNER_EXCLUDED_SELF) || node.closest(CORNER_EXCLUDED_ANCESTOR)) continue;
      const style = getComputedStyle(node);
      if (!/^(fixed|absolute|sticky)$/.test(style.position)) continue;
      if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse' || parseFloat(style.opacity) === 0) continue;
      if (/^rect\(0px[, ]+0px[, ]+0px[, ]+0px\)$/.test(style.clip) || style.clipPath === 'inset(50%)' || style.pointerEvents === 'none') continue;
      const box = node.getBoundingClientRect();
      if (!(box.width > 0 && box.height > 0 && box.width <= 260 && box.height <= 160)) continue;
      if (!(box.right >= innerWidth - 260 && box.bottom >= innerHeight - 200 && box.left >= innerWidth * 0.5 && box.top >= innerHeight * 0.5 && box.left < innerWidth && box.top < innerHeight)) continue;
      candidates.push(node);
    }
    return candidates.filter(node => !candidates.some(other => other !== node && other.contains(node)));
  }
  const TRANSPARENT = /^(?:transparent|rgba\([^)]*,\s*0\))$/;
  function paintsPseudo(element, pseudo) {
    const computed = getComputedStyle(element, pseudo);
    if (!hasPseudoContent(computed)) return false;
    return (computed.backgroundImage && computed.backgroundImage !== 'none') ||
      Boolean(computed.backgroundColor && !TRANSPARENT.test(computed.backgroundColor));
  }
  function findPaintedFooterNode(form) {
    for (let node = form?.parentElement; node && !node.matches('main, body, html'); node = node.parentElement) {
      if (paintsPseudo(node, '::before') || paintsPseudo(node, '::after')) return node;
    }
    return null;
  }
  function findThreadFooterNode() {
    const marker = document.querySelector('[data-thread-scroll-footer]') || document.querySelector('[data-thread-composer-backdrop]');
    if (!marker) return null;
    const form = document.querySelector('form[data-chatgpt-composer]');
    const painted = form ? findPaintedFooterNode(form) : null;
    if (painted && (painted === marker || painted.contains(marker))) return painted;
    return marker;
  }
  function findMessageScrollerNode() {
    const turn = document.querySelector('[data-turn-key], [data-content-search-unit-key], [data-message-author-role], user-query, model-response');
    for (let node = turn?.parentElement; node && !node.matches('body, html'); node = node.parentElement) {
      if (/(auto|scroll)/.test(getComputedStyle(node).overflowY || '') || node.matches('[data-prism-test-scroller], [class*="thread-scroll"], infinite-scroller')) {
        return node;
      }
    }
    return document.querySelector('[data-prism-test-scroller], [class*="thread-scroll"], infinite-scroller');
  }
  function describeSibling(node) {
    return {
      ...describe(node),
      childCount: node.children.length,
      hasInteractive: node.matches(INTERACTIVE_SELECTOR) || Boolean(node.querySelector(INTERACTIVE_SELECTOR))
    };
  }
  // v0.4.3 #41 / v0.4.4 #46: the nearest ancestor of the composer form whose ::before/::after paints a surface,
  // ancestor depths, boxless wrappers, inner scrollFooter/composerBackdrop metrics, internal spacers and disclaimers.
  function collectPaintedFooter(spec) {
    const form = document.querySelector(spec.paintedFooter.form);
    const footer = findPaintedFooterNode(form);
    if (!footer) return { count: 0, samples: [] };
    const chain = start => {
      if (!start || !footer.contains(start)) return null;
      let ancestors = 0, noBox = 0;
      for (let node = start.parentElement; node; node = node.parentElement) {
        ancestors++;
        if (node === footer) break;
        if (getComputedStyle(node).display === 'contents') noBox++;
      }
      return { ancestors, noBox };
    };
    const chains = {};
    for (const [name, selector] of Object.entries(spec.paintedFooter)) chains[name] = chain(document.querySelector(selector));
    const markers = {};
    for (const [name, selector] of Object.entries(spec.markers || {})) {
      let step = 0, found = null;
      for (let node = form.parentElement; node && node !== footer.parentElement; node = node.parentElement) {
        step++;
        if (node.matches(selector)) { found = step; break; }
      }
      markers[name] = found;
    }
    const scrollFooterNode = footer.matches('[data-thread-scroll-footer]') ? footer : footer.querySelector('[data-thread-scroll-footer]');
    const composerBackdropNode = footer.matches('[data-thread-composer-backdrop]') ? footer : footer.querySelector('[data-thread-composer-backdrop]');
    const internalSpacers = [];
    const seenSpacers = new Set();
    for (let cur = form; cur && cur !== footer; cur = cur.parentElement) {
      for (let sib = cur.nextElementSibling; sib; sib = sib.nextElementSibling) {
        if (seenSpacers.has(sib)) continue;
        seenSpacers.add(sib);
        internalSpacers.push(describeSibling(sib));
      }
    }
    const internalDisclaimers = [...footer.querySelectorAll(DISCLAIMER_SELECTOR)].slice(0, 12).map(describe);
    const sample = describe(footer);
    sample.pseudos = { before: pseudoStyles(footer, '::before', ANCHOR_STYLE_KEYS), after: pseudoStyles(footer, '::after', ANCHOR_STYLE_KEYS) };
    sample.anchor = anchorStyles(footer);
    return {
      count: 1,
      chains,
      markers,
      formAnchor: anchorStyles(form),
      scrollFooter: scrollFooterNode ? describe(scrollFooterNode) : null,
      composerBackdrop: composerBackdropNode ? describe(composerBackdropNode) : null,
      internalSpacers,
      internalDisclaimers,
      samples: [sample]
    };
  }
  function collectOuterWrappers(spec) {
    const seen = new Set();
    const nodes = [];
    const push = node => {
      if (!node || seen.has(node) || node.matches('body, html')) return;
      seen.add(node);
      nodes.push(node);
    };
    const scroller = findMessageScrollerNode();
    for (let node = scroller?.parentElement; node && !node.matches('body, html'); node = node.parentElement) push(node);
    if (spec.outerWrappers) {
      for (const node of document.querySelectorAll(spec.outerWrappers)) push(node);
    }
    const limit = spec.limit != null ? Math.max(1, Number(spec.limit) || nodes.length) : 12;
    return { count: nodes.length, samples: nodes.slice(0, limit).map(describe) };
  }
  function firstQuery(selectorOrList) {
    if (!selectorOrList) return null;
    if (Array.isArray(selectorOrList)) {
      for (const sel of selectorOrList) {
        const hit = document.querySelector(sel);
        if (hit) return hit;
      }
      return null;
    }
    return document.querySelector(selectorOrList);
  }
  function collectScrollerOverlap(spec) {
    const scroller = findMessageScrollerNode();
    const footer = findThreadFooterNode() || firstQuery(spec.footer);
    const composer = firstQuery(spec.composer);
    const scrollerBox = scroller ? scroller.getBoundingClientRect() : null;
    const footerBox = footer ? footer.getBoundingClientRect() : null;
    const composerBox = composer ? composer.getBoundingClientRect() : null;
    const scrollerBottom = scrollerBox ? (scrollerBox.bottom ?? (scrollerBox.y + scrollerBox.height)) : null;
    const footerTop = footerBox ? (footerBox.top ?? footerBox.y) : null;
    const footerBottom = footerBox ? (footerBox.bottom ?? (footerBox.y + footerBox.height)) : null;
    const composerTop = composerBox ? (composerBox.top ?? composerBox.y) : null;
    const composerBottom = composerBox ? (composerBox.bottom ?? (composerBox.y + composerBox.height)) : null;
    return {
      found: Boolean(scroller),
      scroller: scroller ? {
        descriptor: descriptor(scroller),
        rect: rect(scroller),
        paddingBottom: redactStyle(getComputedStyle(scroller).paddingBottom || ''),
        overflowY: redactStyle(getComputedStyle(scroller).overflowY || ''),
        containsFooter: Boolean(footer && scroller.contains(footer)),
        containsComposer: Boolean(composer && scroller.contains(composer))
      } : null,
      footerTop: footerTop !== null ? round(footerTop) : null,
      footerBottom: footerBottom !== null ? round(footerBottom) : null,
      composerTop: composerTop !== null ? round(composerTop) : null,
      composerBottom: composerBottom !== null ? round(composerBottom) : null,
      footerOverlapPx: scrollerBottom !== null && footerTop !== null ? round(Math.max(0, scrollerBottom - footerTop)) : null,
      composerOverlapPx: scrollerBottom !== null && composerTop !== null ? round(Math.max(0, scrollerBottom - composerTop)) : null
    };
  }
  function collectSidebarActive(spec) {
    const seen = new Set();
    const nodes = [];
    for (const sidebar of document.querySelectorAll(spec.sidebarActive)) {
      for (const node of sidebar.querySelectorAll(SIDEBAR_ACTIVE_SELECTOR)) {
        if (seen.has(node)) continue;
        seen.add(node);
        nodes.push(node);
      }
    }
    const limit = spec.limit != null ? Math.max(1, Number(spec.limit) || SAMPLE_LIMIT) : 8;
    return { count: nodes.length, samples: nodes.slice(0, limit).map(describe) };
  }
  function describeSubtree(element, depth = 0) {
    const computed = getComputedStyle(element);
    const out = {
      tag: element.localName,
      classes: [...element.classList].slice(0, 16).map(redactClass),
      data: data(element),
      role: element.getAttribute('role') || null,
      rect: rect(element),
      style: readRedactedStyles(computed, SUBTREE_STYLE_KEYS)
    };
    if (depth < 3 && element.children.length) {
      out.children = [...element.children].slice(0, 8).map(child => describeSubtree(child, depth + 1));
    }
    return out;
  }
  function collectComposerButtons(spec) {
    const nodes = [...document.querySelectorAll(spec.composerButtons)];
    const limit = spec.limit != null ? Math.max(1, Number(spec.limit) || 12) : 12;
    return {
      count: nodes.length,
      samples: nodes.slice(0, limit).map(node => ({
        ...describe(node),
        subtree: [...node.children].slice(0, 8).map(child => describeSubtree(child, 1))
      }))
    };
  }
  function isSlotVisible(computed) {
    if (!computed || computed.display === 'none' || computed.visibility === 'hidden' || computed.visibility === 'collapse') return false;
    const opacity = parseFloat(computed.opacity);
    return Number.isNaN(opacity) ? true : opacity > 0;
  }
  // v0.4.6 #57: Work Mode Model Capsule read-only sampler (zero text, zero PII, zero raw class names).
  function collectModelCapsule() {
    const MODEL_SELECTOR = 'form[data-chatgpt-composer] button[data-selected-reasoning-effort], button[data-selected-reasoning-effort], [data-testid="model-switcher-dropdown-button"], [data-testid="composer-model-switcher"]';
    const seen = new Set();
    const buttons = [];
    for (const btn of document.querySelectorAll(MODEL_SELECTOR)) {
      if (seen.has(btn)) continue;
      seen.add(btn);
      buttons.push(btn);
    }
    const samples = buttons.slice(0, 4).map(btn => {
      const btnCs = getComputedStyle(btn);
      const labelNode = btn.querySelector('[data-model-selector-label]');
      const effortSlots = [...btn.querySelectorAll('[data-reasoning-effort]')];
      let viewportNode = null;
      if (effortSlots.length) {
        let cur = effortSlots[0].parentElement;
        while (cur && cur !== btn && !effortSlots.every(slot => cur.contains(slot))) cur = cur.parentElement;
        if (cur && cur !== btn) viewportNode = cur;
      }
      const directChildWrapsBoth = Boolean(
        labelNode && viewportNode && [...btn.children].some(ch => ch.contains(labelNode) && ch.contains(viewportNode))
      );
      let visibleSlotCount = 0;
      let blurredVisibleSlotCount = 0;
      let ariaHiddenSlotCount = 0;
      const slots = effortSlots.slice(0, 16).map(slot => {
        const cs = getComputedStyle(slot);
        const visible = isSlotVisible(cs);
        const ariaHidden = slot.getAttribute('aria-hidden') === 'true';
        const filter = redactStyle(cs.filter || 'none');
        if (visible) {
          visibleSlotCount++;
          if (NON_ZERO_BLUR.test(filter)) blurredVisibleSlotCount++;
        }
        if (ariaHidden) ariaHiddenSlotCount++;
        return {
          effort: redactToken(slot.getAttribute('data-reasoning-effort') || ''),
          ariaHidden,
          visible,
          opacity: redactStyle(cs.opacity ?? ''),
          filter,
          color: redactStyle(cs.color || ''),
          fontWeight: redactStyle(cs.fontWeight || ''),
          rect: rect(slot)
        };
      });
      const selectedAttr = btn.getAttribute('data-selected-reasoning-effort');
      return {
        tag: btn.localName,
        role: btn.getAttribute('role') || null,
        hasAriaLabel: btn.hasAttribute('aria-label'),
        data: data(btn),
        selectedEffort: selectedAttr !== null ? redactValue(selectedAttr) : null,
        rect: rect(btn),
        style: readRedactedStyles(btnCs, ['display', 'color', 'fontWeight', 'fontSize', 'fontFamily', 'opacity']),
        effortSlotCount: effortSlots.length,
        visibleSlotCount,
        blurredVisibleSlotCount,
        ariaHiddenSlotCount,
        hasSeparateModelLabel: Boolean(labelNode),
        hasEffortViewport: Boolean(viewportNode),
        labelAndViewportSeparated: Boolean(labelNode && viewportNode && !labelNode.contains(viewportNode) && !viewportNode.contains(labelNode)),
        directChildWrapsBoth,
        isDualSegment: Boolean(labelNode && effortSlots.length > 0),
        modelLabel: labelNode ? {
          tag: labelNode.localName,
          data: data(labelNode),
          rect: rect(labelNode),
          style: readRedactedStyles(getComputedStyle(labelNode), ['display', 'color', 'fontWeight', 'fontSize', 'opacity', 'filter'])
        } : null,
        effortViewport: viewportNode ? {
          tag: viewportNode.localName,
          data: data(viewportNode),
          rect: rect(viewportNode),
          style: readRedactedStyles(getComputedStyle(viewportNode), ['display', 'position', 'overflow', 'color', 'fontWeight', 'opacity'])
        } : null,
        slots
      };
    });
    return { count: buttons.length, samples };
  }
  function findComposerFooterContainer(form) {
    if (!form) return null;
    const composer = form.querySelector('[data-composer-layout]') || form;
    const cRect = composer.getBoundingClientRect();
    let best = null;
    for (let node = form.parentElement; node && !node.matches('main, [role="main"], body, html'); node = node.parentElement) {
      if (node.querySelector('[data-turn-key], [data-content-search-unit-key], [data-message-author-role]')) break;
      const cs = getComputedStyle(node);
      if (cs.display === 'contents') continue;
      const r = node.getBoundingClientRect();
      if (r.height > 0 && r.height <= Math.max(cRect.height + 220, innerHeight * 0.48)) {
        if (/^(absolute|fixed|sticky)$/.test(cs.position) || node.matches('#thread-bottom-container, [data-thread-scroll-footer], [data-thread-composer-backdrop]')) {
          best = node;
        } else if (!best && node.parentElement && node.parentElement.querySelector('[data-turn-key], [data-content-search-unit-key], [data-message-author-role]')) {
          best = node;
        }
      }
    }
    return best;
  }
  // Inspects @layer border rules matching `composer` without ever emitting raw selectorText (zero hashed class leaks).
  function inspectBorderCascade(composer) {
    const declaredLayers = [];
    const seenLayers = new Set();
    const matchedBorderRules = [];
    const recordLayer = rawName => {
      const clean = String(rawName || '').trim();
      if (!clean) return null;
      const safe = clean.split('.').map(redactToken).join('.');
      if (!seenLayers.has(safe)) {
        seenLayers.add(safe);
        declaredLayers.push(safe);
      }
      return safe;
    };
    const BORDER_PROPS = [
      'border', 'border-width', 'border-style',
      'border-top', 'border-top-width', 'border-top-style',
      'border-right-width', 'border-bottom-width', 'border-left-width'
    ];
    const walkRules = (rules, layerStack) => {
      if (!rules) return;
      for (let i = 0; i < rules.length; i++) {
        const rule = rules[i];
        if (!rule) continue;
        if (rule.nameList && typeof rule.nameList.length === 'number' && !rule.cssRules) {
          for (let k = 0; k < rule.nameList.length; k++) {
            const name = rule.nameList[k];
            recordLayer(layerStack.length ? `${layerStack.join('.')}.${name}` : name);
          }
          continue;
        }
        if (typeof rule.name === 'string' && rule.cssRules) {
          const full = rule.name ? (layerStack.length ? `${layerStack.join('.')}.${rule.name}` : rule.name) : '(anonymous)';
          const safe = recordLayer(full) || '(anonymous)';
          walkRules(rule.cssRules, [...layerStack, safe]);
          continue;
        }
        if (rule.cssRules && !rule.selectorText) {
          if (rule.media && rule.media.mediaText && typeof matchMedia === 'function') {
            try { if (!matchMedia(rule.media.mediaText).matches) continue; } catch {}
          }
          walkRules(rule.cssRules, layerStack);
          continue;
        }
        if (rule.selectorText && rule.style && composer) {
          let matches = false;
          try { matches = composer.matches(rule.selectorText); } catch { matches = false; }
          if (!matches) continue;
          let hasBorderDecl = false;
          let important = false;
          let borderWidth = null;
          let borderStyle = null;
          for (const prop of BORDER_PROPS) {
            const propVal = typeof rule.style.getPropertyValue === 'function' ? rule.style.getPropertyValue(prop).trim() : '';
            if (!propVal) continue;
            hasBorderDecl = true;
            if (typeof rule.style.getPropertyPriority === 'function' && rule.style.getPropertyPriority(prop) === 'important') {
              important = true;
            }
            if (prop === 'border-width' || prop === 'border-top-width') borderWidth = redactStyle(propVal);
            if (prop === 'border-style' || prop === 'border-top-style') borderStyle = redactStyle(propVal);
            if (prop === 'border' || prop === 'border-top') {
              if (!borderWidth && /\b0(?:px)?\b/.test(propVal)) borderWidth = '0px';
              if (!borderStyle && /\b(?:none|hidden)\b/.test(propVal)) borderStyle = 'none';
            }
          }
          if (hasBorderDecl) {
            const setsZeroBorder = borderWidth === '0px' || borderWidth === '0' || borderStyle === 'none' || borderStyle === 'hidden';
            matchedBorderRules.push({
              layer: layerStack.length ? layerStack[layerStack.length - 1] : null,
              important,
              setsZeroBorder,
              borderWidth,
              borderStyle
            });
          }
        }
      }
    };
    const sheets = document.styleSheets || [];
    for (let i = 0; i < sheets.length; i++) {
      let rules = null;
      try { rules = sheets[i].cssRules; } catch { rules = null; }
      if (rules) walkRules(rules, []);
    }
    const layeredZero = matchedBorderRules.find(item => item.layer && item.important && item.setsZeroBorder);
    return {
      declaredLayers,
      matchedBorderRules: matchedBorderRules.slice(0, 12),
      zeroBorderLayer: layeredZero ? layeredZero.layer : null
    };
  }
  function collectFooterSiblingBackdrops(form) {
    const footer = findComposerFooterContainer(form);
    if (!footer) return { count: 0, samples: [] };
    const fRect = footer.getBoundingClientRect();
    const samples = [];
    for (const child of footer.children) {
      if (child.contains(form) || form.contains(child)) continue;
      if (child.matches('dialog, [role="dialog"], [role="menu"], [data-op-owned]')) continue;
      if (child.matches(INTERACTIVE_SELECTOR) || child.querySelector(INTERACTIVE_SELECTOR)) continue;
      const cs = getComputedStyle(child);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) continue;
      const r = child.getBoundingClientRect();
      if (!(r.width >= fRect.width * 0.8 && r.height > 0)) continue;
      const paintsSelf = Boolean((cs.backgroundImage && cs.backgroundImage !== 'none') || (cs.backgroundColor && !TRANSPARENT.test(cs.backgroundColor)));
      if (!paintsSelf && !paintsPseudo(child, '::before') && !paintsPseudo(child, '::after')) continue;
      samples.push({
        tag: child.localName,
        role: child.getAttribute('role') || null,
        ariaHidden: child.getAttribute('aria-hidden') === 'true',
        rect: rect(child),
        style: readRedactedStyles(cs, ['position', 'zIndex', 'pointerEvents', 'height', 'backgroundColor', 'backgroundImage', 'opacity'])
      });
    }
    return { count: samples.length, samples: samples.slice(0, 6) };
  }
  function collectOpaqueCanvasShells(scroller) {
    if (!scroller) return { count: 0, samples: [] };
    const sRect = scroller.getBoundingClientRect();
    const samples = [];
    for (let node = scroller.parentElement; node && !node.matches('main, [role="main"], body, html'); node = node.parentElement) {
      const cs = getComputedStyle(node);
      if (cs.display === 'contents' || cs.display === 'none') continue;
      const bg = cs.backgroundColor || '';
      if (!bg || TRANSPARENT.test(bg)) continue;
      const r = node.getBoundingClientRect();
      if (r.width >= sRect.width * 0.8 && r.height >= sRect.height * 0.8) {
        const respWidth = cs.getPropertyValue('--thread-content-responsive-max-width').trim();
        const maxWidthVar = cs.getPropertyValue('--thread-content-max-width').trim();
        samples.push({
          tag: node.localName,
          role: node.getAttribute('role') || null,
          rect: rect(node),
          style: readRedactedStyles(cs, ['display', 'position', 'flexDirection', 'backgroundColor', 'opacity']),
          widthVars: {
            '--thread-content-responsive-max-width': respWidth ? redactStyle(respWidth) : null,
            '--thread-content-max-width': maxWidthVar ? redactStyle(maxWidthVar) : null
          }
        });
      }
    }
    return { count: samples.length, samples: samples.slice(0, 8) };
  }
  function collectProfileSidePanel(main, scroller, composer) {
    const mainRect = main ? main.getBoundingClientRect() : null;
    const composerRect = composer ? composer.getBoundingClientRect() : null;
    const scrollerRect = scroller ? scroller.getBoundingClientRect() : null;
    let panel = null;
    if (main && mainRect && mainRect.width > 0) {
      for (const candidate of main.querySelectorAll('aside, [role="complementary"]')) {
        if (candidate.closest('[data-op-owned], dialog, [role="dialog"], [role="menu"]')) continue;
        if (composer && candidate.contains(composer)) continue;
        if (scroller && candidate.contains(scroller)) continue;
        const cs = getComputedStyle(candidate);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) continue;
        const r = candidate.getBoundingClientRect();
        const left = r.left ?? r.x;
        const mainLeft = mainRect.left ?? mainRect.x;
        if (r.width >= 120 && r.height >= mainRect.height * 0.5 && left >= mainLeft + mainRect.width * 0.45) {
          panel = candidate;
          break;
        }
      }
    }
    const panelRect = panel ? panel.getBoundingClientRect() : null;
    const panelCs = panel ? getComputedStyle(panel) : null;
    const mainRight = mainRect ? (mainRect.right ?? (mainRect.x + mainRect.width)) : null;
    const panelLeft = panelRect ? (panelRect.left ?? panelRect.x) : null;
    const composerRight = composerRect ? (composerRect.right ?? (composerRect.x + composerRect.width)) : null;
    return {
      open: Boolean(panel),
      panel: panel ? {
        tag: panel.localName,
        role: panel.getAttribute('role') || null,
        hasAriaLabel: panel.hasAttribute('aria-label'),
        rect: rect(panel),
        style: readRedactedStyles(panelCs, ['display', 'position', 'width', 'transform', 'backgroundColor'])
      } : null,
      mainWidth: mainRect ? round(mainRect.width) : null,
      conversationWidth: scrollerRect ? round(scrollerRect.width) : null,
      rightInsetPx: panelRect && mainRight !== null ? round(Math.max(0, mainRight - panelLeft)) : 0,
      composerCenterShiftPx: mainRect && composerRect ? round((composerRect.x + composerRect.width / 2) - (mainRect.x + mainRect.width / 2)) : null,
      composerClearsPanel: panelRect && composerRect ? composerRight <= panelLeft + 0.5 : true
    };
  }
  // v0.4.6 #57: Dots view read-only structural/cascade sampler (zero text, zero PII, zero hashed class names).
  function collectDotsView() {
    const main = document.querySelector('main, [role="main"]');
    const form = document.querySelector('form[data-chatgpt-composer], form[data-composer-placement]');
    const composer = form?.querySelector('[data-composer-layout]') || document.querySelector('[data-composer-layout]') || form;
    const scroller = findMessageScrollerNode();
    let composerBorder = { found: false };
    if (composer) {
      const cs = getComputedStyle(composer);
      const widths = {
        top: redactStyle(cs.borderTopWidth || '0px'),
        right: redactStyle(cs.borderRightWidth || '0px'),
        bottom: redactStyle(cs.borderBottomWidth || '0px'),
        left: redactStyle(cs.borderLeftWidth || '0px')
      };
      const stylesMap = {
        top: redactStyle(cs.borderTopStyle || 'none'),
        right: redactStyle(cs.borderRightStyle || 'none'),
        bottom: redactStyle(cs.borderBottomStyle || 'none'),
        left: redactStyle(cs.borderLeftStyle || 'none')
      };
      const colors = {
        top: redactStyle(cs.borderTopColor || ''),
        right: redactStyle(cs.borderRightColor || ''),
        bottom: redactStyle(cs.borderBottomColor || ''),
        left: redactStyle(cs.borderLeftColor || '')
      };
      const hasVisibleBorder = ['top', 'right', 'bottom', 'left'].some(
        side => (parseFloat(widths[side]) || 0) > 0 && stylesMap[side] !== 'none' && stylesMap[side] !== 'hidden'
      );
      const cascade = inspectBorderCascade(composer);
      const gridNode = [...composer.querySelectorAll('*')].find(node => /grid/.test(getComputedStyle(node).display || ''));
      const hasModelCapsule = Boolean(form?.querySelector(
        'button[data-selected-reasoning-effort], [data-testid="model-switcher-dropdown-button"], [data-testid="composer-model-switcher"]'
      ));
      composerBorder = {
        found: true,
        widths,
        styles: stylesMap,
        colors,
        hasVisibleBorder,
        cascade: { ...cascade, layeredZeroBorderActive: Boolean(cascade.zeroBorderLayer && !hasVisibleBorder) },
        hasModelCapsule,
        gridColumns: gridNode ? redactStyle(getComputedStyle(gridNode).gridTemplateColumns || '') : null,
        cardHeight: round(composer.getBoundingClientRect().height),
        bottomGap: elementBottomOffset(composer)
      };
    }
    let scrollerLayout = { found: false };
    if (scroller) {
      const scs = getComputedStyle(scroller);
      const isFlexColumn = /flex/.test(scs.display || '') && /^column/.test(scs.flexDirection || '');
      const maskImage = redactStyle(scs.maskImage || 'none');
      const webkitMaskImage = redactStyle(scs.webkitMaskImage || 'none');
      const hasFadeMask = Boolean((maskImage && maskImage !== 'none') || (webkitMaskImage && webkitMaskImage !== 'none'));
      const after = pseudoStyles(scroller, '::after', ['flexShrink', 'minHeight']);
      const afterHeight = parseFloat(after.height);
      scrollerLayout = {
        found: true,
        display: redactStyle(scs.display || ''),
        flexDirection: redactStyle(scs.flexDirection || ''),
        isFlexColumn,
        overflowY: redactStyle(scs.overflowY || ''),
        paddingBottom: redactStyle(scs.paddingBottom || ''),
        maskImage,
        webkitMaskImage,
        hasFadeMask,
        scrollHeight: round(scroller.scrollHeight || 0),
        clientHeight: round(scroller.clientHeight || 0),
        overflows: Boolean((scroller.scrollHeight || 0) > (scroller.clientHeight || 0) + 1),
        after,
        afterCollapsedInFlexColumn: Boolean(isFlexColumn && after.hasContent && (Number.isNaN(afterHeight) ? false : afterHeight <= 0.5))
      };
    }
    return {
      composerBorder,
      footerSiblingBackdrop: collectFooterSiblingBackdrops(form),
      opaqueCanvasShells: collectOpaqueCanvasShells(scroller),
      scrollerLayout,
      profileSidePanel: collectProfileSidePanel(main, scroller, composer)
    };
  }
  function findComposerSurfaceNode() {
    return (
      document.querySelector('[data-op-composer-surface="true"]') ||
      document.querySelector('form[data-composer-placement] [data-composer-layout]') ||
      document.querySelector('form[data-chatgpt-composer] [data-composer-layout]') ||
      document.querySelector('[data-composer-layout]') ||
      document.querySelector('form[data-chatgpt-composer]') ||
      document.querySelector('form[data-composer-placement]')
    );
  }
  const ANCESTOR_CHAIN_STYLE_KEYS = [
    'display', 'flexDirection', 'alignItems', 'justifyContent',
    'width', 'minWidth', 'maxWidth', 'marginLeft', 'marginRight', 'position', 'zIndex'
  ];
  function describeNodeSummary(element) {
    return {
      tag: element.localName,
      classes: [...element.classList].slice(0, 16).map(redactClass),
      data: data(element),
      role: element.getAttribute('role') || null,
      rect: rect(element)
    };
  }
  function describeAncestorLayer(element, depth) {
    const cs = getComputedStyle(element);
    const readVar = prop => {
      const raw = cs.getPropertyValue(prop).trim();
      return raw ? redactStyle(raw) : null;
    };
    return {
      depth,
      ...describeNodeSummary(element),
      isContents: cs.display === 'contents',
      style: readRedactedStyles(cs, ANCESTOR_CHAIN_STYLE_KEYS),
      widthVars: {
        '--thread-content-max-width': readVar('--thread-content-max-width'),
        '--thread-content-responsive-max-width': readVar('--thread-content-responsive-max-width'),
        '--thread-body-max-width': readVar('--thread-body-max-width')
      }
    };
  }
  // v0.4.7 #62: Full Composer Surface ancestor chain up to main (all display: contents layers, zero truncation).
  function collectComposerSurfaceAncestors() {
    const surface = findComposerSurfaceNode();
    if (!surface) {
      return { found: false, reachedMain: false, totalCount: 0, contentsCount: 0, nonContentsCount: 0, surface: null, chain: [] };
    }
    const chain = [];
    let contentsCount = 0;
    let reachedMain = false;
    for (let node = surface.parentElement; node && !node.matches('body, html') && chain.length < 128; node = node.parentElement) {
      const entry = describeAncestorLayer(node, chain.length + 1);
      if (entry.isContents) contentsCount++;
      chain.push(entry);
      if (node.matches('main, [role="main"]')) {
        reachedMain = true;
        break;
      }
    }
    return {
      found: true,
      reachedMain,
      totalCount: chain.length,
      contentsCount,
      nonContentsCount: chain.length - contentsCount,
      surface: describeAncestorLayer(surface, 0),
      chain
    };
  }
  function readRootDataAttr(root, name) {
    if (!root || !root.hasAttribute(name)) return null;
    return redactValue(root.getAttribute(name));
  }
  function countActiveDataMark(attr) {
    return [...document.querySelectorAll(`[${attr}]`)].filter(node => node.getAttribute(attr) !== 'false').length;
  }
  // v0.4.7 #62: Extension width/compact state and same-frame reversible A/B widths on Composer Surface.
  function collectComposerWidthAB() {
    const root = document.documentElement;
    const surface = findComposerSurfaceNode();
    const contentWidth = readRootDataAttr(root, 'data-op-content-width');
    const enabled = readRootDataAttr(root, 'data-op-enabled');
    const composerRestyle = readRootDataAttr(root, 'data-op-composer');
    const home = readRootDataAttr(root, 'data-op-home');
    const compactMarks = {
      surface: countActiveDataMark('data-op-composer-compact'),
      grid: countActiveDataMark('data-op-composer-compact-grid')
    };
    if (!surface) {
      return {
        found: false,
        contentWidth,
        enabled,
        composerRestyle,
        home,
        compactMarks,
        widths: { current: null, composerRestyleOff: null, extensionOff: null }
      };
    }
    const current = round(surface.getBoundingClientRect().width);
    let composerRestyleOff = current;
    let extensionOff = current;
    if (root && typeof root.setAttribute === 'function' && typeof root.removeAttribute === 'function') {
      const saved = ['data-op-composer', 'data-op-enabled'].map(name => ({
        name,
        existed: root.hasAttribute(name),
        prev: root.getAttribute(name)
      }));
      try {
        root.setAttribute('data-op-composer', 'false');
        composerRestyleOff = round(surface.getBoundingClientRect().width);
        root.setAttribute('data-op-enabled', 'false');
        extensionOff = round(surface.getBoundingClientRect().width);
      } finally {
        for (const entry of saved) {
          if (entry.existed) root.setAttribute(entry.name, entry.prev);
          else root.removeAttribute(entry.name);
        }
      }
    }
    return {
      found: true,
      contentWidth,
      enabled,
      composerRestyle,
      home,
      compactMarks,
      widths: { current, composerRestyleOff, extensionOff }
    };
  }
  function findPaintedDrawerSurface(drawer) {
    const queue = [drawer];
    while (queue.length) {
      const node = queue.shift();
      if (!node || node.matches('button, [role="button"], svg, path, dialog, [role="dialog"], [role="menu"], [data-op-owned]')) continue;
      const cs = getComputedStyle(node);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) continue;
      const paints = Boolean(
        (cs.backgroundColor && !TRANSPARENT.test(cs.backgroundColor)) ||
        (cs.backgroundImage && cs.backgroundImage !== 'none')
      );
      if (paints) return node;
      for (const child of node.children) queue.push(child);
    }
    return drawer.querySelector('[role="group"]') || drawer;
  }
  // v0.4.7 #62: Work Utility drawer geometry and stacking relation against Composer Surface bottom edge.
  function collectWorkUtilityDrawer() {
    const surface = findComposerSurfaceNode();
    if (!surface) return { found: false };
    const surfaceRect = surface.getBoundingClientRect();
    const surfaceCs = getComputedStyle(surface);
    const cardTop = surfaceRect.top ?? surfaceRect.y;
    const cardBottom = surfaceRect.bottom ?? (surfaceRect.y + surfaceRect.height);
    let drawer = null;
    let drawerCs = null;
    let hasRoleGroup = false;
    let buttonCount = 0;
    const directChildren = [];
    const collectDirectLayoutChildren = (parent, depth = 0) => {
      for (const child of parent.children) {
        if (getComputedStyle(child).display === 'contents' && depth < 3) {
          collectDirectLayoutChildren(child, depth + 1);
        } else {
          directChildren.push(child);
        }
      }
    };
    collectDirectLayoutChildren(surface, 0);
    for (const child of directChildren) {
      if (child.matches('[data-op-owned], dialog, [role="dialog"], [role="menu"]')) continue;
      if (child.querySelector('[contenteditable="true"], textarea')) continue;
      const cs = getComputedStyle(child);
      if (!/^(absolute|fixed)$/.test(cs.position || '')) continue;
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) continue;
      if (/grid/.test(cs.display || '')) continue;
      const roleGroup = child.matches('[role="group"]') || Boolean(child.querySelector('[role="group"]'));
      const buttons = [...child.querySelectorAll('button, [role="button"]')];
      if (!roleGroup && buttons.length === 0) continue;
      const childRect = child.getBoundingClientRect();
      const childTop = childRect.top ?? childRect.y;
      const childBottom = childRect.bottom ?? (childRect.y + childRect.height);
      if (!(childBottom > cardBottom - 1 || childTop >= cardTop + (surfaceRect.height || 0) * 0.5)) continue;
      drawer = child;
      drawerCs = cs;
      hasRoleGroup = roleGroup;
      buttonCount = buttons.length;
      break;
    }
    if (!drawer) {
      return {
        found: false,
        cardBottom: round(cardBottom),
        cardPosition: redactStyle(surfaceCs.position || ''),
        cardZIndex: redactStyle(surfaceCs.zIndex || '')
      };
    }
    const drawerSurface = findPaintedDrawerSurface(drawer);
    const drawerSurfaceRect = drawerSurface.getBoundingClientRect();
    const drawerSurfaceCs = getComputedStyle(drawerSurface);
    const drawerSurfaceTop = drawerSurfaceRect.top ?? drawerSurfaceRect.y;
    const drawerSurfaceBottom = drawerSurfaceRect.bottom ?? (drawerSurfaceRect.y + drawerSurfaceRect.height);
    const topDeltaPx = round(drawerSurfaceTop - cardBottom);
    const overlapPx = round(Math.max(0, cardBottom - drawerSurfaceTop));
    return {
      found: true,
      cardBottom: round(cardBottom),
      cardPosition: redactStyle(surfaceCs.position || ''),
      cardZIndex: redactStyle(surfaceCs.zIndex || ''),
      cardBorderBottomWidth: redactStyle(surfaceCs.borderBottomWidth || '0px'),
      drawerSurfaceTop: round(drawerSurfaceTop),
      drawerSurfaceBottom: round(drawerSurfaceBottom),
      topDeltaPx,
      overlapPx,
      overlapsCardBottom: drawerSurfaceTop < cardBottom - 0.5,
      position: redactStyle(drawerCs.position || ''),
      zIndex: redactStyle(drawerCs.zIndex || ''),
      top: redactStyle(drawerCs.top || ''),
      hasRoleGroup,
      buttonCount,
      drawer: describeNodeSummary(drawer),
      drawerSurface: {
        ...describeNodeSummary(drawerSurface),
        style: readRedactedStyles(drawerSurfaceCs, ['position', 'zIndex', 'backgroundColor', 'borderRadius', 'borderTopWidth', 'borderBottomWidth'])
      }
    };
  }
  function collect(spec) {
    if (typeof spec !== 'string' && spec.paintedFooter) return collectPaintedFooter(spec);
    if (typeof spec !== 'string' && spec.outerWrappers) return collectOuterWrappers(spec);
    if (typeof spec !== 'string' && spec.scrollerOverlap) return collectScrollerOverlap(spec.scrollerOverlap);
    if (typeof spec !== 'string' && spec.sidebarActive) return collectSidebarActive(spec);
    if (typeof spec !== 'string' && spec.composerButtons) return collectComposerButtons(spec);
    if (typeof spec !== 'string' && spec.modelCapsule) return collectModelCapsule();
    if (typeof spec !== 'string' && spec.dotsView) return collectDotsView();
    if (typeof spec !== 'string' && spec.composerSurfaceAncestors) return collectComposerSurfaceAncestors();
    if (typeof spec !== 'string' && spec.composerWidthAB) return collectComposerWidthAB();
    if (typeof spec !== 'string' && spec.workUtilityDrawer) return collectWorkUtilityDrawer();
    if (typeof spec !== 'string' && spec.siblingsAfter) {
      const nodes = [];
      for (let node = document.querySelector(spec.siblingsAfter)?.nextElementSibling; node; node = node.nextElementSibling) nodes.push(node);
      const limit = spec.limit != null ? Math.max(1, Number(spec.limit) || nodes.length) : nodes.length;
      return {
        count: nodes.length,
        samples: nodes.slice(0, limit).map(describeSibling)
      };
    }
    let nodes;
    let limit = typeof spec !== 'string' && spec.limit != null ? Math.max(1, Number(spec.limit) || SAMPLE_LIMIT) : SAMPLE_LIMIT;
    if (typeof spec === 'string') nodes = [...document.querySelectorAll(spec)];
    else if (spec.ancestorsOf) {
      limit = Math.max(1, Number(spec.depth || spec.limit) || 4);
      nodes = [];
      for (let node = document.querySelector(spec.ancestorsOf)?.parentElement; node && nodes.length < limit; node = node.parentElement) nodes.push(node);
    } else if (spec.cornerFloats) {
      nodes = collectCornerFloats();
    } else {
      nodes = [...document.querySelectorAll(spec.selector)];
      if (spec.where === 'grid') nodes = nodes.filter(node => /grid/.test(getComputedStyle(node).display));
    }
    return { count: nodes.length, samples: nodes.slice(0, limit).map(describe) };
  }

  const hostname = location.hostname;
  const site = /(^|\.)chatgpt\.com$|(^|\.)chat\.openai\.com$/.test(hostname) ? 'chatgpt' : /(^|\.)gemini\.google\.com$/.test(hostname) ? 'gemini' : 'unknown';
  const targets = { ...(TARGETS[site] || {}), ...(options.targets || {}) };
  const bottomSpec = BOTTOM_SELECTORS[site];
  const threadFooterNode = site === 'chatgpt' ? findThreadFooterNode() : null;
  const fallbackFooterNode = site === 'chatgpt' ? findComposerFooterContainer(document.querySelector('form[data-chatgpt-composer]')) : null;
  const dockNode = bottomSpec ? (document.querySelector(bottomSpec.dock) || threadFooterNode || fallbackFooterNode) : null;
  const result = {
    probe: 'obsidian-prism-structure-probe',
    version: 1,
    site,
    host: hostname,
    viewport: { width: innerWidth, height: innerHeight, devicePixelRatio },
    colorScheme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    root: { html: describe(document.documentElement), body: document.body ? describe(document.body) : null },
    bottomOffsets: {
      dockBottomOffset: elementBottomOffset(dockNode),
      threadFooterBottomOffset: elementBottomOffset(threadFooterNode),
      composerBottomOffset: bottomSpec ? bottomOffset(bottomSpec.composer) : null
    },
    targets: {}
  };
  for (const [name, spec] of Object.entries(targets)) {
    try { result.targets[name] = collect(spec); }
    catch (error) { result.targets[name] = { error: String(error && error.name || 'Error') }; }
  }
  return result;
})(typeof globalThis.__PRISM_PROBE_OPTIONS__ === 'object' && globalThis.__PRISM_PROBE_OPTIONS__ || {});
