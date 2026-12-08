/**
 * Offline browser regression suite. No login, account access, or live service request.
 * Chromium: unpacked extension loading/settings plus injected DOM regressions.
 * Firefox: DOM regressions using a Promise-only WebExtension API test double.
 * Run `npm run build && npm run test:browser`; select PRISM_BROWSER=firefox as needed.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { checkRealActionPopup, checkPopupIntrinsicSize } from './popup-regressions.mjs';
import { checkLiveFixtureBaselines } from './live-fixtures.mjs';
import { checkTwoRowComposer } from './composer-two-row.mjs';
import { checkLiveTurnsAndCapacity } from './live-turns.mjs';
import { checkHeadingTypography } from './heading-typography.mjs';
import { checkLiveWidthPresets } from './live-width.mjs';
// v0.3.1 #22 blur Composer Scrim
import { checkLiveComposerScrim } from './live-scrim.mjs';
// v0.4.0 #27 Bottom Dock singleton handover & dynamic collision avoidance
import { checkBottomDock } from './bottom-dock.mjs';
// v0.4.1 #33 Gemini Code Surface nesting/contrast & dual-host Native Math Surface readability/overflow
import { checkCodeAndNativeMathSurfaces } from './code-math-surface.mjs';
// v0.4.1 #34 Dual-host offline Temml MathML Formula Preview, toggle, copy preservation, fold coordination & zero-residue restore
import { checkFormulaPreview } from './formula-preview.mjs';
import { checkSidebarActiveHighlight } from './sidebar-highlight.mjs';
// v0.4.8 #69 Stream Ink gate: data-op-stream-ink + CSS.highlights lifecycle and zero residue
import { checkStreamInk } from './stream-ink.mjs';
import { paragraphWidth, waitUntil } from './measure.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARTIFACTS = path.join(ROOT, 'test-artifacts');
await fs.mkdir(ARTIFACTS, { recursive: true });
const engine = process.env.PRISM_BROWSER || 'chromium';
if (!['chromium', 'firefox'].includes(engine)) throw new Error('PRISM_BROWSER must be chromium or firefox');
let playwright;
try { playwright = await import('playwright'); }
catch {
  const modules = process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES;
  if (!modules) throw new Error('Install developer dependency playwright before running browser tests.');
  const require = createRequire(import.meta.url);
  const mod = await import(pathToFileURL(require.resolve('playwright', { paths: [modules] })).href);
  playwright = mod[engine] ? mod : mod.default;
}
const type = playwright[engine];
const executable = process.env.PRISM_BROWSER_EXECUTABLE || (existsSync(type.executablePath()) ? undefined : engine === 'chromium' && existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
const launchOptions = { headless: true, ...(executable ? { executablePath: executable } : {}) };
const source = async relative => fs.readFile(path.join(ROOT, relative), 'utf8');
const fixtures = { chatgpt: await source('tests/fixtures/chatgpt.html'), gemini: await source('tests/fixtures/gemini.html') };
const homeFixtures = { chatgpt: await source('tests/fixtures/chatgpt-home.html'), gemini: await source('tests/fixtures/gemini-home.html') };
const fixtureURLs = { chatgpt: 'https://chatgpt.com/prism-offline-fixture', gemini: 'https://gemini.google.com/prism-offline-fixture' };
// Probe-derived fixtures (see tests/live-fixtures.mjs and .trellis/research/live-host-dom.md).
const liveFixtures = { chatgpt: await source('tests/fixtures/chatgpt-live.html'), gemini: await source('tests/fixtures/gemini-live.html') };
const probeSource = await source('tools/structure-probe.js');
const scriptFiles = ['src/config-schema.js', 'src/early-boot.js', 'vendor/temml/temml.min.js', 'src/formula.js', 'src/adapters.js', 'src/content.js'];
const scripts = await Promise.all(scriptFiles.map(source));
const [tokensCss, commonCss, chatgptCss, geminiCss, temmlCss] = await Promise.all([
  'styles/prism-tokens.css', 'styles/common.css', 'styles/host-chatgpt.css', 'styles/host-gemini.css', 'vendor/temml/temml-local.css'
].map(source));
const stylesByHost = {
  chatgpt: [tokensCss, commonCss, chatgptCss, temmlCss],
  gemini: [tokensCss, commonCss, geminiCss, temmlCss]
};
const styles = [tokensCss, commonCss, chatgptCss, geminiCss, temmlCss];

async function interceptFixtures(context) {
  await context.route(/^https?:\/\//, async route => {
    const url = new URL(route.request().url());
    const host = url.hostname === 'chatgpt.com' ? 'chatgpt' : url.hostname === 'gemini.google.com' ? 'gemini' : null;
    if (host && url.pathname === '/prism-offline-fixture') return route.fulfill({ status: 200, contentType: 'text/html', body: fixtures[host] });
    if (host && url.pathname === '/prism-offline-home') return route.fulfill({ status: 200, contentType: 'text/html', body: homeFixtures[host] });
    if (host && url.pathname === '/prism-live-fixture') return route.fulfill({ status: 200, contentType: 'text/html', body: liveFixtures[host] });
    // Every non-fixture HTTP request is blocked, including translation endpoints.
    return route.abort('blockedbyclient');
  });
}

async function prepareNativeOptionsWindow(page) {
  // With viewport:null, script readiness can precede the first native window
  // layout. Activate this ordinary tab and size its containing browser window;
  // never emulate the viewport of the later action-popup target.
  const bounds = await page.evaluate(async () => {
    const tab = await chrome.tabs.getCurrent();
    if (!tab || !document.body.classList.contains('is-options-page')) throw new Error('Expected an ordinary full-options tab');
    await chrome.windows.update(tab.windowId, { state: 'normal', focused: true });
    return chrome.windows.update(tab.windowId, { width: 1280, height: 900 });
  });
  await page.bringToFront();
  await page.waitForFunction(async () => {
    const measure = () => {
      const body = document.body?.getBoundingClientRect();
      const workspace = document.querySelector('#settings-scroll')?.getBoundingClientRect();
      return body && workspace ? [innerWidth, innerHeight, document.documentElement.clientWidth, document.documentElement.clientHeight, document.documentElement.scrollWidth, document.documentElement.scrollHeight, body.width, body.height, workspace.width, workspace.height] : null;
    };
    const before = measure();
    if (document.visibilityState !== 'visible' || !before || before[0] < 1000 || before[1] < 600 || before.some(value => value <= 0)) return false;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const after = measure();
    return after && after.every((value, index) => value > 0 && Math.abs(value - before[index]) < 1);
  }, undefined, { timeout: 10000 });
  const cdp = await page.context().newCDPSession(page);
  try {
    const deadline = Date.now() + 10000;
    let ready = false;
    while (Date.now() < deadline) {
      const metrics = await cdp.send('Page.getLayoutMetrics');
      const viewport = metrics.cssLayoutViewport || metrics.layoutViewport;
      const content = metrics.cssContentSize || metrics.contentSize;
      if (viewport && content && viewport.clientWidth >= 1000 && viewport.clientHeight >= 600 && content.width > 0 && content.height > 0) {
        ready = true;
        break;
      }
      await page.waitForTimeout(100);
    }
    if (!ready) throw new Error('Timed out waiting for non-zero native options window CDP layout metrics');
  } finally {
    await cdp.detach().catch(() => {});
  }
  console.log(`NOTE native options window ready: ${bounds.width}×${bounds.height}, state=${bounds.state}`);
}

async function captureNativeScreenshot(page, screenshotOptions) {
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      return await page.screenshot(screenshotOptions);
    } catch (error) {
      if (attempt === 5 || !/Cannot take screenshot with 0 (width|height)/i.test(error?.message || '')) throw error;
      await page.bringToFront();
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await page.waitForTimeout(200);
    }
  }
}

async function actualChromiumExtension() {
  const extensionDir = path.resolve(ROOT, process.env.PRISM_EXTENSION_DIR || 'dist/chrome');
  const manifest = JSON.parse(await fs.readFile(path.join(extensionDir, 'manifest.json'), 'utf8'));
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'prism-extension-test-'));
  let context, options, chat, popup;
  try {
    context = await playwright.chromium.launchPersistentContext(profile, {
      ...launchOptions, channel: executable ? undefined : 'chromium',
      headless: process.env.PRISM_ACTION_HEADED === '1' ? false : launchOptions.headless,
      viewport: null,
      ignoreDefaultArgs: ['--disable-extensions'],
      args: ['--window-size=1280,900', `--disable-extensions-except=${extensionDir}`, `--load-extension=${extensionDir}`]
    });
    await interceptFixtures(context);
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', { timeout: 20000 });
    const workerURL = new URL(worker.url());
    const extensionOrigin = workerURL.protocol + '//' + workerURL.host;
    const options = await context.newPage();
    const errors = [];
    options.on('pageerror', error => errors.push(error.message));
    await options.goto(extensionOrigin + '/' + manifest.options_ui.page);
    await options.waitForFunction(() => Boolean(document.querySelector('#settings-fields') && !document.querySelector('#settings-fields').disabled));
    assert.equal(await options.locator('#cfg-enabled').isChecked(), true);
    await options.emulateMedia({ colorScheme: 'light' });
    await options.waitForFunction(() => document.documentElement.getAttribute('data-op-scheme') === 'light' && getComputedStyle(document.documentElement).colorScheme === 'light');
    assert.equal(await options.evaluate(() => document.documentElement.getAttribute('data-op-effective-palette')), 'crystal');
    await options.emulateMedia({ colorScheme: 'dark' });
    await options.waitForFunction(() => document.documentElement.getAttribute('data-op-scheme') === 'dark' && getComputedStyle(document.documentElement).colorScheme === 'dark');
    assert.equal(await options.evaluate(() => document.documentElement.getAttribute('data-op-effective-palette')), 'obsidian');
    await options.emulateMedia({ colorScheme: null });
    await options.evaluate(async () => {
      await ObsidianPrismSchema.saveConfig({ uiThemeMode: 'dark', themeMode: 'dark', palette: 'warm', language: 'en-US' });
    });
    await options.waitForFunction(() => document.documentElement.getAttribute('data-op-scheme') === 'dark' && getComputedStyle(document.documentElement).colorScheme === 'dark');
    await prepareNativeOptionsWindow(options);
    await captureNativeScreenshot(options, { path: path.join(ARTIFACTS, 'chromium-options-dark.png'), fullPage: true });
    await options.locator('#tab-motion').click();
    await captureNativeScreenshot(options, { path: path.join(ARTIFACTS, 'chromium-options-motion-dark.png'), fullPage: true });
    await options.evaluate(() => ObsidianPrismSchema.saveConfig({ uiThemeMode: 'light', themeMode: 'light', lightPreset: 'alabaster' }));
    await options.waitForFunction(() => document.documentElement.getAttribute('data-op-scheme') === 'light' && getComputedStyle(document.documentElement).colorScheme === 'light');
    await captureNativeScreenshot(options, { path: path.join(ARTIFACTS, 'chromium-options-motion-light.png'), fullPage: true });
    await options.locator('#tab-appearance').click();
    await captureNativeScreenshot(options, { path: path.join(ARTIFACTS, 'chromium-options-light.png'), fullPage: true });
    await options.evaluate(() => ObsidianPrismSchema.saveConfig({ uiThemeMode: 'dark', themeMode: 'dark', lightPreset: 'crystal' }));
    chat = await context.newPage();
    await chat.goto(fixtureURLs.chatgpt);
    await chat.waitForFunction(() => document.documentElement.getAttribute('data-op-effective-palette') === 'warm');
    await chat.waitForSelector('.op-code-fold-bar');
    assert.equal(await chat.locator('.op-code-fold-bar').count(), 1);
    // Changing uiThemeMode must lock Options theme without touching open ChatGPT Host Surface or #chat-preview.
    await options.locator('#cfg-uiThemeMode').selectOption('light');
    await options.waitForFunction(() => document.documentElement.getAttribute('data-op-scheme') === 'light' && getComputedStyle(document.documentElement).colorScheme === 'light');
    await waitUntil(async () => (await options.evaluate(() => ObsidianPrismSchema.loadConfig())).uiThemeMode === 'light', 'options uiThemeMode=light');
    await chat.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await options.evaluate(() => document.documentElement.getAttribute('data-op-effective-palette')), 'crystal');
    assert.equal(await options.locator('#btn-ui-theme').getAttribute('data-ui-theme'), 'light');
    assert.equal(await options.locator('#chat-preview').getAttribute('data-preview-scheme'), 'dark');
    assert.equal(await options.locator('#chat-preview').getAttribute('data-preview-palette'), 'warm');
    assert.equal(await chat.evaluate(() => document.documentElement.getAttribute('data-op-scheme')), 'dark');
    assert.equal(await chat.evaluate(() => document.documentElement.getAttribute('data-op-effective-palette')), 'warm');
    // Under Native Palette ('host'), settings UI falls back to crystal/obsidian with matching color-scheme.
    await options.evaluate(() => ObsidianPrismSchema.saveConfig({ palette: 'host', lightPreset: 'host', uiThemeMode: 'light' }));
    await options.waitForFunction(() => document.documentElement.getAttribute('data-op-effective-palette') === 'crystal');
    assert.equal(await options.evaluate(() => getComputedStyle(document.documentElement).colorScheme), 'light');
    await chat.waitForFunction(() => document.documentElement.getAttribute('data-op-effective-palette') === 'host');
    await options.evaluate(() => ObsidianPrismSchema.saveConfig({ uiThemeMode: 'dark' }));
    await options.waitForFunction(() => document.documentElement.getAttribute('data-op-effective-palette') === 'obsidian');
    assert.equal(await options.evaluate(() => getComputedStyle(document.documentElement).colorScheme), 'dark');
    await options.evaluate(() => ObsidianPrismSchema.saveConfig({ palette: 'warm', lightPreset: 'crystal', uiThemeMode: 'auto' }));
    await chat.waitForFunction(() => document.documentElement.getAttribute('data-op-effective-palette') === 'warm');
    await options.evaluate(() => ObsidianPrismSchema.saveConfig({ enabled: false }));
    await chat.waitForFunction(() => !document.documentElement.hasAttribute('data-op-enabled'));
    assert.equal(await chat.locator('[data-op-owned]').count(), 0);
    assert.equal(await options.evaluate(() => document.documentElement.getAttribute('data-op-enabled')), 'true', 'settings UI stays themed even when Prism is disabled');
    await options.evaluate(() => ObsidianPrismSchema.saveConfig({ enabled: true, palette: 'obsidian' }));
    await chat.waitForFunction(() => document.documentElement.getAttribute('data-op-effective-palette') === 'obsidian');
    await chat.waitForSelector('.op-code-fold-bar');
    assert.equal(await options.locator('[role="tab"]').count(), 5);
    await options.locator('#tab-appearance').focus();
    await options.keyboard.press('ArrowRight');
    assert.equal(await options.locator('#tab-motion').getAttribute('aria-selected'), 'true');
    await checkRealActionPopup({ context, worker, options, popupURL: extensionOrigin + '/' + manifest.action.default_popup, artifacts: ARTIFACTS });
    // Ordinary-tab interactions below supplement the real action-popup check.
    popup = await context.newPage();
    await popup.setViewportSize({ width: 440, height: 600 });
    popup.on('pageerror', error => errors.push(error.message));
    await popup.goto(extensionOrigin + '/' + manifest.action.default_popup);
    await popup.waitForFunction(() => Boolean(document.querySelector('#settings-fields') && !document.querySelector('#settings-fields').disabled));
    assert.equal(await popup.locator('#cfg-mascot').count(), 0);
    assert.equal(await popup.locator('#btn-ui-theme').isVisible(), true);
    assert.equal(await popup.locator('#cfg-uiThemeMode').isVisible(), true);
    assert.equal(await popup.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'popup appearance tab has no horizontal overflow in en-US');
    await popup.locator('#cfg-language').selectOption('zh-CN');
    await popup.waitForFunction(() => document.documentElement.lang === 'zh-CN');
    assert.equal(await popup.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'popup appearance tab has no horizontal overflow in zh-CN');
    await popup.locator('#cfg-language').selectOption('en-US');
    await popup.waitForFunction(() => document.documentElement.lang === 'en-US');
    await popup.screenshot({ path: path.join(ARTIFACTS, 'chromium-popup-appearance.png') });
    await popup.locator('#tab-motion').click();
    for (const id of ['cfg-ambientStyle', 'cfg-ambientTexture', 'cfg-motionSpeed', 'cfg-ambientIntensity', 'cfg-composerGlow']) assert.equal(await popup.locator('#' + id).count(), 1, `motion control ${id} must be available`);
    assert.equal(await popup.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'popup has no horizontal overflow');
    assert.equal(await popup.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 2), true, 'popup scroll stays inside its workspace');
    await popup.screenshot({ path: path.join(ARTIFACTS, 'chromium-popup-motion.png') });
    await popup.locator('[data-choice="ambientStyle"][data-value="spotlight"]').click();
    await waitUntil(async () => (await popup.evaluate(() => ObsidianPrismSchema.loadConfig())).ambientStyle === 'spotlight', 'ambientStyle=spotlight');
    await popup.locator('#cfg-ambientTexture').selectOption('grid');
    await waitUntil(async () => (await popup.evaluate(() => ObsidianPrismSchema.loadConfig())).ambientTexture === 'grid', 'ambientTexture=grid');
    await popup.locator('#tab-reading').click();
    await popup.waitForFunction(() => document.body.dataset.activeTab === 'reading');
    assert.equal(await popup.locator('#panel-reading').isVisible(), true);
    assert.equal(await popup.locator('#cfg-formulaPreview').count(), 1, 'Reading tab must include #cfg-formulaPreview');
    assert.equal(await popup.locator('#cfg-formulaPreview').isChecked(), true);
    const formulaLabel = await popup.locator('label[for="cfg-formulaPreview"]').textContent();
    assert.ok(formulaLabel && formulaLabel.includes('Formula preview'), `expected Formula preview label, got "${formulaLabel}"`);
    assert.equal(await popup.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'popup reading tab has no horizontal overflow');
    await popup.locator('#cfg-formulaPreview').click();
    await waitUntil(async () => (await popup.evaluate(() => ObsidianPrismSchema.loadConfig())).formulaPreview === false, 'formulaPreview=false');
    await options.waitForFunction(() => document.getElementById('cfg-formulaPreview')?.checked === false);
    await popup.locator('#cfg-formulaPreview').click();
    await waitUntil(async () => (await popup.evaluate(() => ObsidianPrismSchema.loadConfig())).formulaPreview === true, 'formulaPreview=true');
    await options.waitForFunction(() => document.getElementById('cfg-formulaPreview')?.checked === true);
    assert.equal(await popup.locator('#cfg-contentWidth').inputValue(), 'standard');
    await popup.locator('#cfg-contentWidth').selectOption('wide');
    await waitUntil(async () => (await popup.evaluate(() => ObsidianPrismSchema.loadConfig())).contentWidth === 'wide', 'contentWidth=wide');
    await popup.locator('#cfg-contentWidth').selectOption('standard');
    await waitUntil(async () => (await popup.evaluate(() => ObsidianPrismSchema.loadConfig())).contentWidth === 'standard', 'contentWidth=standard');
    assert.equal(await popup.locator('#cfg-contextWindowTokens').inputValue(), 'auto');
    await popup.locator('#cfg-contextWindowTokens').selectOption('400000');
    await waitUntil(async () => (await popup.evaluate(() => ObsidianPrismSchema.loadConfig())).contextWindowTokens === 400000, 'contextWindowTokens=400000');
    await popup.locator('#cfg-contextWindowTokens').selectOption('auto');
    await waitUntil(async () => (await popup.evaluate(() => ObsidianPrismSchema.loadConfig())).contextWindowTokens === 'auto', 'contextWindowTokens=auto');
    await options.setViewportSize({ width: 420, height: 600 });
    assert.equal(await options.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'full options remain responsive at 420 pixels');
    await options.screenshot({ path: path.join(ARTIFACTS, 'chromium-options-420.png') });
    await options.locator('#tab-appearance').click();
    await options.waitForFunction(() => document.body.dataset.activeTab === 'appearance');
    assert.equal(await options.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'full options appearance tab remains responsive at 420 pixels in en-US');
    await options.locator('#cfg-language').selectOption('zh-CN');
    await options.waitForFunction(() => document.documentElement.lang === 'zh-CN');
    assert.equal(await options.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'full options appearance tab remains responsive at 420 pixels in zh-CN');
    await options.locator('#cfg-language').selectOption('en-US');
    await options.waitForFunction(() => document.documentElement.lang === 'en-US');
    await options.locator('#tab-reading').click();
    await options.waitForFunction(() => document.body.dataset.activeTab === 'reading');
    assert.equal(await options.locator('#cfg-formulaPreview').isVisible(), true);
    assert.equal(await options.locator('#cfg-formulaPreview').isChecked(), true);
    assert.equal(await options.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'full options reading tab remains responsive at 420 pixels');
    await popup.locator('#file-import').setInputFiles({ name: 'legacy-prism-settings.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ format: 'obsidian-prism-web', settings: { mascot: 'cat', palette: 'warm', ambientIntensity: 35, thoughtTranslate: true } })) });
    await waitUntil(async () => (await popup.evaluate(() => ObsidianPrismSchema.loadConfig())).ambientIntensity === 35, 'legacy import ambientIntensity=35');
    const imported = await popup.evaluate(() => ObsidianPrismSchema.loadConfig());
    assert.equal(Object.hasOwn(imported, 'mascot'), false, 'legacy backups cannot reintroduce pets');
    assert.equal(imported.thoughtTranslate, false, 'import does not silently enable external translation');
    await popup.locator('#file-import').setInputFiles({ name: 'ui-theme-settings.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ format: 'obsidian-prism-web', settings: { uiThemeMode: 'light', palette: 'obsidian' } })) });
    await waitUntil(async () => (await popup.evaluate(() => ObsidianPrismSchema.loadConfig())).uiThemeMode === 'light', 'imported uiThemeMode=light');
    assert.equal((await popup.evaluate(() => ObsidianPrismSchema.loadConfig())).uiThemeMode, 'light');
    assert.deepEqual(errors, []);
    console.log('PASS Chromium unpacked extension: service worker, options, uiThemeMode decoupling, serialized settings, live content updates and keyboard tabs');
  } catch (error) {
    const current = popup || chat || options;
    if (current && !current.isClosed()) await current.screenshot({ path: path.join(ARTIFACTS, 'chromium-extension-failure.png'), fullPage: true }).catch(() => {});
    throw error;
  } finally {
    if (context) await context.close();
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
  }
}

async function surfaceSnapshot(page) {
  return page.evaluate(() => {
    const read = selector => {
      const node = typeof selector === 'string' ? document.querySelector(selector) : selector;
      if (!node) return null;
      const style = getComputedStyle(node);
      const borderWidth = style.borderWidth;
      const hasBorder = borderWidth.split(' ').some(value => parseFloat(value) > 0);
      return { background: style.backgroundColor, backgroundImage: style.backgroundImage, maskImage: style.maskImage || 'none', border: hasBorder ? style.borderColor : null, borderWidth, radius: style.borderRadius, shadow: style.boxShadow };
    };
    const pseudo = (node, type) => {
      const style = getComputedStyle(node, type);
      return { background: style.backgroundColor, backgroundImage: style.backgroundImage, maskImage: style.maskImage || 'none', content: style.content, display: style.display };
    };
    return { sidebar: read('[data-fixture-sidebar]'), composer: read('[data-fixture-composer]'), composerBody: read('[data-composer-body]'), footerAttachment: read('[data-fixture-footer-attachment]'),
      backdrops: [...document.querySelectorAll('[data-fixture-backdrop]')].map(node => ({ ...read(node), before: pseudo(node, '::before'), after: pseudo(node, '::after') })) };
  });
}

async function chatgptLayoutSnapshot(page) {
  return page.evaluate(() => {
    const spacer = document.querySelector('[data-testid="conversation-turn-spacer"], .thread-bottom-spacer');
    const thread = document.querySelector('.thread');
    const dock = document.querySelector('#thread-bottom');
    const composerCol = dock?.querySelector('.composer-container');
    const hint = dock?.querySelector('.composer-hint');
    const composer = document.querySelector('[data-fixture-composer]');
    return {
      spacerHeight: spacer ? Math.round(spacer.getBoundingClientRect().height * 10) / 10 : null,
      threadPaddingBottom: thread ? parseFloat(getComputedStyle(thread).paddingBottom) : null,
      composerColPaddingTop: composerCol ? parseFloat(getComputedStyle(composerCol).paddingTop) : null,
      composerColPaddingBottom: composerCol ? parseFloat(getComputedStyle(composerCol).paddingBottom) : null,
      hintMarginTop: hint ? parseFloat(getComputedStyle(hint).marginTop) : null,
      hintMarginBottom: hint ? parseFloat(getComputedStyle(hint).marginBottom) : null,
      hintBottomGap: hint ? Math.round((innerHeight - hint.getBoundingClientRect().bottom) * 10) / 10 : null,
      composerBottomGap: composer ? Math.round((innerHeight - composer.getBoundingClientRect().bottom) * 10) / 10 : null
    };
  });
}

async function assertComposerBackdrops(page, nativeSurfaces) {
  await page.waitForFunction(() =>
    [...document.querySelectorAll('[data-fixture-backdrop]')].every(node => node.getAttribute('data-op-composer-backdrop') === 'true') &&
    Boolean(document.querySelector('[data-op-composer-dock="true"]'))
  );
  const current = await surfaceSnapshot(page);
  const backdropMeta = await page.evaluate(() => [...document.querySelectorAll('[data-fixture-backdrop]')].map(node => ({
    isDock: node.getAttribute('data-op-composer-dock') === 'true',
    isScrim: node.getAttribute('data-op-composer-scrim') === 'true',
    isNativeFade: node.classList.contains('native-composer-fade')
  })));
  assert.ok(current.backdrops.length >= 4, 'conversation fixture must include multiple opaque dock layers and a decorative fade');
  assert.equal(backdropMeta.filter(meta => meta.isDock).length, 1, 'exactly one outermost dock layer acts as the composer dock');
  assert.equal(backdropMeta.filter(meta => meta.isScrim).length, 0, 'in-flow flex-sibling fixture dock does not draw an overlaid scrim');
  const transparent = value => value === 'transparent' || /^rgba\(\s*0,\s*0,\s*0,\s*0\s*\)$/.test(value);
  for (const [index, layer] of current.backdrops.entries()) {
    const meta = backdropMeta[index];
    assert.ok(transparent(layer.background), `dock layer ${index} background-color must stay transparent`);
    assert.notEqual(layer.background, 'rgb(255, 255, 255)', `dock layer ${index} must not paint a solid white slab`);
    assert.equal(layer.backgroundImage, 'none', `dock layer ${index}${meta.isNativeFade ? ' (.native-composer-fade)' : ''} must reveal the themed canvas without a solid slab`);
    assert.equal(layer.maskImage, 'none', `dock layer ${index} mask-image must stay cleared`);
    for (const type of ['before', 'after']) {
      assert.ok(transparent(layer[type].background) && layer[type].backgroundImage === 'none', `dock layer ${index} ${type} must not retain an opaque fade`);
      assert.equal(layer[type].maskImage, 'none', `dock layer ${index} ${type} mask-image must stay cleared`);
      assert.equal(layer[type].content, nativeSurfaces.backdrops[index][type].content, 'decorative pseudo content is preserved');
      assert.equal(layer[type].display, nativeSurfaces.backdrops[index][type].display, 'decorative pseudo display is preserved');
    }
  }
  assert.deepEqual(current.footerAttachment, nativeSurfaces.footerAttachment, 'native footer attachments retain their own painted controls');
  assert.equal(await page.locator('[data-fixture-footer-attachment][data-op-composer-backdrop]').count(), 0);
  assert.equal(await page.locator('[data-fixture-composer][data-op-composer-backdrop]').count(), 0, 'the input card is not part of the page backdrop');

  const isActiveChatGPTRestyle = await page.evaluate(() =>
    document.documentElement.getAttribute('data-op-host') === 'chatgpt' &&
    document.documentElement.getAttribute('data-op-home') === 'false' &&
    document.documentElement.getAttribute('data-op-composer') === 'true'
  );
  if (isActiveChatGPTRestyle) {
    const layout = await chatgptLayoutSnapshot(page);
    assert.ok(layout.spacerHeight !== null && layout.spacerHeight > 0 && layout.spacerHeight <= 32, `ChatGPT active spacer must converge cleanly (<= 32px), got ${layout.spacerHeight}`);
    assert.equal(layout.threadPaddingBottom, 24, 'ChatGPT active thread column bottom padding should tighten to 24px');
    assert.equal(layout.composerColPaddingTop, 8, 'ChatGPT composer column top padding should tighten to 8px');
    assert.equal(layout.composerColPaddingBottom, 14, 'ChatGPT composer column bottom padding should be 14px');
    assert.equal(layout.hintMarginTop, 6, 'ChatGPT composer hint top margin should be 6px');
    assert.equal(layout.hintMarginBottom, 0, 'ChatGPT composer hint bottom margin should be 0px');
    assert.ok(layout.hintBottomGap >= 12 && layout.hintBottomGap <= 28, `ChatGPT composer footer bottom margin should stay between 12px and 28px, got ${layout.hintBottomGap}`);
    assert.ok(layout.composerBottomGap >= 12 && layout.composerBottomGap <= 40, `ChatGPT composer surface bottom gap with compact hint should stay tight, got ${layout.composerBottomGap}`);

    const previousScrollTop = await page.evaluate(() => {
      const scroller = document.querySelector('[data-prism-test-scroller]');
      const prev = scroller.scrollTop;
      scroller.scrollTop = scroller.scrollHeight;
      return prev;
    });
    const turnActionsCheck = await page.evaluate(() => {
      const scroller = document.querySelector('[data-prism-test-scroller]');
      const dock = document.querySelector('[data-op-composer-dock="true"]');
      const actions = document.querySelector('.thread article:last-of-type .turn-actions, .thread article:last-of-type [data-testid="turn-actions"]');
      const btn = actions?.querySelector('button');
      if (!scroller || !dock || !actions || !btn) return null;
      const scrollerRect = scroller.getBoundingClientRect();
      const dockRect = dock.getBoundingClientRect();
      const actionsRect = actions.getBoundingClientRect();
      const btnRect = btn.getBoundingClientRect();
      const hit = document.elementFromPoint(btnRect.left + btnRect.width / 2, btnRect.top + btnRect.height / 2);
      return {
        visibleInScroller: actionsRect.top >= scrollerRect.top - 1 && actionsRect.bottom <= scrollerRect.bottom + 1,
        aboveDock: actionsRect.bottom <= dockRect.top,
        clickable: Boolean(hit && actions.contains(hit))
      };
    });
    assert.ok(turnActionsCheck, 'last assistant turn must expose .turn-actions');
    assert.equal(turnActionsCheck.visibleInScroller, true, 'last .turn-actions must remain completely inside the visible scroll viewport');
    assert.equal(turnActionsCheck.aboveDock, true, 'last .turn-actions must not overlap the composer dock');
    assert.equal(turnActionsCheck.clickable, true, 'last .turn-actions button must remain hit-testable and clickable');
    await page.locator('.thread article:last-of-type .turn-actions button').first().click({ trial: true });
    await page.evaluate(prev => { document.querySelector('[data-prism-test-scroller]').scrollTop = prev; }, previousScrollTop);
  }
}

async function sidebarSelectionSnapshot(page) {
  return page.locator('[data-fixture-current-row]').evaluate(row => [row, ...row.querySelectorAll('*')].map(node => {
    const style = getComputedStyle(node);
    return { background: style.backgroundColor, shadow: style.boxShadow, color: style.color };
  }));
}

async function assertSingleSidebarHighlight(page) {
  await page.waitForFunction(() => document.querySelector('[data-fixture-current-row]')?.getAttribute('data-op-sidebar-active') === 'true');
  await settledSurfaceStyle(page, '[data-fixture-current-row]', 'boxShadow');
  const layers = await sidebarSelectionSnapshot(page);
  assert.match(layers[0].shadow, /inset/, 'the selected interactive row has one selection edge');
  assert.deepEqual(layers.slice(1).map(value => value.shadow), layers.slice(1).map(() => 'none'), 'nested links and title markers must not paint extra selection brackets');
  assert.equal(await page.locator('[data-fixture-current-row] [data-op-sidebar-active]').count(), 0, 'selection belongs to the outer interactive row only');
}

async function exerciseSidebarSelection(page, nativeSelection) {
  await assertSingleSidebarHighlight(page);
  for (let pass = 0; pass < 3; pass++) {
    const before = await page.evaluate(() => { const count = ObsidianPrismRuntime.diagnostics().passes; ObsidianPrismRuntime.refresh(); return count; });
    await page.waitForFunction(before => ObsidianPrismRuntime.diagnostics().passes > before, before);
    await assertSingleSidebarHighlight(page);
  }
  // A child title alone may carry active state; the outer row still owns paint.
  const beforeInnerState = await page.evaluate(() => {
    const row = document.querySelector('[data-fixture-current-row]');
    window.__nativeActiveAttributes = [row, ...row.querySelectorAll('*')].map(node => [node, ['aria-current', 'aria-selected', 'data-active'].map(name => [name, node.getAttribute(name)])]);
    for (const [node, attributes] of __nativeActiveAttributes) for (const [name] of attributes) node.removeAttribute(name);
    row.querySelector('[data-fixture-selected-title]').setAttribute('aria-selected', 'true');
    return ObsidianPrismRuntime.diagnostics().passes;
  });
  await page.waitForFunction(before => ObsidianPrismRuntime.diagnostics().passes > before, beforeInnerState);
  await assertSingleSidebarHighlight(page);
  // Change only active-state attributes, as a client-side navigation does.
  await page.evaluate(() => {
    for (const [node, attributes] of __nativeActiveAttributes) for (const [name] of attributes) node.removeAttribute(name);
    document.querySelector('[data-fixture-sidebar] a[href="#energy"]').setAttribute('aria-current', 'page');
  });
  await page.waitForFunction(() => document.querySelector('[data-fixture-sidebar] a[href="#energy"]')?.getAttribute('data-op-sidebar-active') === 'true' && !document.querySelector('[data-fixture-current-row]')?.hasAttribute('data-op-sidebar-active'));
  assert.equal(await page.locator('[data-fixture-sidebar] [data-op-sidebar-active="true"]').count(), 1, 'selection moves without leaving the previous edge behind');
  await page.evaluate(() => {
    document.querySelector('[data-fixture-sidebar] a[href="#energy"]').removeAttribute('aria-current');
    for (const [node, attributes] of __nativeActiveAttributes) for (const [name, value] of attributes) if (value !== null) node.setAttribute(name, value);
    const group = document.createElement('div'); group.id = 'prism-independent-active-rows'; group.setAttribute('data-active', 'true');
    group.innerHTML = '<a href="#project-a" aria-selected="true"><span data-active="true">Synthetic project A</span></a><a href="#project-b" aria-selected="true"><span data-active="true">Synthetic project B</span></a>';
    document.querySelector('[data-fixture-sidebar] .history-list').append(group);
  });
  await page.waitForFunction(() => document.querySelectorAll('#prism-independent-active-rows > a[data-op-sidebar-active="true"]').length === 2);
  assert.equal(await page.locator('#prism-independent-active-rows[data-op-sidebar-active], #prism-independent-active-rows span[data-op-sidebar-active]').count(), 0, 'a noninteractive group does not swallow independent active rows or style their titles');
  await page.evaluate(() => document.getElementById('prism-independent-active-rows').remove());
  await assertSingleSidebarHighlight(page);
  await page.evaluate(() => __prismFixture.patch({ sidebarStyle: 'native' }));
  await page.waitForFunction(() => !document.querySelector('[data-fixture-sidebar] [data-op-sidebar-active]'));
  await settledSurfaceStyle(page, '[data-fixture-current-row]', 'boxShadow');
  assert.deepEqual(await sidebarSelectionSnapshot(page), nativeSelection, 'native sidebar mode restores each original nested row style');
  await page.evaluate(() => __prismFixture.patch({ sidebarStyle: 'glass' }));
  await assertSingleSidebarHighlight(page);
}

async function settledSurfaceStyle(page, selector, property) {
  return page.locator(selector).evaluate(async (node, property) => {
    const deadline = performance.now() + 1500;
    while (performance.now() < deadline) {
      // Flush the new rule, then allow CSS transitions to enter the animation list.
      getComputedStyle(node)[property];
      await new Promise(resolve => requestAnimationFrame(resolve));
      const active = node.getAnimations().filter(animation => animation.playState !== 'finished' && animation.playState !== 'idle' && Number.isFinite(animation.effect?.getComputedTiming().endTime));
      if (!active.length) return { value: getComputedStyle(node)[property], focused: node.contains(document.activeElement) };
      let timer;
      try {
        await Promise.race([
          Promise.all(active.map(animation => animation.finished.catch(() => undefined))),
          new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Surface transitions did not settle within 1500 ms')), Math.max(1, deadline - performance.now())); })
        ]);
      } finally { clearTimeout(timer); }
    }
    throw new Error('Surface transitions did not settle within 1500 ms');
  }, property);
}

async function surfaceColors(page, selector) {
  return page.locator(selector).evaluate(node => ({ foreground: getComputedStyle(node).color, background: getComputedStyle(node).backgroundColor }));
}

function assertContrastRatio(foregroundValue, backgroundValue, label) {
  const parse = value => {
    const srgb = value.startsWith('color(srgb ');
    if (!srgb && !/^rgba?\(/.test(value)) return null;
    const numbers = value.match(/-?\d*\.?\d+/g)?.map(Number);
    if (!numbers || numbers.length < 3 || (numbers.length > 3 && numbers[3] !== 1)) return null;
    return numbers.slice(0, 3).map(number => number / (srgb ? 1 : value.includes('%') ? 100 : 255));
  };
  const foreground = parse(foregroundValue), background = parse(backgroundValue);
  assert.ok(foreground && background, `${label}: expected opaque sRGB fixture colors, received ${JSON.stringify({ foreground: foregroundValue, background: backgroundValue })}`);
  const luminance = rgb => rgb.map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
  const a = luminance(foreground), b = luminance(background);
  const contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  assert.ok(contrast >= 4.5, `${label}: settled text needs readable contrast; measured ${contrast.toFixed(2)}:1 (${foregroundValue} on ${backgroundValue})`);
}

async function assertReadableSurface(page, selector, label) {
  await settledSurfaceStyle(page, selector, 'backgroundColor');
  const colors = await surfaceColors(page, selector);
  assertContrastRatio(colors.foreground, colors.background, label);
}

async function codeSurfaceSnapshot(page) {
  return page.evaluate(() => {
    const read = (selector, props) => {
      const node = document.querySelector(selector);
      if (!node) return null;
      const style = getComputedStyle(node);
      return Object.fromEntries(props.map(prop => [prop, style[prop]]));
    };
    return {
      shell: read('[data-testid="code-block"], code-block', ['backgroundColor', 'borderColor', 'overflow']),
      header: read('.code-header, .code-block-decoration', ['backgroundColor', 'color']),
      headerButton: read('.code-header button, .code-block-decoration button', ['color', 'borderColor']),
      headerSvg: read('.code-header svg, .code-block-decoration svg', ['color', 'fill', 'stroke']),
      well: read(':is([data-testid="code-block"], code-block) pre', ['backgroundColor', 'color']),
      code: read(':is([data-testid="code-block"], code-block) pre code', ['backgroundColor', 'color']),
      keyword: read(':is([data-testid="code-block"], code-block) pre code .hljs-keyword', ['color']),
      number: read(':is([data-testid="code-block"], code-block) pre code .hljs-number', ['color']),
      inlineCode: read('code.inline-code', ['backgroundColor', 'color', 'borderColor'])
    };
  });
}

async function assertCodeSurfaceContrast(page, host, palette) {
  await page.waitForFunction(expected => document.documentElement.getAttribute('data-op-effective-palette') === expected, palette);
  await settledSurfaceStyle(page, '[data-op-code-surface="true"]', 'backgroundColor');
  await settledSurfaceStyle(page, '[data-op-code-header="true"]', 'backgroundColor');
  const snap = await codeSurfaceSnapshot(page);
  assert.ok(snap.shell && snap.header && snap.headerButton && snap.headerSvg && snap.well && snap.code && snap.keyword && snap.number && snap.inlineCode, `${host} ${palette}: all code surface fixture nodes must exist`);
  assert.notEqual(snap.shell.overflow, 'hidden', `${host} ${palette}: outer code shell must not clip sticky headers with overflow:hidden`);
  assert.equal(snap.headerSvg.fill, 'none', `${host} ${palette}: stroke-based header SVG must not be filled solid`);
  assert.equal(snap.well.backgroundColor, snap.code.backgroundColor, `${host} ${palette}: pre and pre code share the code well background`);
  assertContrastRatio(snap.header.color, snap.header.backgroundColor, `${host} ${palette} code header`);
  assertContrastRatio(snap.headerButton.color, snap.header.backgroundColor, `${host} ${palette} code header button`);
  assertContrastRatio(snap.headerSvg.color, snap.header.backgroundColor, `${host} ${palette} code header SVG`);
  assertContrastRatio(snap.code.color, snap.code.backgroundColor, `${host} ${palette} code well text`);
  assertContrastRatio(snap.keyword.color, snap.code.backgroundColor, `${host} ${palette} syntax .hljs-keyword`);
  assertContrastRatio(snap.number.color, snap.code.backgroundColor, `${host} ${palette} syntax .hljs-number`);
  assert.notEqual(snap.keyword.color, snap.code.color, `${host} ${palette}: .hljs-keyword uses distinct syntax token color`);
  assert.notEqual(snap.number.color, snap.code.color, `${host} ${palette}: .hljs-number uses distinct syntax token color`);
  assertContrastRatio(snap.inlineCode.color, snap.inlineCode.backgroundColor, `${host} ${palette} inline code`);
}

async function settleFixtureScreenshot(page) {
  // Only native surface transitions; the ambient drift intentionally remains live.
  await Promise.all([
    settledSurfaceStyle(page, '[data-fixture-composer]', 'boxShadow'),
    assertReadableSurface(page, '[data-fixture-current-row]', 'active history')
  ]);
}

async function decorationVisible(page, selector) {
  return page.evaluate(selector => {
    let element = document.querySelector(selector);
    if (!element) return false;
    for (; element; element = element.parentElement) {
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    }
    return true;
  }, selector);
}

async function assertDecorationsPaused(page) {
  const moving = await page.evaluate(() => [...document.querySelectorAll('#op-ambient-stage *')].filter(node => {
    const style = getComputedStyle(node);
    return style.animationName !== 'none' && style.animationPlayState.split(',').some(value => value.trim() !== 'paused');
  }).map(node => node.className));
  assert.deepEqual(moving, [], 'ambient animation pauses when motion is disabled or the page is hidden');
}

async function composerControlsSnapshot(page) {
  return page.evaluate(() => {
    const readStyle = (node, props) => {
      if (!node) return null;
      const style = getComputedStyle(node);
      return Object.fromEntries(props.map(prop => [prop, style[prop]]));
    };
    const composer = document.querySelector('[data-fixture-composer]');
    const editor = composer?.querySelector('[contenteditable="true"]');
    const tools = composer?.querySelector('.composer-tools');
    const addBtn = document.querySelector('button[data-testid="composer-plus-btn"], button[data-test-id="upload-file-button"]');
    const modelBtn = document.querySelector('button[data-testid="model-switcher-dropdown-button"], button[data-test-id="bard-mode-menu-button"]');
    const modelTier = modelBtn?.querySelector('.model-tier, .mode-tier');
    const primaryBtn = composer?.querySelector('button[data-testid="send-button"], button[data-test-id="send-button"], .send-button');
    const chip = document.querySelector('button[data-testid="composer-mode-pill"], button.toolbox-drawer-item-button');
    const beforeStyle = modelBtn ? getComputedStyle(modelBtn, '::before') : null;
    const addRect = addBtn?.getBoundingClientRect();
    const primaryRect = primaryBtn?.getBoundingClientRect();
    return {
      composer: composer ? {
        style: readStyle(composer, ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderRadius', 'borderTopWidth', 'outlineStyle', 'boxShadow', 'borderColor']),
        parentTag: composer.parentElement?.tagName || null
      } : null,
      editor: editor ? {
        style: readStyle(editor, ['minHeight', 'paddingBottom', 'caretColor']),
        text: editor.textContent
      } : null,
      tools: tools ? { style: readStyle(tools, ['marginTop']) } : null,
      addBtn: addBtn ? {
        attr: addBtn.getAttribute('data-op-composer-add'),
        parentTag: addBtn.parentElement?.tagName || null,
        style: readStyle(addBtn, ['width', 'height', 'minWidth', 'paddingTop', 'paddingLeft', 'borderRadius', 'borderTopWidth', 'borderTopColor', 'backgroundColor', 'display', 'alignItems', 'justifyContent']),
        rect: { width: Math.round(addRect.width), height: Math.round(addRect.height) }
      } : null,
      modelBtn: modelBtn ? {
        attr: modelBtn.getAttribute('data-op-model-capsule'),
        parentTag: modelBtn.parentElement?.tagName || null,
        style: readStyle(modelBtn, ['borderRadius', 'borderTopWidth', 'borderTopColor', 'backgroundColor', 'color', 'paddingTop', 'paddingLeft', 'paddingRight', 'minHeight', 'height', 'minWidth', 'gap', 'display', 'alignItems', 'fontFamily', 'fontSize', 'fontWeight']),
        rect: { width: Math.round(modelBtn.getBoundingClientRect().width), height: Math.round(modelBtn.getBoundingClientRect().height) },
        before: beforeStyle ? {
          content: beforeStyle.content,
          width: beforeStyle.width,
          height: beforeStyle.height,
          borderRadius: beforeStyle.borderRadius,
          clipPath: beforeStyle.clipPath,
          backgroundColor: beforeStyle.backgroundColor
        } : null,
        tier: readStyle(modelTier, ['color', 'fontWeight']),
        text: modelBtn.textContent,
        childCount: modelBtn.children.length
      } : null,
      primaryAction: primaryBtn ? {
        attr: primaryBtn.getAttribute('data-op-composer-primary-action'),
        parentTag: primaryBtn.parentElement?.tagName || null,
        style: readStyle(primaryBtn, ['width', 'height', 'minWidth', 'borderRadius', 'backgroundColor', 'color', 'display', 'alignItems', 'justifyContent']),
        rect: { width: Math.round(primaryRect.width), height: Math.round(primaryRect.height) }
      } : null,
      chip: chip ? {
        attr: chip.getAttribute('data-op-composer-chip'),
        parentTag: chip.parentElement?.tagName || null,
        style: readStyle(chip, ['borderRadius', 'borderTopWidth', 'borderTopColor', 'backgroundColor', 'color', 'paddingTop', 'paddingLeft'])
      } : null
    };
  });
}

function composerSurfaceAndGeometry(snapshot) {
  const copy = structuredClone(snapshot);
  if (copy.editor?.style) delete copy.editor.style.caretColor;
  if (copy.addBtn?.style) delete copy.addBtn.style.borderTopColor;
  if (copy.modelBtn?.style) {
    delete copy.modelBtn.style.color;
    delete copy.modelBtn.style.borderTopColor;
  }
  if (copy.modelBtn?.tier) delete copy.modelBtn.tier.color;
  if (copy.primaryAction?.style) {
    delete copy.primaryAction.style.backgroundColor;
    delete copy.primaryAction.style.color;
  }
  if (copy.chip?.style) {
    delete copy.chip.style.color;
    delete copy.chip.style.borderTopColor;
  }
  return copy;
}

async function settleComposerControls(page) {
  await Promise.all([
    settledSurfaceStyle(page, '[data-fixture-composer]', 'boxShadow'),
    settledSurfaceStyle(page, 'button[data-testid="composer-plus-btn"], button[data-test-id="upload-file-button"]', 'backgroundColor'),
    settledSurfaceStyle(page, 'button[data-testid="model-switcher-dropdown-button"], button[data-test-id="bard-mode-menu-button"]', 'backgroundColor'),
    settledSurfaceStyle(page, 'button[data-testid="send-button"], button[data-test-id="send-button"], .send-button', 'backgroundColor'),
    settledSurfaceStyle(page, 'button[data-testid="composer-mode-pill"], button.toolbox-drawer-item-button', 'backgroundColor')
  ]);
}

async function assertComposerControlsThemed(page, host, palette, nativeControls) {
  await page.waitForFunction(() =>
    document.querySelector('[data-fixture-composer]')?.getAttribute('data-op-composer-surface') === 'true' &&
    document.querySelector('[data-op-composer-add="true"]') &&
    document.querySelector('[data-op-model-capsule="true"]') &&
    document.querySelector('[data-op-composer-primary-action="true"]') &&
    document.querySelector('[data-op-composer-chip="true"]')
  );
  await settleComposerControls(page);
  const snap = await composerControlsSnapshot(page);
  assert.ok(snap.composer && snap.editor && snap.tools && snap.addBtn && snap.modelBtn && snap.primaryAction && snap.chip, `${host} ${palette}: all composer & capsule nodes must exist`);

  assert.equal(snap.composer.style.paddingTop, '10px');
  assert.equal(snap.composer.style.paddingRight, '12px');
  assert.equal(snap.composer.style.paddingBottom, '8px');
  assert.equal(snap.composer.style.paddingLeft, '12px');
  assert.equal(snap.composer.style.borderRadius, '12px');
  assert.equal(snap.composer.style.borderTopWidth, '1px');
  assert.equal(snap.composer.style.outlineStyle, 'none');
  assert.match(snap.composer.style.boxShadow, /inset/);
  assert.equal(snap.composer.parentTag, nativeControls.composer.parentTag);

  assert.ok(parseFloat(snap.editor.style.minHeight) >= 36 && parseFloat(snap.editor.style.minHeight) <= 44, `${host} ${palette}: editor min-height in [36, 44]`);
  assert.equal(snap.editor.style.paddingBottom, '2px', `${host} ${palette}: editor padding-bottom is 2px`);
  assert.notEqual(snap.editor.style.caretColor, nativeControls.editor.style.caretColor);
  assert.equal(snap.tools.style.marginTop, '6px');

  assert.equal(snap.addBtn.attr, 'true');
  assert.equal(snap.addBtn.parentTag, nativeControls.addBtn.parentTag);
  assert.equal(snap.addBtn.rect.width, 30, `${host} ${palette}: circular + width is 30px`);
  assert.equal(snap.addBtn.rect.height, 30, `${host} ${palette}: circular + height is 30px`);
  assert.ok(parseFloat(snap.addBtn.style.borderRadius) >= 999, `${host} ${palette}: circular + border-radius >= 999px`);
  assert.ok(parseFloat(snap.addBtn.style.borderTopWidth) >= 1);
  assert.ok(['inline-flex', 'flex'].includes(snap.addBtn.style.display), `${host} ${palette}: circular + uses flex layout, got ${snap.addBtn.style.display}`);
  assert.equal(snap.addBtn.style.alignItems, 'center');
  assert.equal(snap.addBtn.style.justifyContent, 'center');
  assert.notEqual(snap.addBtn.style.backgroundColor, nativeControls.addBtn.style.backgroundColor);

  assert.equal(snap.modelBtn.attr, 'true');
  assert.equal(snap.modelBtn.parentTag, nativeControls.modelBtn.parentTag);
  assert.ok(parseFloat(snap.modelBtn.style.borderRadius) >= 999);
  assert.ok(parseFloat(snap.modelBtn.style.borderTopWidth) >= 1);
  assert.ok(['inline-flex', 'flex'].includes(snap.modelBtn.style.display), `${host} ${palette}: model capsule uses flex layout, got ${snap.modelBtn.style.display}`);
  assert.equal(snap.modelBtn.style.alignItems, 'center');
  assert.equal(snap.modelBtn.style.paddingLeft, '13px');
  assert.equal(snap.modelBtn.style.paddingRight, '14px');
  assert.equal(snap.modelBtn.style.minHeight, '32px');
  assert.equal(snap.modelBtn.style.height, '32px');
  assert.equal(snap.modelBtn.style.minWidth, '108px');
  assert.ok(snap.modelBtn.rect.width >= 108, `${host} ${palette}: model capsule width >= 108px (got ${snap.modelBtn.rect.width}px)`);
  assert.equal(snap.modelBtn.style.gap, '7px');
  assert.equal(snap.modelBtn.style.fontSize, '13.5px');
  assert.doesNotMatch(snap.modelBtn.style.fontFamily, /monospace/i);
  assert.equal(snap.modelBtn.style.backgroundColor, snap.addBtn.style.backgroundColor, `${host} ${palette}: model capsule shares neutral pill fill with +`);
  assert.notEqual(snap.modelBtn.style.backgroundColor, nativeControls.modelBtn.style.backgroundColor);
  assert.equal(snap.modelBtn.before.content, '""');
  assert.equal(snap.modelBtn.before.width, '12px');
  assert.equal(snap.modelBtn.before.height, '12px');
  assert.notEqual(snap.modelBtn.before.borderRadius, '50%');
  assert.match(snap.modelBtn.before.clipPath, /^polygon\(/);
  assert.equal(snap.modelBtn.before.backgroundColor, snap.modelBtn.tier.color, `${host} ${palette}: ::before star and tier tag share --op-accent`);
  assert.notEqual(snap.modelBtn.tier.color, snap.modelBtn.style.color);
  assert.ok(Number(snap.modelBtn.tier.fontWeight) >= 600);
  assert.equal(snap.modelBtn.childCount, nativeControls.modelBtn.childCount, `${host} ${palette}: ::before star adds zero DOM elements`);
  assert.equal(snap.modelBtn.text, nativeControls.modelBtn.text, `${host} ${palette}: native model text preserved`);

  assert.equal(snap.primaryAction.attr, 'true');
  assert.equal(snap.primaryAction.parentTag, nativeControls.primaryAction.parentTag);
  assert.equal(snap.primaryAction.rect.width, 32, `${host} ${palette}: primary action width is 32px`);
  assert.equal(snap.primaryAction.rect.height, 32, `${host} ${palette}: primary action height is 32px`);
  assert.ok(parseFloat(snap.primaryAction.style.borderRadius) >= 999);
  assert.ok(['inline-flex', 'flex'].includes(snap.primaryAction.style.display));
  assert.equal(snap.primaryAction.style.alignItems, 'center');
  assert.equal(snap.primaryAction.style.justifyContent, 'center');
  assert.notEqual(snap.primaryAction.style.backgroundColor, nativeControls.primaryAction.style.backgroundColor);
  assertContrastRatio(snap.primaryAction.style.color, snap.primaryAction.style.backgroundColor, `${host} ${palette} primary action`);

  assert.equal(snap.chip.attr, 'true');
  assert.equal(snap.chip.parentTag, nativeControls.chip.parentTag);
  assert.ok(parseFloat(snap.chip.style.borderRadius) >= 999);
  assert.ok(parseFloat(snap.chip.style.borderTopWidth) >= 1);
  assert.equal(snap.chip.style.paddingTop, '0px');
  assert.equal(snap.chip.style.paddingLeft, '11px');
  assert.notEqual(snap.chip.style.backgroundColor, nativeControls.chip.style.backgroundColor);

  assert.equal(await page.locator('.op-repo-capsule, .op-branch-capsule, [data-op-repo-capsule], [data-op-branch-capsule]').count(), 0);
}

async function exerciseNativeComposer(page) {
  const editor = page.locator('[data-fixture-composer] [contenteditable="true"]');
  await editor.click();
  await editor.fill('A short composition test');
  const result = await editor.evaluate(node => {
    const seen = [];
    const remember = event => seen.push(event.type);
    node.addEventListener('compositionstart', remember);
    node.addEventListener('compositionend', remember);
    node.dispatchEvent(new CompositionEvent('compositionstart', { data: '运行', bubbles: true }));
    const composingKey = new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, isComposing: true, bubbles: true, cancelable: true });
    node.dispatchEvent(composingKey);
    node.dispatchEvent(new CompositionEvent('compositionend', { data: '运行指标', bubbles: true }));
    node.removeEventListener('compositionstart', remember); node.removeEventListener('compositionend', remember);
    return { text: node.textContent, focused: document.activeElement === node, prevented: composingKey.defaultPrevented, seen };
  });
  assert.equal(result.focused, true);
  assert.equal(result.text, 'A short composition test', 'decorative effects never rewrite typed text');
  assert.equal(result.prevented, false, 'composition keyboard events keep native behavior');
  assert.deepEqual(result.seen, ['compositionstart', 'compositionend']);
  await editor.fill('');
  await editor.evaluate(node => node.blur());
}

function fixtureBridge(input) {
  const kind = typeof input === 'string' ? input : input.kind;
  const listeners = new Set();
  let stored = { enabled: true, themeMode: 'dark', palette: 'obsidian', language: 'en-US', ...(input.initial || {}) };
  let releaseStorage;
  const storageReady = input.holdStorage ? new Promise(resolve => { releaseStorage = resolve; }) : Promise.resolve();
  window.__prismFixture = { translations: [], fetches: [], scrolls: [], config: () => stored, translationMode: 'success' };
  window.__prismFixture.releaseStorage = () => releaseStorage?.();
  const bridge = fn => kind === 'firefox'
    ? (...args) => {
      if (args.some(arg => typeof arg === 'function')) throw new Error('Firefox API callback mismatch');
      return Promise.resolve().then(() => fn(...args));
    }
    : (...args) => {
      const callback = args.pop();
      Promise.resolve().then(() => fn(...args)).then(callback);
    };
  const patch = values => {
    const previous = stored;
    stored = window.ObsidianPrismSchema.sanitizeConfig({ ...stored, ...values });
    for (const listener of listeners) listener({ obsidianPrismWebConfig_v1: { oldValue: previous, newValue: stored } }, 'local');
    return stored;
  };
  window.__prismFixture.patch = patch;
  const api = {
    runtime: {
      id: 'offline-fixture', getURL: value => 'chrome-extension://offline-fixture/' + value,
      openOptionsPage: bridge(() => undefined),
      sendMessage: bridge(message => {
        if (message.type === 'OP_CONFIG_PATCH') return { ok: true, config: patch(message.patch) };
        if (message.type === 'OP_CONFIG_RESET') return { ok: true, config: patch(window.ObsidianPrismSchema.DEFAULT_CONFIG) };
        if (message.type === 'OP_CONTENT_WIDTH_SET') {
          if (!window.ObsidianPrismSchema.ENUMS.contentWidth.includes(message.contentWidth)) return { ok: false, error: 'INVALID_CONTENT_WIDTH' };
          return { ok: true, config: patch({ contentWidth: message.contentWidth }) };
        }
        if (message.type === 'OP_TRANSLATE') {
          window.__prismFixture.translations.push(message.text);
          if (window.__prismFixture.translationMode === 'error') return { ok: false, error: 'TRANSLATION_REQUEST_FAILED' };
          if (window.__prismFixture.translationMode === 'deferred') return new Promise(resolve => { window.__prismFixture.resolveTranslation = resolve; });
          return { ok: true, text: '<b id="prism-test-unsafe">Translated offline</b>' };
        }
        return { ok: true };
      })
    },
    storage: { local: { get: bridge(async () => { await storageReady; return { obsidianPrismWebConfig_v1: stored }; }) }, onChanged: { addListener: fn => listeners.add(fn), removeListener: fn => listeners.delete(fn) } }
  };
  if (kind === 'firefox') window.browser = api; else window.chrome = api;
  const originalScroll = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (...args) { window.__prismFixture.scrolls.push(this.textContent.slice(0, 80)); return originalScroll.apply(this, args); };
  window.fetch = (...args) => { window.__prismFixture.fetches.push(args[0]); return Promise.reject(new Error('No network allowed in offline fixtures')); };
}

async function savedDisabledStartup(browser) {
  const context = await browser.newContext();
  await interceptFixtures(context);
  await context.addInitScript(fixtureBridge, { kind: engine === 'firefox' ? 'firefox' : 'chrome', initial: { enabled: false }, holdStorage: true });
  const page = await context.newPage();
  try {
    await page.goto(fixtureURLs.chatgpt);
    await page.evaluate(() => {
      window.__enabledTransitions = [];
      new MutationObserver(() => __enabledTransitions.push(document.documentElement.getAttribute('data-op-enabled'))).observe(document.documentElement, { attributes: true, attributeFilter: ['data-op-enabled'] });
    });
    for (const content of stylesByHost.chatgpt) await page.addStyleTag({ content });
    for (const content of scripts) await page.addScriptTag({ content });
    await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await page.evaluate(() => ObsidianPrismRuntime.diagnostics().enabled), false);
    assert.equal(await page.locator('[data-op-owned]').count(), 0);
    await page.evaluate(async () => { __prismFixture.releaseStorage(); await ObsidianPrismReady; });
    await page.waitForTimeout(50);
    await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
    assert.equal(await page.evaluate(() => ObsidianPrismRuntime.diagnostics().enabled), false);
    assert.equal(await page.evaluate(() => __enabledTransitions.includes('true')), false, 'saved disabled state must never briefly activate defaults');
    assert.equal(await page.locator('[data-op-owned]').count(), 0);
    console.log(`PASS ${engine} saved-disabled startup: pageshow and media events cannot activate default settings`);
  } finally { await context.close(); }
}

async function exerciseHomeEffects(browser, host) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, reducedMotion: 'no-preference' });
  await interceptFixtures(context);
  await context.addInitScript(fixtureBridge, { kind: engine === 'firefox' ? 'firefox' : 'chrome', initial: { mascot: 'cat' } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(fixtureURLs[host].replace('/prism-offline-fixture', '/prism-offline-home'));
    const nativeSurfaces = await surfaceSnapshot(page);
    for (const content of stylesByHost[host]) await page.addStyleTag({ content });
    for (const content of scripts) await page.addScriptTag({ content });
    await page.waitForFunction(() => document.documentElement.getAttribute('data-op-home') === 'true');
    await page.waitForSelector('#op-ambient-stage', { state: 'attached' });
    if (host === 'chatgpt') {
      const { composer, composerBody } = await surfaceSnapshot(page);
      const transparent = 'rgba(0, 0, 0, 0)';
      assert.notEqual(nativeSurfaces.composerBody.background, transparent);
      assert.match(nativeSurfaces.composerBody.shadow, /inset/);
      assert.equal(composerBody.background, transparent, 'home composer body lets the outer gradient show through');
      assert.equal(composerBody.shadow, 'none', 'home composer body has no inner capsule rim');
      assert.equal(composerBody.radius, nativeSurfaces.composerBody.radius);
      assert.match(composer.backgroundImage, /linear-gradient/);
      assert.ok(composer.border);
      assert.notEqual(composer.shadow, 'none');

      await page.evaluate(() => __prismFixture.patch({ palette: 'host' }));
      await page.waitForFunction(() => document.documentElement.dataset.opEffectivePalette === 'host');
      assert.deepEqual((await surfaceSnapshot(page)).composerBody, nativeSurfaces.composerBody);
      await page.evaluate(() => __prismFixture.patch({ palette: 'obsidian' }));
      await page.waitForFunction(() => document.documentElement.dataset.opEffectivePalette === 'obsidian');
      await page.evaluate(() => __prismFixture.patch({ enabled: false }));
      await page.waitForFunction(() => !document.querySelector('[data-op-composer-surface="true"]'));
      assert.deepEqual((await surfaceSnapshot(page)).composerBody, nativeSurfaces.composerBody);
      await page.evaluate(() => __prismFixture.patch({ enabled: true }));
      await page.waitForSelector('[data-op-composer-surface="true"]');
    }
    assert.equal(await page.locator('.op-ambient-wash .op-aurora').count(), 3);
    assert.equal(await page.locator('[class*="mascot"],[id*="mascot"]').count(), 0, 'legacy pet settings never create a companion');
    assert.equal(await page.evaluate(() => Object.hasOwn(ObsidianPrismSchema.sanitizeConfig(__prismFixture.config()), 'mascot')), false);
    assert.equal(await decorationVisible(page, '.op-ambient-wash'), true);
    assert.equal(await decorationVisible(page, '.op-ambient-glyphs'), true);
    assert.equal(await page.locator('#op-ambient-stage').evaluate(node => getComputedStyle(node).pointerEvents), 'none');
    const geometry = await page.evaluate(() => {
      const stage = document.querySelector('#op-ambient-stage'), primary = document.querySelector('[data-op-main-surface="true"]');
      const a = stage.getBoundingClientRect(), b = primary.getBoundingClientRect();
      return { left: a.left, width: a.width, primaryLeft: b.left, primaryWidth: b.width, behind: Number(getComputedStyle(stage).zIndex) < 0, parent: stage.parentElement === primary };
    });
    assert.equal(geometry.parent, true, 'ambient stage stays inside the recognized chat surface');
    assert.equal(geometry.behind, true, 'ambient art remains behind native text');
    assert.ok(geometry.left >= geometry.primaryLeft - 1 && geometry.width <= geometry.primaryWidth + 2, 'ambient field does not spill across the sidebar');
    assert.notDeepEqual((await surfaceSnapshot(page)).sidebar, nativeSurfaces.sidebar);
    const glassImage = (await settledSurfaceStyle(page, '[data-fixture-sidebar]', 'backgroundImage')).value;
    await page.evaluate(() => __prismFixture.patch({ sidebarStyle: 'solid' }));
    const solidImage = (await settledSurfaceStyle(page, '[data-fixture-sidebar]', 'backgroundImage')).value;
    assert.notEqual(glassImage, solidImage, 'sidebar glass and solid modes produce different settled painted surfaces');
    assert.notEqual(glassImage, 'none');
    assert.equal(solidImage, 'none');
    await page.evaluate(() => __prismFixture.patch({ sidebarStyle: 'glass' }));
    await settleFixtureScreenshot(page);
    await page.screenshot({ path: path.join(ARTIFACTS, `${engine}-${host}-home-dark.png`) });

    const editor = page.locator('[data-fixture-composer] [contenteditable="true"]');
    await editor.click();
    const readRim = () => page.evaluate(() => {
      const el = document.querySelector('[data-fixture-composer]');
      const bf = getComputedStyle(el, '::before');
      return {
        focused: el.matches(':focus-within'),
        content: bf.content,
        opacity: bf.opacity,
        bgImage: bf.backgroundImage,
        maskComposite: bf.maskComposite || bf.webkitMaskComposite || ''
      };
    });
    const focusedGlow = await readRim();
    assert.equal(focusedGlow.focused, true);
    assert.equal(focusedGlow.content, '""', 'composerGlow=true renders 1px prismatic ::before rim on focus');
    assert.match(focusedGlow.maskComposite, /exclude|xor/i, 'prismatic ::before rim uses exclude/xor mask-composite');
    await page.screenshot({ path: path.join(ARTIFACTS, `${engine}-${host}-home-focused.png`) });
    await page.evaluate(() => __prismFixture.patch({ composerGlow: false }));
    await page.waitForFunction(() => document.documentElement.getAttribute('data-op-composer-glow') === 'false');
    const focusedPlain = await readRim();
    assert.equal(focusedPlain.focused, true, 'changing glow preserves native editor focus');
    assert.equal(focusedPlain.content, 'none', 'composerGlow=false removes the prismatic ::before rim');
    await page.evaluate(() => __prismFixture.patch({ composerGlow: true }));
    await exerciseNativeComposer(page);

    const slowDuration = await page.locator('.op-aurora').first().evaluate(node => parseFloat(getComputedStyle(node).animationDuration));
    await page.evaluate(() => __prismFixture.patch({ motionSpeed: 'fast' }));
    const fastDuration = await page.locator('.op-aurora').first().evaluate(node => parseFloat(getComputedStyle(node).animationDuration));
    assert.ok(slowDuration > fastDuration && fastDuration > 0, 'movement speed changes real animation timing');
    await page.evaluate(() => __prismFixture.patch({ ambientTexture: 'grid', motionSpeed: 'slow' }));
    assert.equal(await decorationVisible(page, '.op-ambient-grid'), true);
    assert.equal(await decorationVisible(page, '.op-ambient-glyphs'), false);
    await page.evaluate(() => __prismFixture.patch({ ambientStyle: 'spotlight' }));
    assert.equal(await decorationVisible(page, '.op-aurora-one'), true);
    assert.equal(await decorationVisible(page, '.op-aurora-two'), false, 'spotlight switches to one focused light field');
    await page.evaluate(() => __prismFixture.patch({ ambientStyle: 'aurora' }));
    await page.evaluate(() => __prismFixture.patch({ ambientStyle: 'none', semanticAura: false }));
    assert.equal(await decorationVisible(page, '.op-ambient-wash'), false);
    assert.equal(await decorationVisible(page, '.op-ambient-grid'), true, 'texture stays independent when the light field is off');
    await page.evaluate(() => __prismFixture.patch({ ambientTexture: 'off' }));
    assert.equal(await page.locator('#op-ambient-stage').count(), 0, 'turning off the last active layer removes the ambient stage');
    assert.equal(await decorationVisible(page, '.op-ambient-wash'), false);
    assert.equal(await decorationVisible(page, '.op-ambient-grid'), false);
    assert.equal(await decorationVisible(page, '.op-ambient-glyphs'), false);
    await page.evaluate(() => __prismFixture.patch({ ambientStyle: 'aurora', ambientTexture: 'glyphs', ambientIntensity: 0 }));
    assert.equal(await decorationVisible(page, '.op-ambient-wash'), false, 'zero intensity really removes the field');
    await page.evaluate(() => __prismFixture.patch({ ambientIntensity: 65, semanticAura: true }));
    assert.equal(await decorationVisible(page, '.op-ambient-wash'), true);

    await page.evaluate(() => __prismFixture.patch({ motionLevel: 'off' }));
    await assertDecorationsPaused(page);
    await page.evaluate(() => __prismFixture.patch({ motionLevel: 'ultra' }));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForFunction(() => document.documentElement.getAttribute('data-op-motion') === 'off');
    await assertDecorationsPaused(page);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForFunction(() => document.documentElement.getAttribute('data-op-visibility') === 'hidden');
    await assertDecorationsPaused(page);
    await page.evaluate(() => { delete document.hidden; delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForFunction(() => document.documentElement.getAttribute('data-op-visibility') === 'visible');

    await page.evaluate(() => __prismFixture.patch({ sidebarStyle: 'native', composerRestyle: false }));
    assert.equal(await page.locator('[data-op-sidebar-surface="true"],[data-op-composer-surface="true"]').count(), 0);
    const restored = await surfaceSnapshot(page);
    assert.deepEqual(restored.sidebar, nativeSurfaces.sidebar, 'Native sidebar mode preserves the host surface');
    assert.deepEqual(restored.composer, nativeSurfaces.composer, 'composer styling off restores the complete native shell');
    assert.deepEqual(restored.composerBody, nativeSurfaces.composerBody, 'composer styling off restores the native body paint');
    await page.evaluate(() => __prismFixture.patch({ sidebarStyle: 'solid', composerRestyle: true, themeMode: 'light', lightPreset: 'crystal', motionLevel: 'subtle' }));
    await page.waitForFunction(() => document.documentElement.getAttribute('data-op-scheme') === 'light');
    await settleFixtureScreenshot(page);
    await page.screenshot({ path: path.join(ARTIFACTS, `${engine}-${host}-home-light.png`) });
    await page.evaluate(() => ObsidianPrismRuntime.stop());
    assert.equal(await page.locator('[data-op-owned],[data-op-main-surface="true"],[data-op-sidebar-surface="true"],[data-op-composer-surface="true"]').count(), 0);
    assert.deepEqual(await surfaceSnapshot(page), nativeSurfaces);
    assert.deepEqual(errors, []);
    console.log(`PASS ${engine} ${host} blank home: visible effects, true surface styling, controls, no pets, native input and reversible pauses`);
  } catch (error) {
    if (!page.isClosed()) await page.screenshot({ path: path.join(ARTIFACTS, `${engine}-${host}-home-failure.png`) }).catch(() => {});
    throw error;
  } finally { await context.close(); }
}

async function exerciseFixture(browser, host) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'no-preference' });
  await interceptFixtures(context);
  await context.addInitScript(fixtureBridge, engine === 'firefox' ? 'firefox' : 'chrome');
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(fixtureURLs[host]);
    const originalText = await page.locator('pre code').textContent();
    const originalBackground = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const originalSurfaces = await surfaceSnapshot(page);
    const originalChatGPTLayout = host === 'chatgpt' ? await chatgptLayoutSnapshot(page) : null;
    const originalSidebarSelection = await sidebarSelectionSnapshot(page);
    // Read the element that paints the bubble, not its transparent turn wrapper.
    const bubbleSelector = host === 'chatgpt'
      ? '[data-testid="conversation-turn-0"] [data-message-author-role="user"] > div'
      : '.thread > user-query:first-of-type user-query-content.user-query-bubble-with-background';
    const originalBubbleColors = await surfaceColors(page, bubbleSelector);
    const originalCodeColors = await codeSurfaceSnapshot(page);
    const originalComposerControls = await composerControlsSnapshot(page);
    await page.evaluate(() => {
      window.__nativeCode = document.querySelector('pre code');
      window.__nativeCopy = document.querySelector('[data-native-copy]');
      window.__copyCount = 0;
      window.__nativeCopy.addEventListener('click', () => { window.__copyCount++; });
      window.__nativeModelBtn = document.querySelector('button[data-testid="model-switcher-dropdown-button"], button[data-test-id="bard-mode-menu-button"]');
      window.__modelClickCount = 0;
      window.__nativeModelBtn.addEventListener('click', () => { window.__modelClickCount++; });
      window.__nativeComposer = document.querySelector('[data-fixture-composer]');
      window.__nativeEditor = __nativeComposer.querySelector('[contenteditable="true"]');
      __nativeComposer.setAttribute('data-op-composer-surface', 'fixture-original');
    });
    for (const content of stylesByHost[host]) await page.addStyleTag({ content });
    for (const content of scripts) await page.addScriptTag({ content });
    await page.waitForFunction(() => window.ObsidianPrismRuntime?.diagnostics().enabled);
    await page.waitForSelector('.op-code-fold-bar');
    await page.waitForFunction(() => document.querySelector('[data-fixture-composer]')?.getAttribute('data-op-composer-surface') === 'true');
    assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-op-home')), 'false');
    assert.equal(await page.locator('[data-fixture-sidebar][data-op-sidebar-surface="true"]').count(), 1);
    assert.ok(await page.locator('[data-op-main-surface="true"]').count());
    const themedSurfaces = await surfaceSnapshot(page);
    assert.notDeepEqual(themedSurfaces.sidebar, originalSurfaces.sidebar, 'a recognized sidebar must actually receive the theme');
    assert.notDeepEqual(themedSurfaces.composer, originalSurfaces.composer, 'the complete composer shell must actually receive the theme');
    assert.equal(await page.evaluate(() => document.querySelector('[data-fixture-composer] [contenteditable="true"]') === __nativeEditor), true);
    assert.equal(await page.locator('[class*="mascot"],[id*="mascot"]').count(), 0, 'pet UI is removed completely');
    await assertComposerBackdrops(page, originalSurfaces);
    await assertSingleSidebarHighlight(page);
    await settleFixtureScreenshot(page);
    await assertReadableSurface(page, bubbleSelector, `${host} dark user bubble`);
    await assertCodeSurfaceContrast(page, host, 'obsidian');
    await assertComposerControlsThemed(page, host, 'obsidian', originalComposerControls);
    await page.evaluate(() => __prismFixture.patch({ themeMode: 'dark', palette: 'warm' }));
    await assertCodeSurfaceContrast(page, host, 'warm');
    await page.evaluate(() => __prismFixture.patch({ themeMode: 'dark', palette: 'obsidian' }));
    await page.waitForFunction(() => document.documentElement.getAttribute('data-op-effective-palette') === 'obsidian');
    await page.screenshot({ path: path.join(ARTIFACTS, `${engine}-${host}-default.png`), fullPage: true });

    await page.evaluate(() => __prismFixture.patch({ themeMode: 'light', lightPreset: 'crystal' }));
    await page.waitForFunction(() => document.documentElement.getAttribute('data-op-scheme') === 'light');
    await assertReadableSurface(page, bubbleSelector, `${host} light user bubble`);
    await assertCodeSurfaceContrast(page, host, 'crystal');
    await assertComposerControlsThemed(page, host, 'crystal', originalComposerControls);
    await page.evaluate(() => __prismFixture.patch({ themeMode: 'light', lightPreset: 'alabaster' }));
    await assertCodeSurfaceContrast(page, host, 'alabaster');
    await page.evaluate(() => __prismFixture.patch({ themeMode: 'light', lightPreset: 'crystal' }));
    await page.waitForFunction(() => document.documentElement.getAttribute('data-op-effective-palette') === 'crystal');
    await assertComposerBackdrops(page, originalSurfaces);
    await assertSingleSidebarHighlight(page);
    await settleFixtureScreenshot(page);
    await page.screenshot({ path: path.join(ARTIFACTS, `${engine}-${host}-conversation-light.png`), fullPage: true });
    await page.evaluate(() => __prismFixture.patch({ themeMode: 'dark', palette: 'host' }));
    await page.waitForFunction(() => document.documentElement.getAttribute('data-op-effective-palette') === 'host');
    await settledSurfaceStyle(page, bubbleSelector, 'backgroundColor');
    assert.deepEqual(await surfaceColors(page, bubbleSelector), originalBubbleColors, `${host}: host palette preserves native user bubble colors`);
    assert.deepEqual(await codeSurfaceSnapshot(page), originalCodeColors, `${host}: host palette restores native code surface colors`);
    assert.deepEqual((await surfaceSnapshot(page)).backdrops, originalSurfaces.backdrops, `${host}: host palette preserves native sticky footer backgrounds`);
    if (host === 'chatgpt') {
      assert.deepEqual(await chatgptLayoutSnapshot(page), originalChatGPTLayout, 'chatgpt: host palette restores native bottom spacing and spacer geometry');
    }
    await settledSurfaceStyle(page, '[data-fixture-current-row]', 'boxShadow');
    assert.deepEqual(await sidebarSelectionSnapshot(page), originalSidebarSelection, `${host}: host palette preserves native nested sidebar styles`);
    await settleComposerControls(page);
    assert.deepEqual(await composerControlsSnapshot(page), originalComposerControls, `${host}: host palette restores native composer, add button, model capsule, and chips`);
    assert.equal(await page.locator('[data-fixture-composer]').getAttribute('data-op-composer-surface'), 'fixture-original');

    // An explicit nested bubble must work too, without repainting an attachment.
    if (host === 'chatgpt') await page.evaluate(() => {
      const probe = document.createElement('section'); probe.id = 'prism-nested-bubble-regression';
      probe.innerHTML = '<div data-message-author-role="user"><div><div id="prism-nested-bubble" class="bg-token-message-surface" style="background:#f1f2f4"><span>Nested synthetic question</span></div><div id="prism-bubble-attachment" style="background:#304860;color:#fff"><button type="button">Synthetic attachment</button></div></div></div>';
      document.body.append(probe);
    });
    const attachmentBackground = host === 'chatgpt' ? (await surfaceColors(page, '#prism-bubble-attachment')).background : null;
    await page.evaluate(() => __prismFixture.patch({ palette: 'obsidian' }));
    await page.waitForFunction(() => document.documentElement.getAttribute('data-op-scheme') === 'dark' && document.documentElement.getAttribute('data-op-effective-palette') === 'obsidian');
    if (host === 'chatgpt') {
      await assertReadableSurface(page, '#prism-nested-bubble', 'ChatGPT nested explicit user bubble');
      assert.equal((await surfaceColors(page, '#prism-bubble-attachment')).background, attachmentBackground, 'the bubble theme leaves native attachment backgrounds intact');
      await page.evaluate(() => document.getElementById('prism-nested-bubble-regression').remove());
    }
    await exerciseSidebarSelection(page, originalSidebarSelection);
    await page.evaluate(() => __prismFixture.patch({ composerRestyle: false }));
    await page.waitForFunction(() => document.documentElement.getAttribute('data-op-composer') === 'false' && !document.querySelector('[data-op-composer-add="true"],[data-op-model-capsule="true"],[data-op-composer-primary-action="true"],[data-op-composer-chip="true"],[data-op-composer-attachment="true"],[data-op-composer-toolbar="true"],[data-op-model-capsule-item="true"]') && document.querySelector('[data-fixture-composer]')?.getAttribute('data-op-composer-surface') === 'fixture-original');
    await assertComposerBackdrops(page, originalSurfaces);
    await settleComposerControls(page);
    assert.deepEqual(composerSurfaceAndGeometry(await composerControlsSnapshot(page)), composerSurfaceAndGeometry(originalComposerControls), `${host}: composerRestyle=false restores native composer, add button, model capsule, and chips`);
    if (host === 'chatgpt') {
      const dockRestoredKeys = snap => ({
        composerBottomGap: snap.composerBottomGap,
        composerColPaddingTop: snap.composerColPaddingTop,
        composerColPaddingBottom: snap.composerColPaddingBottom,
        hintMarginTop: snap.hintMarginTop,
        hintMarginBottom: snap.hintMarginBottom,
        hintBottomGap: snap.hintBottomGap
      });
      assert.deepEqual(dockRestoredKeys(await chatgptLayoutSnapshot(page)), dockRestoredKeys(originalChatGPTLayout), 'chatgpt: composerRestyle=false restores native dock, composer column, and hint geometry');
    }
    await page.evaluate(() => __prismFixture.patch({ composerRestyle: true }));
    await exerciseNativeComposer(page);

    assert.equal(await page.evaluate(host => ObsidianPrismAdapters.forHost(host).userTurns().length, host), 3, `${host}: no nested duplicate turns`);
    assert.equal(await page.evaluate(host => ObsidianPrismAdapters.forHost(host).assistantTurns().length, host), 3);
    assert.equal(await page.evaluate(host => Boolean(ObsidianPrismAdapters.forHost(host).activeModelLabel()), host), true, `${host}: active model label detected`);
    assert.ok(await page.evaluate(host => ObsidianPrismAdapters.forHost(host).visibleAttachments().length >= 1, host), `${host}: visible attachment detected`);
    assert.ok(await page.evaluate(host => ObsidianPrismAdapters.forHost(host).codeSurfaces().length >= 1, host), `${host}: code surface detected`);
    assert.equal(await page.evaluate(host => Boolean(ObsidianPrismAdapters.forHost(host).composerAddTrigger()), host), true, `${host}: composer add trigger detected`);
    assert.equal(await page.evaluate(host => Boolean(ObsidianPrismAdapters.forHost(host).modelSelectorTrigger()), host), true, `${host}: model trigger detected`);
    assert.equal(await page.locator('[data-op-code-surface="true"]').count(), 1);
    assert.equal(await page.locator('[data-op-composer-add="true"]').count(), 1);
    assert.equal(await page.locator('[data-op-model-capsule="true"]').count(), 1);
    await page.locator('[data-op-model-capsule="true"]').click();
    assert.equal(await page.evaluate(() => window.__modelClickCount), 1, `${host}: native model selector button click handler preserved`);
    assert.equal(await page.locator('.op-code-fold-bar').count(), 1);
    assert.equal(await page.locator('.op-code-fold-bar').evaluate(node => node.tagName), 'BUTTON');
    await page.locator('.op-code-fold-bar').click();
    assert.equal(await page.locator('pre.op-code-folded').count(), 1);
    assert.equal(await page.locator('pre code').textContent(), originalText);
    await page.evaluate(() => __prismFixture.patch({ longCodeFold: false }));
    await page.waitForFunction(() => !document.querySelector('.op-code-fold-bar'));
    assert.equal(await page.locator('pre.op-code-folded').count(), 0);
    await page.evaluate(() => __prismFixture.patch({ longCodeFold: true }));
    await page.waitForSelector('.op-code-fold-bar');
    assert.equal(await page.locator('.op-code-fold-bar').count(), 1, 're-enable attaches exactly one fold control');
    assert.equal(await page.evaluate(() => document.querySelector('pre code') === __nativeCode), true);
    await page.locator('[data-native-copy]').click();
    assert.equal(await page.evaluate(() => __copyCount), 1, 'native copy control and listeners are preserved');

    // Bottom Dock width toggle contract (v0.3.0). Rendered widths are measured on the live fixtures
    // (tests/live-width.mjs, v0.3.1 #21), not on this fixture's invented wrappers.
    const presetState = () => page.evaluate(() => ({ attr: document.documentElement.getAttribute('data-op-content-width'), presetAttr: document.querySelector('.op-width-toggle')?.getAttribute('data-width-preset') }));
    assert.deepEqual(await presetState(), { attr: 'standard', presetAttr: 'standard' });
    assert.equal(await page.locator('.op-width-toggle').count(), 1);
    await page.evaluate(() => document.querySelector('.op-width-toggle').click());
    assert.equal(await page.evaluate(() => __prismFixture.config().contentWidth), 'standard', 'synthetic width click is ignored');
    // Trusted clicks cycle standard -> wide -> full
    await page.locator('.op-width-toggle').click();
    await page.waitForFunction(() => document.documentElement.getAttribute('data-op-content-width') === 'wide');
    assert.equal((await presetState()).presetAttr, 'wide');
    await page.locator('.op-width-toggle').click();
    await page.waitForFunction(() => document.documentElement.getAttribute('data-op-content-width') === 'full');
    assert.equal((await presetState()).presetAttr, 'full');

    // Decoupled Bottom Dock: contextVial false keeps .op-width-toggle while hiding vial & popover
    await page.evaluate(() => __prismFixture.patch({ contextVial: false, contentWidth: 'full' }));
    await page.waitForFunction(() => !document.querySelector('.op-vial-pill'));
    assert.equal(await page.locator('#op-bottom-dock').count(), 1);
    assert.equal(await page.locator('.op-vial-popover').count(), 0);
    assert.equal(await page.locator('.op-width-toggle').count(), 1);
    // Trusted click cycles full -> standard
    await page.locator('.op-width-toggle').click();
    await page.waitForFunction(() => document.documentElement.getAttribute('data-op-content-width') === 'standard');
    assert.equal((await presetState()).presetAttr, 'standard');
    await page.evaluate(() => __prismFixture.patch({ contextVial: true }));
    await page.waitForSelector('.op-vial-pill');

    const expectedCapacity = host === 'chatgpt' ? '400.0K' : '1.0M';
    const expectedCapacityFull = host === 'chatgpt' ? '400,000' : '1,000,000';
    await page.waitForFunction(cap => document.querySelector('.op-vial-summary')?.textContent.includes(cap), expectedCapacity);
    const vialSummary = await page.locator('.op-vial-summary').textContent();
    assert.ok(vialSummary.includes('+ / ' + expectedCapacity), `${host}: expected attachment '+' and auto-matched capacity ${expectedCapacity}, got "${vialSummary}"`);
    await page.locator('.op-vial-pill').click();
    await page.waitForFunction(() => !document.querySelector('#op-vial-popover')?.hidden);
    const vialDetails = await page.locator('.op-vial-details').textContent();
    const vialNote = await page.locator('.op-vial-note').textContent();
    assert.ok(vialDetails.includes(expectedCapacityFull) && vialDetails.includes('Auto-matched'), `${host}: vial details must report ${expectedCapacityFull} and Auto-matched, got "${vialDetails}"`);
    assert.ok(vialDetails.includes('Uncounted attachments') && vialNote.includes('Visible attachments detected'), `${host}: vial popover must surface uncounted attachments`);
    await page.locator('.op-vial-pill').click();

    await page.locator('.op-rail-toggle').click();
    const railTexts = await page.locator('.op-rail-text').allTextContents();
    assert.equal(railTexts.some(text => text.includes('You said')), false, `${host}: rail outline must strip .sr-only prefix`);
    await page.locator('.op-rail-search').fill('optimization');
    assert.equal(await page.locator('.op-rail-item:visible').count(), 1);
    await page.locator('.op-rail-item:visible').click();
    assert.ok((await page.evaluate(() => __prismFixture.scrolls)).some(text => text.includes('optimization')));
    await page.locator('.op-rail-search').fill('');
    const blockedWhileEditing = await page.evaluate(() => {
      const editor = document.querySelector('[contenteditable="true"]'); editor.focus();
      const event = new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, bubbles: true, cancelable: true });
      editor.dispatchEvent(event); return event.defaultPrevented;
    });
    assert.equal(blockedWhileEditing, false, 'typing retains native keyboard behavior');
    assert.equal(await page.evaluate(() => {
      document.activeElement.blur();
      const event = new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, bubbles: true, cancelable: true });
      document.body.dispatchEvent(event); return event.defaultPrevented;
    }), true, 'shortcut activates outside editable areas');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.evaluate(() => __prismFixture.patch({ motionLevel: 'ultra' }));
    await page.waitForFunction(() => document.documentElement.getAttribute('data-op-motion') === 'off');
    await assertDecorationsPaused(page);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.evaluate(() => __prismFixture.patch({ motionLevel: 'subtle' }));

    // Exercise the exact own-mutation regression from the supplied prototype.
    await page.waitForTimeout(1500);
    const beforeIdle = await page.evaluate(() => ObsidianPrismRuntime.diagnostics().passes);
    await page.waitForTimeout(350);
    assert.equal(await page.evaluate(() => ObsidianPrismRuntime.diagnostics().passes), beforeIdle, 'idle runtime must not rescan itself');
    await page.evaluate(() => document.querySelector('[data-op-owned]').appendChild(document.createTextNode('owned test mutation')));
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => ObsidianPrismRuntime.diagnostics().passes), beforeIdle, 'owned nested text mutations are ignored');
    await page.evaluate(() => {
      const text = document.querySelector('[data-stream-fixture]').firstChild;
      text.nodeValue += ' Additional streamed text.';
    });
    await page.waitForTimeout(1600);
    const afterStream = await page.evaluate(() => ObsidianPrismRuntime.diagnostics().passes);
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => ObsidianPrismRuntime.diagnostics().passes), afterStream, 'runtime settles after assistant text changes');

    assert.equal(await page.locator('.op-translate-button').count(), 0, 'translation is disabled by default');
    assert.deepEqual(await page.evaluate(() => __prismFixture.translations), []);
    assert.deepEqual(await page.evaluate(() => __prismFixture.fetches), []);
    await page.evaluate(() => __prismFixture.patch({ thoughtTranslate: true, thoughtEndpoint: 'https://translate.example.test/v1/chat/completions', thoughtModel: 'offline-model' }));
    await page.waitForSelector('.op-translate-button');
    assert.equal(await page.locator('.op-translate-button').count(), 1);
    assert.deepEqual(await page.evaluate(() => __prismFixture.translations), [], 'enabling translation does not transmit text');
    await page.evaluate(() => document.querySelector('.op-translate-button').click());
    assert.deepEqual(await page.evaluate(() => __prismFixture.translations), [], 'synthetic page clicks cannot transmit text');
    await page.locator('.op-translate-button').click();
    await page.waitForFunction(() => __prismFixture.translations.length === 1);
    assert.equal(await page.locator('#prism-test-unsafe').count(), 0, 'translated markup must remain inert text');
    assert.ok((await page.evaluate(() => __prismFixture.translations[0])).startsWith('Visible reasoning summary'));
    await page.evaluate(() => __prismFixture.patch({ thoughtTranslate: false }));
    await page.waitForFunction(() => !document.querySelector('.op-translate-button'));
    await page.evaluate(() => __prismFixture.patch({ thoughtTranslate: true }));
    await page.waitForSelector('.op-translate-button');
    assert.equal(await page.locator('.op-translate-button').count(), 1, 'translation re-enable creates exactly one control');

    // Error text is not a translation and must never hide the original source.
    await page.evaluate(() => { __prismFixture.translationMode = 'error'; });
    await page.locator('.op-translate-button').click();
    await page.waitForFunction(() => document.querySelector('.op-thought-result')?.textContent.includes('Translation failed'));
    await page.evaluate(() => __prismFixture.patch({ thoughtView: 'immersive' }));
    assert.equal(await page.locator('[data-thought-fixture]').evaluate(node => node.classList.contains('op-thought-hidden')), false);
    assert.equal(await page.locator('.op-translation-toggle').isHidden(), true);

    // A response for text that has changed while waiting must be discarded.
    await page.evaluate(() => { __prismFixture.translationMode = 'deferred'; });
    await page.locator('.op-translate-button').click();
    await page.waitForFunction(() => typeof __prismFixture.resolveTranslation === 'function');
    await page.evaluate(() => {
      document.querySelector('[data-thought-fixture]').textContent += ' Source changed while waiting.';
      __prismFixture.resolveTranslation({ ok: true, text: 'STALE_RESPONSE_SHOULD_NOT_APPEAR' });
    });
    await page.waitForFunction(() => !document.querySelector('.op-translate-button').disabled);
    assert.equal(await page.locator('.op-thought-result').textContent(), 'The source changed. Translate it again.');
    assert.equal(await page.locator('[data-thought-fixture]').evaluate(node => node.classList.contains('op-thought-hidden')), false);

    await page.evaluate(host => {
      __prismFixture.translationMode = 'success';
      const details = document.createElement('details'); details.id = 'prism-closed-thought-fixture';
      const summary = document.createElement('summary'); summary.textContent = 'Collapsed thoughts';
      const text = document.createElement('div');
      text.setAttribute(host === 'chatgpt' ? 'data-testid' : 'data-test-id', 'thoughts-content');
      text.textContent = 'Only translate this synthetic summary after it is opened.';
      details.append(summary, text); document.querySelector('main').append(details);
    }, host);
    await page.waitForTimeout(220);
    assert.equal(await page.locator('.op-translate-button').count(), 1, 'closed details receive no translation toolbar');
    await page.locator('#prism-closed-thought-fixture summary').click();
    await page.waitForFunction(() => document.querySelectorAll('.op-translate-button').length === 2);
    await page.evaluate(() => document.querySelector('#prism-closed-thought-fixture').remove());
    await page.waitForFunction(() => document.querySelectorAll('.op-translate-button').length === 1);

    await page.evaluate(() => __prismFixture.patch({ contentWidth: 'full' }));
    await page.waitForFunction(() => document.documentElement.getAttribute('data-op-content-width') === 'full');
    await page.evaluate(() => __prismFixture.patch({ enabled: false }));
    await page.waitForFunction(() => !document.documentElement.hasAttribute('data-op-enabled'));
    assert.equal(await page.evaluate(() => document.documentElement.hasAttribute('data-op-content-width')), false);
    assert.equal(await page.evaluate(() => document.documentElement.hasAttribute('data-op-instance')), false);
    assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--op-dock-offset-x')), '');
    assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--op-dock-offset-y')), '');
    assert.equal(await page.locator('[data-op-owned]').count(), 0);
    assert.equal(await page.locator('pre.op-code-folded').count(), 0);
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), originalBackground);
    assert.deepEqual(await surfaceSnapshot(page), originalSurfaces, 'disable restores native sidebar and composer styles');
    if (host === 'chatgpt') {
      assert.deepEqual(await chatgptLayoutSnapshot(page), originalChatGPTLayout, 'chatgpt: disable restores native bottom spacing and spacer geometry');
    }
    assert.deepEqual(await sidebarSelectionSnapshot(page), originalSidebarSelection, 'disable restores native nested sidebar styles');
    await settledSurfaceStyle(page, bubbleSelector, 'backgroundColor');
    assert.deepEqual(await surfaceColors(page, bubbleSelector), originalBubbleColors, `${host}: disable restores native user bubble colors`);
    assert.equal(await page.locator('[data-fixture-composer]').getAttribute('data-op-composer-surface'), 'fixture-original');
    await settleComposerControls(page);
    assert.deepEqual(await composerControlsSnapshot(page), originalComposerControls, `${host}: disable restores native composer, add button, model capsule, and chips`);
    assert.equal(await page.locator('[data-op-sidebar-surface="true"],[data-op-main-surface="true"],[data-op-sidebar-active="true"],[data-op-sidebar-active-tile="true"],[data-op-composer-backdrop="true"],[data-op-code-surface="true"],[data-op-code-header="true"],[data-op-code-icon-fill="true"],[data-op-code-icon-stroke="true"],[data-op-formula-source-hidden="true"],[data-op-composer-dock="true"],[data-op-composer-overlaid="true"],[data-op-thread-overlaid="true"],[data-op-composer-scrim="true"],[data-op-thread-scroller="true"],[data-op-scroller-fade="true"],[data-op-composer-empty-sibling="true"],[data-op-composer-disclaimer="true"]').count(), 0);
    assert.equal(await page.locator('pre code').textContent(), originalText);
    assert.equal(await page.evaluate(() => ObsidianPrismRuntime.diagnostics().observing), false);
    await page.evaluate(() => __prismFixture.patch({ enabled: true, contentWidth: 'standard' }));
    await page.waitForSelector('.op-code-fold-bar');
    assert.equal(await page.locator('.op-code-fold-bar').count(), 1);

    await page.evaluate(() => {
      document.body.classList.add('light-theme');
      __prismFixture.patch({ palette: 'host' });
    });
    await page.waitForFunction(() => document.documentElement.getAttribute('data-op-scheme') === 'light');
    await page.evaluate(() => document.body.classList.replace('light-theme', 'dark-theme'));
    await page.waitForFunction(() => document.documentElement.getAttribute('data-op-scheme') === 'dark');
    await page.evaluate(() => __prismFixture.patch({ palette: 'obsidian' }));

    // A framework may replace its body; the extension must observe the new one.
    await page.evaluate(html => {
      const parsed = new DOMParser().parseFromString(html, 'text/html');
      document.body.replaceWith(document.importNode(parsed.body, true));
      history.pushState({}, '', location.pathname + '?conversation=next');
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, fixtures[host]);
    await page.waitForSelector('.op-code-fold-bar');
    await page.waitForSelector('#op-rail-root');
    await page.waitForSelector('#op-bottom-dock');
    assert.equal(await page.locator('.op-code-fold-bar').count(), 1);
    assert.equal(await page.locator('#op-rail-root').count(), 1);
    assert.equal(await page.locator('pre code').textContent(), originalText);
    await page.waitForFunction(() => document.querySelector('[data-fixture-composer]')?.getAttribute('data-op-composer-surface') === 'true');
    await assertComposerBackdrops(page, originalSurfaces);
    await assertSingleSidebarHighlight(page);
    assert.equal(await page.evaluate(() => __nativeComposer.getAttribute('data-op-composer-surface')), 'fixture-original', 'replaced native surfaces are restored before being forgotten');
    await page.waitForTimeout(250);
    await page.evaluate(() => {
      for (const id of ['op-rail-root', 'op-bottom-dock', 'op-ambient-stage']) document.getElementById(id)?.remove();
    });
    await page.waitForSelector('#op-rail-root');
    await page.waitForSelector('#op-bottom-dock');
    await page.waitForSelector('#op-ambient-stage', { state: 'attached' });
    assert.equal(await page.locator('#op-rail-root').count(), 1, 'stripped owned roots recover without duplication');

    await page.evaluate(() => ObsidianPrismRuntime.stop());
    const stopped = await page.evaluate(() => ObsidianPrismRuntime.diagnostics());
    assert.equal(stopped.enabled, false);
    assert.equal(stopped.observing, false);
    assert.equal(stopped.pending, false);
    assert.equal(stopped.codeBlocks, 0);
    assert.equal(stopped.formulaBlocks, 0);
    assert.equal(stopped.thoughtBlocks, 0);
    assert.equal(await page.locator('[data-op-owned]').count(), 0);
    assert.equal(await page.locator('[data-op-composer-surface="true"],[data-op-composer-drawer="true"],[data-op-composer-drawer-surface="true"],[data-op-composer-compact="true"],[data-op-composer-compact-grid="true"],[data-op-canvas-shell="true"],[data-op-side-panel="true"],[data-op-sidebar-surface="true"],[data-op-main-surface="true"],[data-op-composer-backdrop="true"],[data-op-sidebar-active="true"],[data-op-sidebar-active-tile="true"],[data-op-code-surface="true"],[data-op-code-header="true"],[data-op-code-icon-fill="true"],[data-op-code-icon-stroke="true"],[data-op-formula-source-hidden="true"],[data-op-composer-dock="true"],[data-op-thread-footer="true"],[data-op-composer-overlaid="true"],[data-op-thread-overlaid="true"],[data-op-composer-scrim="true"],[data-op-thread-scroller="true"],[data-op-scroller-fade="true"],[data-op-composer-empty-sibling="true"],[data-op-composer-disclaimer="true"],[data-op-composer-grid="true"],[data-op-composer-header-empty="true"],[data-op-composer-toolbar="true"],[data-op-composer-add="true"],[data-op-model-capsule="true"],[data-op-model-capsule-item="true"],[data-op-composer-primary-action="true"],[data-op-composer-attachment="true"],[data-op-composer-chip="true"],[data-op-thread-spacer="true"],[data-op-thread-column="true"],[data-op-composer-column="true"]').count(), 0);
    assert.equal(await page.locator('pre.op-code-folded').count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.hasAttribute('data-op-enabled')), false);
    assert.equal(await page.evaluate(() => document.documentElement.hasAttribute('data-op-instance')), false);
    assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--op-scroller-fade-start')), '');
    assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--op-scroller-fade-end')), '');
    assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--op-dock-offset-x')), '');
    assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--op-dock-offset-y')), '');
    await page.evaluate(() => { __prismFixture.patch({ enabled: true }); window.dispatchEvent(new Event('pageshow')); document.body.append(document.createElement('div')); });
    await page.waitForTimeout(250);
    assert.equal(await page.evaluate(() => ObsidianPrismRuntime.diagnostics().passes), stopped.passes, 'stop removes observers and event hooks permanently');
    assert.equal(await page.locator('[data-op-owned]').count(), 0);
    assert.deepEqual(errors, []);
    console.log(`PASS ${engine} ${host} offline fixture: theme restore, fold lifecycle, outline/search/shortcuts, reduced motion, idle observer, explicit translation, body replacement and permanent stop`);
  } catch (error) {
    if (!page.isClosed()) await page.screenshot({ path: path.join(ARTIFACTS, `${engine}-${host}-failure.png`), fullPage: true }).catch(() => {});
    throw error;
  } finally { await context.close(); }
}

// PRISM_SUITE=live-fixtures runs only the probe-derived fixture checks (a fast local loop; never a full pass).
// PRISM_SUITE=live-baselines runs only the bare native baselines and read-only probe privacy checks.
const suiteMode = process.env.PRISM_SUITE || 'all';
if (!['all', 'live-fixtures', 'live-baselines'].includes(suiteMode)) {
  throw new Error(`Unsupported PRISM_SUITE=${suiteMode}; expected live-fixtures, live-baselines, or unset`);
}
const liveOnly = suiteMode === 'live-fixtures';
const baselinesOnly = suiteMode === 'live-baselines';
if (baselinesOnly) console.log('NOTE PRISM_SUITE=live-baselines: only the native live-fixture baselines and probe privacy checks run.');
else if (liveOnly) console.log('NOTE PRISM_SUITE=live-fixtures: only the probe-derived fixture checks run.');
else if (engine === 'chromium' && process.env.PRISM_SKIP_EXTENSION !== '1') await actualChromiumExtension();
else console.log(`NOTE ${engine}: this run covers injected offline DOM fixtures only, not native extension installation.`);
const browser = await type.launch(launchOptions);
try {
  // One shared bundle for every probe-derived live-fixture check (see onLiveFixture in live-fixtures.mjs).
  const liveSuite = { browser, engine, interceptFixtures, fixtureBridge, styles, stylesByHost, scripts, probeSource, artifacts: ARTIFACTS };
  await checkLiveFixtureBaselines(liveSuite);
  if (!baselinesOnly) {
    await checkTwoRowComposer(liveSuite);
    // v0.3.1 #18 live turns and tier-aware Reference Capacity
    await checkLiveTurnsAndCapacity(liveSuite);
    await checkHeadingTypography(liveSuite);
    // v0.3.1 #21 Content Width Presets measured on the rendered paragraph and composer card
    await checkLiveWidthPresets(liveSuite);
    // v0.3.1 #22 blur Composer Scrim
    await checkLiveComposerScrim(liveSuite);
    // v0.4.0 #27 Bottom Dock singleton handover & dynamic collision avoidance
    await checkBottomDock(liveSuite);
    // v0.4.1 #33 Gemini Code Surface nesting/contrast & dual-host Native Math Surface readability/overflow
    await checkCodeAndNativeMathSurfaces(liveSuite);
    // v0.4.1 #34 Dual-host offline Temml MathML Formula Preview
    await checkFormulaPreview(liveSuite);
    // v0.4.3 #42 Sidebar active highlight shaped as icon tile or single whole-row layer
    await checkSidebarActiveHighlight(liveSuite);
    // v0.4.8 #69 Stream Ink gate opens only while streaming and leaves zero residue
    await checkStreamInk(liveSuite);
  }
  if (!liveOnly && !baselinesOnly) {
    await checkPopupIntrinsicSize({ browser, root: ROOT, engine, fixtureBridge, artifacts: ARTIFACTS });
    await savedDisabledStartup(browser);
    for (const host of ['chatgpt', 'gemini']) {
      await exerciseHomeEffects(browser, host);
      await exerciseFixture(browser, host);
    }
  }
}
finally { await browser.close(); }
console.log(baselinesOnly
  ? 'Live-baselines subset completed. This is not a full browser suite pass.'
  : liveOnly
    ? 'Live-fixture subset completed. This is not a full browser suite pass.'
    : 'Browser suite completed. These are synthetic DOM fixtures, not validation against signed-in production websites.');
