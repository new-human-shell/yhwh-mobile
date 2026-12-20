import {
  ArrowUpDown, Bookmark, Clock, Eye, FilePenLine, Folder, FolderPlus, Grid2X2, GripVertical,
  Minus, Plus, RefreshCw, RotateCcw, Search, Settings,
} from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useReducedMotion } from 'react-native-reanimated';
import ReorderableList, { useReorderableDrag } from 'react-native-reorderable-list';
import { defaultBar, moveShortcut, shortcuts, type Shortcut } from './bottom-bar';
import { confirmLongPress, longPressDelay } from './long-press';
import { colors, IconButton, RowAction, styles } from './ui';

export const actions = {
  Browse: { icon: Folder, label: '~', name: 'Home' },
  Places: { icon: Bookmark, label: 'cd', name: 'Bookmarks' },
  Recent: { icon: Clock, label: 'history', name: 'History' },
  new: { icon: Plus, label: 'New' },
  search: { icon: Search, label: 'Search' },
  file: { icon: FilePenLine, label: 'File' },
  folder: { icon: FolderPlus, label: 'Folder' },
  sort: { icon: ArrowUpDown, label: 'Sort' },
  refresh: { icon: RefreshCw, label: 'Refresh' },
  layout: { icon: Grid2X2, label: 'Layout' },
  hidden: { icon: Eye, label: 'Hidden' },
};

function title(key: Shortcut) {
  const action = actions[key];
  return 'name' in action ? action.name + '  ·  ' + action.label : action.label;
}

function ShortcutRow({ item, index, items, change }: EditorProps & { item: Shortcut; index: number }) {
  const drag = useReorderableDrag();
  const Icon = actions[item].icon;
  const name = title(item);
  return <View style={bar.row}>
    <Pressable accessibilityRole="adjustable" accessibilityLabel={'Reorder ' + name}
      accessibilityValue={{ min: 1, max: items.length, now: index + 1 }}
      accessibilityActions={[{ name: 'decrement', label: 'Move up' }, { name: 'increment', label: 'Move down' }]}
      onAccessibilityAction={({ nativeEvent }) => {
        if (nativeEvent.actionName === 'increment') change(moveShortcut(items, index, index + 1));
        if (nativeEvent.actionName === 'decrement') change(moveShortcut(items, index, index - 1));
      }}
      onLongPress={() => { confirmLongPress(); drag(); }} delayLongPress={longPressDelay}
      style={({ pressed }) => [bar.grip, pressed && styles.highlight]}>
      <GripVertical color={colors.muted} size={20} />
      <Icon size={20} color={colors.lavender} />
      <Text style={styles.actionLabel}>{name}</Text>
    </Pressable>
    <IconButton icon={Minus} label={'Remove ' + name} onPress={() => change(items.filter(key => key !== item))} />
  </View>;
}

type EditorProps = { items: Shortcut[]; change: (items: Shortcut[]) => void };

export function BottomBarEditor({ items, change }: EditorProps) {
  const reducedMotion = useReducedMotion();
  const available = shortcuts.filter(key => !items.includes(key));
  return <GestureHandlerRootView style={{ flex: 1 }}>
    <ReorderableList data={items} keyExtractor={key => key} dragEnabled={items.length > 1} panActivateAfterLongPress={longPressDelay + 20}
      animationDuration={reducedMotion ? 0 : 150} contentContainerStyle={styles.sheetScroll}
      cellAnimations={{ transform: [], opacity: 1, backgroundColor: colors.selected }}
      onReorder={({ from, to }) => change(moveShortcut(items, from, to))}
      renderItem={({ item, index }) => <ShortcutRow item={item} index={index} items={items} change={change} />}
      ListHeaderComponent={<Text style={bar.hint}>Hold and drag to reorder. Tap − to remove a shortcut.</Text>}
      ListFooterComponent={<>
        <View style={bar.fixed}>
          <Settings size={19} color={colors.muted} />
          <Text style={styles.label}>Settings stays on the right</Text>
        </View>
        {available.length > 0 && <>
          <Text accessibilityRole="header" style={bar.heading}>Add shortcuts</Text>
          <View style={styles.group}>
            {available.map(key => {
              const Icon = actions[key].icon;
              return <Pressable key={key} accessibilityRole="button" accessibilityLabel={'Add ' + title(key)}
                style={({ pressed }) => [styles.action, pressed && styles.highlight]}
                onPress={() => change([...items, key])}>
                <Icon size={20} color={colors.lavender} />
                <Text style={[styles.actionLabel, { flex: 1 }]}>{title(key)}</Text>
                <Plus size={20} color={colors.lavender} />
              </Pressable>;
            })}
          </View>
        </>}
        <View style={styles.group}>
          <RowAction icon={RotateCcw} label="Reset to defaults" onPress={() => change(defaultBar)} />
        </View>
      </>} />
  </GestureHandlerRootView>;
}

const bar = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', borderBottomColor: colors.line, borderBottomWidth: StyleSheet.hairlineWidth },
  grip: { flexDirection: 'row', alignItems: 'center', flex: 1, gap: 13, minHeight: 54, paddingHorizontal: 10, borderRadius: 10 },
  fixed: { flexDirection: 'row', alignItems: 'center', gap: 13, padding: 14, marginBottom: 10 },
  heading: { color: colors.text, fontWeight: '600', fontSize: 17, marginBottom: 10 },
  hint: { color: colors.muted, fontSize: 14, lineHeight: 21, marginBottom: 12 },
});
