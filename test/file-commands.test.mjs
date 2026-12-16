import assert from 'node:assert/strict';
import test from 'node:test';
import { checkPreview, planCommand } from '../src/file-commands.ts';
import { matchesGlob } from '../src/glob.ts';
import { moveVisibleItem } from '../src/bookmarks.ts';

const jpg = name => matchesGlob(name, '*.jpg');
const file = name => ({ id: name, name, size: 8, modified: 10 });
const a = file('a.jpg');
const b = file('b.jpg');

test('~/bin selects only matching ordinary files and skips occupied names on repeat runs', () => {
  const source = [a, b, file('a.mp4'), file('.hidden.jpg'), { ...file('c.jpg'), folder: true },
    { ...file('d.jpg'), symlink: true }, { ...file('e.jpg'), regular: false }];
  assert.deepEqual(planCommand(source, [a], jpg), { files: [b], skipped: 1 });
  assert.deepEqual(planCommand(source, [a, b], jpg), { files: [], skipped: 2 });
});

test('files appearing after preview are left alone and changes require a new preview', () => {
  assert.deepEqual(checkPreview([a], [b, a]), [a]);
  for (const files of [[], [{ ...a, modified: 11 }], [{ ...a, size: 9 }], [{ ...a, name: 'new.jpg' }]]) {
    assert.throws(() => checkPreview([a], files), /changed/);
  }
});

test('~/bin keeps repeatable named actions through dragging and persistence', () => {
  const copy = { id: '1', name: 'Photos', transfer: 'copy', pattern: '*.jpg', source: a, destination: b };
  const move = { ...copy, id: '2', name: 'Archive', transfer: 'move' };
  const all = [copy, move];
  assert.deepEqual(JSON.parse(JSON.stringify(moveVisibleItem(all, all, 1, 0))), [move, copy]);
});
