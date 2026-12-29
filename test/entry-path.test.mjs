import assert from 'node:assert/strict';
import test from 'node:test';
import { mediaPath } from '../src/entry-path.ts';

test('title shows the original decoded file path for device, iOS and root media', () => {
  for (const scheme of ['file', 'yhwh-root']) {
    const uri = scheme + ':///Movies/%E6%9C%88%20day/100%25%20%231.mp4';
    assert.equal(mediaPath({ uri }), '/Movies/月 day/100% #1.mp4');
  }
});

test('Android storage grants include folders above the selection, other providers use visible names', () => {
  const id = 'com.android.externalstorage.documents:primary:DCIM/Camera/Travel/photo.jpg';
  const photo = { id, uri: 'content://provider/document/431', name: 'photo.jpg', parent: { name: 'Travel' } };
  assert.equal(mediaPath(photo), 'Phone storage/DCIM/Camera/Travel/photo.jpg');
  assert.equal(mediaPath({ ...photo, id: 'opaque' }), 'Travel/photo.jpg');
});

test('cloud previews retain remote names even when the player is reading a local copy', () => {
  const path = 'https://cloud.example/dav/trips/100% fun.mov';
  assert.equal(mediaPath({ uri: 'file:///cache/preview-12345.mov' }, path), path);
});
