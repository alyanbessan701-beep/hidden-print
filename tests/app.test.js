import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { strings } from '../app/js/i18n.js';

test('both languages have the same keys, and the page uses only known ones', () => {
  assert.deepEqual(Object.keys(strings.ar).sort(), Object.keys(strings.en).sort());
  const html = fs.readFileSync('app/index.html', 'utf8');
  for (const [, key] of html.matchAll(/data-(?:i18n(?:-\w+)?|empty)="(\w+)"/g)) assert.ok(strings.en[key], key);
});

test('every precached file exists and every script is precached', () => {
  const sw = fs.readFileSync('app/sw.js', 'utf8');
  const files = [...sw.matchAll(/'\.\/([^']*)'/g)].map(m => m[1]).filter(Boolean);
  for (const f of files) assert.ok(fs.existsSync('app/' + f), f);
  for (const f of fs.readdirSync('app/js')) assert.ok(files.includes('js/' + f), f);
});
