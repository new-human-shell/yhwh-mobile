import { FolderOpen, FolderPlus, List, ListPlus, Minus, Pencil, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { mediaPath } from './entry-path';
import {
  appendEntries, nameMatcher, type FileView, type FolderSource, type MatchMode, type TypeFilter, type ViewSource,
} from './file-views';
import type { Entry } from './files';
import { colors, IconButton, RowAction, styles } from './ui';

type Draft = { id?: string; name: string; source: ViewSource };
type EditorProps = {
  views: FileView[]; folder?: Entry; initial?: ViewSource; initialName?: string;
  onSave: (view: FileView) => void; onDelete: (view: FileView) => void;
  onPreview: (source: ViewSource, name?: string) => void;
  onSelect?: (source: FolderSource) => void;
  onClose: () => void;
};

const filters: Record<TypeFilter, string> = { all: 'All files', video: 'Videos', image: 'Images', audio: 'Audio' };
const modes: Record<MatchMode, string> = { text: 'Contains', glob: 'Glob', regex: 'Regex' };
const examples: Record<MatchMode, string> = { text: 'vacation', glob: '*.mp4', regex: '^clip_[0-9]+\\.mp4$' };

function count(files: Entry[]) {
  return files.length + (files.length === 1 ? ' file' : ' files');
}

function summary(source: ViewSource) {
  if (source.kind === 'list') return 'Fixed list · ' + count(source.entries);
  return [source.recursive ? 'find' : 'ls', source.folder.name, filters[source.filter],
    source.pattern && modes[source.mode] + ' ' + source.pattern].filter(Boolean).join(' · ');
}

function Choices<T extends string>({ labels, value, onChange }: {
  labels: Record<T, string>; value: T; onChange: (value: T) => void;
}) {
  return <View style={editor.row}>
    {(Object.keys(labels) as T[]).map(key => <Pressable key={key} accessibilityRole="radio"
      accessibilityState={{ checked: key === value }} onPress={() => onChange(key)}
      style={[editor.choice, key === value && styles.highlight]}>
      <Text style={[editor.choiceText, key === value && editor.selected]}>{labels[key]}</Text>
    </Pressable>)}
  </View>;
}

function Button({ label, disabled, onPress }: { label: string; disabled?: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled}
    style={({ pressed }) => [styles.button, editor.button, (disabled || pressed) && styles.disabled]} onPress={onPress}>
    <Text style={styles.buttonText}>{label}</Text>
  </Pressable>;
}

export function ViewEditor({ views, folder, initial, initialName, onSave, onDelete, onPreview, onSelect, onClose }: EditorProps) {
  const [draft, setDraft] = useState<Draft | undefined>(() => initial && {
    name: initialName ?? '', source: initial.kind === 'list' ? { kind: 'list', entries: appendEntries([], initial.entries) } : initial,
  });
  const [shown, setShown] = useState(20);

  function remove(view: FileView) {
    Alert.alert('Delete “' + view.name + '”?', 'Only the saved view will be removed. Your files stay in place.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => onDelete(view) },
    ]);
  }

  if (!draft) return <>
    {folder ? <View style={styles.group}>
      <RowAction icon={FolderPlus} label="New folder view" detail={mediaPath(folder)} onPress={() => setDraft({
        name: '', source: { kind: 'folder', folder, mode: 'text', pattern: '', filter: 'all', recursive: false },
      })} />
    </View> : <Text style={styles.message}>Open a folder to make a folder view.</Text>}
    {!views.length ? <Text style={styles.message}>A folder view picks up new files each time you open it. To keep a fixed list, select files and choose Save list.</Text> :
      <View style={styles.group}>
        {views.map(view => <View key={view.id} style={editor.item}>
          <View style={{ flex: 1 }}>
            <RowAction icon={view.source.kind === 'folder' ? FolderOpen : List} label={view.name}
              detail={summary(view.source)} onPress={() => onPreview(view.source, view.name)} />
          </View>
          <IconButton icon={Pencil} label={'Edit ' + view.name} onPress={() => { setShown(20); setDraft(view); }} />
          <IconButton icon={Trash2} label={'Delete view ' + view.name} onPress={() => remove(view)} />
        </View>)}
      </View>}
  </>;

  const { source, id } = draft;
  const name = draft.name.trim();
  const duplicate = views.some(view => view.id !== id && view.name === name);
  const empty = source.kind === 'list' && !source.entries.length;
  let error = '';
  if (source.kind === 'folder') {
    try { nameMatcher(source.mode, source.pattern); }
    catch (reason) { error = reason instanceof Error ? reason.message : String(reason); }
  }
  const canSave = !!name && !duplicate && !empty && !error;
  const lists = views.filter(view => view.source.kind === 'list');

  function save() {
    if (!canSave) return;
    Keyboard.dismiss();
    onSave({ id: id ?? Date.now().toString(36) + '-' + Math.random().toString(36).slice(2), name, source });
  }

  function append(view: FileView) {
    if (view.source.kind !== 'list' || source.kind !== 'list') return;
    Keyboard.dismiss();
    const entries = appendEntries(view.source.entries, source.entries);
    if (entries.length === view.source.entries.length) {
      Alert.alert('Already added', 'All these files are in “' + view.name + '”.');
      return;
    }
    onSave({ ...view, source: { kind: 'list', entries } });
  }

  return <View style={editor.form}>
    {source.kind === 'folder' ? <>
      <Text style={editor.path} selectable>{mediaPath(source.folder)}</Text>
      {folder && folder.id !== source.folder.id && <RowAction icon={FolderOpen} label="Use current folder"
        detail={mediaPath(folder)} onPress={() => setDraft({ ...draft, source: { ...source, folder } })} />}
      <Choices labels={{ ls: 'This folder · ls', find: 'Subfolders too · find' }} value={source.recursive ? 'find' : 'ls'}
        onChange={key => setDraft({ ...draft, source: { ...source, recursive: key === 'find' } })} />
      <Choices labels={filters} value={source.filter}
        onChange={filter => setDraft({ ...draft, source: { ...source, filter } })} />
      <Text style={styles.label}>File name (optional)</Text>
      <Choices labels={modes} value={source.mode}
        onChange={mode => setDraft({ ...draft, source: { ...source, mode } })} />
      <TextInput accessibilityLabel="File name pattern" value={source.pattern} autoCapitalize="none" autoCorrect={false}
        spellCheck={false} placeholder={'Example · ' + examples[source.mode]} placeholderTextColor={colors.muted}
        onChangeText={pattern => setDraft({ ...draft, source: { ...source, pattern } })} style={editor.input} />
      {error ? <Text accessibilityLiveRegion="polite" style={editor.error}>{error}</Text> :
        <Text style={styles.detail}>Leave blank for all names. Uppercase and lowercase match.</Text>}
      <View style={editor.row}>
        {onSelect && <Button label="Select matches" disabled={!!error} onPress={() => {
          Keyboard.dismiss(); onSelect(source);
        }} />}
        <Button label="Preview" disabled={!!error} onPress={() => {
          Keyboard.dismiss(); onPreview(source, name || undefined);
        }} />
      </View>
      <Text style={styles.detail}>Save this view to check the folder for new matches each time you open it.</Text>
    </> : <Text style={styles.actionLabel}>{count(source.entries)} · Fixed order</Text>}
    <Text style={styles.label}>{source.kind === 'folder' ? 'View name' : id ? 'List name' : 'New list name'}</Text>
    <TextInput accessibilityLabel={source.kind === 'folder' ? 'View name' : 'List name'} value={draft.name}
      placeholder="Family videos" placeholderTextColor={colors.muted} style={editor.input} returnKeyType="done"
      onChangeText={name => setDraft({ ...draft, name })} onSubmitEditing={save} />
    {duplicate && <Text style={editor.error}>That name is already in use. Pick another name.</Text>}
    {empty && <Text style={editor.error}>A list needs at least one file.</Text>}
    <View style={editor.row}>
      <Button label="Cancel" onPress={() => { Keyboard.dismiss(); if (initial) onClose(); else setDraft(undefined); }} />
      <Button label={id ? 'Save changes' : source.kind === 'list' ? 'Save list' : 'Save view'} disabled={!canSave} onPress={save} />
    </View>
    {source.kind === 'list' && !id && !empty && !!lists.length && <>
      <Text style={styles.label}>Or add to an existing list</Text>
      <Text style={styles.detail}>Tap a list to add these files at the end. Duplicates are skipped.</Text>
      <View style={styles.group}>
        {lists.map(view => <RowAction key={view.id} icon={ListPlus} label={view.name}
          detail={summary(view.source)} onPress={() => append(view)} />)}
      </View>
    </>}
    {source.kind === 'list' && !!id && <>
      <Text style={styles.detail}>Removing a file from this list leaves the file on your device.</Text>
      {source.entries.slice(0, shown).map(entry => <View key={entry.id} style={editor.item}>
        <View style={{ flex: 1 }}>
          <Text style={styles.actionLabel}>{entry.name}</Text>
          {!!entry.parent && <Text style={styles.detail} numberOfLines={1} ellipsizeMode="middle">{mediaPath(entry.parent)}</Text>}
        </View>
        <IconButton label={'Remove ' + entry.name + ' from list'} icon={Minus} onPress={() => setDraft({
          ...draft, source: { kind: 'list', entries: source.entries.filter(item => item.id !== entry.id) },
        })} />
      </View>)}
      {source.entries.length > shown && <Button label="Show more files" onPress={() => setShown(shown + 20)} />}
    </>}
  </View>;
}

const editor = StyleSheet.create({
  form: { padding: 4, gap: 10 },
  row: { flexDirection: 'row', gap: 6 },
  item: { flexDirection: 'row', alignItems: 'center' },
  choice: {
    flex: 1, minHeight: 46, borderRadius: 11, padding: 5, backgroundColor: colors.raised,
    alignItems: 'center', justifyContent: 'center',
  },
  choiceText: { color: colors.muted, textAlign: 'center', fontSize: 14 },
  selected: { color: colors.lavender, fontWeight: '700' },
  button: { flexGrow: 1, flexShrink: 1, alignSelf: 'stretch', paddingHorizontal: 9 },
  path: { color: colors.lavender, fontSize: 15, paddingVertical: 4 },
  error: { color: colors.danger, fontSize: 14 },
  input: {
    minHeight: 50, backgroundColor: colors.rail, borderRadius: 10, paddingHorizontal: 13,
    borderWidth: 1, borderColor: colors.line, fontSize: 17, color: colors.text,
  },
});
