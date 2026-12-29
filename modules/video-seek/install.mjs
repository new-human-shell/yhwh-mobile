// Expo presents native playback controls in a separate activity/controller for
// fullscreen. Install on those player surfaces so the gesture travels with them.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const video = dirname(require.resolve('expo-video/package.json'));
const android = join(video, 'android/src/main/java/expo/modules/video');
const ios = join(video, 'ios');

function insert(path, anchor, addition) {
  const contents = readFileSync(path, 'utf8');
  if (contents.includes(anchor + addition)) return;
  if (contents.split(anchor).length !== 2) throw new Error('Check the Expo Video integration in ' + path);
  writeFileSync(path, contents.replace(anchor, anchor + addition));
}

copyFileSync(join(source, 'VideoTapSeek.kt'), join(android, 'VideoTapSeek.kt'));
copyFileSync(join(source, 'VideoLevels.kt'), join(android, 'VideoLevels.kt'));
copyFileSync(join(source, 'VideoTapSeek.swift'), join(ios, 'VideoTapSeek.swift'));
insert(join(android, 'VideoView.kt'), '  private val currentActivity = appContext.throwingActivity', '\n  internal var videoBrightness: Float? = null');
insert(join(android, 'VideoView.kt'), '    VideoManager.registerVideoView(this)', '\n    playerView.installTapSeek(currentActivity.window, this)');
insert(join(android, 'FullscreenPlayerActivity.kt'), '    playerView = findViewById(R.id.player_view)', '\n    playerView.installTapSeek(window, videoView)');

copyFileSync(join(source, 'VideoLevels.swift'), join(ios, 'VideoLevels.swift'));
const controller = join(ios, 'OrientationAVPlayerViewController.swift');
insert(controller, '  weak var forwardDelegate: AVPlayerViewControllerDelegate?', `
  #if os(iOS)
  private lazy var videoLevels = VideoLevels(movie: self)
  private lazy var tapSeek = VideoTapSeek(movie: self)
  #endif`);
insert(controller, '    self.delegate = self', `
    #if os(iOS)
    videoLevels.install(in: view)
    view.addGestureRecognizer(tapSeek)
    #endif`);
insert(controller, '        self?.isFullscreen = true', `
        #if os(iOS)
        if let self, let fullscreen = context.view(forKey: .to) {
          self.videoLevels.install(in: fullscreen)
          fullscreen.addGestureRecognizer(self.tapSeek)
        }
        #endif`);
insert(controller, '        self?.isFullscreen = false', `
        #if os(iOS)
        if let self {
          self.videoLevels.install(in: self.view)
          self.view.addGestureRecognizer(self.tapSeek)
        }
        #endif`);
