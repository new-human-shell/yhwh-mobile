import { useEvent } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { ArrowLeft, ExternalLink } from 'lucide-react-native';
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { isRootEntry, stageFile, type Entry } from './files';
import { colors, IconButton, RowAction, styles } from './ui';
import { prepareMixedVideoAudio } from './video-audio';
import { startMixedVideo } from './video-playback';

type Playback = { pause: () => void };

function Movie({ uri, ref }: { uri: string; ref: Ref<Playback> }) {
  const player = useVideoPlayer(uri, startMixedVideo);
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

export function VideoViewer({ entry, onClose, onSystemViewer }: {
  entry: Entry; onClose?: () => void; onSystemViewer: () => void;
}) {
  const playback = useRef<Playback>(null);
  const handingOff = useRef(false);
  const [uri, setUri] = useState<string>();
  const [error, setError] = useState('');
  const { left, right } = useSafeAreaInsets();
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

  return <View style={onClose ? [viewer.screen, { paddingLeft: left, paddingRight: right }] : undefined}>
    {onClose && <View style={viewer.header}>
      <IconButton label="Back from video" icon={ArrowLeft} onPress={onClose} />
      <Text accessibilityRole="header" numberOfLines={1} ellipsizeMode="middle" style={viewer.name}>{entry.name}</Text>
    </View>}
    <View style={onClose ? viewer.playback : viewer.inline}>
      {error ? <Text accessibilityRole="alert" style={styles.message}>{error}</Text>
        : uri ? <Movie uri={uri} ref={playback} /> : <ActivityIndicator color={colors.lavender} accessibilityLabel="Opening video" />}
    </View>
    <RowAction icon={ExternalLink} label="System viewer" accessibilityLabel="System viewer" onPress={() => {
      if (handingOff.current) return;
      handingOff.current = true;
      playback.current?.pause();
      onSystemViewer();
    }} />
  </View>;
}

const viewer = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.rail },
  header: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8 },
  name: { flex: 1, fontSize: 17, fontWeight: '600', color: colors.text },
  playback: { flex: 1, justifyContent: 'center', backgroundColor: '#000' },
  inline: { height: 280, justifyContent: 'center', backgroundColor: '#000' },
});
