import assert from 'node:assert/strict';
import test from 'node:test';
import { moveVisibleItem } from '../src/bookmarks.ts';

const [a, b, c, other, root] = ['a', 'b', 'c', 'other', 'root'].map(id => ({ id }));
const all = Object.freeze([other, a, root, b, c]);
const shown = Object.freeze([a, b, c]);

test('cd drags in either direction and keeps filtered bookmarks in place', () => {
  const result = moveVisibleItem(all, shown, 0, 2);
  assert.deepEqual(result, [other, b, root, c, a]);
  assert.deepEqual(moveVisibleItem(result, [b, c, a], 2, 0), all);
  assert.deepEqual(moveVisibleItem(all, shown, 2, 1), [other, a, root, c, b]);
});

test('cd ignores cancelled moves and stale indices after a bookmark disappears', () => {
  const current = all.slice(0, -1);
  assert.equal(moveVisibleItem(current, shown, 0, 1), current);
  for (const [from, to] of [[0, 0], [-1, 1], [1, 3]]) {
    assert.equal(moveVisibleItem(all, shown, from, to), all);
  }
});

test('cd preserves current entry metadata when the saved order is loaded again', () => {
  const changed = { ...a, name: 'renamed' };
  const saved = moveVisibleItem([changed, b, c], shown, 0, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(saved)), [b, changed, c]);
});
