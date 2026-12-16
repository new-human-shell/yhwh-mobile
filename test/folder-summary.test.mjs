import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizeChildren } from '../src/folder-summary.ts';

const image = { name: 'c.jpg', size: 20 };
const video = { name: 'b.MP4', size: 15 };
const hidden = { name: '.private.jpg' };
const children = [image, hidden, video, { name: 'a.txt' }, { name: 'a.jpg', folder: true },
  { name: 'a.mp4', regular: false }, { name: 'a.jpg', symlink: true }, { name: 'a.jpg', size: 0 }];
const media = child => /\.(jpg|mp4)$/i.test(child.name);

test('folder covers are stable across provider order and use only visible ordinary media', () => {
  for (const entries of [children, [...children].reverse()]) {
    assert.deepEqual(summarizeChildren(entries, false, media), { count: 7, cover: video });
    assert.deepEqual(summarizeChildren(entries, true, media), { count: 8, cover: hidden });
    assert.deepEqual(summarizeChildren(entries, false, child => child.name.endsWith('.jpg')), { count: 7, cover: image });
  }
});

test('disabled previews and folders without eligible media still report accurate counts', () => {
  assert.deepEqual(summarizeChildren(children, false), { count: 7 });
  assert.deepEqual(summarizeChildren(children, true), { count: 8 });
  assert.deepEqual(summarizeChildren(children.slice(3), true, media), { count: 5 });
  assert.deepEqual(summarizeChildren([], true, media), { count: 0 });
  assert.deepEqual(summarizeChildren([hidden], false, media), { count: 0 });
});
