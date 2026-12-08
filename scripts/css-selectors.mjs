// Community WebExtension selector tooling, 2026-12-07. GPL-3.0-only.
// Dependency-free helpers shared by scripts/check.mjs and its unit tests: selector-list splitting, a small
// CSS rule parser, Selectors Level 4 specificity, and the #68 guard that keeps expanded :is()/:where()
// rules at the specificity of the selector they replaced.

export function splitTopLevelSelectors(selectorText) {
  const parts = [];
  let parenDepth = 0;
  let bracketDepth = 0;
  let quote = '';
  let start = 0;
  for (let i = 0; i < selectorText.length; i++) {
    const ch = selectorText[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '(') parenDepth++;
    else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === '[') bracketDepth++;
    else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === ',' && parenDepth === 0 && bracketDepth === 0) {
      const part = selectorText.slice(start, i).trim();
      if (part) parts.push(part);
      start = i + 1;
    }
  }
  const tail = selectorText.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

export function parseCssRules(css) {
  const rules = [];
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf('{', i);
    if (open === -1) break;
    const selector = css.slice(i, open).trim();
    let depth = 1;
    let quote = '';
    let j = open + 1;
    while (j < css.length && depth > 0) {
      const ch = css[j];
      if (quote) {
        if (ch === '\\') j++;
        else if (ch === quote) quote = '';
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '{') {
        depth++;
      } else if (ch === '}') {
        depth--;
      }
      j++;
    }
    const body = css.slice(open + 1, j - 1).trim();
    if (selector.startsWith('@')) {
      rules.push({ selector, body, isAtRule: true, nested: parseCssRules(body) });
    } else if (selector) {
      rules.push({ selector, body, isAtRule: false });
    }
    i = j;
  }
  return rules;
}

/** Index just past the `)` that closes the `(` at `open`, honouring quotes and attribute brackets. */
function closeParen(text, open) {
  let depth = 0, quote = '';
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (quote) { if (ch === '\\') i++; else if (ch === quote) quote = ''; continue; }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')' && --depth === 0) return i + 1;
  }
  throw new Error(`Unbalanced parentheses in selector: ${text}`);
}
function skipBracket(text, open) {
  let quote = '';
  for (let i = open + 1; i < text.length; i++) {
    const ch = text[i];
    if (quote) { if (ch === '\\') i++; else if (ch === quote) quote = ''; continue; }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === ']') return i + 1;
  }
  throw new Error(`Unbalanced attribute selector: ${text}`);
}
function skipIdent(text, i) {
  while (i < text.length) {
    if (text[i] === '\\') i += 2;
    else if (/[\w-]/.test(text[i]) || text.charCodeAt(i) > 0x7f) i++;
    else break;
  }
  return i;
}

const LEGACY_PSEUDO_ELEMENTS = new Set(['before', 'after', 'first-line', 'first-letter']);
const MAX_OF_ARGUMENTS = new Set(['is', 'not', 'has', 'matches', '-webkit-any', '-moz-any']);
const add = (x, y) => [x[0] + y[0], x[1] + y[1], x[2] + y[2]];
const greater = (x, y) => (x[0] - y[0] || x[1] - y[1] || x[2] - y[2]) > 0;

/**
 * Selectors Level 4 specificity [ids, classes/attributes/pseudo-classes, types/pseudo-elements].
 * A selector list yields its most specific complex selector, which is what :is()/:not()/:has() contribute.
 */
export function specificity(selectorList) {
  let best = [0, 0, 0];
  for (const complex of splitTopLevelSelectors(selectorList)) {
    const value = complexSpecificity(complex);
    if (greater(value, best)) best = value;
  }
  return best;
}
function complexSpecificity(selector) {
  let value = [0, 0, 0];
  let i = 0;
  while (i < selector.length) {
    const ch = selector[i];
    if (/[\s>+~*|]/.test(ch)) { i++; continue; }
    if (ch === '#') { value = add(value, [1, 0, 0]); i = skipIdent(selector, i + 1); continue; }
    if (ch === '.') { value = add(value, [0, 1, 0]); i = skipIdent(selector, i + 1); continue; }
    if (ch === '[') { value = add(value, [0, 1, 0]); i = skipBracket(selector, i); continue; }
    if (ch === ':') {
      const element = selector[i + 1] === ':';
      const nameStart = i + (element ? 2 : 1);
      const nameEnd = skipIdent(selector, nameStart);
      const name = selector.slice(nameStart, nameEnd).toLowerCase();
      let argument = null;
      i = nameEnd;
      if (selector[nameEnd] === '(') {
        i = closeParen(selector, nameEnd);
        argument = selector.slice(nameEnd + 1, i - 1);
      }
      if (element || LEGACY_PSEUDO_ELEMENTS.has(name)) value = add(value, [0, 0, 1]);
      else if (name === 'where') { /* always zero */ }
      else if (MAX_OF_ARGUMENTS.has(name)) value = add(value, specificity(argument));
      else if (/^nth-(?:last-)?child$/.test(name) && /\sof\s/.test(argument || '')) {
        value = add(add(value, [0, 1, 0]), specificity(argument.slice(argument.search(/\sof\s/) + 4)));
      } else value = add(value, [0, 1, 0]);
      continue;
    }
    if (/[\w-]/.test(ch) || selector.charCodeAt(i) > 0x7f || ch === '\\') { value = add(value, [0, 0, 1]); i = skipIdent(selector, i); continue; }
    throw new Error(`Unsupported selector syntax "${ch}" in: ${selector}`);
  }
  return value;
}
export const formatSpecificity = value => `(${value.join(',')})`;

/**
 * Expands every multi-argument :is()/:where() that starts a compound at the top level of a complex
 * selector into one complex selector per argument (recursively), the way #68 rewrote root-level rules.
 */
export function expandStandaloneIs(complex) {
  let depth = 0, bracket = 0, quote = '';
  for (let i = 0; i < complex.length; i++) {
    const ch = complex[i];
    if (quote) { if (ch === '\\') i++; else if (ch === quote) quote = ''; continue; }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '[') bracket++;
    else if (ch === ']') bracket--;
    else if (ch === ')') depth--;
    else if (ch === '(') depth++;
    if (depth !== 0 || bracket !== 0 || ch !== ':' || (i > 0 && !/[\s>+~]/.test(complex[i - 1]))) continue;
    const match = /^:(is|where)\(/.exec(complex.slice(i));
    if (!match) continue;
    const open = i + match[0].length - 1;
    const end = closeParen(complex, open);
    const args = splitTopLevelSelectors(complex.slice(open + 1, end - 1));
    if (args.length < 2) { i = end - 1; continue; }
    return args.flatMap(arg => expandStandaloneIs(complex.slice(0, i) + arg + complex.slice(end)));
  }
  return [complex];
}

const PAD = /:not\((?:#op-spec-pad|op-spec-pad|\.op-spec-pad)(?:\.op-spec-pad)*\)/g;
/** Text form used to pair an expanded branch with the original: pads dropped, single-compound :is()/:where() unwrapped. */
export function normalizeBranch(selector) {
  let text = selector.replace(PAD, '');
  for (let from = 0; ;) {
    const offset = text.slice(from).search(/:(?:is|where)\(/);
    if (offset === -1) break;
    const i = from + offset;
    const open = text.indexOf('(', i);
    const end = closeParen(text, open);
    const inner = text.slice(open + 1, end - 1).trim();
    if (splitTopLevelSelectors(inner).length === 1 && !hasTopLevelCombinator(inner)) {
      text = text.slice(0, i) + inner + text.slice(end);
      from = i;
    } else from = i + 1;
  }
  return text.replace(/\s*([>+~,])\s*/g, '$1').replace(/\s+/g, ' ').trim();
}
function hasTopLevelCombinator(selector) {
  let depth = 0, bracket = 0, quote = '';
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (quote) { if (ch === '\\') i++; else if (ch === quote) quote = ''; continue; }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === '[') bracket++;
    else if (ch === ']') bracket--;
    else if (!depth && !bracket && /[\s>+~]/.test(ch)) return true;
  }
  return false;
}

const ANNOTATION = /\/\*\s*#68 expanded from:\s*([\s\S]*?)\s*\*\/\s*([^{}]*?)\s*\{/g;
/**
 * #68 guard. Every rule that #68 expanded carries `/* #68 expanded from: <original selector> *\/` right before
 * its selector. Re-expanding the original must give exactly the rule's branches (after dropping the
 * never-matching :not(.op-spec-pad…) pads), and every branch must keep the original specificity: an :is()
 * branch the maximum of its argument list, a :where() branch zero. Selectors that use a pad outside an
 * annotated rule are reported too, so a new pad cannot skip the check.
 */
export function checkIsExpansions(file, css) {
  const errors = [];
  const annotated = new Set();
  let rules = 0;
  for (const [, originalText, selectorText] of css.matchAll(ANNOTATION)) {
    rules++;
    const original = originalText.replace(/\s+/g, ' ');
    const expected = new Map();
    for (const complex of splitTopLevelSelectors(original)) {
      const value = specificity(complex);
      for (const branch of expandStandaloneIs(complex)) expected.set(normalizeBranch(branch), value);
    }
    const seen = new Set();
    for (const branch of splitTopLevelSelectors(selectorText.replace(/\s+/g, ' '))) {
      annotated.add(branch);
      const key = normalizeBranch(branch);
      if (key.includes('op-spec-pad')) { errors.push(`${file}: unrecognised op-spec-pad form in "${branch}"`); continue; }
      if (!expected.has(key)) { errors.push(`${file}: branch "${branch}" is not an expansion of "${original}"`); continue; }
      seen.add(key);
      const actual = specificity(branch);
      const want = expected.get(key);
      if (formatSpecificity(actual) !== formatSpecificity(want)) {
        errors.push(`${file}: "${branch}" has specificity ${formatSpecificity(actual)} but its branch of "${original}" had ${formatSpecificity(want)}; adjust the :not(.op-spec-pad…) pad`);
      }
    }
    for (const key of expected.keys()) if (!seen.has(key)) errors.push(`${file}: expansion of "${original}" lost branch "${key}"`);
  }
  const code = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const walk = list => {
    for (const rule of list) {
      if (rule.isAtRule) { if (!/^@keyframes\b/i.test(rule.selector)) walk(rule.nested); continue; }
      for (const selector of splitTopLevelSelectors(rule.selector.replace(/\s+/g, ' '))) {
        if (selector.includes('op-spec-pad') && !annotated.has(selector)) errors.push(`${file}: "${selector}" uses an op-spec-pad but its rule has no "/* #68 expanded from: … */" annotation`);
      }
    }
  };
  walk(parseCssRules(code));
  return { errors, rules };
}
