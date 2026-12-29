import assert from 'node:assert/strict';
import test from 'node:test';
import { FolderScroll, ScrollRestore } from '../src/folder-scroll.ts';

test('nested folders remember independent fractional offsets and allow returning to the top', () => {
  const memory = new FolderScroll();
  memory.save('A', 8432.375);
  assert.equal(memory.read('B'), 0);
  memory.save('B', 274.25);
  assert.equal(memory.read('A'), 8432.375);
  assert.equal(memory.read('B'), 274.25);
  memory.save('B', -5);
  assert.equal(memory.read('B'), 0);
});

test('loading, partial layout and refresh never overwrite the saved position', () => {
  const restore = new ScrollRestore(8432.375);
  assert.equal(restore.request(0, 3400), undefined);
  assert.equal(restore.request(540, 540), undefined);
  assert.equal(restore.moved(0), false);
  assert.equal(restore.request(540, 3400), 2860);
  assert.equal(restore.moved(2860), false);
  assert.equal(restore.request(540, 13000), 8432.375);
  assert.equal(restore.moved(8432.25), true);
  assert.equal(restore.request(540, 14000), undefined);
});

test('a finger drag immediately takes over even after the directory shrinks', () => {
  const restore = new ScrollRestore(8432);
  assert.equal(restore.request(540, 990), 450);
  restore.cancel();
  assert.equal(restore.moved(100), true);
  assert.equal(restore.request(540, 13000), undefined);
});
