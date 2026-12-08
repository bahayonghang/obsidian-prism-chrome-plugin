'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { ROOT } = require('./helpers.cjs');

const load = () => import(pathToFileURL(path.join(ROOT, 'scripts/css-selectors.mjs')).href);
const stylesheet = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

test('v0.4.8 #68: specificity follows Selectors Level 4 for :is()/:not()/:has()/:where()', async () => {
  const { specificity } = await load();
  const cases = {
    '#a .b c': [1, 1, 1],
    ':is(#a, .b) c': [1, 0, 1],
    ':where(#a) .b': [0, 1, 0],
    'p:not(.a.b)': [0, 2, 1],
    'a::after': [0, 0, 2],
    'a:after': [0, 0, 2],
    'div:has(> form[data-x])': [0, 1, 2],
    'li:nth-child(2n of .x)': [0, 2, 1],
    '[data-turn="user"] > div > *': [0, 1, 1],
    'html[data-op-x="a,b"]:is([y],[z]) :where(#t):not(#op-spec-pad.op-spec-pad)': [1, 3, 1]
  };
  for (const [selector, expected] of Object.entries(cases)) assert.deepEqual(specificity(selector), expected, selector);
});

test('v0.4.8 #68: every expanded :is()/:where() rule keeps per-branch specificity in the shipped stylesheets', async () => {
  const { checkIsExpansions } = await load();
  const counts = {};
  for (const file of ['styles/common.css', 'styles/host-chatgpt.css', 'styles/host-gemini.css']) {
    const { errors, rules } = checkIsExpansions(file, stylesheet(file));
    assert.deepEqual(errors, [], file);
    counts[file] = rules;
  }
  assert.deepEqual(counts, { 'styles/common.css': 6, 'styles/host-chatgpt.css': 9, 'styles/host-gemini.css': 7 });
});

test('v0.4.8 #68: the guard rejects miscalculated, missing and unannotated op-spec-pad compensation', async () => {
  const { checkIsExpansions } = await load();
  const chatgpt = stylesheet('styles/host-chatgpt.css');
  const common = stylesheet('styles/common.css');
  const errorsOf = (file, css) => checkIsExpansions(file, css).errors;

  // An :is() branch that had an id loses it when the pad drops to classes only.
  const tooLow = chatgpt.replace(':where(#thread-bottom):not(#op-spec-pad.op-spec-pad)', ':where(#thread-bottom):not(.op-spec-pad.op-spec-pad)');
  assert.notEqual(tooLow, chatgpt);
  assert.match(errorsOf('host-chatgpt.css', tooLow).join('\n'), /#thread-bottom\).*specificity \(0,5,1\) but .* had \(1,4,1\)/);

  // One class too many on the pad over-raises the branch.
  const tooHigh = common.replace(':where([data-op-owned]):not(.op-spec-pad.op-spec-pad)', ':where([data-op-owned]):not(.op-spec-pad.op-spec-pad.op-spec-pad)');
  assert.notEqual(tooHigh, common);
  assert.match(errorsOf('common.css', tooHigh).join('\n'), /specificity \(0,4,1\) but .* had \(0,3,1\)/);

  // A :where() expansion must stay at the zero-specificity contribution: padding it is an error.
  const paddedWhere = common.replace(':not([data-op-sidebar-style="native"]) :where(#app-rail),', ':not([data-op-sidebar-style="native"]) :where(#app-rail):not(.op-spec-pad),');
  assert.notEqual(paddedWhere, common);
  assert.match(errorsOf('common.css', paddedWhere).join('\n'), /:where\(#app-rail\):not\(\.op-spec-pad\)" has specificity \(0,4,1\) but .* had \(0,3,1\)/);

  // Dropping an expanded branch is reported against the original selector.
  const lostBranch = common.replace(/html\[data-op-enabled="true"\] h3,\r?\n/, '');
  assert.notEqual(lostBranch, common);
  assert.match(errorsOf('common.css', lostBranch).join('\n'), /lost branch "html\[data-op-enabled="true"\] h3"/);

  // A new pad without the "expanded from" annotation cannot bypass the check.
  const unannotated = `${common}\nhtml[data-op-enabled="true"] :where(.op-new):not(.op-spec-pad) { color: red; }\n`;
  assert.match(errorsOf('common.css', unannotated).join('\n'), /:where\(\.op-new\):not\(\.op-spec-pad\)" uses an op-spec-pad but its rule has no/);

  // A correctly annotated new expansion passes.
  const annotated = `${common}\n/* #68 expanded from: html[data-op-enabled="true"] :is(.op-new,[data-op-new]) */\nhtml[data-op-enabled="true"] :where(.op-new):not(.op-spec-pad),\nhtml[data-op-enabled="true"] [data-op-new] { color: red; }\n`;
  assert.deepEqual(errorsOf('common.css', annotated), []);
});
