import { ArrowUp, Bookmark, Folder, FolderInput, FolderOpen } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { FileCommand } from './file-commands';
import { listEntries, resolveEntry, sortEntries, type Entry } from './files';
import { colors, RowAction, styles } from './ui';

type Endpoint = 'source' | 'destination';

function folderLabel(folder: Entry) {
  const parts = [];
  for (let item: Entry | null = folder; item; item = item.parent) parts.unshift(item.name);
  return parts.join('/').replace(/^\/\//, '/');
}

function sameFolder(left: Entry, right: Entry) {
  const path = (entry: Entry) => entry.uri.replace(/^yhwh-root:/, 'file:').replace(/\/$/, '');
  return left.id === right.id || path(left) === path(right);
}

function FolderPicker({ target, initial, other, folders, showHidden, onChoose, onCancel }: {
  target: Endpoint; initial?: Entry; other?: Entry; folders: Entry[]; showHidden: boolean;
  onChoose: (folder: Entry) => void; onCancel: () => void;
}) {
  const [current, setCurrent] = useState(initial);
  const [listing, setListing] = useState<{ folder: Entry; children?: Entry[]; error?: string }>();
  useEffect(() => {
    if (!current) return;
    let active = true;
    async function open(entry: Entry) {
      const folder = await resolveEntry(entry);
      const children = (await listEntries(folder)).filter(item => item.folder && (showHidden || !item.name.startsWith('.')));
      if (active) setListing({ folder, children: sortEntries(children, 'name') });
    }
    open(current).catch(error => {
      if (active) setListing({ folder: current, error: error instanceof Error ? error.message : String(error) });
    });
    return () => { active = false; };
  }, [current, showHidden]);

  function browse(folder?: Entry) {
    setListing(undefined);
    setCurrent(folder);
  }

  const here = listing?.folder ?? current;
  const parent = here?.parent;
  const conflict = here && other && sameFolder(here, other);
  return <>
    <View style={editor.row}>
      <Text style={[styles.actionLabel, { flex: 1 }]}>Choose {target}</Text>
      <Pressable accessibilityRole="button" style={styles.button} onPress={onCancel}>
        <Text style={styles.buttonText}>Cancel</Text>
      </Pressable>
    </View>
    {!here ? <View style={styles.group}>
      {folders.map(folder => <RowAction key={folder.id} icon={FolderOpen} label={folderLabel(folder)}
        onPress={() => browse(folder)} />)}
      {!folders.length && <Text style={styles.message}>Open a folder in Browse first.</Text>}
    </View> : <>
      <Text style={editor.path}>{folderLabel(here)}</Text>
      <View style={styles.group}>
        {listing?.children && (conflict ?
          <Text style={styles.message}>Choose a different {target} folder.</Text> :
          <RowAction icon={FolderInput} label={'Use as ' + target} onPress={() => onChoose(here)} />)}
        {parent && <RowAction icon={ArrowUp} label="Parent folder" onPress={() => browse(parent)} />}
        <RowAction icon={Bookmark} label="Locations" onPress={() => browse()} />
      </View>
      {!listing ? <ActivityIndicator color={colors.lavender} /> :
        listing.error ? <Text accessibilityLiveRegion="polite" style={editor.error}>{listing.error}</Text> :
        <View style={styles.group}>
          {listing.children?.map(folder => <RowAction key={folder.id} icon={Folder} label={folder.name}
            onPress={() => browse(folder)} />)}
          {!listing.children?.length && <Text style={styles.message}>No subfolders.</Text>}
        </View>}
    </>}
  </>;
}

export function CommandEditor({ command, folders, onSave, showHidden }: {
  command?: FileCommand; folders: Entry[]; onSave: (command: FileCommand) => void; showHidden: boolean;
}) {
  const [name, setName] = useState(command?.name ?? '');
  const [pattern, setPattern] = useState(command?.pattern ?? '');
  const [transfer, setTransfer] = useState<FileCommand['transfer']>(command?.transfer ?? 'copy');
  const locations = folders.filter((item, i) => item.folder && folders.findIndex(other => item.id === other.id) === i);
  const [source, setSource] = useState<Entry | undefined>(command?.source ?? locations[0]);
  const [destination, setDestination] = useState(command?.destination);
  const [target, setTarget] = useState<Endpoint>();
  if (target) return <FolderPicker target={target} folders={locations} showHidden={showHidden}
    initial={target === 'source' ? source : destination ?? source} other={target === 'source' ? destination : source}
    onCancel={() => setTarget(undefined)} onChoose={folder => {
      if (target === 'source') setSource(folder);
      else setDestination(folder);
      setTarget(undefined);
    }} />;

  const glob = pattern.trim();
  const invalid = /[\/\u0000]/.test(glob) || glob === '.' || glob === '..';
  const conflict = source && destination && sameFolder(source, destination);
  const enabled = !!(name.trim() && glob && source && destination && !invalid && !conflict);
  function save() {
    if (!enabled || !source || !destination) return;
    Keyboard.dismiss();
    const id = command?.id ?? Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
    onSave({ id, name: name.trim(), pattern: glob, transfer, source, destination });
  }

  return <View style={editor.form}>
    <Text style={styles.label}>Command name</Text>
    <TextInput accessibilityLabel="Command name" value={name} onChangeText={setName}
      placeholder="Sort photos" placeholderTextColor={colors.muted} style={editor.input} />
    <View style={editor.row}>
      {(['copy', 'move'] as const).map(action => <Pressable key={action} accessibilityRole="radio"
        accessibilityState={{ checked: transfer === action }} onPress={() => setTransfer(action)}
        style={[styles.button, { flex: 1 }, transfer !== action && { backgroundColor: colors.raised }]}>
        <Text style={[styles.buttonText, transfer !== action && { color: colors.muted }]}>
          {action === 'copy' ? 'Copy' : 'Move'}
        </Text>
      </Pressable>)}
    </View>
    <Text style={styles.label}>File name pattern</Text>
    <TextInput accessibilityLabel="File name pattern" value={pattern} onChangeText={setPattern}
      placeholder="*.jpg" placeholderTextColor={colors.muted} autoCapitalize="none" autoCorrect={false}
      spellCheck={false} style={editor.input} />
    <Text style={styles.detail}>* matches any number of characters. ? matches one.</Text>
    {invalid && <Text style={editor.error}>Enter a file name pattern without a folder path.</Text>}
    <View style={styles.group}>
      <RowAction icon={FolderOpen} label="Source" detail={source ? folderLabel(source) : 'Choose a folder'}
        onPress={() => { Keyboard.dismiss(); setTarget('source'); }} />
      <RowAction icon={FolderInput} label="Destination" detail={destination ? folderLabel(destination) : 'Choose a folder'}
        onPress={() => { Keyboard.dismiss(); setTarget('destination'); }} />
    </View>
    {conflict && <Text style={editor.error}>Choose two different folders.</Text>}
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !enabled }} disabled={!enabled}
      onPress={save} style={[styles.button, !enabled && styles.disabled]}>
      <Text style={styles.buttonText}>Save command</Text>
    </Pressable>
  </View>;
}

const editor = StyleSheet.create({
  form: { gap: 10, padding: 6 },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  path: { color: colors.lavender, fontSize: 15, paddingVertical: 12 },
  error: { color: colors.danger, fontSize: 14 },
  input: {
    minHeight: 50, backgroundColor: colors.rail, borderRadius: 10, paddingHorizontal: 13,
    borderWidth: 1, borderColor: colors.line, fontSize: 17, color: colors.text,
  },
});
