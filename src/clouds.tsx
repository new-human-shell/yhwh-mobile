import { ArrowLeft, Cloud as CloudIcon, FileText, Folder, FolderSync, Globe, Plus, RefreshCw, Unlink } from 'lucide-react-native';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Text, TextInput, View } from 'react-native';
import { browse, forget, inheritAccount, preview, reconcile, remember, type Cloud } from './cloud';
import { cloudUrl, publishingFolder } from './cloud-listing';
import { isWithin, type Entry } from './files';
import { colors, RowAction, styles } from './ui';

const message = (e: unknown) => e instanceof Error ? e.message : String(e);
const name = (cloud: Cloud) => cloud.user + ' · ' + decodeURIComponent(cloud.url.slice(8));
const newId = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);

type Listing = Awaited<ReturnType<typeof browse>>;

export function useClouds(clouds: Cloud[], enabled: boolean, changed: () => void, drafts: Entry[]) {
  const [status, setStatus] = useState<Record<string,string>>({});
  const pending = useRef(new Map<string, AbortController>());
  const isBusy = useEffectEvent((folder: Entry, path: string) => drafts.some(draft => {
    const parts: string[] = [];
    for (let entry: Entry | null = draft; entry; entry = entry.parent) {
      if (entry.id === folder.id) return parts.join('/') === path;
      parts.unshift(entry.name);
    }
    return false;
  }));
  function run(cloud: Cloud, confirmDeletes = false) {
    if (!enabled || !cloud.folder || pending.current.has(cloud.id)) return;
    const controller = new AbortController();
    pending.current.set(cloud.id, controller);
    const update = (value: string) => {
      if (!controller.signal.aborted) setStatus(before => ({ ...before, [cloud.id]: value }));
    };
    update('Checking for changes…');
    void reconcile(cloud, controller.signal, { changed, status: update, busy: isBusy }, confirmDeletes)
      .catch(e => update(message(e)))
      .finally(() => pending.current.delete(cloud.id));
  }

  const tick = useEffectEvent(() => clouds.forEach(cloud => run(cloud)));
  useEffect(() => {
    if (!enabled) return;
    tick();
    const interval = setInterval(tick, 20_000);
    return () => {
      clearInterval(interval);
      pending.current.forEach(controller => controller.abort());
    };
  }, [clouds, enabled]);
  return { status, run };
}

export function Clouds({ clouds, current, update, open, jobs }: {
  clouds: Cloud[], current?: Entry, update: (value: Cloud[]) => void, open: (entry: Entry) => void,
  jobs: ReturnType<typeof useClouds>,
}) {
  const [active, setActive] = useState<Cloud>();
  const [editing, setEditing] = useState(!clouds.length);
  const [address, setAddress] = useState('yhwhs.cloud');
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [path, setPath] = useState('');
  const [items, setItems] = useState<Listing>();
  const [note, setNote] = useState<string>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  function perform(action: (signal: AbortSignal) => Promise<void>) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError('');
    void action(controller.signal).catch(e => setError(message(e))).finally(() => {
      request.current = null;
      setLoading(false);
    });
  }

  function connect() {
    perform(async signal => {
      if (!user.trim() || user.includes(':') || !password) throw Error('Enter a username and password.');
      const cloud = { url: cloudUrl(address), user: user.trim(), id: newId() };
      const rows = await browse(cloud, '', password, signal);
      if (signal.aborted) return;
      const existing = clouds.find(item => item.url === cloud.url && item.user === cloud.user);
      const selected = existing ?? cloud;
      await remember(selected, password);
      if (!existing) update([...clouds, selected]);
      setActive(selected); setItems(rows); setPath(''); setPassword(''); setEditing(false);
    });
  }

  function browseAt(cloud: Cloud, target: string) {
    perform(async signal => {
      const rows = await browse(cloud, target, undefined, signal);
      setItems(rows); setPath(target); setNote(undefined);
    });
  }

  function select(cloud: Cloud) {
    setActive(cloud); setPath(''); setItems(undefined);
    browseAt(cloud, '');
  }

  function change(cloud: Cloud) {
    update(clouds.map(item => item.id === cloud.id ? cloud : item));
    setActive(cloud);
  }

  function pair(cloud: Cloud, folder: Entry) {
    if (clouds.some(item => item.folder && (isWithin(item.folder, folder) || isWithin(folder, item.folder)))) {
      setError('This folder overlaps another cloud. Choose a separate folder.');
      return;
    }
    const publish = publishingFolder(cloud.url);
    Alert.alert((publish ? 'Publish ' : 'Sync ') + folder.name + '?',
      (publish ? 'Every visible file in this folder may become public. ' : '') +
      'Upload all visible files to ' + name(cloud) + ' and download its files here. Later edits and deletions sync both ways.',
      [{ text: 'Cancel', style: 'cancel' }, { text: publish ? 'Publish and sync' : 'Start sync',
        style: publish ? 'destructive' : 'default', onPress: () => change({ ...cloud, folder }) }]);
  }

  function back() {
    if (loading) return;
    setError('');
    if (note !== undefined) { setNote(undefined); return; }
    if (active && path) { browseAt(active, path.slice(0,-1).split('/').slice(0,-1).map(part => part + '/').join('')); return; }
    setActive(undefined); setEditing(false); setPassword('');
  }

  const inputStyle = { backgroundColor: colors.raised, color: colors.text, padding: 14, borderRadius: 12 };
  const top = active && new URL(active.url).pathname === '/dav/';
  const status = active && jobs.status[active.id];
  return <>
    {(editing || active) && <RowAction icon={ArrowLeft} label={note !== undefined || path ? 'Back' : 'All clouds'} onPress={back} />}
    {loading && <ActivityIndicator color={colors.lavender} />}
    {!!error && <Text style={[styles.message, { color: colors.danger }]}>{error}</Text>}
    {editing ? <View style={{ gap: 10 }}>
      <Text style={styles.label}>Server or WebDAV folder</Text>
      <TextInput style={inputStyle} value={address} accessibilityLabel="Server or WebDAV folder"
        autoCapitalize="none" autoCorrect={false} onChangeText={setAddress} />
      <TextInput style={inputStyle} value={user} placeholder="Username" placeholderTextColor={colors.muted}
        autoCapitalize="none" autoCorrect={false} onChangeText={setUser} />
      <TextInput style={inputStyle} value={password} placeholder="Password" placeholderTextColor={colors.muted}
        secureTextEntry onChangeText={setPassword} onSubmitEditing={connect} />
      <RowAction icon={CloudIcon} label="Connect" detail="Saved securely on this device" onPress={connect} />
    </View> : active ? <>
      <Text selectable style={styles.message}>{name(active)}{path}</Text>
      {note !== undefined ? <Text selectable style={{ color: colors.text, lineHeight: 22 }}>{note}</Text> : <>
        <View style={styles.group}>
          {active.folder ? <>
            <RowAction icon={Folder} label={'Open ' + active.folder.name} detail={status} onPress={() => open(active.folder!)} />
            <RowAction icon={RefreshCw} label="Sync now" onPress={() => jobs.run(active)} />
            {status?.startsWith('Review ') && status.endsWith('deletions in Sync') &&
              <RowAction icon={RefreshCw} danger label={status} onPress={() => Alert.alert(status,
                'Apply these deletions to the other copy?', [{text:'Cancel'}, {text:'Apply',onPress:()=>jobs.run(active,true)}])} />}
            <RowAction icon={Unlink} label="Stop sync" detail="Keep both copies" onPress={() => change({...active, folder:undefined})} />
          </> : top ? <>
            {path ? <RowAction icon={Plus} label="Save this remote folder" detail={path} onPress={() => {
              const url = active.url + path.split('/').map(encodeURIComponent).join('/');
              const found = clouds.find(item => item.url === url && item.user === active.user);
              if (found) { select(found); return; }
              perform(async () => {
                const cloud = await saveFolder(active, url);
                update([...clouds, cloud]); setActive(cloud); setPath('');
              });
            }} /> : <Text style={styles.message}>Open a remote folder below to save it for local sync.</Text>}
          </> : current ? <RowAction icon={FolderSync} label={'Sync with ' + current.name}
            detail="Use the current local folder" onPress={() => pair(active, current)} />
            : <Text style={styles.message}>Browse to a local folder, then return here to sync it.</Text>}
          <RowAction icon={Globe} label="Open website" onPress={() => perform(async () => Linking.openURL(new URL(active.url).origin))} />
          <RowAction icon={Unlink} label="Forget cloud" danger onPress={() => {
            Alert.alert('Forget this cloud?', 'All files stay in place.', [{ text:'Cancel' }, { text:'Forget', onPress:() =>
              perform(async () => { await forget(active); update(clouds.filter(item => item !== active)); setActive(undefined); }) }]);
          }} />
        </View>
        <RowAction icon={RefreshCw} label="Remote files" detail="Refresh WebDAV listing" onPress={() => browseAt(active, path)} />
        {items?.length === 0 && <Text style={styles.message}>This remote folder is empty.</Text>}
        <View style={styles.group}>{items?.map(item => <RowAction key={item.path} icon={item.folder ? Folder : FileText}
          label={item.name} onPress={() => item.folder ? browseAt(active, item.path) :
            perform(async signal => setNote(await preview(active, item.path, signal)))} />)}</View>
      </>}
    </> : <View style={styles.group}>
      {clouds.map(cloud => <RowAction key={cloud.id} icon={CloudIcon} label={name(cloud)}
        detail={cloud.folder ? cloud.folder.name + ' · ' + (jobs.status[cloud.id] ?? 'Waiting') : 'Browse remotely'}
        onPress={() => select(cloud)} />)}
      <RowAction icon={Plus} label="Connect to a cloud" onPress={() => setEditing(true)} />
    </View>}
  </>;
}

async function saveFolder(parent: Cloud, url: string) {
  const folder = {id: newId(), url, user: parent.user};
  await inheritAccount(parent, folder);
  return folder;
}
