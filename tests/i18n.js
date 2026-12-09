#!/usr/bin/env node
/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */
// Checks the languages of the interface (the <script id="i18n"> block of index.html):
//
//   node tests/i18n.js
//
// - every text the code shows (T, Tn, TK), every message of the engine and every name of a detected type has a translation
//   in each language, and no translation is left that nothing uses;
// - a translation keeps the {placeholders} of its English text and its markup (<b>, <kbd>, <code>, links);
// - the block does not replace anything of the engine (it runs after it, in the same page);
// - the menu of the header offers every language, and the plural follows the rule of each language.
// The texts of the page itself (data-t, data-ta) are checked in a real browser by tests/e2e (lang-ui).
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadEngine, root } = require('./lib/engine');

const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const block = (id) => { const m = html.match(new RegExp('<script id="' + id + '">([\\s\\S]*?)</script>')); if (!m) throw new Error('No script ' + id); return m[1]; };
const engineSrc = block('engine'), i18nSrc = block('i18n');
const uiSrc = html.slice(html.indexOf('</script>', html.indexOf('<script id="i18n">')) + 9);
let failures = 0;
const fail = (msg) => { failures++; console.log('FAIL ' + msg); };
const str = (lit) => vm.runInNewContext("'" + lit + "'");   // a JS string literal, as the page reads it

// The block runs after the engine, in one global scope: nothing of the engine may change
const ctx = loadEngine();
const before = new Map(Object.keys(ctx).map((k) => [k, ctx[k]]));
const stubs = {
  navigator: { languages: ['de-DE', 'en'] },
  localStorage: { getItem: () => null, setItem: () => {} },
  document: { documentElement: {}, querySelectorAll: () => [], getElementById: () => null }
};
Object.assign(ctx, stubs);
vm.runInContext(i18nSrc, ctx);
for (const [k, v] of before) if (ctx[k] !== v) fail('the i18n block replaces "' + k + '" of the engine');
if (ctx.LANG !== 'de') fail('a browser asking for de-DE gets ' + ctx.LANG);

const langs = Object.keys(ctx.UI_LANGS).filter((l) => l !== 'en');
for (const l of Object.keys(ctx.UI_LANGS)) if (!html.includes('data-lang="' + l + '"')) fail('no button for ' + l + ' in the menu of the header');
for (const l of Object.keys(ctx.I18N)) if (!langs.includes(l)) fail('a dictionary for ' + l + ', missing from UI_LANGS');
for (const l of langs) if (!ctx.I18N[l]) fail('no dictionary for ' + l);

// What the code shows: T('…'), TK('…'), and the plural key of Tn(n, 'one', 'other')
const used = new Map();   // key -> where it comes from
const plural = new Set();
const code = i18nSrc.slice(i18nSrc.indexOf('\n} };')) + uiSrc;
const LIT = "'((?:[^'\\\\\\n]|\\\\.)*)'";
// T(…) and TK(…): every string of the first argument, at any depth (T(a ? 'x' : 'y') shows 'x' or 'y')
const firstArgStrings = (src, open) => {
  const out = [];
  for (let i = open, depth = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (src[j] !== c) j += src[j] === '\\' ? 2 : 1;
      if (c === "'" && !/[=!]==?\s*$/.test(src.slice(i - 6, i)) && !/^\s*[=!]==?/.test(src.slice(j + 1, j + 7))) out.push(str(src.slice(i + 1, j)));   // not a comparison
      i = j;
    } else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) { if (--depth === 0) break; }
    else if (c === ',' && depth === 1) break;
  }
  return out;
};
for (const m of code.matchAll(/(?<![\w.$])TK?\(/g)) firstArgStrings(code, m.index + m[0].length - 1).forEach((s) => used.set(s, 'code'));
for (const m of code.matchAll(new RegExp('(?<![\\w.$])Tn\\([^;\']*?,\\s*' + LIT + '\\s*,\\s*' + LIT, 'g'))) { const k = str(m[2]); used.set(k, 'code'); plural.add(k); }
if (used.size < 150) fail('only ' + used.size + ' texts found in the code: the search is broken');

// The messages of the engine: whole texts are keys; a text with a value in it is turned into a key by a pattern of WHY
const why = vm.runInNewContext('(' + uiSrc.match(/var WHY = (\[[\s\S]*?\]);\n/)[1] + ')', { TK: (s) => s });
const KEEP = new Set(['ZIP64']);   // the same word in every language
for (const m of engineSrc.matchAll(new RegExp('(?:new Error\\(|why: |error: )' + LIT + '(\\s*\\+)?', 'g'))) {
  const s = str(m[1]);
  if (m[2]) {
    const prefix = s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const hit = why.find(([re]) => re.source.replace(/^\^/, '').startsWith(prefix));
    if (!hit) fail('engine message "' + s + '…" has no pattern in WHY'); else used.set(hit[1], 'engine');
  } else if (!KEEP.has(s)) used.set(s, 'engine');
}

// The names of the detected types: every type the engine can give, through labelKey (its special cases are TK in the code)
const names = vm.runInNewContext('(' + uiSrc.match(/var NAMES = (\{[\s\S]*?\});/)[1] + ')', { TK: (s) => s });
const SPECIAL = new Set(['Known API key', 'Authorization header', 'Password / token / key']);
const types = new Set([...engineSrc.matchAll(new RegExp('type: ' + LIT + '(?!\\s*\\+)', 'g'))].map((m) => str(m[1])));   // not the start of a built name
const examples = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? examples(path.join(dir, e.name)) : [path.join(dir, e.name)]);
for (const f of examples(path.join(root, 'examples')).filter((f) => !/\.(png|jpe?g|webp|gif|bmp)$|README\.md$/i.test(f))) {
  const text = fs.readFileSync(f, 'utf8');
  ctx.detect(text, path.basename(f), { sensitive: true, privateIps: true }).forEach((d) => types.add(d.type));
}
// …and the types built around a name ('URL parameter "state"'), turned into a key by a pattern of LABELS (as labelOf does)
const labels = vm.runInNewContext('(' + uiSrc.match(/var LABELS = (\[[\s\S]*?\]);\n/)[1] + ')', { TK: (s) => s });
for (const t of types) {
  const base = t.split(' › ')[0].replace(/\s*\([^)]*\)$/, '');
  if (SPECIAL.has(base)) continue;
  const k = names[base] || base, hit = labels.find(([re]) => re.test(k));
  used.set(hit ? hit[1] : k, 'type ' + t);
}

// The texts of the page itself (data-t, data-ta) are found by the browser check; here a key counts as used if the markup holds it
const markup = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/\s+/g, ' ');
const inMarkup = (k) => markup.includes(k) || markup.includes(k.replace(/&(?!amp;)/g, '&amp;'));

const holes = (s) => (s.match(/\{\w+\}/g) || []).sort().join(' ');
const tags = (s) => ['<b>', '<kbd', '<code>', '<a '].map((t) => s.split(t).length - 1).join(',');
for (const l of langs) {
  const d = ctx.I18N[l] || {};
  for (const [k, from] of used) if (!Object.prototype.hasOwnProperty.call(d, k)) fail(l + ': no translation for "' + k + '" (' + from + ')');
  for (const k of Object.keys(d)) {
    if (!used.has(k) && !inMarkup(k)) fail(l + ': "' + k + '" is not used');
    const v = d[k];
    if (Array.isArray(v)) {
      if (!plural.has(k)) fail(l + ': "' + k + '" has a singular and a plural, but is not shown through Tn');
      if (v.length !== 2) fail(l + ': "' + k + '" needs [singular, plural]');
      if (holes(v[1]) !== holes(k)) fail(l + ': the plural of "' + k + '" lost or added a {placeholder}');
      if (v[0].match(/\{\w+\}/g)?.some((h) => !k.includes(h))) fail(l + ': the singular of "' + k + '" has a {placeholder} of its own');
      v.forEach((x) => { if (tags(x) !== tags(k)) fail(l + ': the markup of "' + k + '" changed'); });
    } else {
      if (holes(v) !== holes(k)) fail(l + ': "' + k + '" lost or added a {placeholder}');
      if (tags(v) !== tags(k)) fail(l + ': the markup of "' + k + '" changed');
    }
  }
}

// The plural of each language: French keeps the singular for 0 and 1, English and German for 1 only
const say = (l, n) => { ctx.LANG = l; return ctx.Tn(n, '{n} file', '{n} files'); };
[['en', 0, '0 files'], ['en', 1, '1 file'], ['fr', 0, '0 fichier'], ['fr', 1, '1 fichier'], ['fr', 2, '2 fichiers'], ['de', 0, '0 Dateien'], ['de', 1, '1 Datei'], ['de', 2, '2 Dateien']]
  .forEach(([l, n, want]) => { const got = say(l, n); if (got !== want) fail('plural ' + l + ' ' + n + ': "' + got + '", expected "' + want + '"'); });
ctx.LANG = 'fr';
if (ctx.T('Language: {name}', { name: 'Français' }) !== 'Langue\u00a0: Français') fail('French: no no-break space before a colon');

console.log(failures ? failures + ' problem(s)' : 'i18n: ' + used.size + ' texts, ' + langs.length + ' languages, all translated');
process.exit(failures ? 1 : 0);
