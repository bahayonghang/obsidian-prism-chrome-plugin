/**
 * v0.4.8 #69 Stream Ink gate, measured in a real browser on the probe-derived live fixtures.
 * While an assistant reply streams, <html> carries data-op-stream-ink="true" and CSS.highlights holds the
 * op-stream-f* ink over the freshly streamed text; the gate opens once and closes once per response. About
 * 1.2 s after the last chunk the gate closes with no ink left behind, and ink never outlives the gate.
 * Turning streamChoreography off, enabling reduced motion or disabling the extension mid-stream removes the
 * gate and the ink at once, and further streaming leaves zero residue.
 */
import assert from 'node:assert/strict';
import { LIVE_SELECTORS, onLiveFixture, injectExtension, patchConfig } from './live-fixtures.mjs';

const IDLE_MS = 1200;

/** Installs an in-page streamer that appends tokens to the last assistant paragraph and journals the gate. */
function installStreamer(paragraphSelector) {
  const INK_WINDOW_MS = 250;
  const fades = ['op-stream-f0', 'op-stream-f1', 'op-stream-f2', 'op-stream-f3', 'op-stream-f4'];
  const root = document.documentElement;
  const ink = () => fades.filter(name => CSS.highlights.has(name));
  const inkText = () => ink().flatMap(name => [...CSS.highlights.get(name)].map(range => range.toString())).join('');
  const paragraphs = document.querySelectorAll(paragraphSelector);
  const paragraph = paragraphs[paragraphs.length - 1];
  const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
  let target = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeValue.trim() && !node.parentElement.closest('pre,code')) target = node;
  }
  if (!target) throw new Error(`no streamable text node in ${paragraphSelector}`);
  const state = { flips: [], samples: [], lastChunk: 0, timer: null, count: 0 };
  // The journal reads the ink in the same task that removes the gate, so "gate closed with ink left" is observable.
  new MutationObserver(records => {
    for (const record of records) {
      if (record.attributeName !== 'data-op-stream-ink') continue;
      state.flips.push({ value: root.getAttribute('data-op-stream-ink'), sinceLastChunk: performance.now() - state.lastChunk, ink: ink() });
    }
  }).observe(root, { attributes: true, attributeFilter: ['data-op-stream-ink'] });
  window.__streamInk = {
    ink,
    gate: () => root.getAttribute('data-op-stream-ink'),
    reset() { state.flips = []; state.samples = []; },
    start(intervalMs = 70) {
      clearInterval(state.timer);
      state.timer = setInterval(() => {
        const token = `ink${++state.count}.`;
        target.appendData(` ${token}`);
        const born = state.lastChunk = performance.now();
        // Ink repaints on a ~60 ms cadence, so follow each chunk frame by frame for up to INK_WINDOW_MS:
        // record when it is first inked and whether any frame showed a gate or ink at all.
        let residueSeen = false;
        const probe = () => {
          const gate = root.getAttribute('data-op-stream-ink');
          const names = ink();
          if (gate !== null || names.length) residueSeen = true;
          const inked = names.length > 0 && inkText().includes(token);
          if (inked || performance.now() - born > INK_WINDOW_MS) {
            state.samples.push({ token, gate, ink: names, inkedAfter: inked ? Math.round(performance.now() - born) : null, residueSeen });
          } else requestAnimationFrame(probe);
        };
        requestAnimationFrame(probe);
      }, intervalMs);
    },
    stop() { clearInterval(state.timer); state.timer = null; return performance.now() - state.lastChunk; },
    state: () => JSON.parse(JSON.stringify({ flips: state.flips, samples: state.samples })),
    sinceLastChunk: () => performance.now() - state.lastChunk
  };
}

const stream = (page, ms) => page.evaluate(async ms => { __streamInk.start(); await new Promise(resolve => setTimeout(resolve, ms)); }, ms);
const gateOpen = page => page.waitForFunction(() => __streamInk.gate() === 'true' && __streamInk.ink().length > 0);
const residue = page => page.evaluate(() => ({ gate: __streamInk.gate(), ink: __streamInk.ink() }));

/** Mid-stream `toggle` must close the gate at once; streaming on for another idle window must not reopen it. */
async function assertZeroResidue(page, label, toggle, restore) {
  await page.evaluate(() => __streamInk.reset());
  await stream(page, 300);
  await gateOpen(page);
  await toggle();
  await page.waitForFunction(() => __streamInk.gate() === null, null, { timeout: 600 });
  assert.deepEqual(await residue(page), { gate: null, ink: [] }, `${label}: gate and ink clear together`);
  const closedAt = (await page.evaluate(() => __streamInk.state())).flips.length;
  await page.waitForTimeout(IDLE_MS + 300);
  await page.evaluate(() => __streamInk.stop());
  const { samples, flips } = await page.evaluate(() => __streamInk.state());
  const late = samples.slice(-8);
  assert.ok(late.length >= 4, `${label}: kept streaming after the toggle (${late.length} samples)`);
  assert.deepEqual(late.filter(sample => sample.residueSeen), [], `${label}: streaming after the toggle leaves zero residue in every frame`);
  // Catches a gate that flickers open and shut between painted frames, which the frame samples cannot see.
  assert.deepEqual(flips.slice(closedAt), [], `${label}: the gate never reopens while the toggle holds`);
  assert.deepEqual(await residue(page), { gate: null, ink: [] }, `${label}: zero residue once streaming ends`);
  await restore();
  await page.waitForTimeout(IDLE_MS + 200);
}

async function exerciseStreamInk(suite, host) {
  const { engine } = suite;
  await onLiveFixture(suite, host, { failure: `${host}-stream-ink`, initial: { streamChoreography: true, motionLevel: 'subtle' } }, async ({ page, errors }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await injectExtension(page, suite);
    assert.equal(await page.evaluate(() => typeof CSS.highlights?.set === 'function' && typeof Highlight === 'function'), true, `${engine} ${host}: CSS Custom Highlight API is available`);
    await page.evaluate(installStreamer, LIVE_SELECTORS[host].paragraph);
    assert.deepEqual(await residue(page), { gate: null, ink: [] }, `${host}: an idle page carries no stream ink gate`);

    // Streaming: the gate opens once, and every painted chunk is covered by ink while the gate is open.
    await stream(page, 900);
    const sinceLast = await page.evaluate(() => __streamInk.stop());
    const during = await page.evaluate(() => __streamInk.state());
    assert.ok(during.samples.length >= 8, `${host}: streamed ${during.samples.length} chunks`);
    assert.deepEqual(during.samples.filter(sample => sample.gate !== 'true'), [], `${host}: <html> carries data-op-stream-ink="true" for the whole stream`);
    assert.deepEqual(during.samples.filter(sample => sample.inkedAfter === null), [], `${host}: CSS.highlights inks each freshly streamed chunk within one repaint`);
    assert.deepEqual(during.flips.map(flip => flip.value), ['true'], `${host}: the gate opens exactly once per response`);

    // Stream end: the gate closes about 1.2 s after the last chunk, with no ink left and none after it.
    await page.waitForFunction(() => __streamInk.gate() === null, null, { timeout: IDLE_MS + 2000 });
    const ended = await page.evaluate(() => __streamInk.state());
    const close = ended.flips.at(-1);
    assert.deepEqual(ended.flips.map(flip => flip.value), ['true', null], `${host}: the gate closes exactly once after the stream`);
    assert.ok(close.sinceLastChunk >= IDLE_MS - 50 && close.sinceLastChunk <= IDLE_MS + 600, `${host}: gate closed ${Math.round(close.sinceLastChunk)}ms after the last chunk (≈${IDLE_MS}ms expected; stop() lag ${Math.round(sinceLast)}ms)`);
    assert.deepEqual(close.ink, [], `${host}: the ink is gone when the gate closes`);
    await page.waitForTimeout(300);
    assert.deepEqual(await residue(page), { gate: null, ink: [] }, `${host}: zero residue after the stream settles`);

    await assertZeroResidue(page, `${host} streamChoreography off`,
      () => patchConfig(page, { streamChoreography: false }),
      () => patchConfig(page, { streamChoreography: true }));
    await assertZeroResidue(page, `${host} reduced motion`,
      () => page.emulateMedia({ reducedMotion: 'reduce' }),
      () => page.emulateMedia({ reducedMotion: 'no-preference' }));
    await assertZeroResidue(page, `${host} extension disabled`,
      () => patchConfig(page, { enabled: false }),
      async () => {
        await patchConfig(page, { enabled: true });
        await page.waitForFunction(() => window.ObsidianPrismRuntime.diagnostics().enabled);
      });

    // Re-enabled after all three: the gate works again, then teardown leaves nothing.
    await stream(page, 300);
    await gateOpen(page);
    await page.evaluate(() => { __streamInk.stop(); ObsidianPrismRuntime.stop(); });
    assert.deepEqual(await residue(page), { gate: null, ink: [] }, `${host}: runtime stop leaves zero residue`);
    assert.deepEqual(errors, []);
  });
  console.log(`PASS ${engine} ${host} stream ink gate (#69): opens once while streaming with live CSS.highlights ink, clears ≈1.2s after the last chunk with no ink left, zero residue after streamChoreography off, reduced motion, extension disabled and stop`);
}

export async function checkStreamInk(suite) {
  for (const host of ['chatgpt', 'gemini']) await exerciseStreamInk(suite, host);
}
