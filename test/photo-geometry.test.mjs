import assert from 'node:assert/strict';
import test from 'node:test';
import { boundPhoto, photoBounds, zoomPhoto } from '../src/photo-geometry.ts';

const fitted = { scale: 1, x: 0, y: 0 };
const full = photoBounds(300, 600, 0);

test('photo pan bounds exclude letterboxing, including pending quarter turns', () => {
  const image = { width: 1200, height: 600 };
  for (const turns of [0, 2]) {
    const bounds = photoBounds(300, 600, turns, image);
    assert.deepEqual(boundPhoto(bounds, { scale: 2, x: 300, y: -100 }), { scale: 2, x: 150, y: 0 });
    assert.deepEqual(boundPhoto(bounds, { scale: 5, x: -999, y: 999 }), { scale: 5, x: -600, y: 75 });
  }
  for (const turns of [1, 3]) {
    assert.deepEqual(photoBounds(300, 600, turns, image), full);
  }
});

test('double tap keeps the tapped pixel fixed, pinch follows a moving midpoint', () => {
  const point = { x: 100, y: 350 };
  const tapped = zoomPhoto(full, fitted, 2.5, point);
  assert.deepEqual(tapped, { scale: 2.5, x: 75, y: -75 });
  const moved = { x: 120, y: 310 };
  const pinched = zoomPhoto(full, tapped, 2, point, moved);
  assert.deepEqual(pinched, { scale: 5, x: 220, y: -240 });
  assert.deepEqual(zoomPhoto(full, pinched, 0.5, moved, point), tapped);
});

test('zoom stops at 8x and zooming out restores swipe position exactly', () => {
  const anchor = { x: 275, y: 40 };
  const large = zoomPhoto(full, fitted, 20, anchor);
  assert.equal(large.scale, 8);
  assert.deepEqual(zoomPhoto(full, large, 2, anchor), large);
  assert.deepEqual(zoomPhoto(full, large, 0.1, anchor), fitted);
});
