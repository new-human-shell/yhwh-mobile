import test from 'node:test';
import assert from 'node:assert/strict';
import { PhotoRotation } from '../src/photo-rotation.ts';

const original = { id: 'one', modified: 1 };
const changed = { id: 'one', modified: 2 };

test('four turns cancel and leaving an unchanged photo never rewrites it', async () => {
  const edit = new PhotoRotation();
  for (const n of [1, 2, 3, 0]) assert.equal(edit.rotate(), n);
  let opened;
  await edit.leave(original, assert.fail, file => { opened = file; }, assert.fail);
  assert.equal(opened, original);
});

test('close during swipe saves the old photo once, then closes with refreshed metadata', async () => {
  const edit = new PhotoRotation();
  edit.rotate();
  edit.rotate();
  let calls = 0;
  const gate = Promise.withResolvers();
  const write = (file, turns) => {
    calls++;
    assert.equal(file, original);
    assert.equal(turns, 2);
    return gate.promise;
  };
  const swipe = edit.leave(original, write, assert.fail, assert.fail);
  let closed;
  await edit.leave(original, write, file => { closed = file; }, assert.fail);
  assert.equal(closed, undefined);
  gate.resolve(changed);
  await swipe;
  assert.equal(closed, changed);
  assert.equal(calls, 1);
  assert.equal(edit.rotate(), 1);
});

test('failure cancels navigation, preserves the pending turns and allows retry or discard', async () => {
  for (const discard of [true, false]) {
    const edit = new PhotoRotation();
    edit.rotate();
    let error;
    await edit.leave(original, async () => { throw Error('disk full'); }, assert.fail, e => { error = e; });
    assert.equal(error.message, 'disk full');
    if (discard) edit.discard();
    let result;
    await edit.leave(original, async (_, turns) => {
      assert.equal(turns, 1);
      return changed;
    }, file => { result = file; }, assert.fail);
    assert.equal(result, discard ? original : changed);
  }
});
