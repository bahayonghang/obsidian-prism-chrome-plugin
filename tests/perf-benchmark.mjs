/**
 * Offline Playwright performance benchmark for Obsidian Prism Web (ChatGPT & Gemini).
 * Developer/CI verification tool — never included in packaged browser extensions.
 *
 * Usage:
 *   node tests/perf-benchmark.mjs                # Run 1x & 25x report for both hosts
 *   node tests/perf-benchmark.mjs --assert       # Enforce v0.4.5 + v0.4.8 performance budgets
 *   node tests/perf-benchmark.mjs --json         # Print machine-readable JSON only
 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const shouldAssert = args.has('--assert');
const jsonOnly = args.has('--json');

let playwright;
try {
  playwright = await import('playwright');
} catch {
  const modules = process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES;
  if (!modules) throw new Error('Install developer dependency playwright before running performance benchmarks.');
  const require = createRequire(import.meta.url);
  const mod = await import(pathToFileURL(require.resolve('playwright', { paths: [modules] })).href);
  playwright = mod.chromium ? mod : mod.default;
}

const chromiumType = playwright.chromium;
const executable = process.env.PRISM_BROWSER_EXECUTABLE ||
  (existsSync(chromiumType.executablePath()) ? undefined : existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
const launchOptions = { headless: true, ...(executable ? { executablePath: executable } : {}) };

const read = rel => fs.readFile(path.join(ROOT, rel), 'utf8');
const chromeManifest = JSON.parse(await read('manifest.json'));
const hostUrlFor = host => host === 'chatgpt' ? 'https://chatgpt.com/c/perf-benchmark' : 'https://gemini.google.com/app/perf-benchmark';
const hostPatternFor = host => host === 'chatgpt' ? 'https://chatgpt.com/*' : 'https://gemini.google.com/*';

function collectHostAssets(manifest, host) {
  const targetMatch = hostPatternFor(host);
  const css = [];
  const js = [];
  for (const group of manifest.content_scripts || []) {
    if (!Array.isArray(group.matches) || !group.matches.includes(targetMatch)) continue;
    for (const file of group.css || []) if (!css.includes(file)) css.push(file);
    for (const file of group.js || []) if (!js.includes(file)) js.push(file);
  }
  return { css, js };
}

const [chatgptHtml, geminiHtml] = await Promise.all([
  read('tests/fixtures/chatgpt-live.html'),
  read('tests/fixtures/gemini-live.html')
]);

const BUDGETS_25X = Object.freeze({
  initMs: 250,
  initRecalcs: 6,
  scanMs: 15,
  scanGcs: 1500,
  steadySetAttr: 0,
  steadyRemoveAttr: 0,
  scrollMs: 4,
  scrollGcs: 50,
  // 30 steps x 30ms has ~900ms emission floor (streamBurstMs <= 1100ms) plus 250ms trailing settle (streamWallMs <= 1350ms).
  streamBurstMs: 1100,
  streamWallMs: 1350,
  streamMainThreadMs: 150,
  streamCloneNode: 0,
  streamGcs: 5000,
  // v0.4.8 #67: menu / popover / tooltip churn schedules zero full scans.
  portalScans: 0,
  // v0.4.8 #68 / #70: forced full style recalc with Prism CSS vs host-only CSS (measured 6.5x ChatGPT, 4.7x Gemini; +20%).
  styleRecalcRatio: 8
});

async function profileHost(host, baseHtml, cloneCount) {
  const { css: cssFiles, js: jsFiles } = collectHostAssets(chromeManifest, host);
  const [cssSources, jsSources] = await Promise.all([
    Promise.all(cssFiles.map(read)),
    Promise.all(jsFiles.map(async file => ({ file, src: await read(file) })))
  ]);
  const contentScriptEntry = jsSources.find(item => item.file === 'src/content.js');
  const bootScripts = jsSources.filter(item => item.file !== 'src/content.js');

  const browser = await chromiumType.launch(launchOptions);
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');

    const url = hostUrlFor(host);
    await context.route(/^https?:\/\//, route => {
      if (route.request().url() === url) {
        return route.fulfill({ status: 200, contentType: 'text/html', body: baseHtml });
      }
      return route.abort('blockedbyclient');
    });

    await page.goto(url, { waitUntil: 'domcontentloaded' });

    const domStats = await page.evaluate(({ host, cloneCount }) => {
      const turnSel = host === 'chatgpt'
        ? '[data-turn-key], article[data-testid^="conversation-turn-"]'
        : 'user-query, model-response';
      const existing = [...document.querySelectorAll(turnSel)];
      if (existing.length && cloneCount > 1) {
        const parent = existing[existing.length - 1].parentElement;
        const frag = document.createDocumentFragment();
        for (let i = 1; i < cloneCount; i++) {
          for (const node of existing) {
            const clone = node.cloneNode(true);
            if (clone.hasAttribute('data-turn-key')) clone.setAttribute('data-turn-key', `${clone.getAttribute('data-turn-key')}-${i}`);
            frag.appendChild(clone);
          }
        }
        parent.appendChild(frag);
      }
      const nav = document.querySelector('nav, aside, bard-sidenav, side-navigation-v2');
      if (nav) {
        const sampleLink = nav.querySelector('a[href]');
        if (sampleLink && sampleLink.parentElement) {
          const existingLinks = nav.querySelectorAll('a[href]').length;
          for (let i = existingLinks; i < 40; i++) {
            const c = sampleLink.cloneNode(true);
            c.removeAttribute('aria-current');
            c.setAttribute('href', host === 'chatgpt' ? `/c/conv-${i}` : `/app/conv-${i}`);
            c.textContent = `Conversation thread #${i}`;
            sampleLink.parentElement.appendChild(c);
          }
        }
      }
      return {
        totalElements: document.querySelectorAll('*').length,
        turns: document.querySelectorAll(turnSel).length,
        pres: document.querySelectorAll('pre').length,
        buttonsAndLinks: document.querySelectorAll('button,[role="button"],a[href]').length
      };
    }, { host, cloneCount });

    await page.evaluate(() => {
      const store = {};
      window.chrome = {
        runtime: {
          id: 'perf-benchmark',
          sendMessage: (msg, cb) => cb?.({ ok: true, config: store.obsidianPrismWebConfig_v1 || {} }),
          getURL: p => p
        },
        storage: {
          local: {
            get: (keys, cb) => cb?.({ ...store }),
            set: (obj, cb) => { Object.assign(store, obj); cb?.(); }
          },
          onChanged: { addListener: () => {}, removeListener: () => {} }
        }
      };
    });

    // #68: forced full-document style recalc (universal rule insert/remove) isolates selector-matching cost.
    const measureStyleRecalc = async () => {
      const m0 = await getMetricsRaw();
      await page.evaluate(() => {
        for (let i = 0; i < 20; i++) {
          const style = document.createElement('style');
          // A property-neutral universal rule: every element re-runs selector matching and cascade,
          // but no computed value (and no var() dependency) changes.
          style.textContent = '* { cursor: auto; }';
          document.head.appendChild(style);
          void document.body.offsetTop;
          style.remove();
          void document.body.offsetTop;
        }
      });
      const m1 = await getMetricsRaw();
      return { recalcs: m1.RecalcStyleCount - m0.RecalcStyleCount, recalcMs: +((m1.RecalcStyleDuration - m0.RecalcStyleDuration) * 1000).toFixed(2) };
    };
    const getMetricsRaw = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
    const styleRecalcHost = await measureStyleRecalc();

    const cssStart = await page.evaluate(() => performance.now());
    for (const css of cssSources) await page.addStyleTag({ content: css });
    const cssInjectMs = await page.evaluate(t0 => {
      void document.documentElement.offsetHeight;
      return +(performance.now() - t0).toFixed(2);
    }, cssStart);

    const evalTimes = {};
    for (const { file, src } of bootScripts) {
      evalTimes[file] = await page.evaluate(code => {
        const s = performance.now();
        (0, eval)(code);
        return +(performance.now() - s).toFixed(2);
      }, src);
    }

    await page.evaluate(() => {
      const counts = { qsa: 0, qs: 0, gcs: 0, gbcr: 0, cloneNode: 0, matches: 0, closest: 0, setAttr: 0, removeAttr: 0 };
      window.__perfCounts = counts;
      window.__resetPerfCounts = () => { for (const k of Object.keys(counts)) counts[k] = 0; };
      window.__getPerfCounts = () => ({ ...counts });

      const wrap = (proto, name, key) => {
        const orig = proto[name];
        proto[name] = function (...a) { counts[key]++; return orig.apply(this, a); };
      };
      wrap(Document.prototype, 'querySelectorAll', 'qsa');
      wrap(Element.prototype, 'querySelectorAll', 'qsa');
      wrap(Document.prototype, 'querySelector', 'qs');
      wrap(Element.prototype, 'querySelector', 'qs');
      const origGcs = window.getComputedStyle;
      window.getComputedStyle = function (...a) { counts.gcs++; return origGcs.apply(this, a); };
      wrap(Element.prototype, 'getBoundingClientRect', 'gbcr');
      wrap(Node.prototype, 'cloneNode', 'cloneNode');
      wrap(Element.prototype, 'matches', 'matches');
      wrap(Element.prototype, 'closest', 'closest');
      wrap(Element.prototype, 'setAttribute', 'setAttr');
      wrap(Element.prototype, 'removeAttribute', 'removeAttr');
    });

    const getMetrics = async () => {
      const { metrics } = await cdp.send('Performance.getMetrics');
      const map = Object.fromEntries(metrics.map(m => [m.name, m.value]));
      return {
        layouts: map.LayoutCount,
        recalcs: map.RecalcStyleCount,
        layoutMs: +(map.LayoutDuration * 1000).toFixed(2),
        recalcMs: +(map.RecalcStyleDuration * 1000).toFixed(2),
        scriptMs: +(map.ScriptDuration * 1000).toFixed(2)
      };
    };
    const diff = (a, b) => ({
      layouts: b.layouts - a.layouts,
      recalcs: b.recalcs - a.recalcs,
      layoutMs: +(b.layoutMs - a.layoutMs).toFixed(2),
      recalcMs: +(b.recalcMs - a.recalcMs).toFixed(2),
      scriptMs: +(b.scriptMs - a.scriptMs).toFixed(2)
    });

    const mInit0 = await getMetrics();
    const { ms: initMs, counts: initCounts } = await page.evaluate(async code => {
      window.__resetPerfCounts();
      const t0 = performance.now();
      (0, eval)(code);
      while (!window.ObsidianPrismRuntime || window.ObsidianPrismRuntime.diagnostics().passes < 1) {
        await new Promise(r => setTimeout(r, 0));
      }
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      return { ms: +(performance.now() - t0).toFixed(2), counts: window.__getPerfCounts() };
    }, contentScriptEntry.src);
    const mInit1 = await getMetrics();

    const exactScan = await page.evaluate(async () => {
      let measured = null;
      const origST = window.setTimeout;
      window.setTimeout = function (fn, delay, ...rest) {
        if (delay >= 150 && delay <= 350) {
          return origST.call(this, () => {
            window.__resetPerfCounts();
            const s = performance.now();
            fn(...rest);
            measured = { ms: +(performance.now() - s).toFixed(2), counts: window.__getPerfCounts() };
          }, delay);
        }
        return origST.call(this, fn, delay, ...rest);
      };
      await new Promise(r => origST(r, 800));
      const formulasRendered = document.querySelectorAll('.op-formula-preview').length;
      window.ObsidianPrismRuntime.refresh();
      await new Promise(r => origST(r, 360));
      const withEstimate = measured;
      measured = null;
      window.ObsidianPrismRuntime.refresh();
      await new Promise(r => origST(r, 360));
      const withoutEstimate = measured;
      window.setTimeout = origST;
      return { withEstimate, withoutEstimate, formulasRendered };
    });

    const styleRecalcPrism = await measureStyleRecalc();

    // #67: portal overlay churn (menu open/close, ripple, focus classes, capsule aria-expanded) must not rescan.
    const portalChurn = await page.evaluate(async () => {
      const passes = () => window.ObsidianPrismRuntime.diagnostics().passes;
      await new Promise(r => setTimeout(r, 400));
      const before = passes();
      const capsule = document.querySelector('[data-op-model-capsule="true"]');
      let container = document.querySelector('.cdk-overlay-container');
      for (let i = 0; i < 6; i++) {
        if (!container) {
          container = document.createElement('div');
          container.className = 'cdk-overlay-container';
          container.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:1000';
          document.body.appendChild(container);
        }
        const pane = document.createElement('div');
        pane.className = 'cdk-overlay-pane';
        pane.style.cssText = 'position:absolute;left:40px;top:40px;pointer-events:auto';
        const menu = document.createElement('div');
        menu.setAttribute('role', 'menu');
        menu.className = 'mat-mdc-menu-panel';
        for (let j = 0; j < 4; j++) {
          const item = document.createElement('button');
          item.setAttribute('role', 'menuitemradio');
          item.textContent = 'Model ' + j;
          menu.appendChild(item);
        }
        pane.appendChild(menu);
        container.appendChild(pane);
        if (capsule) {
          capsule.setAttribute('aria-expanded', 'true');
          capsule.classList.add('cdk-focused', 'cdk-mouse-focused');
          const ripple = document.createElement('span');
          ripple.className = 'mat-ripple';
          capsule.appendChild(ripple);
        }
        await new Promise(r => setTimeout(r, 30));
        menu.classList.add('mat-menu-panel-animations-enabled');
        menu.firstElementChild.classList.add('active');
        await new Promise(r => setTimeout(r, 30));
        pane.remove();
        if (capsule) {
          capsule.setAttribute('aria-expanded', 'false');
          capsule.classList.remove('cdk-focused', 'cdk-mouse-focused');
          capsule.querySelector(':scope > .mat-ripple')?.remove();
        }
        await new Promise(r => setTimeout(r, 30));
      }
      await new Promise(r => setTimeout(r, 400));
      return { scans: passes() - before, hasCapsule: Boolean(capsule) };
    });

    const mScroll0 = await getMetrics();
    const scrollFrame = await page.evaluate(async host => {
      const scroller = document.querySelector('[data-op-thread-scroller="true"], [data-op-scroller-fade="true"], infinite-scroller, [data-testid="conversation-scroll-container"], main') || document;
      window.__resetPerfCounts();
      const s = performance.now();
      scroller.dispatchEvent(new Event('scroll', { bubbles: false }));
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      return { ms: +(performance.now() - s).toFixed(2), counts: window.__getPerfCounts() };
    }, host);
    const mScroll1 = await getMetrics();

    const mStream0 = await getMetrics();
    const streamBurst = await page.evaluate(async host => {
      const targetSel = host === 'chatgpt'
        ? '[data-markdown-text-style="assistant-message"] p, [data-message-author-role="assistant"] p'
        : 'model-response .md-content p, model-response p';
      const nodes = document.querySelectorAll(targetSel);
      const p = nodes[nodes.length - 1];
      if (!p) return { error: 'no assistant paragraph' };
      const textNode = document.createTextNode('');
      p.appendChild(textNode);
      window.__resetPerfCounts();
      const s = performance.now();
      for (let i = 0; i < 30; i++) {
        textNode.nodeValue += ` token_${i} `;
        await new Promise(r => setTimeout(r, 30));
      }
      const burstMs = +(performance.now() - s).toFixed(2);
      await new Promise(r => setTimeout(r, 250));
      return { burstMs, wallMs: +(performance.now() - s).toFixed(2), counts: window.__getPerfCounts() };
    }, host);
    const mStream1 = await getMetrics();

    return {
      host,
      cloneCount,
      cssFiles,
      domStats,
      cssInjectMs,
      evalTimes,
      formulasRendered: exactScan.formulasRendered,
      init: { ms: initMs, counts: initCounts, cdp: diff(mInit0, mInit1) },
      scanWithEstimate: exactScan.withEstimate,
      scanWithoutEstimate: exactScan.withoutEstimate,
      scrollFrame: { ...scrollFrame, cdp: diff(mScroll0, mScroll1) },
      portalChurn,
      styleRecalc: { host: styleRecalcHost, prism: styleRecalcPrism, overheadMs: +(styleRecalcPrism.recalcMs - styleRecalcHost.recalcMs).toFixed(2), ratio: +(styleRecalcPrism.recalcMs / Math.max(0.01, styleRecalcHost.recalcMs)).toFixed(2) },
      streamBurst: { ...streamBurst, cdp: diff(mStream0, mStream1) }
    };
  } finally {
    await browser.close();
  }
}

const results = [];
for (const [host, html] of [['chatgpt', chatgptHtml], ['gemini', geminiHtml]]) {
  results.push(await profileHost(host, html, 1));
  results.push(await profileHost(host, html, 25));
}

if (jsonOnly) {
  console.log(JSON.stringify(results, null, 2));
} else {
  for (const r of results) {
    const scrollMainMs = +(r.scrollFrame.cdp.scriptMs + r.scrollFrame.cdp.recalcMs + r.scrollFrame.cdp.layoutMs).toFixed(2);
    console.log(`\n=== ${r.host.toUpperCase()} ${r.cloneCount}x (${r.domStats.turns} turns, ${r.domStats.pres} pre, ${r.formulasRendered} formulas, ${r.domStats.totalElements} els) ===`);
    console.log(`  init:   ${r.init.ms}ms | recalcs=${r.init.cdp.recalcs} (${r.init.cdp.recalcMs}ms) | layouts=${r.init.cdp.layouts} (${r.init.cdp.layoutMs}ms) | gCS=${r.init.counts.gcs}`);
    console.log(`  scan+E: ${r.scanWithEstimate?.ms}ms | gCS=${r.scanWithEstimate?.counts.gcs} | qsa=${r.scanWithEstimate?.counts.qsa} | clone=${r.scanWithEstimate?.counts.cloneNode} | setAttr=${r.scanWithEstimate?.counts.setAttr} | rmAttr=${r.scanWithEstimate?.counts.removeAttr}`);
    console.log(`  scan-E: ${r.scanWithoutEstimate?.ms}ms | gCS=${r.scanWithoutEstimate?.counts.gcs} | setAttr=${r.scanWithoutEstimate?.counts.setAttr} | rmAttr=${r.scanWithoutEstimate?.counts.removeAttr}`);
    console.log(`  scroll: ${r.scrollFrame.ms}ms (main=${scrollMainMs}ms: script=${r.scrollFrame.cdp.scriptMs}ms, recalc=${r.scrollFrame.cdp.recalcMs}ms, layout=${r.scrollFrame.cdp.layoutMs}ms) | gCS=${r.scrollFrame.counts.gcs} | gBCR=${r.scrollFrame.counts.gbcr} | setAttr=${r.scrollFrame.counts.setAttr} | rmAttr=${r.scrollFrame.counts.removeAttr}`);
    console.log(`  portal: scans=${r.portalChurn.scans} (capsule=${r.portalChurn.hasCapsule})`);
    console.log(`  recalc: host=${r.styleRecalc.host.recalcMs}ms/${r.styleRecalc.host.recalcs} | +prism=${r.styleRecalc.prism.recalcMs}ms/${r.styleRecalc.prism.recalcs} | overhead=${r.styleRecalc.overheadMs}ms (x${r.styleRecalc.ratio})`);
    console.log(`  stream: burst=${r.streamBurst.burstMs}ms / settle=${r.streamBurst.wallMs}ms (script=${r.streamBurst.cdp.scriptMs}ms, recalc=${r.streamBurst.cdp.recalcMs}ms) | gCS=${r.streamBurst.counts.gcs} | clone=${r.streamBurst.counts.cloneNode}`);
  }
}

if (shouldAssert) {
  for (const r of results.filter(x => x.cloneCount === 25)) {
    const tag = `${r.host} 25x`;
    assert.equal(r.formulasRendered, 100, `${tag}: expected all 100 valid formulas rendered before steady scan (got ${r.formulasRendered})`);
    assert.ok(r.init.ms <= BUDGETS_25X.initMs, `${tag}: init ${r.init.ms}ms > ${BUDGETS_25X.initMs}ms`);
    assert.ok(r.init.cdp.recalcs <= BUDGETS_25X.initRecalcs, `${tag}: init recalcs ${r.init.cdp.recalcs} > ${BUDGETS_25X.initRecalcs}`);
    assert.ok(r.scanWithEstimate.ms <= BUDGETS_25X.scanMs, `${tag}: scan ${r.scanWithEstimate.ms}ms > ${BUDGETS_25X.scanMs}ms`);
    assert.ok(r.scanWithEstimate.counts.gcs <= BUDGETS_25X.scanGcs, `${tag}: scan gCS ${r.scanWithEstimate.counts.gcs} > ${BUDGETS_25X.scanGcs}`);
    assert.equal(r.scanWithoutEstimate.counts.setAttr, BUDGETS_25X.steadySetAttr, `${tag}: steady setAttr ${r.scanWithoutEstimate.counts.setAttr} !== 0`);
    assert.equal(r.scanWithoutEstimate.counts.removeAttr, BUDGETS_25X.steadyRemoveAttr, `${tag}: steady removeAttr ${r.scanWithoutEstimate.counts.removeAttr} !== 0`);
    const scrollMainMs = +(r.scrollFrame.cdp.scriptMs + r.scrollFrame.cdp.recalcMs + r.scrollFrame.cdp.layoutMs).toFixed(2);
    assert.ok(scrollMainMs <= BUDGETS_25X.scrollMs, `${tag}: scroll main-thread ${scrollMainMs}ms > ${BUDGETS_25X.scrollMs}ms`);
    assert.ok(r.scrollFrame.counts.gcs <= BUDGETS_25X.scrollGcs, `${tag}: scroll gCS ${r.scrollFrame.counts.gcs} > ${BUDGETS_25X.scrollGcs}`);
    assert.ok(r.streamBurst.burstMs <= BUDGETS_25X.streamBurstMs, `${tag}: stream burst ${r.streamBurst.burstMs}ms > ${BUDGETS_25X.streamBurstMs}ms`);
    assert.ok(r.streamBurst.wallMs <= BUDGETS_25X.streamWallMs, `${tag}: stream settle ${r.streamBurst.wallMs}ms > ${BUDGETS_25X.streamWallMs}ms`);
    const streamMainMs = +(r.streamBurst.cdp.scriptMs + r.streamBurst.cdp.recalcMs + r.streamBurst.cdp.layoutMs).toFixed(2);
    assert.ok(streamMainMs <= BUDGETS_25X.streamMainThreadMs, `${tag}: stream main-thread ${streamMainMs}ms > ${BUDGETS_25X.streamMainThreadMs}ms`);
    assert.equal(r.streamBurst.counts.cloneNode, BUDGETS_25X.streamCloneNode, `${tag}: stream cloneNode ${r.streamBurst.counts.cloneNode} !== 0`);
    assert.ok(r.styleRecalc.ratio <= BUDGETS_25X.styleRecalcRatio, `${tag}: Prism style recalc ratio x${r.styleRecalc.ratio} > x${BUDGETS_25X.styleRecalcRatio}`);
    assert.equal(r.portalChurn.scans, BUDGETS_25X.portalScans, `${tag}: portal churn scheduled ${r.portalChurn.scans} scans`);
    assert.ok(r.streamBurst.counts.gcs <= BUDGETS_25X.streamGcs, `${tag}: stream gCS ${r.streamBurst.counts.gcs} > ${BUDGETS_25X.streamGcs}`);
  }
  if (!jsonOnly) console.log('\nPASS: all 25x v0.4.5 performance budgets satisfied.');
}
