#!/usr/bin/env node
/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */
// Checks that the detection engine gives the expected results on the examples.
//
//   node tests/verify.js            compare each example, at both levels, with its expected result
//   node tests/verify.js --update   regenerate the expected results (review them before committing)
//   node tests/verify.js --report   also print how the leak corpus survives each OCR reading error
//
// Also checked: the leak corpora of tests/corpus/ (as text and as synthetic screenshots) and the OCR replays of
// tests/replay/ (what the OCR read on real screenshots, recorded by tests/e2e).
//
// The engine is read straight from index.html, so the tests run exactly the code of the page.
'use strict';
const fs = require('fs');
const path = require('path');
const { loadEngine, root } = require('./lib/engine');
const { runCorpus } = require('./lib/corpus-check');

let ctx;
try { ctx = loadEngine(); } catch (e) { console.error(e.message); process.exit(2); }

const update = process.argv.includes('--update');
const report = process.argv.includes('--report');
const examplesDir = path.join(root, 'examples');
const expectedDir = path.join(__dirname, 'expected');
// "private" = the sensitive level with the Private IP option on; it is only checked on the examples that need it
const LEVELS = { secret: {}, sensitive: { sensitive: true }, private: { sensitive: true, privateIps: true } };
const PRIVATE_EXAMPLES = new Set(['network-private.txt']);
let mismatches = 0;

// Every text file under examples/, folders included (examples/cases/, examples/demo/); images are for the OCR, checked by hand
function walk(dir, rel) {
  return fs.readdirSync(dir, { withFileTypes: true }).sort((x, y) => x.name.localeCompare(y.name))
    .flatMap((e) => e.isDirectory() ? walk(path.join(dir, e.name), rel + e.name + '/') : [rel + e.name]);
}
const SKIP = /\.(png|jpe?g|webp|gif|bmp)$|(^|\/)README\.md$/i;
// One JSON value, or one per line (JSON Lines)
function validJson(t) {
  try { JSON.parse(t); return true; } catch (e) {
    return t.split('\n').every((l) => { if (!l.trim()) return true; try { JSON.parse(l); return true; } catch (e2) { return false; } });
  }
}
for (const rel of walk(examplesDir, '').filter((n) => !SKIP.test(n))) {
  const name = path.basename(rel), flat = rel.replace(/\//g, '__');   // expected results are kept flat: cases__german.txt.secret.txt
  const text = fs.readFileSync(path.join(examplesDir, rel), 'utf8');
  for (const level of Object.keys(LEVELS).filter((l) => l !== 'private' || PRIVATE_EXAMPLES.has(name))) {
    const actual = ctx.sanitize(text, ctx.detect(text, name, LEVELS[level]));
    const file = path.join(expectedDir, flat + '.' + level + '.txt');
    const label = (flat + ' (' + level + ')').padEnd(42);
    // a JSON file (a .har, a Firefox profile, JSON Lines) must stay valid once cleaned, or no tool opens it again
    if (/\.(json|har)$/i.test(name) && !validJson(actual)) { console.log('NOT JSON  ' + label + ' the clean copy is no longer valid JSON'); mismatches++; }
    if (update) {
      fs.mkdirSync(expectedDir, { recursive: true });
      fs.writeFileSync(file, actual);
      console.log('written   ' + label);
      continue;
    }
    if (!fs.existsSync(file)) { console.log('MISSING   ' + label); mismatches++; continue; }
    const expected = fs.readFileSync(file, 'utf8');
    if (expected === actual) { console.log('ok        ' + label); continue; }
    mismatches++;
    const e = expected.split('\n'), a = actual.split('\n');
    const i = e.findIndex(function (line, k) { return line !== a[k]; });
    const n = i < 0 ? e.length : i;
    console.log('MISMATCH  ' + label + ' line ' + (n + 1));
    console.log('   expected: ' + (e[n] === undefined ? '(end of file)' : e[n]));
    console.log('   actual:   ' + (a[n] === undefined ? '(end of file)' : a[n]));
  }
}

// ---------- Archives: built in memory, then read back by the engine ----------
const zlib = require('zlib');
function crc32(b) { return zlib.crc32 ? zlib.crc32(b) : (function () { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xEDB88320 : c >>> 1; } return ~c >>> 0; })(); }
function makeZip(entries) {   // entries: { name, data, deflate, flags }
  const parts = [], central = []; let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name), raw = Buffer.from(e.data), body = e.deflate ? zlib.deflateRawSync(raw) : raw;
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(e.flags || 0, 6); lh.writeUInt16LE(e.deflate ? 8 : 0, 8);
    lh.writeUInt32LE(crc32(raw), 14); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(e.flags || 0, 8); ch.writeUInt16LE(e.deflate ? 8 : 0, 10);
    ch.writeUInt32LE(crc32(raw), 16); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    parts.push(lh, name, body); central.push(Buffer.concat([ch, name])); offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}
function tarHeader(name, size, type, ustar) {
  const h = Buffer.alloc(512); h.write(name.slice(0, 100), 0); h.write('0000644\0', 100); h.write(size.toString(8).padStart(11, '0') + '\0', 124);
  h.write(type, 156); if (ustar) h.write('ustar\0', 257);
  return h;
}
function makeTar(entries) {   // entries: { name, data }; names over 100 characters use a GNU long-name record
  const parts = [];
  for (const e of entries) {
    const data = Buffer.from(e.data), pad = (b) => Buffer.concat([b, Buffer.alloc((512 - b.length % 512) % 512)]);
    if (e.name.length > 100) { const ln = Buffer.from(e.name + '\0'); parts.push(tarHeader('././@LongLink', ln.length, 'L'), pad(ln)); }
    parts.push(tarHeader(e.name, data.length, '0'), pad(data));
  }
  parts.push(Buffer.alloc(1024));
  return Buffer.concat(parts);
}
async function archiveTests() {
  const eq = (label, got, want) => {
    const ok = JSON.stringify(got) === JSON.stringify(want);
    console.log((ok ? 'ok        ' : 'MISMATCH  ') + label.padEnd(42));
    if (!ok) { mismatches++; console.log('   expected: ' + JSON.stringify(want)); console.log('   actual:   ' + JSON.stringify(got)); }
  };
  // Words typed in the page are masked whole-word, any case, longest first
  {
    const t = 'Orion and ORION-2 and Orionis; project-aurora ok';
    const out = ctx.sanitize(t, ctx.detect(t, 'x.txt', { sensitive: true, terms: ['orion', 'Project-Aurora'] }));
    eq('terms: whole word, any case', out, '[CUSTOMER_1] and [CUSTOMER_1]-2 and Orionis; [CUSTOMER_2] ok');
  }
  {   // a listed word wins over a labeled detail with the very same span
    const t = 'project_id: orion-staging-48213';
    const out = ctx.sanitize(t, ctx.detect(t, 'x.txt', { sensitive: true, terms: ['orion-staging-48213'] }));
    eq('terms: win a tie with a labeled detail', out, 'project_id: [CUSTOMER_1]');
  }
  {   // Patterns to always mask: the simple form, a regular expression, and the patterns that are refused
    const pats = (list) => list.map(ctx.compilePattern);
    const run = (t, list, o) => ctx.sanitize(t, ctx.detect(t, 'x.txt', Object.assign({ sensitive: true, patterns: pats(list) }, o || {})));
    eq('patterns: # is a digit, whole value only, any case',
      run('CUST-482913, cust-123456, XCUST-482913, CUST-4829131, CUST-48291', ['CUST-######']),
      '[CUSTOM_1], [CUSTOM_2], XCUST-482913, CUST-4829131, CUST-48291');
    eq('patterns: * stops at a space, a quote or a comma',
      run('{"ticket":"TCK-2041-A","next":TCK-77, (TCK-9) TCK-', ['TCK-*']),
      '{"ticket":"[CUSTOM_1]","next":[CUSTOM_2], ([CUSTOM_3]) TCK-');
    eq('patterns: masked with the sensitive data', run('see REQ-104233 now', ['/REQ-\\d{6}/']), 'see [CUSTOM_1] now');
    eq('patterns: not used at the level Secrets only', run('see REQ-104233 now', ['/REQ-\\d{6}/'], { sensitive: false }), 'see REQ-104233 now');
    eq('patterns: /^…$/ is looked for inside the text', run('plate AB-123-CD, not XAB-123-CD', ['/^[A-Z]{2}-[0-9]{3}-[A-Z]{2}$/']), 'plate [CUSTOM_1], not XAB-123-CD');
    eq('patterns: the flag i', run('ref abc-12 and ABC-34', ['/abc-\\d\\d/i']), 'ref [CUSTOM_1] and [CUSTOM_2]');
    eq('patterns: a longer secret around it wins', run('password=CUST-482913.Zx9!q', ['CUST-######']), 'password=[SECRET_1]');
    eq('patterns: a value found twice keeps its number', run('CUST-482913 then CUST-482913', ['CUST-######']), '[CUSTOM_1] then [CUSTOM_1]');
    const why = (src) => { const p = ctx.compilePattern(src); return p && p.error ? p.error.replace(/ \(.*$/, '').replace(/".*"/, '"…"') : 'ok'; };
    eq('patterns: refused', ['#####', '########', '*', '/\\d+/', '/[A-Z]{3}/', 'id=*', '/a|/', '/x/g', '/(/', '#########', 'CUST-######'].map(why), [
      'too broad: it also matches "…" in an ordinary log', 'too broad: it also matches "…" in an ordinary log', 'too broad: it also matches "…" in an ordinary log',
      'too broad: it also matches "…" in an ordinary log', 'too broad: it also matches "…" in an ordinary log', 'too broad: it also matches "…" in an ordinary log',
      'it can match an empty text', 'only the flag i is allowed after the last slash', 'not a valid regular expression', 'ok', 'ok']);
    eq('patterns: an empty line is no pattern', ctx.compilePattern('   '), null);
    // a long blob of the characters "*" takes costs little: "*" stops after 64
    const blob = 'TCK-' + 'A'.repeat(300000) + '\n', t0 = Date.now();
    run(blob, ['TCK-*', 'CUST-######']);
    eq('patterns: a long blob stays fast', Date.now() - t0 < 2000, true);
    // the product settings give the patterns when the page gives none (config.example.js: NIM-######)
    eq('patterns: from the product settings', ctx.sanitize('id NIM-004211', ctx.detect('id NIM-004211', 'x.txt', { sensitive: true })), 'id [CUSTOM_1]');
  }
  {   // JSON stays valid JSON (a Firefox profile still opens): a value masked outside a string gets its placeholder in quotes; the tables
      // of a profile (runs of nulls, times as decimals) are no phone number, no position and no card
    const run = (t) => ctx.sanitize(t, ctx.detect(t, 'x.json', { sensitive: true }));
    eq('json: a number masked in quotes', run('{"n":4111111111111111,"s":"card 4111111111111111"}'), '{"n":"[BANK_1]","s":"card [BANK_1]"}');
    eq('json: JSON Lines too', run('{"n":4111111111111111}\n{"n":1}'), '{"n":"[BANK_1]"}\n{"n":1}');
    eq('json: no quotes in a text that is not JSON', run('card 4111111111111111 {'), 'card [BANK_1] {');
    eq('json: a decimal number is no card', run('{"t":4600496292114.3,"u":0.4111111111111111}'), '{"t":4600496292114.3,"u":0.4111111111111111}');
    eq('json: the tables of a profile stay', run('{"stack":[null,null,null,null,null,null,null,null,null,null],"time":[0.6534,1.6521,2.6577,3.6612]}'),
      '{"stack":[null,null,null,null,null,null,null,null,null,null],"time":[0.6534,1.6521,2.6577,3.6612]}');
    eq('json: a position in a pair', run('{"coordinates":[2.35222,48.85661]}'), '{"coordinates":["[DEVICE_1]"]}');
    eq('position: in a text, and beside a CSV id', run('Location: 48.85661, 2.35222\n1042,48.85661,2.35222,Paris'), 'Location: [DEVICE_1]\n1042,[DEVICE_2],Paris');
    eq('phone: spoken in German', run('Rückruf unter null eins sieben eins, zwei drei vier fünf sechs sieben'), 'Rückruf unter [PHONE_1]');
    eq('phone: zeros alone are no number', run('Rückruf: null null null null null null null null null'), 'Rückruf: null null null null null null null null null');
  }
  {   // Firefox's network logs: a header written header="…" value="…" (HttpBaseChannel::SetRequestHeader), the Hawk header of Firefox Sync
      // (id, nonce and mac masked, ts kept) and the account number in a Sync link (with the sensitive data only)
    const run = (t, o) => ctx.sanitize(t, ctx.detect(t, 'necko.log', o || {}));
    eq('header: as Firefox logs it', run('SetRequestHeader [this=7f1a header="authorization" value="Bearer 9c4e7a1f3b6d2e8a5c0f7b9d4e1a6c3f" merge=0]'),
      'SetRequestHeader [this=7f1a header="authorization" value="Bearer [SECRET_1]" merge=0]');
    eq('header: Basic with its padding', run('header="proxy-authorization" value="Basic dXNlcjpwYXNzd29yZA==" merge=0'), 'header="proxy-authorization" value="Basic [SECRET_1]" merge=0');
    eq('header: a cookie as Firefox logs it', run('header="cookie" value="theme=light; sync_sid=f3a9c1e7b5d24f8a6c0e" merge=0'), 'header="cookie" value="theme=light; sync_sid=[SECRET_1]" merge=0');
    eq('header: Hawk', run('Authorization: Hawk id="dGVzdC1pZC0xMjM0NTY", ts="1765350012", nonce="Xa9Lk2Qp", mac="q8Zt2mR5wK1v+u/PiOkMnBc="'),
      'Authorization: Hawk id="[SECRET_1]", ts="1765350012", nonce="[SECRET_2]", mac="[SECRET_3]"');
    eq('header: Hawk as Firefox logs it', run('header="authorization" value="Hawk id="dGVzdC1pZC0xMjM0NTY", ts="1765350012", nonce="Xa9Lk2Qp", mac="q8Zt2mR5wK1v="" merge=0'),
      'header="authorization" value="Hawk id="[SECRET_1]", ts="1765350012", nonce="[SECRET_2]", mac="[SECRET_3]"" merge=0');
    eq('sync: the account number in a link', run('POST /1.5/482913507/storage/tabs HTTP/1.1\nGET /1.5/482913507/info/collections\nGET /docs/1.5/7/guide', { sensitive: true }),
      'POST /1.5/[PERSONAL_1]/storage/tabs HTTP/1.1\nGET /1.5/[PERSONAL_1]/info/collections\nGET /docs/1.5/7/guide');
    eq('sync: kept at the level Secrets only', run('POST /1.5/482913507/storage/tabs HTTP/1.1'), 'POST /1.5/482913507/storage/tabs HTTP/1.1');
  }
  {   // titles, greetings and signatures, in the three languages; a team name signs no person
    const cases = [
      ['Bonjour Madame Dupont, voici le dossier.', 'Bonjour Madame [PERSON_1], voici le dossier.'],
      ['Cordialement,\nJean Martin\n', 'Cordialement,\n[PERSON_1]\n'],
      ['Best regards,\nMaria Garcia', 'Best regards,\n[PERSON_1]'],
      ['Mit freundlichen Grüßen\nErika Mustermann', 'Mit freundlichen Grüßen\n[PERSON_1]'],
      ['Hallo Anna,', 'Hallo [PERSON_1],'],
      ['Dear customer,\nThanks\nSupport team', 'Dear customer,\nThanks\nSupport team'],
      ['Grüße\nTeam Support', 'Grüße\nTeam Support'],
      ['password is required here', 'password is required here'],
      ['Das Passwort muss acht Zeichen lang sein.', 'Das Passwort muss acht Zeichen lang sein.']
    ];
    cases.forEach(([t, want]) => eq('language: ' + t.split('\n')[0].slice(0, 28), ctx.sanitize(t, ctx.detect(t, 'x.txt', { sensitive: true })), want));
  }
  {   // senders of a chat written as handles, as Slack shows them (first letter of the first name + family name): masked wherever they are written; a bot, a schedule or a log line is no person
    const cases = [
      ['anovak 7:03 AM\nHi\npmartin 4:01 PM\nHi\npmartin 1 hour ago\nThanks @anovak and pmartin.', '[PERSON_1] 7:03 AM\nHi\n[PERSON_2] 4:01 PM\nHi\n[PERSON_2] 1 hour ago\nThanks @[PERSON_1] and [PERSON_2].'],
      ['sfontaine VIP 10:12 AM\nBonjour\nMessage sfontaine', '[PERSON_1] VIP 10:12 AM\nBonjour\nMessage [PERSON_1]'],
      ['jcarter 10:02\nhello\njcarter 10:05', '[PERSON_1] 10:02\nhello\n[PERSON_1] 10:05'],
      ['jcarter 10:02', 'jcarter 10:02'],
      ['standup 10:30\nmeeting at 10:30\ncreated 5 minutes ago\nuptime 4:05\nerror 10:32 AM', 'standup 10:30\nmeeting at 10:30\ncreated 5 minutes ago\nuptime 4:05\nerror 10:32 AM'],
      ['deploy-bot 9:44 AM\nslackbot 10:01 AM\nstatus-bot 9:52 AM', 'deploy-bot 9:44 AM\nslackbot 10:01 AM\nstatus-bot 9:52 AM'],
      ['Today 10:30\nTuesday 10:30', 'Today 10:30\nTuesday 10:30'],
      ['pmartin 4:01 PM\nsee pmartin.example.com', '[PERSON_1] 4:01 PM\nsee pmartin.example.com'],
      ['Elise 10:12 AM\nHello', '[PERSON_1] 10:12 AM\nHello'],
      ['hgarnier Dec 2nd\nThread in # general\nHello\nsee hgarnier in #general', '[PERSON_1] Dec 2nd\nThread in # general\nHello\nsee [PERSON_1] in #general'],
      ['bveld Yesterday\nThread in # support', '[PERSON_1] Yesterday\nThread in # support'],
      ['release Dec 2nd\nfreeze Yesterday\nWednesday, December 2nd', 'release Dec 2nd\nfreeze Yesterday\nWednesday, December 2nd'],
      ['sfontaine @ @9:16 PM ¢ @ ¢ 8\nCross posting', '[PERSON_1] @ @9:16 PM ¢ @ ¢ 8\nCross posting'],
      ['rlopez Yesterday at 6:10 PM\nHi', '[PERSON_1] Yesterday at 6:10 PM\nHi'],
      ['Michael Wednesday at 2:17 PM\nsee you Wednesday', '[PERSON_1] Wednesday at 2:17 PM\nsee you Wednesday'],
      ['Jane Doe Yesterday at 6:10 PM', '[PERSON_1] Yesterday at 6:10 PM'],
      ['Sophie Holm Lundi', '[PERSON_1]'],
      ['Chiara Moretti 955 AM\nPerfect', '[PERSON_1] 955 AM\nPerfect'],
      ['rbernard 10:14 AM\nSure\nKbrandt 10:21 AM\nMessage kbrandt', '[PERSON_1] 10:14 AM\nSure\n[PERSON_2] 10:21 AM\nMessage [PERSON_2]'],
      ['Departure 10:20 AM\nArrival 3:40 PM\nYesterday 10:21 AM', 'Departure 10:20 AM\nArrival 3:40 PM\nYesterday 10:21 AM'],
      ['lmorel Dec 2nd\nThreadin # general', '[PERSON_1] Dec 2nd\nThreadin # general'],
      ['Release Notes Dec 2nd', 'Release Notes Dec 2nd']
    ];
    cases.forEach(([t, want]) => eq('chat handle: ' + t.split('\n')[0].slice(0, 24), ctx.sanitize(t, ctx.detect(t, 'x.txt', { sensitive: true })), want));
  }
  {   // a list of chats on a phone: each row a name and the time or day of its last message, the message under it; a timetable, a file list or labels are no chats
    const cases = [
      ['Nicolas 16:08\nÀ demain !\n12 bis rue des Lilas 04/12/2026\nVéronique: Merci !\nÉric RiCo 13/11/2026\nOn se voit lundi ?\nWhatsApp 18/11/2026\nProtégez vos discussions',
        '[PERSON_1] 16:08\nÀ demain !\n[PERSONAL_1] 04/12/2026\n[PERSON_2]: Merci !\n[PERSON_3] 13/11/2026\nOn se voit lundi ?\nWhatsApp 18/11/2026\nProtégez vos discussions'],
      ['Gwenaëlle Tanguy hier\nSuper\nRenaud lundi\nPhoto\nYsolde Brun 01/11/26\nVous : à jeudi', '[PERSON_1] hier\nSuper\n[PERSON_2] lundi\nPhoto\n[PERSON_3] 01/11/26\nVous : à jeudi'],
      ['Lyon 10:42\nMâcon 11:20\nDijon 12:05\nParis 13:38', 'Lyon 10:42\nMâcon 11:20\nDijon 12:05\nParis 13:38'],
      ['report.pdf 04/12/2026\n12 KB\nnotes.txt 03/12/2026\n3 KB\nbackup.zip 02/12/2026\n1 MB', 'report.pdf 04/12/2026\n12 KB\nnotes.txt 03/12/2026\n3 KB\nbackup.zip 02/12/2026\n1 MB'],
      ['Last login 04/12/2026\nfrom the office\nCreated 03/12/2026\nby the admin\nExpires 02/12/2027\nin a year', 'Last login 04/12/2026\nfrom the office\nCreated 03/12/2026\nby the admin\nExpires 02/12/2027\nin a year'],
      ['Coffee 3.50\nlarge\nCroissant 2.10\nbutter\nJuice 4.20\norange', 'Coffee 3.50\nlarge\nCroissant 2.10\nbutter\nJuice 4.20\norange']
    ];
    cases.forEach(([t, want]) => eq('chat list: ' + t.split('\n')[0].slice(0, 24), ctx.sanitize(t, ctx.detect(t, 'x.txt', { sensitive: true })), want));
  }
  {   // the direct messages of a team chat: handles under "Direct messages", alone or in groups, and one's own "(you)"; a bot and the channels stay visible
    const t = 'Direct messages >\nrbernard (you)\n2 tnguyen, kbrandt\n[1x | ikane\n(ra | Release Agent AGENT\nJulie Moreau\nChannels >\n# support-escalations\ngeneral';
    eq('direct messages: handles', ctx.sanitize(t, ctx.detect(t, 'x.txt', { sensitive: true })),
      'Direct messages >\n[PERSON_1] (you)\n2 [PERSON_2], [PERSON_3]\n[1x | [PERSON_4]\n(ra | Release Agent AGENT\n[PERSON_5]\nChannels >\n# support-escalations\ngeneral');
    eq('direct messages: no list, no handle', ctx.sanitize('tnguyen\nkbrandt', ctx.detect('tnguyen\nkbrandt', 'x.txt', { sensitive: true })), 'tnguyen\nkbrandt');
  }
  {   // the sharp s, misread by the OCR as B or R, is restored for the detection
    eq('ocr: sharp s', ['WeiB', 'GroR', 'StraBe', 'GrüBen', 'heiBt', 'Bob', 'demoBxyz', 'WEB'].map(ctx.fixSharpS), ['Wei\u00df', 'Gro\u00df', 'Stra\u00dfe', 'Grü\u00dfen', 'hei\u00dft', 'Bob', 'demoBxyz', 'WEB']);
  }
  const view = (r) => ({ entries: r.entries.map((e) => [e.path, Buffer.from(e.data).toString()]).sort(), skipped: r.skipped.map((k) => k.path + ' ' + k.why).sort() });
  const longName = 'deep/' + 'd'.repeat(60) + '/' + 'f'.repeat(50) + '.log';
  const zip = makeZip([
    { name: 'logs/app.log', data: 'password=Fake-Zip-Pass-1\n'.repeat(50), deflate: true },
    { name: 'notes.txt', data: 'stored entry' },
    { name: 'folder/', data: '' },
    { name: '__MACOSX/._notes.txt', data: 'noise' },
    { name: 'logs/._app.log', data: 'macOS metadata' },
    { name: '../../evil.txt', data: 'path is cleaned' },
    { name: 'locked.txt', data: 'x', flags: 1 }
  ]);
  const z = view(await ctx.readArchive('bundle.zip', new Uint8Array(zip)));
  eq('zip: entries (stored, deflated, cleaned path)', z.entries.map((e) => e[0]), ['evil.txt', 'logs/app.log', 'notes.txt']);
  eq('zip: deflated content intact', z.entries.find((e) => e[0] === 'logs/app.log')[1], 'password=Fake-Zip-Pass-1\n'.repeat(50));
  eq('zip: encrypted entry reported, not read', z.skipped, ['locked.txt password-protected']);
  const tgz = zlib.gzipSync(makeTar([{ name: 'a/readme.txt', data: 'hello' }, { name: longName, data: 'long name' }]));
  const t = view(await ctx.readArchive('support.tar.gz', new Uint8Array(tgz)));
  eq('tar.gz: entries, long name', t.entries, [['a/readme.txt', 'hello'], [longName, 'long name']]);
  const g = view(await ctx.readArchive('app.log.gz', new Uint8Array(zlib.gzipSync('token=fake_gz_token_1234'))));
  eq('gz: one compressed log', g.entries, [['app.log', 'token=fake_gz_token_1234']]);
  ctx.ARCHIVE_MAX_BYTES = 100;
  const big = await ctx.readArchive('bomb.gz', new Uint8Array(zlib.gzipSync(Buffer.alloc(100000)))).then(() => 'read', (e) => e.message);
  eq('gz: size limit stops a bomb', /too large/.test(big), true);
  ctx.ARCHIVE_MAX_BYTES = 512 * 1024 * 1024;
  const bad = await ctx.readArchive('x.zip', new Uint8Array(Buffer.from('not a zip at all, just text'))).then(() => 'read', (e) => e.message);
  eq('zip: garbage is refused', bad, 'not a zip file');

  // ---------- Nothing marked may survive ----------
  // The golden files record what the engine does today, misses included. This check states what must never
  // happen: in the fixtures of examples/, every invented secret carries the marker "ZZ" (two capital Z), and
  // no marked value may appear in the output, in whole or in pieces, at either level, with LF or CRLF line
  // endings. Cleaning an already cleaned text must change nothing.
  {
    const MARK = /[A-Za-z0-9_+\/.!%-]*ZZ[A-Za-z0-9_+\/.!%-]*/g;
    const pieces = (tok) => { const w = []; for (let i = 0; i + 8 <= tok.length; i++) w.push(tok.slice(i, i + 8)); return w.length ? w : [tok]; };
    for (const rel of walk(examplesDir, '').filter((n) => !SKIP.test(n))) {
      const base = fs.readFileSync(path.join(examplesDir, rel), 'utf8');
      const toks = [...new Set(base.match(MARK) || [])];
      if (!toks.length) continue;
      const name = path.basename(rel);
      for (const level of ['secret', 'sensitive']) {
        for (const [variant, text] of [['LF', base], ['CRLF', base.replace(/\n/g, '\r\n')]]) {
          const out = ctx.sanitize(text, ctx.detect(text, name, LEVELS[level]));
          const left = toks.filter((t) => pieces(t).some((w) => out.includes(w)));
          eq('never appears: ' + rel + ' (' + level + ', ' + variant + ')', left, []);
        }
        const once = ctx.sanitize(base, ctx.detect(base, name, LEVELS[level]));
        eq('idempotent: ' + rel + ' (' + level + ')', ctx.sanitize(once, ctx.detect(once, name, LEVELS[level])), once);
      }
    }
  }
  // The same value has the same placeholder in every file of a batch
  {
    const a = 'FXA_COOKIE_KEY=aZZ1q7Lm2x\nPASSWORD=bZZ2q7Lm2x\n', b = 'PASSWORD=bZZ2q7Lm2x\nTOKEN=cZZ3q7Lm2xtoken\n';
    const da = ctx.detect(a, 'a.env', {}), db = ctx.detect(b, 'b.env', {});
    const shared = ctx.batchNumbering([da, db]);
    eq('batch numbering: file a', ctx.sanitize(a, da, shared), 'FXA_COOKIE_KEY=[SECRET_1]\nPASSWORD=[SECRET_2]\n');
    eq('batch numbering: file b', ctx.sanitize(b, db, shared), 'PASSWORD=[SECRET_2]\nTOKEN=[SECRET_3]\n');
    eq('batch numbering: one file alone is unchanged', ctx.sanitize(b, db), 'PASSWORD=[SECRET_1]\nTOKEN=[SECRET_2]\n');
  }
  // A very long unbroken token must not freeze the page (it used to take minutes)
  {
    const t0 = Date.now();
    for (const unit of ['QUJD', 'a.', '0123456789abcdef']) { const t = 'blob: ' + unit.repeat(Math.ceil(300000 / unit.length)) + '\n'; ctx.detect(t, 'a.log', { sensitive: true }); }
    eq('speed: long single tokens take under 3 s', Date.now() - t0 < 3000, true);
  }
  // Well-known public software and certificate authorities stay visible; an unknown domain is masked
  {
    const t = 'repo https://charts.bitnami.com/x, valkey.io, keycloak.org, pool.ntp.org, acme-corp.fr';
    eq('public domains stay visible', ctx.sanitize(t, ctx.detect(t, 'a.txt', { sensitive: true })), 'repo https://charts.bitnami.com/x, valkey.io, keycloak.org, pool.ntp.org, [DOMAIN_1]');
  }

  // ---------- Words to never mask: sensitive data only, whole value, "always mask" wins ----------
  {
    // the values of the detections that the list keeps readable, as the page decides it (keepMatch on each detection)
    const kept = (text, name, keep, terms) => {
      const entries = ctx.keepEntries(keep), always = ctx.keepEntries(ctx.cfgList('terms').concat(terms || []));
      return ctx.detect(text, name, { sensitive: true, terms: terms || [] }).filter((d) => ctx.keepMatch(d, entries, always)).map((d) => d.value);
    };
    const t = 'docs at https://docs.acme-corp.fr/x and https://files.other-corp.fr/y\n';
    eq('keep: a domain and its subdomains', kept(t, 'a.txt', ['acme-corp.fr']), ['docs.acme-corp.fr']);
    eq('keep: any case, a leading dot or a wildcard', [kept(t, 'a.txt', ['ACME-Corp.FR']), kept(t, 'a.txt', ['.acme-corp.fr']), kept(t, 'a.txt', ['*.acme-corp.fr'])], [['docs.acme-corp.fr'], ['docs.acme-corp.fr'], ['docs.acme-corp.fr']]);
    eq('keep: another domain with the same ending is not kept', kept(t, 'a.txt', ['corp.fr']), []);
    eq('keep: the whole value only (an address is not its domain)', kept('mail jane.doe@acme-corp.fr\n', 'a.txt', ['acme-corp.fr', 'jane.doe']), []);
    eq('keep: a person name, any case and spacing', kept('Author: Jane Doe\n', 'a.txt', ['jane   DOE']), ['Jane Doe']);
    // A secret is always masked, whatever the list says
    {
      const s = 'password=Wolke73Fluss!x\n';
      eq('keep: the secret of the next checks is detected, and is no sensitive data', ctx.detect(s, 'a.env', { sensitive: true }).map((d) => [d.value, !!d.sens]), [['Wolke73Fluss!x', false]]);
      eq('keep: never a secret', kept(s, 'a.env', ['Wolke73Fluss!x', 'password']), []);
      const lines = [[{ text: 'password:', bbox: { x0: 20, x1: 101, y0: 10, y1: 24 }, conf: 90 }, { text: 'Wolke!73Fluss#28', bbox: { x0: 110, x1: 254, y0: 10, y1: 24 }, conf: 90 }]];
      const secretRegions = ctx.regionsFromOcr(lines, { sensitive: true });
      eq('keep: never a secret read from an image', [secretRegions.length > 0 && secretRegions.every((r) => !r.sens), secretRegions.map((r) => ctx.keepMatch(r, ctx.keepEntries(['Wolke!73Fluss#28']), []))], [true, secretRegions.map(() => '')]);
    }
    // A word that is also listed to always mask stays masked, in a list or in the product settings, and so does a longer name under it
    eq('keep: "always mask" wins over "never mask"', kept('Project Orion started\n', 'a.txt', ['orion'], ['Orion']), []);
    eq('keep: "always mask" of a host wins over a parent domain', kept('host team.acme-corp.fr\n', 'a.txt', ['acme-corp.fr'], ['team.acme-corp.fr']), []);
    eq('keep: the product settings\' listed words win too', kept('see project-aurora\n', 'a.txt', ['project-aurora']), []);
    // Screenshots: what is read in a table under a sensitive header is sensitive data, so it can be kept
    {
      const row = (y, words) => words.map(([w, x]) => ({ text: w, bbox: { x0: x, x1: x + 9 * w.length, y0: y, y1: y + 14 }, conf: 90 }));
      const rs = ctx.regionsFromOcr([row(10, [['Name', 20], ['Benutzername', 200], ['Status', 400]]), row(40, [['Anna', 20], ['abeispiel', 200], ['aktiv', 400]])], { sensitive: true });
      eq('keep: a table cell of sensitive data can be kept', [rs.length > 0, rs.every((r) => r.sens === true), rs.filter((r) => ctx.keepMatch(r, ctx.keepEntries(['abeispiel']), [])).map((r) => r.value)], [true, true, ['abeispiel']]);
    }
    // The list itself: normalized, de-duplicated, at least two characters, at most 200
    eq('keep: entries', ctx.keepEntries(['  A  ', 'Docs.Example.ORG', '.docs.example.org', '*.docs.example.org', 'x', 'jane   doe', '']), ['docs.example.org', 'jane doe']);
    eq('keep: at most 200 entries', ctx.keepEntries(Array.from({ length: 300 }, (_, i) => 'word' + i)).length, 200);
  }

  // ---------- Screenshot layouts: a table under its header, two columns the OCR ran together ----------
  {
    // OCR words by hand: [text, x0] on a row; 9 px per character, rows 30 px apart
    const row = (y, words) => words.map(([t, x]) => ({ text: t, bbox: { x0: x, x1: x + 9 * t.length, y0: y, y1: y + 14 }, conf: 90 }));
    const R = require('./lib/replay');
    const covered = (regions, y, x0, text) => R.uncovered({ x0, y0: y, x1: x0 + 9 * text.length, y1: y + 14 }, regions.map((r) => ctx.pixelRect(r, 4000, 4000))) === 0;
    const table = [
      row(10, [['Name', 20], ['Benutzername', 200], ['Geburtsdatum', 400], ['Status', 600]]),
      row(40, [['Anna', 20], ['Beispiel', 65], ['abeispiel', 200], ['03.04.1975', 400], ['aktiv', 600]]),
      row(55, [['|', 140]]),   // a border read as "|"
      row(70, [['Ben', 20], ['Muster', 56], ['bmuster', 200], ['12.11.1990', 400], ['gesperrt', 600]]),
      row(110, [['2', 20], ['Zeilen', 38], ['angezeigt', 100], ['Stand', 190], ['17.11.2026', 245]])   // a footer: a sentence across columns
    ];
    const tr = ctx.regionsFromOcr(table, { sensitive: true });
    eq('table: cells under a sensitive header', ['abeispiel', '03.04.1975', 'bmuster', '12.11.1990'].map((t, i) => covered(tr, i < 2 ? 40 : 70, i % 2 ? 400 : 200, t)), [true, true, true, true]);
    eq('table: other columns and the footer stay visible', [covered(tr, 40, 600, 'aktiv'), covered(tr, 110, 245, '17.11.2026')], [false, false]);
    eq('table: secrets only, logins stay visible', ctx.regionsFromOcr(table, {}).length, 0);
    // a ticket and its side panel read as one: the address under its label is masked, the panel's version is not
    const cols = [
      row(10, [['Die', 20], ['Lieferanschrift', 56], ['lautet:', 200], ['Technische', 900], ['Angaben', 1000]]),
      row(40, [['18', 20], ['Beispielgasse,', 47], ['Wohnung', 182], ['4', 254], ['Version', 900], ['4.12.3', 972]]),
      row(70, [['00000', 20], ['Musterstadt', 74], ['HTTP-Status', 900], ['200', 1008]]),
      row(100, [['Deutschland', 20], ['Bearbeitungszeit', 900], ['427', 1053], ['ms', 1089]])
    ];
    const cr = ctx.regionsFromOcr(cols, { sensitive: true });
    eq('columns: the address is masked, the side panel is not', [covered(cr, 40, 20, '18 Beispielgasse, Wohnung 4'), covered(cr, 40, 972, '4.12.3'), covered(cr, 70, 900, 'HTTP-Status 200')], [true, false, false]);
  }

  // ---------- Screenshot masks: where a mask starts on a label="value" line ----------
  // The OCR reads customer_name="Camille as one word, so the mask starts inside that word. It must start at the value: the label
  // stays readable (over-masking hides what the line is about) and the whole value is covered (a leak otherwise).
  {
    const R = require('./lib/replay');
    const H = 26, X = 20;   // line height, left margin
    // A word as the OCR gives it. adv: the width of a character cell. With boxes, each character has its own box, a little inside its
    // cell (a glyph is 4 px narrower than its cell), as the OCR's boxes are.
    const wordAt = (text, x0, y, adv, noBoxes) => {
      let x = x0;
      const syms = [...text].map((ch) => { const b = [x + 2, x + adv(ch) - 2]; x += adv(ch); return b; });
      return { text, bbox: { x0, x1: x, y0: y, y1: y + H }, conf: 90, ...(noBoxes ? {} : { syms }) };
    };
    // The words of  label="value"  (cut at the spaces of the value), and where the label, its "=" and the value stand
    const lineOf = (label, value, y, adv, noBoxes) => {
      const words = [], at = {};
      let x = X;
      (label + '="' + value + '"').split(' ').forEach((p) => { const w = wordAt(p, x, y, adv, noBoxes); words.push(w); x = w.bbox.x1 + adv(' '); });
      const width = (s) => [...s].reduce((n, ch) => n + adv(ch), 0);
      return { words, y, label1: X + width(label), eq1: X + width(label + '='), value0: X + width(label + '="'), value1: X + width(label + '="' + value) };
    };
    const mono = () => 16;
    const prop = (ch) => ('iljtfr.:"=,;'.includes(ch) ? 7 : 'mwMW@'.includes(ch) ? 24 : 16);   // narrow and wide letters, as in a proportional font
    const ROWS = [['customer_name', 'Camille Exemple'], ['email', 'camille.exemple@example.com'], ['phone_fr', '+33 1 99 00 12 34'], ['gps', '48.8566, 2.3522']];
    // keep: what must stay visible before the value: the label and its "=" (none: only the value is checked)
    const check = (name, adv, noBoxes, keep) => {
      const lines = ROWS.map(([l, v], i) => lineOf(l, v, 10 + 40 * i, adv, noBoxes));
      const rects = ctx.regionsFromOcr(lines.map((l) => l.words), { sensitive: true }).map((r) => ctx.pixelRect(r, 4000, 4000));
      const box = (l, x0, x1) => ({ x0: Math.round(x0), y0: l.y, x1: Math.round(x1), y1: l.y + H });
      eq(name, lines.map((l) => ({
        value: R.uncovered(box(l, l.value0 + 3, l.value1 - 3), rects) === 0,           // every letter of the value is under a mask
        label: !keep || R.coveredShare(box(l, X, l.eq1), rects) === 0                   // the label and its "=" are not
      })), lines.map(() => ({ value: true, label: true })));
    };
    check('mask start: with the box of each character, label and "=" stay visible', mono, false, true);
    // Only a start that the character boxes confirm is tight. Without them, or with narrow and wide letters that move the average
    // width off, the wide margin stays, and the whole value is covered.
    check('mask start: without the box of each character, the whole value is covered', mono, true);
    check('mask start: a proportional font, the whole value is covered', prop, false);
    check('mask start: a proportional font, average width only', prop, true);
    // A value the detector picks up late (a "0" read as "O" before a date) may have more of itself on its left: after a letter, the
    // wide margin stays, so the "O" is covered too
    const date = [[wordAt('geboren', 20, 10, mono), wordAt('am', 20 + 16 * 8, 10, mono), wordAt('O7.12.1988', 20 + 16 * 11, 10, mono)]];
    const dr = ctx.regionsFromOcr(date, { sensitive: true }).map((r) => ctx.pixelRect(r, 4000, 4000));
    eq('mask start: after a letter the wide margin stays', R.uncovered({ x0: 20 + 16 * 11 + 2, y0: 10, x1: 20 + 16 * 21 - 2, y1: 10 + H }, dr) === 0, true);   // from the left edge of the "O"

    // The OCR also reads junk on blank space, here "us:" in a box 820 px wide. Glued to the line above it, it ended that line with a
    // colon, and the next line (taken for a password on its own line) was masked with its label (api_key=").
    const g = (text, x0, y0, x1, y1, conf) => ({ text, bbox: { x0, x1, y0, y1 }, conf });
    const junk = [
      [wordAt('password="DemoOnly!River729"', 30, 772, mono)],
      [g('a', 601, 786, 644, 805, 14), g('us:', 716, 765, 1536, 805, 40)],
      [wordAt('api_key="sk_test_51DemoOnly4Zx8Q2m7Lp9"', 30, 804, mono)]
    ];
    const jr = ctx.regionsFromOcr(junk, { sensitive: true }).map((r) => ctx.pixelRect(r, 4000, 4000));
    const label = { x0: 31, y0: 804, x1: 30 + 16 * 8, y1: 830 };                     // api_key=
    const value = { x0: 30 + 16 * 9 + 3, y0: 804, x1: 30 + 16 * 38 - 3, y1: 830 };   // sk_test_51DemoOnly4Zx8Q2m7Lp9
    eq('mask start: OCR junk beside a line does not make its label part of the value', [R.coveredShare(label, jr) === 0, R.uncovered(value, jr) === 0], [true, true]);
  }

  // ---------- Leak corpora: every value masked, as text and as a synthetic screenshot ----------
  // tests/corpus/<lang>.js lists invented values in realistic phrasings, and look-alikes that must stay visible.
  // tests/corpus/<lang>.known.json lists the misses accepted for now, each with its reason; the list may only shrink.
  for (const file of fs.readdirSync(path.join(__dirname, 'corpus')).filter((n) => /^[a-z]{2}\.js$/.test(n)).sort()) {
    const lang = file.slice(0, 2), knownFile = path.join(__dirname, 'corpus', lang + '.known.json');
    const known = fs.existsSync(knownFile) ? JSON.parse(fs.readFileSync(knownFile, 'utf8')) : {};
    const t0 = Date.now(), res = runCorpus(ctx, lang, require('./corpus/' + file).cases(), known, report);
    res.failures.forEach((f) => { mismatches++; console.log('MISMATCH  ' + f); });
    console.log((res.failures.length ? 'MISMATCH  ' : 'ok        ') + ('corpus ' + lang + ': ' + res.cases + ' cases, ' + res.checks + ' checks, ' +
      res.knownCount + ' known misses, ' + res.failures.length + ' failure(s), ' + (Date.now() - t0) + ' ms'));
    res.reportLines.forEach((l) => console.log(l));
  }

  // ---------- OCR replays: what the OCR read on real screenshots (recorded by tests/e2e), masked again here ----------
  // Each secret's ink must be under a mask, and the texts to keep must stay visible. Accepted misses: tests/e2e/known-misses.json.
  {
    const R = require('./lib/replay');
    const dir = path.join(__dirname, 'replay'), knownFile = path.join(__dirname, 'e2e', 'known-misses.json');
    const known = fs.existsSync(knownFile) ? JSON.parse(fs.readFileSync(knownFile, 'utf8')) : {};
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => n.endsWith('.json')).sort() : [];
    const hash = files.length ? R.ocrHash(root) : '';
    for (const f of files) {
      const rec = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      const label = ('replay ' + rec.name).padEnd(42);
      const { problems } = R.judge(ctx, rec);
      const fresh = problems.filter((p) => !known[rec.name + '|' + p.id]);
      const fixed = Object.keys(known).filter((k) => k.startsWith(rec.name + '|') && !problems.some((p) => rec.name + '|' + p.id === k));
      const stale = rec.ocr !== hash ? '  (recorded with another OCR build: run npm run record in tests/e2e)'
        : rec.faces && rec.faceModel !== R.facesHash(root) ? '  (recorded with another face detector: run npm run record in tests/e2e)' : '';
      if (!fresh.length && !fixed.length) { console.log('ok        ' + label + ' ' + (problems.length ? problems.length + ' known miss(es)' : '') + stale); continue; }
      mismatches += fresh.length + fixed.length;
      console.log('MISMATCH  ' + label + stale);
      fresh.forEach((p) => console.log('   ' + p.id + ': ' + p.what + (p.px ? ' (' + p.px + ' px)' : '') + (p.share ? ' (' + p.share + '%)' : '')));
      fixed.forEach((k) => console.log('   known miss no longer happens, remove it from tests/e2e/known-misses.json: ' + k));
    }
  }

  // ---------- Face photos: the masks, the OCR junk inside an avatar, the detector's own code, and the real model on two screenshots ----------
  {
    const R = require('./lib/replay');
    const { decodePng } = require('./lib/png');
    const { pathToFileURL } = require('url');
    const faceDir = path.join(root, 'faces');
    const F = await import(pathToFileURL(path.join(faceDir, 'detect.mjs')).href);
    const box = (x, y, w, h) => ({ x, y, w, h, score: 0.9 });

    // The mask grows by the hair and forehead above, the ears beside and the chin below, stays inside the image, and skips a speck
    eq('faces: mask around a face', ctx.regionsFromFaces([box(100, 100, 40, 50), box(0, 0, 20, 20), box(300, 10, 5, 5)], 320, 200)
      .map((r) => [r.type, r.key, r.x, r.y, r.w, r.h, r.checked, r.face]),
      [['Face photo', 'face-1', 88, 85, 64, 72.5, true, true], ['Face photo', 'face-2', 0, 0, 26, 23, true, true]]);

    // The OCR reads junk in an avatar ("@", "Ms"): short or doubtful words on a face go, real words and anything elsewhere stay
    const word = (text, x, y, w, conf) => ({ text, bbox: { x0: x, y0: y, x1: x + w, y1: y + 20 }, conf });
    const faces = ctx.regionsFromFaces([box(20, 40, 30, 40)], 800, 600);
    const kept = ctx.dropWordsInFaces([
      [word('@', 30, 50, 10, 70), word('Dana', 70, 50, 40, 96)],
      [word('Ms', 30, 80, 14, 0)],
      [word('Secret99', 25, 60, 40, 96), word('x', 400, 60, 8, 70)]
    ], faces).map((l) => l.map((w) => w.text));
    eq('faces: junk read in an avatar is dropped', kept, [['Dana'], ['Secret99', 'x']]);
    eq('faces: nothing dropped without a face', ctx.dropWordsInFaces([[word('@', 30, 50, 10, 70)]], []).length, 1);
    {   // a chat row: the junk before the name hides the name from the detector; with the face known, the name is masked
      const rows = (faceList) => ctx.regionsFromOcr(ctx.dropWordsInFaces([
        [word('@', 30, 50, 10, 70), word('Priya', 70, 50, 45, 96), word('Nandakumar', 120, 50, 100, 96), word('9:48', 225, 50, 36, 96), word('am', 265, 50, 24, 96)],
        [word('Please', 70, 80, 54, 96), word('send', 130, 80, 40, 96), word('the', 176, 80, 28, 96), word('invoice', 210, 80, 60, 96)]
      ], faceList), { sensitive: true }).map((r) => ctx.pixelRect(r, 800, 600));
      eq('faces: the name next to an avatar is masked', R.coveredShare({ x0: 72, y0: 52, x1: 218, y1: 68 }, rows(faces)) > 0.95, true);
    }

    // The detector's own code (faces/detect.mjs), without the model
    eq('faces: enlargement by image size', [F.workingScale(500, 800), F.workingScale(1200, 800), F.workingScale(2880, 1800), F.workingScale(5120, 2880)], [3, 2, 2, 1]);
    eq('faces: scales searched', [F.scalesFor(500, 800), F.scalesFor(1200, 800), F.scalesFor(2880, 1800), F.scalesFor(4000, 3000)], [[3, 1], [2, 1, 0.5], [2, 1, 0.5, 0.25], [1, 0.5, 0.25]]);
    eq('faces: tiles overlap and end on the edge', F.tilesOf(2000, 1000, 1024, 128), [[0, 0, 1024, 1000], [896, 0, 1024, 1000], [976, 0, 1024, 1000]]);
    // The model's output, by hand: one cell of the stride-8 grid and two of the stride-16 grid of a 64 x 64 input
    const outputs = (cells) => {
      const o = {}, n = { 8: 64, 16: 16, 32: 4 };
      for (const s of [8, 16, 32]) { o['cls_' + s] = new Float32Array(n[s]); o['obj_' + s] = new Float32Array(n[s]); o['bbox_' + s] = new Float32Array(n[s] * 4); }
      cells.forEach(([s, i, score, cx, cy, w, h]) => { o['cls_' + s][i] = score; o['obj_' + s][i] = score; o['bbox_' + s].set([cx, cy, Math.log(w / s), Math.log(h / s)], i * 4); });
      return o;
    };
    eq('faces: decoding the model output', F.yunetBoxes(outputs([[8, 3 * 8 + 2, 0.9, 0.5, 0.5, 32, 40]]), 64, 64, 0.5).map((b) => [b.x, b.y, b.w, b.h, b.score].map((v) => +v.toFixed(2))), [[4, 8, 32, 40, 0.9]]);
    eq('faces: a big box needs a better score', F.yunetBoxes(outputs([[16, 1 * 4 + 1, 0.6, 0.5, 0.5, 64, 64], [16, 2 * 4 + 2, 0.8, 0.5, 0.5, 64, 64], [8, 0, 0.6, 0.5, 0.5, 30, 30]]), 64, 64, 0.5).map((b) => [+b.w.toFixed(1), +b.score.toFixed(2)]), [[30, 0.6], [64, 0.8]]);
    eq('faces: one box per face, no fragment of a face', F.mergeBoxes([
      { x: 10, y: 10, w: 40, h: 50, score: 0.8 }, { x: 12, y: 11, w: 40, h: 50, score: 0.9 },   // the same face twice
      { x: 20, y: 12, w: 12, h: 15, score: 0.7 },                                                // a piece of it, seen by a tile edge
      { x: 100, y: 5, w: 30, h: 40, score: 0.6 }
    ]).map((b) => [b.x, b.y, b.score]), [[100, 5, 0.6], [12, 11, 0.9]]);
    {   // boxes go from the tile to the image: enlarged x2 (one tile), and cut in two tiles seeing the same face
      const gray = new Uint8ClampedArray(100 * 60 * 4).fill(200);
      const mock = (centres) => { let call = 0; return async (data, H, W) => {
        const o = {}, c = centres[Math.min(call++, centres.length - 1)];
        for (const s of [8, 16, 32]) { const n = (W / s) * (H / s); o['cls_' + s] = new Float32Array(n); o['obj_' + s] = new Float32Array(n); o['bbox_' + s] = new Float32Array(n * 4); }
        const col = Math.floor(c[0] / 8), row = Math.floor(c[1] / 8), i = row * (W / 8) + col;
        o.cls_8[i] = o.obj_8[i] = 0.9; o.bbox_8.set([c[0] / 8 - col, c[1] / 8 - row, Math.log(c[2] / 8), Math.log(c[2] / 8)], i * 4);
        return o;
      }; };
      const grid = (found) => found.map((b) => [b.x, b.y, b.w, b.h]);
      eq('faces: boxes enlarged x2 go back to the image', grid(await F.detectFaces(mock([[100, 60, 40]]), gray, 100, 60, { scales: [2] })), [[40, 20, 20, 20]]);
      eq('faces: a face in two tiles is one box', grid(await F.detectFaces(mock([[50, 30, 40], [14, 30, 40]]), gray, 100, 60, { scales: [1], tile: 64, overlap: 16 })), [[30, 10, 40, 40]]);
    }

    // The real model, on two screenshots with face photos of 18 px (a 36 px avatar at 1x): the same boxes as in the browser, and
    // every face under a mask (the screenshots and their truth: tests/faces and tests/replay, recorded by tests/e2e)
    const ort = await import(pathToFileURL(path.join(faceDir, 'ort.wasm.min.mjs')).href);
    ort.env.wasm.wasmPaths = faceDir + path.sep; ort.env.wasm.numThreads = 1;
    const session = await ort.InferenceSession.create(fs.readFileSync(path.join(faceDir, 'yunet.onnx')), { executionProviders: ['wasm'], logSeverityLevel: 3 });
    const infer = async (data, H, W) => {
      const res = await session.run({ input: new ort.Tensor('float32', data, [1, 3, H, W]) }), o = {};
      for (const k of Object.keys(res)) o[k] = res[k].data;
      return o;
    };
    for (const name of ['slack-faces', 'whatsapp-faces']) {
      const rec = JSON.parse(fs.readFileSync(path.join(__dirname, 'replay', name + '__x1-light-15px-png.json'), 'utf8'));
      const png = decodePng(fs.readFileSync(path.join(__dirname, 'faces', name + '-1x.png')));
      const t0 = Date.now(), found = await F.detectFaces(infer, png.rgba, png.width, png.height);
      const label = 'model on ' + name + ' (' + (Date.now() - t0) + ' ms)';
      const drift = Math.max(0, ...found.map((b, i) => rec.faces[i] ? Math.max(Math.abs(b.x - rec.faces[i].x), Math.abs(b.y - rec.faces[i].y), Math.abs(b.w - rec.faces[i].w), Math.abs(b.h - rec.faces[i].h)) : 99));
      eq('faces: ' + label + ': as many faces as recorded', found.length, rec.faces.length);
      eq('faces: ' + name + ': same boxes as recorded (within 2 px)', drift <= 2, true);
      eq('faces: ' + name + ': every face under a mask', R.judge(ctx, { ...rec, faces: found }).problems.filter((p) => /^face:/.test(p.id)).map((p) => p.id), []);
      // ...and nothing else is masked as a face: each mask holds the centre of one face of the truth
      const truthFaces = rec.truth.secrets.filter((x) => x.kind === 'face'), masks = ctx.regionsFromFaces(found, png.width, png.height);
      eq('faces: ' + name + ': no mask over anything else', truthFaces.map((x) => masks.filter((r) => { const b = x.boxes[0], cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2; return cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h; }).length).concat(masks.length),
        truthFaces.map(() => 1).concat(truthFaces.length));
    }
    session.release();
  }
}

archiveTests().then(function () {
  if (!update) {
    console.log(mismatches ? '\n' + mismatches + ' mismatch(es).' : '\nAll results match.');
    process.exit(mismatches ? 1 : 0);
  }
});
