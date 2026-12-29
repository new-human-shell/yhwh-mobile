import type { PlayerBuilderOptions, VideoPlayer } from 'expo-video';

// Media3 uses these seconds for the button text, spoken labels and actual seeks.
// Double-tapping the picture is a separate ten-second gesture.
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
