import assert from 'node:assert/strict';
import test from 'node:test';
import { searchEntries as findEntries } from '../src/file-search.ts';
import { searchMatcher } from '../src/glob.ts';

function searchEntries(folder, query, list, options) {
  return findEntries(folder, searchMatcher(query, options?.regex), list, options);
}

const dir = name => ({ name, id: name, folder: true });
const home = dir('Home'), photos = dir('Photos'), nested = dir('Nested');
const match = { name: 'Portrait.JPG' };

test('the default search reaches deep matches past 20,000 files and skips inaccessible subtrees', async () => {
  const list = async folder => {
    if (folder === home) return [...Array(20_001).fill({ name: 'other' }), dir('Denied'), photos];
    if (folder === photos) return [nested];
    if (folder === nested) return [match];
    throw Error('Access denied');
  };
  assert.deepEqual((await searchEntries(home, '  PORTrait ', list)).items, [match]);
  assert.deepEqual((await searchEntries(home, 'portrait', list, { recursive: false })).items, []);
  await assert.rejects(searchEntries(dir('Denied'), 'portrait', list), /Access denied/);
});

test('hidden files and folders follow settings, and directory cycles and symlinks are skipped', async () => {
  const read = [];
  const hidden = dir('.private');
  const list = async folder => {
    read.push(folder);
    return folder === home ? [home, { ...photos, symlink: true }, hidden] : [match];
  };
  assert.deepEqual((await searchEntries(home, 'jpg', list)).items, []);
  assert.deepEqual(read, [home]);
  assert.deepEqual((await searchEntries(home, 'jpg', list, { showHidden: true })).items, [match]);
  assert.deepEqual(read, [home, home, hidden]);
});

test('search reports early matches and stops when the query changes', async () => {
  const controller = new AbortController();
  const read = [], progress = [];
  const result = await searchEntries(home, 'jpg', async folder => {
    read.push(folder);
    return [match, nested];
  }, { signal: controller.signal, onProgress: items => { progress.push(items); controller.abort(); } });
  assert.deepEqual(progress, [[match]]);
  assert.deepEqual(read, [home]);
  assert.deepEqual(result.items, []);
});

test('broad queries report truncation only if another matching result exists', async () => {
  for (const n of [1000, 1001]) {
    const result = await searchEntries(home, 'jpg', async () => Array(n).fill(match));
    assert.equal(result.items.length, 1000);
    assert.equal(!!result.limited, n > 1000);
  }
});

test('globs are the default, plain fragments still work, and regexes can target nested files', async () => {
  const list = async folder => folder === home ? [photos, { name: 'portrait.jpg.bak' }] : [match];
  for (const glob of ['*.jpg', '**/*.jpg', 'P?rtr[ae]it.jpg']) {
    assert.deepEqual((await searchEntries(home, glob, list)).items, [match]);
  }
  assert.equal((await searchEntries(home, 'trait', list)).items.length, 2);
  assert.deepEqual((await searchEntries(home, '^por.*\\.(jpg|png)$', list, { regex: true })).items, [match]);
  assert.throws(() => searchMatcher('*.jpg', true), /Invalid regular expression/);
  assert.ok(searchMatcher('*.jpg')('.cover.JPG'));
  assert.ok(searchMatcher('photo')('vacation-photo.jpg'));
});
