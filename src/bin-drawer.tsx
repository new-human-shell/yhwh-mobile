import { GripVertical, Pencil, Plus, Terminal, Trash2 } from 'lucide-react-native';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useReducedMotion } from 'react-native-reanimated';
import ReorderableList, { useReorderableDrag } from 'react-native-reorderable-list';
import type { FileCommand } from './file-commands';
import { confirmLongPress, longPressDelay } from './long-press';
import { colors, IconButton, styles } from './ui';

type BinProps = {
  commands: FileCommand[];
  onAdd: () => void;
  onEdit: (command: FileCommand) => void;
  onDelete: (command: FileCommand) => void;
  onRun: (command: FileCommand) => void;
  onMove: (from: number, to: number) => void;
  busy: boolean;
};

function CommandRow({ command, index, count, onEdit, onDelete, onRun, onMove, busy }:
  Omit<BinProps, 'commands' | 'onAdd'> & { command: FileCommand; index: number; count: number }) {
  const drag = useReorderableDrag();
  const { name, transfer, pattern, source, destination } = command;
  const action = transfer === 'move' ? 'Move' : 'Copy';
  const reorderable = count > 1 && !busy;
  return (
    <View style={bin.row}>
      <Pressable accessibilityRole="button" disabled={busy} accessibilityState={{ disabled: busy }}
        accessibilityLabel={`${name}. ${action} ${pattern} from ${source.name} to ${destination.name}.`}
        accessibilityHint="Preview matching files before running"
        accessibilityActions={reorderable ? [
          ...(index > 0 ? [{ name: 'moveUp', label: 'Move up' }] : []),
          ...(index < count - 1 ? [{ name: 'moveDown', label: 'Move down' }] : []),
        ] : undefined}
        onAccessibilityAction={({ nativeEvent }) => {
          if (!reorderable) return;
          if (nativeEvent.actionName === 'moveUp' && index > 0) onMove(index, index - 1);
          if (nativeEvent.actionName === 'moveDown' && index < count - 1) onMove(index, index + 1);
        }}
        onPress={() => onRun(command)} delayLongPress={longPressDelay}
        onLongPress={() => { if (reorderable) { confirmLongPress(); drag(); } }}
        style={({ pressed }) => [bin.preview, pressed && styles.highlight, busy && styles.disabled]}>
        {count > 1 && <GripVertical size={17} color={colors.muted} />}
        <View style={bin.summary}>
          <Text style={bin.name} numberOfLines={2}>{name}</Text>
          <Text style={bin.operation} numberOfLines={1}>{action} <Text style={bin.pattern}>{pattern}</Text></Text>
          <View style={bin.route}>
            <Text style={bin.folder} numberOfLines={1} ellipsizeMode="middle">{source.name}</Text>
            <Text style={bin.arrow}>→</Text>
            <Text style={bin.folder} numberOfLines={1} ellipsizeMode="middle">{destination.name}</Text>
          </View>
        </View>
      </Pressable>
      <View>
        <IconButton icon={Pencil} label={'Edit ' + name} disabled={busy} onPress={() => onEdit(command)} />
        <IconButton icon={Trash2} label={'Delete command ' + name} disabled={busy} onPress={() => onDelete(command)} />
      </View>
    </View>
  );
}

export function BinDrawer({ commands, onAdd, onEdit, onDelete, onRun, onMove, busy }: BinProps) {
  const reducedMotion = useReducedMotion();
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <View style={bin.header}>
        <Text accessibilityRole="header" style={bin.heading}>Commands</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Add command" disabled={busy}
          accessibilityState={{ disabled: busy }} onPress={onAdd}
          style={({ pressed }) => [bin.add, pressed && styles.highlight, busy && styles.disabled]}>
          <Plus color={colors.lavender} size={19} />
          <Text style={styles.buttonText}>Add</Text>
        </Pressable>
      </View>
      <ReorderableList data={commands} keyExtractor={command => command.id} accessibilityLabel="Saved commands"
        contentContainerStyle={bin.content} dragEnabled={!busy && commands.length > 1}
        animationDuration={reducedMotion ? 0 : 150}
        cellAnimations={{ transform: [], opacity: 1, backgroundColor: colors.raised }}
        onReorder={({ from, to }) => onMove(from, to)}
        renderItem={({ item, index }) => <CommandRow command={item} index={index} count={commands.length}
          onEdit={onEdit} onDelete={onDelete} onRun={onRun} onMove={onMove} busy={busy} />}
        ListEmptyComponent={<View style={bin.empty}>
          <Terminal color={colors.lavender} size={28} />
          <Text style={bin.name}>No commands yet</Text>
          <Text style={bin.explanation}>Tap + to save a move or copy you do often, like moving *.jpg from Download to Pictures.</Text>
        </View>}
      />
    </GestureHandlerRootView>
  );
}

const bin = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingLeft: 20, paddingRight: 10, paddingVertical: 4 },
  heading: { flex: 1, color: colors.text, fontSize: 18, fontWeight: '700' },
  add: { minHeight: 48, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, gap: 4, borderRadius: 12 },
  content: { flexGrow: 1, paddingHorizontal: 10, paddingBottom: 12 },
  row: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line, paddingVertical: 3 },
  preview: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingVertical: 10, borderRadius: 10 },
  summary: { flex: 1, gap: 4 },
  name: { color: colors.text, fontSize: 16, fontWeight: '600' },
  operation: { color: colors.lavender, fontSize: 14 },
  pattern: { color: colors.gold, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
  route: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  folder: { flexShrink: 1, color: colors.muted, fontSize: 13 },
  arrow: { color: colors.muted, fontSize: 14 },
  empty: { alignItems: 'center', paddingHorizontal: 18, paddingVertical: 36, gap: 10 },
  explanation: { color: colors.muted, fontSize: 14, lineHeight: 21, textAlign: 'center' },
});
