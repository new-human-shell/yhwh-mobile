import type { PlayerBuilderOptions, VideoPlayer } from 'expo-video';

// Media3 uses these seconds for the button text, spoken labels and actual seeks.
// Match the double-tap gestures in modules/video-seek on Android and iOS.
const buttonSeconds = 5;
export const videoButtonOptions = {
  seekBackwardIncrement: buttonSeconds,
  seekForwardIncrement: buttonSeconds,
} satisfies PlayerBuilderOptions;

// Apply the focus policy before the first audible sample, including autoplay.
export function startMixedVideo(player: Pick<VideoPlayer, 'audioMixingMode' | 'play'>) {
  player.audioMixingMode = 'mixWithOthers';
  player.play();
}

// Next and previous wrap, but finishing the last movie should leave it stopped.
export function videoDestination(index: number, count: number, move: 'next' | 'previous' | 'ended' | number) {
  if (count < 2) return index;
  if (typeof move === 'number') return move >= 0 && move < count ? move : index;
  if (move === 'ended') return Math.min(index + 1, count - 1);
  return (index + (move === 'next' ? 1 : -1) + count) % count;
}
