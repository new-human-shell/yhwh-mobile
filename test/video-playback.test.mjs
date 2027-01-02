import assert from 'node:assert/strict';
import test from 'node:test';
import { startMixedVideo, videoButtonOptions, videoDestination } from '../src/video-playback.ts';

test('native player buttons seek five seconds in either direction', () => {
  assert.equal(videoButtonOptions.seekBackwardIncrement, 5);
  assert.equal(videoButtonOptions.seekForwardIncrement, 5);
});

test('move through only the supplied queue, including by tapping a thumbnail', () => {
  assert.equal(videoDestination(1, 3, 'previous'), 0);
  assert.equal(videoDestination(1, 3, 'next'), 2);
  assert.equal(videoDestination(2, 3, 'next'), 0);
  assert.equal(videoDestination(0, 3, 'previous'), 2);
  assert.equal(videoDestination(0, 3, 2), 2);
  assert.equal(videoDestination(1, 3, 5), 1);
});

test('auto-advance stops after the final video and never loops a single video', () => {
  assert.equal(videoDestination(1, 3, 'ended'), 2);
  assert.equal(videoDestination(2, 3, 'ended'), 2);
  for (const move of ['next', 'previous', 'ended']) assert.equal(videoDestination(0, 1, move), 0);
});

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
