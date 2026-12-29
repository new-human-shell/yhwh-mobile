import { Image } from 'expo-image';
import { ArrowLeft, EllipsisVertical, Image as Picture, ImageOff, RotateCw } from 'lucide-react-native';
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { ActivityIndicator, Alert, FlatList, Platform, Pressable, StyleSheet, Text, View, type ListViewToken } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { isRootEntry, stageFile, type Entry } from './files';
import { MediaTitle } from './media-title';
import { colors, IconButton } from './ui';
import { PhotoRotation } from './photo-rotation';
import { ZoomablePhoto } from './zoomable-photo';
import storageAccess from '../modules/yhwh-storage-access/src/YhwhStorageAccessModule';

const thumbnailSize = 64;
const stripPadding = 12;
const thumbnailStride = thumbnailSize + 8;
const visiblePage = { itemVisiblePercentThreshold: 70 };

type Size = { width: number; height: number };

function GalleryImage({ entry, thumbnail, active, onSize }: {
  entry: Entry; thumbnail?: boolean; active: boolean; onSize?: (size: Size) => void;
}) {
  const [failed, setFailed] = useState(false);
  const [stagedUri, setStagedUri] = useState<string>();
  const elevated = isRootEntry(entry);
  useEffect(() => {
    if (!elevated || thumbnail || !active) return;
    let mounted = true;
    let staged: Awaited<ReturnType<typeof stageFile>> | undefined;
    void stageFile(entry).then(file => {
      if (mounted) {
        staged = file;
        setStagedUri(file.file.uri);
      } else file.dispose();
    }).catch(() => { if (mounted) setFailed(true); });
    return () => {
      mounted = false;
      staged?.dispose();
      setStagedUri(undefined);
    };
  }, [entry, elevated, thumbnail, active]);

  if (elevated && (thumbnail || !active || (!failed && !stagedUri))) {
    return <View style={gallery.unavailable}>
      {thumbnail ? <Picture size={20} color={colors.muted} /> :
        active ? <ActivityIndicator accessibilityLabel="Opening image" color={colors.lavender} /> : null}
    </View>;
  }

  return failed ? (
    <View style={gallery.unavailable}>
      <ImageOff size={thumbnail ? 19 : 34} color={colors.muted} />
      {!thumbnail && <Text style={gallery.count}>Image unavailable</Text>}
    </View>
  ) : (
    <Image source={elevated ? stagedUri : entry.uri} style={gallery.image} recyclingKey={entry.id + ':' + entry.modified}
      onLoad={({ source }) => onSize?.({ width: source.width, height: source.height })}
      accessible={!thumbnail && active} accessibilityLabel={entry.name}
      autoplay={!thumbnail && active} enforceEarlyResizing
      cachePolicy="none" contentFit={thumbnail ? 'cover' : 'contain'} onError={() => setFailed(true)} />
  );
}

function PhotoPage({ entry, active, turns, width, height, onZoomChange }: Size & {
  entry: Entry; active: boolean; turns: number; onZoomChange: (zoomed: boolean) => void;
}) {
  const [sourceSize, setSourceSize] = useState<Size>();
  return <ZoomablePhoto width={width} height={height} turns={turns} active={active}
    sourceSize={sourceSize} onZoomChange={onZoomChange}>
    <GalleryImage entry={entry} active={active} onSize={setSourceSize} />
  </ZoomablePhoto>;
}

function canRotate(entry: Entry) {
  return !!storageAccess?.rotateImage && entry.uri.startsWith('file://') && !entry.symlink &&
    (/^image\/(jpeg|png)$/i.test(entry.mime) || /\.(jpe?g|jpe|jfif|png)$/i.test(entry.name) ||
      (Number(Platform.Version) >= 30 && (entry.mime === 'image/webp' || /\.webp$/i.test(entry.name))));
}

export type GalleryHandle = { close: () => void };

export function Gallery({ ref, images, initialId, wrapNames, onClose, onMore, onSaved }: {
  ref?: Ref<GalleryHandle>;
  onSaved: (entry: Entry) => void;
  images: Entry[];
  initialId: string;
  wrapNames: boolean;
  onClose: () => void;
  onMore: (entry: Entry) => void;
}) {
  const [rotation] = useState(() => new PhotoRotation());
  const [turns, setTurns] = useState(0);
  const closing = useRef(false);
  const [saving, setSaving] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [selectedId, setSelectedId] = useState(initialId);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const pages = useRef<FlatList<Entry>>(null);
  const thumbnails = useRef<FlatList<Entry>>(null);
  const reduceMotion = useReducedMotion();
  const { left, right } = useSafeAreaInsets();
  const selectedIndex = Math.max(0, images.findIndex(entry => entry.id === selectedId));
  const selected = images[selectedIndex];
  const { width, height } = viewport;
  async function save(entry: Entry, steps: number) {
    setSaving(true);
    const stat = await storageAccess!.rotateImage!(entry.uri, steps, entry.size, entry.modified);
    const updated = { ...entry, modified: stat.modified ?? null, size: stat.size ?? null };
    onSaved(updated);
    setTurns(0);
    setSaving(false);
    return updated;
  }

  function leave(proceed: (updated: Entry) => void) {
    void rotation.leave(selected, save, proceed, error => {
      closing.current = false;
      setSaving(false);
      pages.current?.scrollToIndex({ index: selectedIndex, animated: false });
      Alert.alert('Could not rotate ' + selected.name, error instanceof Error ? error.message : String(error), [
        { text: 'Keep editing', style: 'cancel' },
        { text: 'Discard rotation', style: 'destructive', onPress: () => {
          rotation.discard();
          setTurns(0);
          proceed(selected);
        } },
      ]);
    });
  }

  function close() {
    closing.current = true;
    if (selected) leave(onClose);
    else onClose();
  }

  useImperativeHandle(ref, () => ({ close }));

  function onVisiblePage({ viewableItems }: { viewableItems: ListViewToken[] }) {
    const visible = viewableItems[0];
    if (!closing.current && visible && (visible.key !== selectedId || saving)) leave(() => {
      setSelectedId(visible.key);
    });
  }

  useEffect(() => {
    if (width > 0 && selectedId) {
      thumbnails.current?.scrollToIndex({ index: selectedIndex, viewPosition: 0.5, animated: !reduceMotion });
    }
  }, [selectedId, selectedIndex, width, reduceMotion]);

  function select(index: number) {
    const next = images[index];
    if (closing.current || !next || index === selectedIndex) return;
    leave(() => {
      setZoomed(false);
      setSelectedId(next.id);
      pages.current?.scrollToIndex({
        index, animated: !reduceMotion && Math.abs(index - selectedIndex) === 1,
      });
    });
  }

  return (
    <GestureHandlerRootView style={[gallery.screen, { paddingLeft: left, paddingRight: right }]}>
      <View style={gallery.header}>
        <IconButton icon={ArrowLeft} label="Back from photos" onPress={close} />
        {selected ? <MediaTitle entry={selected} wrapName={wrapNames} />
          : <Text accessibilityRole="header" style={gallery.name}>Photos</Text>}
        {saving ? <ActivityIndicator accessibilityLabel="Saving rotation" color={colors.lavender} /> :
          selected && canRotate(selected) && <IconButton icon={RotateCw} label="Rotate clockwise"
            active={!!turns} onPress={() => setTurns(rotation.rotate())} />}
        {selected && <IconButton icon={EllipsisVertical} label="Photo actions" disabled={saving} onPress={() => leave(onMore)} />}
      </View>
      <View style={gallery.viewport} onLayout={event => {
        const { width, height } = event.nativeEvent.layout;
        setViewport(previous => previous.width === width && previous.height === height ? previous : { width, height });
      }}>
        {selected && width > 0 && height > 0 ? (
          <FlatList ref={pages} key={width} data={images} keyExtractor={entry => entry.id}
            horizontal scrollEnabled={!zoomed} pagingEnabled showsHorizontalScrollIndicator={false} bounces={false}
            extraData={selectedId}
            initialScrollIndex={selectedIndex} initialNumToRender={3} maxToRenderPerBatch={3} windowSize={3}
            getItemLayout={(_, index) => ({ index, length: width, offset: index * width })}
            onViewableItemsChanged={onVisiblePage} viewabilityConfig={visiblePage}
            renderItem={({ item }) => (
              <PhotoPage key={item.id + ':' + item.modified} entry={item} width={width} height={height}
                active={item.id === selected.id} turns={item.id === selected.id ? turns : 0} onZoomChange={setZoomed} />
            )} />
        ) : !selected && <Text style={[gallery.count, gallery.empty]}>No photos in this folder.</Text>}
      </View>
      {selected && (
        <View style={gallery.footer}>
          <FlatList ref={thumbnails} data={images} keyExtractor={entry => entry.id}
            horizontal showsHorizontalScrollIndicator={false} style={gallery.strip}
            extraData={selectedId} initialScrollIndex={selectedIndex}
            contentContainerStyle={gallery.stripContent}
            getItemLayout={(_, index) => ({ index, length: thumbnailStride, offset: stripPadding + index * thumbnailStride })}
            renderItem={({ item, index }) => {
              const active = item.id === selected.id;
              return (
                <Pressable accessibilityLabel={item.name} accessibilityRole="button" accessibilityState={{ selected: active }}
                  onPress={() => select(index)}
                  style={({ pressed }) => [gallery.thumbnail, active && gallery.current, pressed && gallery.pressed]}>
                  <View style={[gallery.image, active && { transform: [{ rotate: (turns * 90) + 'deg' }] }]}>
                    <GalleryImage key={item.id + ':' + item.modified} entry={item} thumbnail active={active} />
                  </View>
                </Pressable>
              );
            }} />
          <Text style={gallery.count} accessibilityRole="adjustable"
            accessibilityLabel={`Photo ${selectedIndex + 1} of ${images.length}`}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={event => select(selectedIndex + (event.nativeEvent.actionName === 'increment' ? 1 : -1))}>
            {selectedIndex + 1} / {images.length}
          </Text>
        </View>
      )}
    </GestureHandlerRootView>
  );
}

const gallery = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#111114' },
  header: { minHeight: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, gap: 6 },
  name: { flex: 1, color: colors.text, fontSize: 17, fontWeight: '600', paddingVertical: 6 },
  viewport: { flex: 1, justifyContent: 'center' },
  image: { width: '100%', height: '100%' },
  unavailable: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: colors.rail },
  empty: { textAlign: 'center' },
  footer: { gap: 7, paddingTop: 9, paddingBottom: 12 },
  strip: { flexGrow: 0, height: thumbnailSize },
  stripContent: { paddingStart: stripPadding, paddingEnd: 4 },
  thumbnail: {
    width: thumbnailSize, height: thumbnailSize, marginEnd: 8, borderWidth: 2, borderRadius: 9,
    overflow: 'hidden', borderColor: colors.line, backgroundColor: colors.rail,
  },
  current: { borderColor: colors.lavender },
  pressed: { opacity: 0.78 },
  count: { textAlign: 'center', color: colors.muted, fontSize: 14, fontVariant: ['tabular-nums'] },
});
