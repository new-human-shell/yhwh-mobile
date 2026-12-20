import { Image } from 'expo-image';
import { Folder, Play } from 'lucide-react-native';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View, type ListViewToken } from 'react-native';
import storageAccess from '../modules/yhwh-storage-access/src/YhwhStorageAccessModule';
import { isImage, isRootEntry, isVideo, type Entry } from './files';
import { colors } from './ui';

type FrameListener = (uri: string | null) => void;
type FrameRequest = { key: string; uri: string; listeners: Set<FrameListener> };
type ThumbnailSize = number | 'tile';
const frameCache = new Map<string, string>();
const requests = new Map<string, FrameRequest>();
const waiting = new Set<FrameRequest>();
let decoding = 0;

function decodeFrames() {
  while (decoding < 2 && waiting.size > 0) {
    const request = waiting.values().next().value!;
    waiting.delete(request);
    decoding += 1;
    void Promise.resolve(storageAccess?.videoThumbnail?.(request.uri)).catch(() => null).then(result => {
      if (result) {
        frameCache.set(request.key, result);
        if (frameCache.size > 100) frameCache.delete(frameCache.keys().next().value!);
      }
      requests.delete(request.key);
      for (const listener of request.listeners) listener(result ?? null);
    }).finally(() => {
      decoding -= 1;
      decodeFrames();
    });
  }
}

function subscribeToFrame(key: string, uri: string, listener: FrameListener) {
  const cached = frameCache.get(key);
  if (cached) {
    frameCache.delete(key);
    frameCache.set(key, cached);
    listener(cached);
    return;
  }
  const request = requests.get(key) ?? { key, uri, listeners: new Set<FrameListener>() };
  request.listeners.add(listener);
  if (!requests.has(key)) {
    requests.set(key, request);
    waiting.add(request);
    decodeFrames();
  }
  return () => {
    request.listeners.delete(listener);
    if (request.listeners.size === 0 && waiting.delete(request)) requests.delete(key);
  };
}

export const thumbnailVisibility = { minimumViewTime: 80, itemVisiblePercentThreshold: 10 };

export function useVisibleFileIds() {
  const [visibleIds, setVisibleIds] = useState<ReadonlySet<string>>(() => new Set());
  const onViewableItemsChanged = useCallback(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    const next = new Set(viewableItems.map(item => item.key));
    setVisibleIds(current => current.size === next.size && [...next].every(id => current.has(id)) ? current : next);
  }, []);
  return { visibleIds, onViewableItemsChanged };
}

export function FileThumbnail({ entry, cover, enabled, size, children }: {
  entry: Entry; cover?: Entry; enabled: boolean; size: ThumbnailSize; children: ReactNode;
}) {
  const media = entry.folder ? cover : entry;
  if (!enabled || !media || isRootEntry(media) || (!isImage(media) && !isVideo(media))) return children;
  const version = JSON.stringify([media.uri, media.modified, media.size]);
  return <Preview key={version} uri={media.uri} version={version}
    video={isVideo(media)} folder={entry.folder} size={size}>{children}</Preview>;
}

function Preview({ uri, version, video, folder, size, children }: {
  uri: string; version: string; video: boolean; folder: boolean; size: ThumbnailSize; children: ReactNode;
}) {
  const [frame, setFrame] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (video && storageAccess?.videoThumbnail) return subscribeToFrame(version, uri, setFrame);
  }, [uri, version, video]);
  const source = video ? frame : uri;

  return <>
    {(!loaded || failed) && children}
    {source && !failed && <Image source={{ uri: source, cacheKey: version }} style={StyleSheet.absoluteFill}
      accessible={false} contentFit="cover" autoplay={false} enforceEarlyResizing cachePolicy={source.startsWith('file://') ? 'none' : 'memory'}
      recyclingKey={version} onLoad={() => setLoaded(true)} onError={() => setFailed(true)} />}
    {folder && loaded && !failed && <View pointerEvents="none"
      style={[thumbnail.folder, size === 'tile' && thumbnail.tileFolder]}>
      <Folder size={size === 'tile' ? 22 : size > 30 ? 14 : 10} color={colors.gold} fill={colors.gold} />
    </View>}
    {!folder && video && loaded && !failed && <View style={thumbnail.play} pointerEvents="none">
      <Play size={size === 'tile' ? 22 : size > 30 ? 15 : 10} color="#fff" fill="#fff" />
    </View>}
  </>;
}

const thumbnail = StyleSheet.create({
  folder: {
    position: 'absolute', bottom: 0, left: 0, backgroundColor: '#271e18e6', borderTopRightRadius: 6, padding: 2,
  },
  tileFolder: { padding: 6, borderTopRightRadius: 11 },
  play: {
    position: 'absolute', backgroundColor: '#0009', padding: 3, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center',
  },
});
