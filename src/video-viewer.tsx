import { useEvent, useEventListener } from 'expo';
import { StatusBar } from 'expo-status-bar';
import { useVideoPlayer, VideoView } from 'expo-video';
import { ArrowLeft, ExternalLink, ListPlus, SkipBack, SkipForward } from 'lucide-react-native';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FileThumbnail, thumbnailVisibility, useVisibleFileIds } from './file-thumbnail';
import { isRootEntry, stageFile, type Entry } from './files';
import { MediaTitle } from './media-title';
import { colors, IconButton, RowAction, styles } from './ui';
import { prepareMixedVideoAudio } from './video-audio';
import { startMixedVideo, videoButtonOptions, videoDestination } from './video-playback';

const frameWidth = 96;
const frameHeight = 64;
const stride = frameWidth + 8;
const inset = 12;

function VideoStrip({ videos, index, select }: { videos: Entry[]; index: number; select: (at: number) => void }) {
  const strip = useRef<FlatList<Entry>>(null);
  const { visibleIds, onViewableItemsChanged } = useVisibleFileIds();
  const [width, setWidth] = useState(0);
  const reduceMotion = useReducedMotion();
  useEffect(() => {
    if (width) strip.current?.scrollToIndex({ index, viewPosition: 0.5, animated: !reduceMotion });
  }, [index, width, reduceMotion]);

  return <FlatList ref={strip} horizontal data={videos} extraData={index} keyExtractor={item => item.id}
    style={viewer.strip} contentContainerStyle={viewer.stripContent} showsHorizontalScrollIndicator={false}
    initialScrollIndex={index} initialNumToRender={6} maxToRenderPerBatch={6} windowSize={3}
    onLayout={event => setWidth(event.nativeEvent.layout.width)}
    viewabilityConfig={thumbnailVisibility} onViewableItemsChanged={onViewableItemsChanged}
    getItemLayout={(_, at) => ({ index: at, length: stride, offset: inset + stride * at })}
    renderItem={({ item, index: at }) => (
      <Pressable testID="video-thumbnail" accessibilityRole="button" accessibilityLabel={item.name}
        accessibilityState={{ selected: at === index }}
        onPress={() => select(at)}
        style={({ pressed }) => [viewer.frame, at === index && viewer.selected, pressed && viewer.pressed]}>
        <FileThumbnail entry={item} enabled={visibleIds.has(item.id)} size={frameHeight}>
          <Text numberOfLines={2} ellipsizeMode="middle" style={viewer.fallback}>{item.name}</Text>
        </FileThumbnail>
      </Pressable>
    )} />;
}

export function VideoViewer({ entry, videos, onChange, onClose, onSystemViewer, onSave, remotePath, children }: {
  entry: Entry; videos?: Entry[]; onChange?: (current: Entry) => void; onClose: () => void;
  onSystemViewer: (current: Entry) => void; onSave?: (videos: Entry[]) => void; remotePath?: string; children?: ReactNode;
}) {
  const [current, setCurrent] = useState(entry);
  const at = videos?.findIndex(item => item.id === current.id) ?? -1;
  const queue = videos && at >= 0 ? videos : [current];
  const index = Math.max(0, at);
  const [opening, setOpening] = useState(true);
  const [failure, setFailure] = useState('');
  const requested = useRef<string | null>(entry.id);
  // Keep one native player and surface through rotations and track changes.
  // Fullscreen also uses this player and needs to receive the next source.
  const surface = useRef<VideoView>(null);
  const player = useVideoPlayer(null, undefined, videoButtonOptions);
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const { status, error } = useEvent(player, 'statusChange', { status: player.status });
  const problem = failure || (!opening && status === 'error' ? error?.message || 'The player could not decode this file.' : '');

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

  function select(move: Parameters<typeof videoDestination>[2]) {
    const next = queue[videoDestination(index, queue.length, move)];
    if (!next || next.id === current.id || requested.current !== current.id) return;
    // Ignore late completion events and unfinished staging from the previous file.
    requested.current = next.id;
    player.pause();
    setOpening(true);
    setFailure('');
    setCurrent(next);
    onChange?.(next);
    revealBack();
  }

  useEventListener(player, 'playToEnd', () => {
    if (!opening && !problem) select('ended');
  });

  useEffect(() => {
    let active = true;
    let staged: Awaited<ReturnType<typeof stageFile>> | undefined;
    const wanted = () => active && requested.current === current.id;
    async function prepare() {
      if (isRootEntry(current)) {
        const temporary = await stageFile(current);
        if (!wanted()) { temporary.dispose(); return; }
        staged = temporary;
      }
      await prepareMixedVideoAudio();
      if (!wanted()) return;
      await player.replaceAsync(staged?.file.uri ?? current.uri);
      if (!wanted()) return;
      startMixedVideo(player);
      setOpening(false);
    }
    void prepare().catch(reason => {
      if (!wanted()) return;
      setFailure((reason instanceof Error ? reason.message : String(reason)) || 'The video could not be opened.');
      setOpening(false);
    });
    return () => { active = false; staged?.dispose(); };
  }, [current, player]);

  useEffect(() => {
    if (problem) void surface.current?.exitFullscreen().catch(() => {});
  }, [problem]);

  function handOff() {
    if (requested.current !== current.id) return;
    requested.current = null;
    player.pause();
    onSystemViewer(current);
  }

  const navigation = queue.length > 1 && <>
    <IconButton label="Previous video" icon={SkipBack} onPress={() => select('previous')} />
    <Text style={viewer.count} accessibilityLabel={`Video ${index + 1} of ${queue.length}`}>
      {index + 1} / {queue.length}
    </Text>
    <IconButton label="Next video" icon={SkipForward} onPress={() => select('next')} />
  </>;

  return <View style={[viewer.screen, !landscape && {
    paddingTop: top, paddingBottom: bottom, paddingLeft: left, paddingRight: right,
  }]}>
    {landscape && Platform.OS === 'ios' && <StatusBar hidden />}
    {!landscape && <View style={viewer.header}>
      <IconButton label="Back from video" icon={ArrowLeft} onPress={onClose} />
      <MediaTitle entry={current} remotePath={remotePath} />
      {onSave && <Pressable accessibilityRole="button" accessibilityLabel="Save list"
        style={({ pressed }) => [viewer.save, pressed && styles.highlight]} onPress={() => onSave(queue)}>
        <ListPlus size={20} color={colors.lavender} />
        <Text style={styles.buttonText}>Save list</Text>
      </Pressable>}
    </View>}
    <View key="playback" collapsable={false} testID={isPlaying ? 'video-playing' : 'video-paused'}
      style={viewer.playback} onTouchStart={revealBack}>
      <VideoView ref={surface} player={player} style={viewer.playback} contentFit="contain" nativeControls
        fullscreenOptions={{ enable: true }} />
      {problem ? <View style={[StyleSheet.absoluteFill, viewer.overlay]}>
        <Text accessibilityRole="alert" style={styles.message} numberOfLines={5}>
          Couldn’t play {current.name}. {problem}
        </Text>
        {landscape && <RowAction icon={ExternalLink} label="System viewer" onPress={handOff} />}
      </View> : opening && <View style={[StyleSheet.absoluteFill, viewer.overlay]}>
        <ActivityIndicator color={colors.lavender} accessibilityLabel="Opening video" />
      </View>}
    </View>
    {landscape && (showBack || !!problem) && <View style={[viewer.floating, { top: top + 8, left: left + 8 }]}>
      <IconButton label="Back from video" icon={ArrowLeft} onPress={onClose} />
      {navigation}
    </View>}
    {!landscape && queue.length > 1 && <VideoStrip videos={queue} index={index} select={select} />}
    {!landscape && <View style={viewer.controls}>
      {navigation}
      <View style={{ flex: 1 }}>
        <RowAction icon={ExternalLink} label="System viewer" accessibilityLabel="System viewer" onPress={handOff} />
      </View>
    </View>}
    {!landscape && children}
  </View>;
}

const viewer = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.rail },
  header: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8 },
  save: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, borderRadius: 12 },
  playback: { flex: 1, justifyContent: 'center', backgroundColor: '#000' },
  overlay: { justifyContent: 'center', backgroundColor: '#000' },
  floating: { position: 'absolute', flexDirection: 'row', alignItems: 'center', borderRadius: 24, backgroundColor: '#000b' },
  controls: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
  count: { color: colors.text, fontSize: 14, fontVariant: ['tabular-nums'] },
  strip: { flexGrow: 0, height: frameHeight, marginTop: 10, marginBottom: 2 },
  stripContent: { paddingStart: inset, paddingEnd: 4 },
  frame: {
    width: frameWidth, height: frameHeight, marginEnd: 8, borderWidth: 2, borderRadius: 9,
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderColor: colors.line, backgroundColor: colors.raised,
  },
  fallback: { textAlign: 'center', color: colors.muted, fontSize: 12, paddingHorizontal: 5 },
  selected: { borderColor: colors.lavender },
  pressed: { opacity: 0.78 },
});
