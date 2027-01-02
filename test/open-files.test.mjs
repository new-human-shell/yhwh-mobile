import assert from 'node:assert/strict';
import test from 'node:test';
import { explainChoice, orderedSelection, planOpen } from '../src/open-files.ts';

const file = (id, mime) => ({ id, name: id, mime, folder: false });
const media = {
  isVideo: entry => entry.mime.toLowerCase().startsWith('video/'),
  isImage: entry => entry.mime.toLowerCase().startsWith('image/'),
};
const [a, b, c] = [file('a', 'video/mp4'), file('b', 'video/webm'), file('c', 'video/mp4')];
const photo = file('photo', 'image/jpeg');
const png = file('png', 'image/png');
const pdf = file('manual', 'application/pdf');
const folder = { id: 'subdir', folder: true };

test('Open all ignores directories, non-files and duplicates and preserves display order', () => {
  assert.equal(planOpen([folder, { ...a, regular: false }], media).kind, 'empty');
  const plan = planOpen([folder, b, a, { ...b }, c], media);
  assert.equal(plan.kind, 'videos');
  assert.deepEqual(plan.videos, [b, a, c]);
  assert.equal(plan.mime, 'video/*');
  assert.deepEqual(planOpen([a], media).videos, [a]);
  assert.equal(planOpen([a, c], media).mime, 'video/mp4');
});

test('opening a manual or pattern selection never grabs a non-selected sibling', () => {
  const items = [a, b, c, png, photo];
  const manual = orderedSelection(items, new Set(['c', 'a']));
  const matched = items.filter(entry => entry.mime === 'video/mp4');
  assert.deepEqual(planOpen(manual, media), planOpen(matched, media));
  assert.deepEqual(planOpen(manual, media).videos, [a, c]);
  const photos = planOpen(orderedSelection(items, new Set(['photo', 'png'])), media);
  assert.equal(photos.kind, 'images');
  assert.deepEqual(photos.images, [png, photo]);
  assert.throws(() => orderedSelection(items, new Set(['a', 'gone'])), /no longer visible/);
});

test('system preference routes one video normally and offers a choice for multiple', () => {
  assert.equal(planOpen([a], media, true).kind, 'single');
  const plan = planOpen([a, b], media, true);
  assert.equal(plan.kind, 'choose');
  assert.match(explainChoice(plan, false), /System viewer.*Android/);
  assert.match(explainChoice(plan, true), /iOS Open In/);
  assert.equal(planOpen([photo, png], media, true).kind, 'images');
});

test('mixed files expose independent media groups and no automatic external launches', () => {
  const plan = planOpen([b, png, a, pdf, photo], media);
  assert.equal(plan.kind, 'choose');
  assert.equal(plan.mime, '*/*');
  assert.deepEqual(plan.videos, [b, a]);
  assert.deepEqual(plan.images, [png, photo]);
  assert.match(explainChoice(plan, false), /different apps/);
});

test('general file batches retain exact MIME details and distinguish single open from sharing', () => {
  assert.equal(planOpen([pdf], media).kind, 'single');
  const plan = planOpen([pdf, file('manual-2', 'Application/PDF; charset=binary')], media);
  assert.equal(plan.kind, 'choose');
  assert.equal(plan.mime, 'application/pdf');
  assert.match(explainChoice(plan, false), /application\/pdf.*one file/);
});
