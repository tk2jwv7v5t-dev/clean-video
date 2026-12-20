import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// i18n.js touches `document`/`localStorage` only inside functions, so the dictionaries can be read from source.
const src = fs.readFileSync('web/i18n.js', 'utf8');
const block = (name) => {
  const start = src.indexOf(`  ${name}: {`);
  const end = src.indexOf('\n  },', start);
  return src.slice(start, end);
};
const keysOf = (b) => [...b.matchAll(/^\s*'([^']+)':/gm), ...b.matchAll(/,\s*'([^']+)':/g)].map((m) => m[1]);
const en = new Set(keysOf(block('en'))), ar = new Set(keysOf(block('ar')));

test('English and Arabic have exactly the same keys', () => {
  assert.deepEqual([...en].filter((k) => !ar.has(k)), [], 'missing in Arabic');
  assert.deepEqual([...ar].filter((k) => !en.has(k)), [], 'missing in English');
});

test('every key used in the page and scripts exists', () => {
  const used = new Set();
  const html = fs.readFileSync('web/index.html', 'utf8');
  for (const m of html.matchAll(/data-i18n(?:-placeholder|-title|-aria)?="([^"]+)"/g)) used.add(m[1]);
  for (const f of ['web/app.js', 'web/local/analyzer.js']) {
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/\bt\('([^']+)'/g)) if (!m[1].endsWith('.')) used.add(m[1]);   // 'stage.' + name is built dynamically
  }
  for (const k of ['queued', 'downloading', 'converting', 'frames', 'scanning', 'music', 'working']) used.add('stage.' + k);
  assert.deepEqual([...used].filter((k) => !en.has(k)), []);
});

test('the translation function t() is never shadowed by a local variable', () => {
  for (const f of ['web/app.js', 'web/local/analyzer.js']) {
    const code = fs.readFileSync(f, 'utf8');
    const shadow = [...code.matchAll(/\b(?:const|let|var)\s+t\b(?!\w)/g)];
    assert.equal(shadow.length, f.endsWith('app.js') ? 0 : 1, `${f}: local variable named t`);   // analyzer's onFrame (video time) never calls t()
  }
});
