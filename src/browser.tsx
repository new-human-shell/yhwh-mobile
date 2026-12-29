import { Archive, CheckCircle2, Circle, File, FileCode, FileImage, FileMusic, FileText, FileVideo, Folder, GripVertical, MoreVertical } from 'lucide-react-native';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { DragList, DragTarget } from './drag-list';
import { FileThumbnail, thumbnailVisibility, useVisibleFileIds } from './file-thumbnail';
import { FolderCount, FolderDetails } from './folder-count';
import { ScrollRestore, type FolderScroll } from './folder-scroll';
import type { Entry } from './files';
import { hasTextMime, isImage, isVideo } from './files';
import { confirmLongPress, longPressDelay } from './long-press';
import { PullToRefresh } from './pull-to-refresh';
import { RenameField, type InlineRename } from './rename-field';
import { colors, IconButton, styles } from './ui';

function fileIcon(entry: Entry) {
  if (entry.folder) return Folder;
  if (isImage(entry)) return FileImage;
  if (isVideo(entry)) return FileVideo;
  if (entry.mime.startsWith('audio/')) return FileMusic;
  if (/\.(zip|gz|tar|7z|rar)$/i.test(entry.name)) return Archive;
  if (/\.(json|html|js|ts|css|xml)$/i.test(entry.name)) return FileCode;
  return hasTextMime(entry) ? FileText : File;
}

function sizeLabel(size: number | null) {
  if (size === null) return '';
  if (size < 1024) return size + ' B';
  if (size < 1024 * 1024) return (size / 1024).toFixed(1) + ' KB';
  return (size / (1024 * 1024)).toFixed(1) + ' MB';
}

type Move = (from: number, to: number) => void;

function BookmarkTarget({ item, index, count, move, open, select, children }: {
  item: Entry; index: number; count: number; move: Move; children: ReactNode;
  open: (item: Entry) => void; select: (item: Entry) => void;
}) {
  return <>
    <DragTarget index={index}>
      <Pressable accessibilityRole="adjustable" accessibilityLabel={'Reorder ' + item.name}
        accessibilityValue={{ min: 1, now: index + 1, max: count }}
        accessibilityActions={[{ name: 'decrement', label: 'Move up' }, { name: 'increment', label: 'Move down' }]}
        onAccessibilityAction={({ nativeEvent }) => {
          if (nativeEvent.actionName === 'increment' && index < count - 1) move(index, index + 1);
          if (nativeEvent.actionName === 'decrement' && index > 0) move(index, index - 1);
        }}
        style={({ pressed }) => [styles.icon, pressed && styles.highlight]}>
        <GripVertical size={22} color={colors.muted} />
      </Pressable>
    </DragTarget>
    <DragTarget index={index} select={() => select(item)}>
      <Pressable accessibilityRole="button" accessibilityLabel={item.name}
        accessibilityHint="Hold and drag to reorder, or hold and release to select"
        accessibilityActions={[{ name: 'select', label: 'Select' }]}
        onAccessibilityAction={({ nativeEvent }) => { if (nativeEvent.actionName === 'select') select(item); }}
        testID={item.folder ? 'directory-entry:' + item.id : undefined}
        onPress={() => open(item)}
        style={({ pressed }) => [file.target, pressed && styles.highlight]}>
        {children}
      </Pressable>
    </DragTarget>
  </>;
}

export function FileList({ entries, list, folderId, scrollKey, folderScroll, loading, empty, error, grid, search, thumbnails, folderThumbnails, wrapNames, revision, showHidden,
  rename, selection, onPress, onMore, onSelect, onRefresh, onReorder }: {
  entries: Entry[];
  list: string;
  folderId?: string;
  scrollKey?: string;
  folderScroll: FolderScroll;
  loading: boolean;
  empty: string;
  error?: string;
  grid: boolean;
  revision: number;
  showHidden: boolean;
  search: boolean;
  thumbnails: boolean;
  folderThumbnails: boolean;
  wrapNames: boolean;
  rename?: InlineRename;
  selection: ReadonlySet<string>;
  onPress: (entry: Entry) => void;
  onMore: (entry: Entry) => void;
  onSelect: (entry: Entry) => void;
  onRefresh: () => void;
  onReorder?: Move;
}) {
  const { width } = useWindowDimensions();
  const columns = grid ? (width >= 750 ? 3 : 2) : 1;
  const listRef = useRef<FlatList<Entry>>(null);
  const { visibleIds, onViewableItemsChanged } = useVisibleFileIds();
  const renamingId = rename?.entry.id;
  const [initialY] = useState(() => scrollKey && !renamingId ? folderScroll.read(scrollKey) : 0);
  const [restore] = useState(() => new ScrollRestore(initialY));
  const [startOffset] = useState(() => initialY ? { x: 0, y: initialY } : undefined);
  const viewport = useRef(0);
  const content = useRef(0);
  function restorePosition() {
    if (loading || renamingId || !entries.length || !listRef.current) return;
    const offset = restore.request(viewport.current, content.current);
    if (offset !== undefined) listRef.current.scrollToOffset({ offset, animated: false });
  }
  // Keep the new row in view during editing. The current sort order applies
  // again when the name is accepted.
  const displayed = rename ? [rename.entry, ...entries.filter(item => item.id !== renamingId)] : entries;
  const reorderable = !!onReorder && !selection.size && displayed.length > 1 && !rename;

  useLayoutEffect(() => {
    if (renamingId) {
      restore.cancel();
      listRef.current?.scrollToOffset({ offset: 0, animated: false });
    }
  }, [renamingId, restore]);

  const renderItem = ({ item, index }: { item: Entry; index: number }) => {
    const Icon = fileIcon(item);
    const tint = item.folder ? colors.gold : colors.lavender;
    const parentName = search ? item.parent?.name : undefined;
    const detail = parentName ?? sizeLabel(item.size);
    const editing = rename?.entry.id === item.id ? rename : undefined;
    const checked = selection.has(item.id);
    const targetStyle = grid ? [file.tileTarget, checked && file.checked] : [file.target];
    const actionStyle = grid ? file.tileAction : undefined;
    const visible = visibleIds.has(item.id);
    const renderContent = (count?: number | null, cover?: Entry) => <>
      <View style={[file.glyph, grid ? file.tileGlyph : file.listGlyph,
        { backgroundColor: item.folder ? '#3b3129' : colors.selected }]}>
        <FileThumbnail entry={item} cover={cover} size={grid ? 'tile' : 43}
          enabled={visible && (item.folder ? folderThumbnails : thumbnails)}>
          <Icon size={grid ? 44 : 22} strokeWidth={1.7} color={tint} />
        </FileThumbnail>
      </View>
      <View style={[file.info, grid ? file.tileInfo : file.listInfo]}>
        {editing ? <RenameField label={item.folder ? 'Folder name' : 'File name'} name={item.name}
          onFinish={editing.onFinish} onDraft={editing.onDraft} style={file.nameField} /> :
          <Text numberOfLines={wrapNames ? undefined : 1} style={file.name}>{item.name}</Text>}
        {item.folder ? <FolderCount count={count} parentName={parentName} /> :
          detail ? <Text numberOfLines={1} style={file.detail}>{detail}</Text> : null}
      </View>
    </>;
    const itemContent = item.folder ? <FolderDetails entry={item} visible={visible} revision={revision}
      showHidden={showHidden} wantCover={folderThumbnails}>{renderContent}</FolderDetails> : renderContent();
    return (
      <View style={grid ? [file.tile, { width: `${100 / columns}%` }] : [file.row, checked && file.checked]}>
        {reorderable && onReorder ? (
          <BookmarkTarget item={item} index={index} count={displayed.length} move={onReorder}
            open={onPress} select={onSelect}>
            {itemContent}
          </BookmarkTarget>
        ) : editing ? <View style={targetStyle}>{itemContent}</View> : (
          <Pressable accessibilityRole="button" accessibilityLabel={item.name}
            testID={item.folder ? 'directory-entry:' + item.id : undefined}
            accessibilityState={{ selected: checked }} onPress={() => selection.size ? onSelect(item) : onPress(item)}
            delayLongPress={longPressDelay} onLongPress={() => { confirmLongPress(); onSelect(item); }}
            style={({ pressed }) => [...targetStyle, pressed && styles.highlight]}>
            {itemContent}
          </Pressable>
        )}
        {selection.size ? (
          <IconButton icon={checked ? CheckCircle2 : Circle} label={(checked ? 'Deselect ' : 'Select ') + item.name}
            style={actionStyle} active={checked} onPress={() => onSelect(item)} />
        ) : <IconButton icon={MoreVertical} label={'Actions for ' + item.name}
          style={actionStyle} disabled={!!editing} onPress={() => onMore(item)} />}
      </View>
    );
  };
  const common = {
    accessibilityLabel: list, data: displayed, keyExtractor: (entry: Entry) => entry.id,
    keyboardShouldPersistTaps: 'handled' as const, windowSize: 7, viewabilityConfig: thumbnailVisibility,
    onViewableItemsChanged, contentContainerStyle: file.content, extraData: selection, renderItem,
    ListEmptyComponent: loading ? <ActivityIndicator color={colors.lavender} style={{ padding: 24 }} /> :
      <Text style={styles.message}>{error || empty}</Text>,
  };

  // A native list created with empty data clamps its initial scroll to zero.
  // Mount a returning folder only when the first real rows can be measured.
  if (initialY && loading && !entries.length)
    return <ActivityIndicator color={colors.lavender} style={{ padding: 24 }} />;

  if (onReorder) {
    return <DragList {...common} onMove={onReorder} refreshing={loading} onRefresh={onRefresh} />;
  }

  return <PullToRefresh key={`${list}:${folderId ?? ''}:${columns}`} loading={loading} onRefresh={onRefresh}>
    {scroll => <FlatList {...common} {...scroll} ref={listRef} numColumns={columns}
      contentOffset={startOffset}
      initialNumToRender={initialY ? Math.min(72, Math.ceil(initialY / 67) + 16) : 10}
      maxToRenderPerBatch={initialY ? 32 : 10}
      onLayout={event => { viewport.current = event.nativeEvent.layout.height; restorePosition(); }}
      onContentSizeChange={(_, height) => { content.current = height; restorePosition(); }}
      onScrollBeginDrag={() => restore.cancel()}
      scrollEventThrottle={16}
      onScroll={event => {
        scroll.onScroll?.(event);
        const y = event.nativeEvent.contentOffset.y;
        if (scrollKey && !loading && !renamingId && entries.length && restore.moved(y)) folderScroll.save(scrollKey, y);
      }} />}
  </PullToRefresh>;
}

const file = StyleSheet.create({
  content: { paddingHorizontal: 15, paddingTop: 3, paddingBottom: 18, flexGrow: 1 },
  row: {
    flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 67,
    borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line,
  },
  checked: { backgroundColor: colors.selected, borderRadius: 10 },
  target: {
    flex: 1, minHeight: 66, flexDirection: 'row', alignItems: 'center',
    gap: 13, paddingHorizontal: 6, paddingVertical: 7, borderRadius: 11,
  },
  // Keep an incomplete last row the same width per tile. Reserve action space only below the preview.
  tile: { padding: 4 },
  tileTarget: {
    flexGrow: 1, padding: 5, gap: 4, borderWidth: 1, borderColor: colors.line,
    borderRadius: 14, backgroundColor: colors.panel,
  },
  tileAction: { position: 'absolute', right: 8, bottom: 10 },
  glyph: { alignItems: 'center', justifyContent: 'center', borderRadius: 11, overflow: 'hidden' },
  listGlyph: { width: 43, height: 43 },
  tileGlyph: { width: '100%', aspectRatio: 1 },
  info: { justifyContent: 'center', gap: 3, alignSelf: 'stretch' },
  listInfo: { flex: 1 },
  tileInfo: { minHeight: 48, paddingLeft: 4, paddingRight: 48 },
  name: { color: colors.text, fontSize: 16, fontWeight: '500' },
  nameField: { fontSize: 16, fontWeight: '500' },
  detail: { color: colors.muted, fontSize: 12 },
});
