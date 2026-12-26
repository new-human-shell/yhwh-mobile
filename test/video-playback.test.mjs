import assert from 'node:assert/strict';
import test from 'node:test';
import { startMixedVideo } from '../src/video-playback.ts';

test('sets mixing before the first play call, with sound enabled', () => {
  const calls = [];
  const player = {
    muted: false,
    set audioMixingMode(value) { calls.push(value); },
    play() { calls.push(this.muted ? 'silent' : 'audible'); },
  };
  startMixedVideo(player);
  assert.deepEqual(calls, ['mixWithOthers', 'audible']);
});
