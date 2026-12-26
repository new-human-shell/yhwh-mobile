import type { VideoPlayer } from 'expo-video';

// Apply the focus policy before the first audible sample, including autoplay.
export function startMixedVideo(player: Pick<VideoPlayer, 'audioMixingMode' | 'play'>) {
  player.audioMixingMode = 'mixWithOthers';
  player.play();
}
