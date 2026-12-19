import { randomUUID } from 'expo-crypto';
import { shareAsync } from 'expo-sharing';
import {
  ArrowLeft, ArrowUp, Cloud, CloudAlert, CloudCheck, CloudOff, CloudSync, ExternalLink, FileText, Folder,
  FolderOpen, FolderPlus, HardDrive, Pause, Play, Plus, RefreshCw, Unlink,
} from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Keyboard, Linking, Platform, StyleSheet, Text, TextInput, View,
} from 'react-native';

import { browseCloud, forgetCloud, linkCloud, rememberCloud, type Cloud as Profile, type useCloudSync } from './cloud-sync';
import { entryPath } from './document-images';
import {
  createFolder, isAppEntry, isSessionFolder, isWithin, listEntries, resolveEntry, sortEntries, temporaryFile, type Entry,
} from './files';
import { decodeTextFile } from './text-file';
import { colors, RowAction, styles } from './ui';
import { cloudAddress, webdav, type RemoteItem } from './webdav';

type Props = {
  clouds: Profile[];
  initialId?: string;
  samuel: boolean;
  folder?: Entry;
  home?: Entry;
  onSave: (cloud: Profile) => void;
  onForget: (id: string) => void;
  onOpen: (folder: Entry) => void;
  sync: ReturnType<typeof useCloudSync>;
};

type RemoteView = { path: string; rows: RemoteItem[] };
type LocalView = { dir: Entry; children: Entry[] };
type Preview = { name: string; bytes: Uint8Array<ArrayBuffer>; text?: string };

function description(cloud: Profile) {
  return cloud.user + ' @ ' + decodeURIComponent(cloud.url.replace(/^https:\/\//, '').replace(/\/$/, ''));
}

function localFolder(entry: Entry | undefined, samuel: boolean): entry is Entry {
  return !!entry?.folder && entry.uri.startsWith('file:///') && !entry.symlink && !isSessionFolder(entry)
    && samuel === isAppEntry(entry);
}

export function Clouds({ clouds, initialId, samuel, folder, home, onSave, onForget, onOpen, sync }: Props) {
  const [id, setId] = useState(initialId ?? '');
  const [adding, setAdding] = useState(!clouds.length);
  const [url, setUrl] = useState('https://yhwhs.cloud/dav/');
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [remote, setRemote] = useState<RemoteView>();
  const [local, setLocal] = useState<LocalView>();
  const [preview, setPreview] = useState<Preview>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef<AbortController | undefined>(undefined);
  const profile = clouds.find(item => item.id === id);
  const status = sync.status[id];
  const link = profile?.link;
  const [limit, setLimit] = useState(80);
  useEffect(() => () => pending.current?.abort(), []);

  function task(fn: (signal: AbortSignal) => Promise<void>) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setError('');
    setBusy(true);
    void fn(controller.signal).catch(err => {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
    }).finally(() => {
      if (controller.signal.aborted) return;
      pending.current = undefined;
      setBusy(false);
    });
  }

  function back() {
    if (pending.current) return;
    setError('');
    if (preview) setPreview(undefined);
    else if (local) setLocal(undefined);
    else if (remote) setRemote(undefined);
    else if (adding) { setAdding(false); setPassword(''); }
    else setId('');
  }

  function connect() {
    Keyboard.dismiss();
    task(async signal => {
      const cloud: Profile = { id: randomUUID(), url: cloudAddress(url), user: user.trim(), samuel };
      const rows = await webdav(cloud, password, signal).list();
      if (signal.aborted) return;
      await rememberCloud(cloud, password);
      onSave(cloud);
      setPassword('');
      setId(cloud.id);
      setAdding(false);
      setRemote({ path: '', rows });
    });
  }

  function browse(path: string) {
    if (profile) task(async signal => {
      const rows = await (await browseCloud(profile, signal)).list(path);
      setRemote({ path, rows });
      setLimit(80);
    });
  }

  function openFile(row: RemoteItem) {
    if (profile) task(async signal => {
      const bytes = await (await browseCloud(profile, signal)).get(row.path, row.rev);
      const text = bytes.length <= 2 * 1024 * 1024 ? decodeTextFile(bytes)?.content : undefined;
      setPreview({ name: row.name, bytes, text });
    });
  }

  async function showFolder(entry?: Entry) {
    if (!localFolder(entry, samuel)) throw new Error('Open a local folder in Browse, then return here.');
    const dir = await resolveEntry(entry);
    if (!localFolder(dir, samuel)) throw new Error('Choose a regular local folder.');
    const children = (await listEntries(dir)).filter(item => localFolder(item, samuel) && !item.name.startsWith('.'));
    setLocal({ dir, children: sortEntries(children, 'name') });
    setLimit(80);
  }

  function choose() {
    if (!profile || !remote || !local) return;
    const { dir } = local;
    const path = entryPath(dir);
    if (!path || path === '/' || ((samuel || Platform.OS === 'android') && (!dir.parent || dir.uri === home?.uri))) {
      setError('Select a dedicated subfolder, or create one here.');
      return;
    }
    if (clouds.some(item => item.link && (isWithin(dir, item.link.local) || isWithin(item.link.local, dir)))) {
      setError('This folder overlaps an existing cloud. Choose another folder.');
      return;
    }
    Alert.alert('Sync both ways?', path + '\n↕\n' + description(profile) + '/' + remote.path +
      '\n\nVisible files already here will upload. New edits and deletions sync in both directions. Conflicting edits get separate copies.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Start sync', onPress: () => task(async () => {
        onSave(await linkCloud(profile, dir, remote.path));
        setLocal(undefined);
        setRemote(undefined);
      }) },
    ]);
  }

  function detach(forget: boolean) {
    if (!profile) return;
    Alert.alert(forget ? 'Forget this cloud?' : 'Stop syncing this folder?',
      'Your files will stay on the device and on the server.', [
        { text: 'Cancel', style: 'cancel' },
        { text: forget ? 'Forget' : 'Stop syncing', style: 'destructive', onPress: () => task(async () => {
          sync.stop(profile.id);
          if (forget) {
            await forgetCloud(profile);
            onForget(profile.id);
            setId('');
          } else onSave(await linkCloud(profile));
        }) },
      ]);
  }

  const backLabel = preview ? 'Remote folder' : local ? 'Choose another remote folder' : remote ? 'Cloud settings' : 'Clouds';
  const rows = local?.children ?? remote?.rows ?? [];
  return <>
    {(adding || profile) && <RowAction icon={ArrowLeft} label={backLabel} onPress={back} />}
    {!!error && <Text accessibilityLiveRegion="polite" selectable style={panel.error}>{error}</Text>}
    {busy && <ActivityIndicator color={colors.lavender} style={{ marginVertical: 10 }} />}
    <View pointerEvents={busy ? 'none' : 'auto'} style={busy && styles.disabled}>
      {adding ? <View style={panel.form}>
        <Text style={styles.label}>WebDAV address</Text>
        <TextInput accessibilityLabel="WebDAV address" value={url} onChangeText={setUrl}
          style={panel.input} keyboardType="url" autoCapitalize="none" autoCorrect={false} />
        <Text style={styles.label}>Username</Text>
        <TextInput accessibilityLabel="Cloud username" value={user} onChangeText={setUser}
          style={panel.input} autoComplete="username" autoCapitalize="none" autoCorrect={false} />
        <Text style={styles.label}>Password</Text>
        <TextInput accessibilityLabel="Cloud password" value={password} onChangeText={setPassword} secureTextEntry
          style={panel.input} autoComplete="current-password" autoCapitalize="none" autoCorrect={false}
          onSubmitEditing={connect} returnKeyType="go" />
        <View style={styles.group}><RowAction icon={Cloud} label="Connect to a cloud" onPress={connect}
          detail="Browse first. Nothing syncs until you pick a local folder." /></View>
      </View> : !profile ? <View style={styles.group}>
        {clouds.map(cloud => {
          const state = sync.status[cloud.id];
          return <RowAction key={cloud.id}
            icon={!cloud.link ? Cloud : cloud.paused ? Pause : !state ? Cloud : state.error ? CloudAlert : state.busy ? CloudSync : CloudCheck}
            label={description(cloud)} detail={cloud.link
              ? cloud.link.local.name + ' · ' + (cloud.paused ? 'Paused' : state?.text ?? 'Waiting to sync')
              : 'Browse remote files'}
            onPress={() => { setError(''); setId(cloud.id); }} />;
        })}
        <RowAction icon={Plus} label="Connect to a cloud" onPress={() => { setUser(''); setError(''); setAdding(true); }} />
      </View> : preview ? <>
        <View style={styles.group}>
          <RowAction icon={ExternalLink} label="Open in…" detail={preview.name} onPress={() => task(async () => {
            const copy = temporaryFile(preview.name);
            try { await copy.file.write(preview.bytes); await shareAsync(copy.file.uri); }
            finally { copy.dispose(); }
          })} />
        </View>
        {preview.text !== undefined && <Text selectable style={panel.note}>{preview.text}</Text>}
      </> : local ? <>
        <Text style={panel.location}>{entryPath(local.dir)}</Text>
        <View style={styles.group}>
          <RowAction icon={CloudSync} label="Sync here" detail={remote?.path || description(profile)} onPress={choose} />
          <RowAction icon={FolderPlus} label="Create a Horeb folder" onPress={() => task(async () => {
            await showFolder(await createFolder(local.dir, 'Horeb'));
          })} />
          {local.dir.parent && <RowAction icon={ArrowUp} label="Parent folder"
            onPress={() => task(() => showFolder(local.dir.parent!))} />}
          {local.children.slice(0, limit).map(item => <RowAction key={item.id} icon={Folder} label={item.name}
            onPress={() => task(() => showFolder(item))} />)}
        </View>
      </> : remote ? <>
        <Text style={panel.location}>{description(profile) + '/' + remote.path}</Text>
        <View style={styles.group}>
          {!link && (remote.path || new URL(profile.url).pathname !== '/dav/') &&
            <RowAction icon={HardDrive} label="Choose a local folder" onPress={() => task(() =>
              showFolder(localFolder(folder, samuel) ? folder : home))} />}
          {!!remote.path && <RowAction icon={ArrowUp} label="Parent folder"
            onPress={() => browse(remote.path.split('/').slice(0, -1).join('/'))} />}
          <RowAction icon={RefreshCw} label="Refresh" detail={remote.rows.length + ' items'}
            onPress={() => browse(remote.path)} />
          {remote.rows.slice(0, limit).map(item => <RowAction key={item.path} icon={item.folder ? Folder : FileText}
            label={item.name} onPress={() => item.folder ? browse(item.path) : openFile(item)} />)}
        </View>
      </> : <>
        <Text style={panel.location}>{description(profile)}</Text>
        <View style={styles.group}>
          {link && <RowAction icon={FolderOpen} label="Open local folder" detail={entryPath(link.local)}
            onPress={() => task(async () => onOpen(await resolveEntry(link.local)))} />}
          <RowAction icon={Cloud} label="Browse remote files" detail={link?.remote || 'WebDAV'}
            onPress={() => browse(link?.remote ?? '')} />
          <RowAction icon={ExternalLink} label="Open website"
            onPress={() => task(() => Linking.openURL(new URL(profile.url).origin + '/.dashboard/').then(() => {}))} />
        </View>
        {link && <View style={styles.group}>
          {!profile.paused && <RowAction icon={status?.error ? CloudAlert : CloudSync} label="Sync now" detail={status?.text}
            onPress={() => sync.run(profile)} />}
          <RowAction icon={profile.paused ? Play : Pause} label={profile.paused ? 'Resume sync' : 'Pause sync'}
            onPress={() => { if (!profile.paused) sync.stop(profile.id); onSave({ ...profile, paused: !profile.paused }); }} />
          <RowAction icon={Unlink} label="Unlink local folder" onPress={() => detach(false)} />
        </View>}
        <View style={styles.group}><RowAction icon={CloudOff} label="Forget cloud" danger onPress={() => detach(true)} /></View>
      </>}
      {!preview && rows.length > limit && <RowAction icon={Plus} label="Show more" onPress={() => setLimit(limit + 80)} />}
    </View>
  </>;
}

const panel = StyleSheet.create({
  form: { gap: 9 },
  input: { color: colors.text, backgroundColor: colors.raised, minHeight: 48, paddingHorizontal: 14, borderRadius: 12, fontSize: 16 },
  location: { color: colors.lavender, margin: 12, fontSize: 15, lineHeight: 21 },
  note: { color: colors.text, lineHeight: 24, paddingHorizontal: 10, fontSize: 16 },
  error: { margin: 10, color: colors.danger, lineHeight: 20 },
});
