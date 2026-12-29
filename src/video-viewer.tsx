import { useEvent } from 'expo';
import { StatusBar } from 'expo-status-bar';
import { useVideoPlayer, VideoView } from 'expo-video';
import { ArrowLeft, ExternalLink } from 'lucide-react-native';
import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { isRootEntry, stageFile, type Entry } from './files';
import { MediaTitle } from './media-title';
import { colors, IconButton, RowAction, styles } from './ui';
import { prepareMixedVideoAudio } from './video-audio';
import { startMixedVideo, videoButtonOptions } from './video-playback';

type Playback = { pause: () => void };

function Movie({ uri, ref }: { uri: string; ref: Ref<Playback> }) {
  const player = useVideoPlayer(uri, startMixedVideo, videoButtonOptions);
  useImperativeHandle(ref, () => ({ pause: () => player.pause() }), [player]);
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const { status, error } = useEvent(player, 'statusChange', { status: player.status });
  if (status === 'error') return <Text accessibilityRole="alert" style={styles.message}>
    {error?.message || 'This video could not be played.'}
  </Text>;
  return <View collapsable={false} testID={isPlaying ? 'video-playing' : 'video-paused'} style={viewer.playback}>
    <VideoView player={player} style={viewer.playback} contentFit="contain" nativeControls
      fullscreenOptions={{ enable: true }} />
  </View>;
}

export function VideoViewer({ entry, onClose, onSystemViewer, remotePath, children }: {
  entry: Entry; onClose: () => void; onSystemViewer: () => void; remotePath?: string; children?: ReactNode;
}) {
  const playback = useRef<Playback>(null);
  const handingOff = useRef(false);
  const [uri, setUri] = useState<string>();
  const [error, setError] = useState('');
  const { top, bottom, left, right } = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  const [showBack, setShowBack] = useState(false);
  const fade = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    setShowBack(false);
    return () => clearTimeout(fade.current);
  }, [landscape]);
  function revealBack() {
    if (!landscape) return;
    setShowBack(true);
    clearTimeout(fade.current);
    fade.current = setTimeout(() => setShowBack(false), 2700);
  }
  useEffect(() => {
    let active = true;
    let staged: Awaited<ReturnType<typeof stageFile>> | undefined;
    async function prepare() {
      if (isRootEntry(entry)) {
        staged = await stageFile(entry);
        if (!active) { staged.dispose(); return; }
      }
      await prepareMixedVideoAudio();
      if (active && !handingOff.current) setUri(staged?.file.uri ?? entry.uri);
    }
    void prepare().catch(reason => {
      if (active) setError(reason instanceof Error ? reason.message : String(reason));
    });
    return () => { active = false; staged?.dispose(); };
  }, [entry]);

  // Rotation only changes the frame. Keep the same native player and staging
  // lease mounted so position, pause, volume and screen light survive the turn.
  return <View style={[viewer.screen, !landscape && {
    paddingTop: top, paddingBottom: bottom, paddingLeft: left, paddingRight: right,
  }]}>
    {landscape && Platform.OS === 'ios' && <StatusBar hidden />}
    {!landscape && <View style={viewer.header}>
      <IconButton label="Back from video" icon={ArrowLeft} onPress={onClose} />
      <MediaTitle entry={entry} remotePath={remotePath} />
    </View>}
    <View key="playback" style={viewer.playback} onTouchStart={revealBack}>
      {error ? <Text accessibilityRole="alert" style={styles.message}>{error}</Text>
        : uri ? <Movie uri={uri} ref={playback} /> : <ActivityIndicator color={colors.lavender} accessibilityLabel="Opening video" />}
    </View>
    {landscape && (showBack || !!error) && <IconButton label="Back from video" icon={ArrowLeft}
      style={[viewer.back, { top: top + 8, left: left + 8 }]} onPress={onClose} />}
    {!landscape && <RowAction icon={ExternalLink} label="System viewer" accessibilityLabel="System viewer" onPress={() => {
      if (handingOff.current) return;
      handingOff.current = true;
      playback.current?.pause();
      onSystemViewer();
    }} />}
    {!landscape && children}
  </View>;
}

const viewer = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.rail },
  header: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8 },
  playback: { flex: 1, justifyContent: 'center', backgroundColor: '#000' },
  back: { position: 'absolute', width: 48, height: 48, borderRadius: 24, backgroundColor: '#000b' },
});
