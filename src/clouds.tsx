import { File } from 'expo-file-system';
import { Image } from 'expo-image';
import { MediaTitle } from './media-title';
import { VideoViewer } from './video-viewer';
import {
  ArrowLeft, ChevronLeft, ChevronRight, Cloud as CloudIcon, ExternalLink, FileText, Folder, FolderOpen, FolderSync, Globe,
  Plus, RefreshCw, Unlink, X,
} from 'lucide-react-native';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Linking, Modal, Platform, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { browse, download, forget, inheritAccount, isDraft, pendingDeletes, reconcile, remember, type Cloud } from './cloud';
import { useCloudBackground } from './cloud-background';
import { cloudUrl, publishingFolder } from './cloud-listing';
import {
  isImage, isRootEntry, isSessionFolder, isVideo, isWithin, listEntries, readForOpen, resolveEntry, type Entry,
} from './files';
import { colors, IconButton, RowAction, styles } from './ui';
import storageAccess from '../modules/yhwh-storage-access/src/YhwhStorageAccessModule';

const message = (e: unknown) => e instanceof Error ? e.message : String(e);
const name = (cloud: Cloud) => cloud.user + ' · ' + decodeURIComponent(cloud.url.slice(8));
const newId = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);

type Listing = Awaited<ReturnType<typeof browse>>;
type Preview = { file: Awaited<ReturnType<typeof download>>, path: string, text?: string, mime?: string };

export function useClouds(clouds: Cloud[], enabled: boolean, changed: () => void, drafts: Entry[]) {
  useCloudBackground(clouds, enabled, drafts);
  const [status, setStatus] = useState<Record<string, string>>({});
  const pending = useRef(new Map<string, AbortController>());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const queued = useRef(new Set<string>());
  const reviewing = useRef<string | undefined>(undefined);
  const openDrafts = useRef(drafts);
  useEffect(() => { openDrafts.current = drafts; }, [drafts]);

  function run(cloud: Cloud, confirmDeletes = false) {
    if (!enabled || !cloud.folder || pending.current.has(cloud.id) || reviewing.current === cloud.id) return;
    const controller = new AbortController();
    pending.current.set(cloud.id, controller);
    const update = (value: string) => {
      if (!controller.signal.aborted) setStatus(before => ({ ...before, [cloud.id]: value }));
    };
    update('Checking for changes…');
    void reconcile(cloud, controller.signal, {
      changed, status: update, busy: (folder, path) => isDraft(openDrafts.current, folder, path),
    }, confirmDeletes).catch(e => update(message(e))).finally(() => {
      if (controller.signal.aborted) return;
      pending.current.delete(cloud.id);
      if (queued.current.delete(cloud.id)) run(cloud);
    });
  }

  // Keep the displayed set fixed until the user answers. The next pass checks
  // those revisions again before acting on the approval.
  function review(cloud: Cloud, title: string) {
    const changes = pendingDeletes(cloud);
    if (!changes) { run(cloud); return; }
    if (pending.current.has(cloud.id) || reviewing.current) return;
    reviewing.current = cloud.id;
    Alert.alert(title, changes, [
      { text: 'Cancel', style: 'cancel', onPress: () => { reviewing.current = undefined; } },
      { text: 'Apply', style: 'destructive', onPress: () => {
        if (reviewing.current !== cloud.id) return;
        reviewing.current = undefined;
        run(cloud, changes === pendingDeletes(cloud));
      } },
    ], { cancelable: false });
  }

  // A save during an upload needs one more pass even if the first listing is stale.
  function saved(entry: Entry) {
    if (!enabled) return;
    for (const cloud of clouds) {
      if (!cloud.folder || !isWithin(entry, cloud.folder)) continue;
      clearTimeout(timers.current.get(cloud.id));
      timers.current.set(cloud.id, setTimeout(() => {
        timers.current.delete(cloud.id);
        if (pending.current.has(cloud.id)) queued.current.add(cloud.id);
        else run(cloud);
      }, 750));
    }
  }

  const tick = useEffectEvent(() => {
    if (AppState.currentState === 'active') clouds.forEach(cloud => run(cloud));
  });
  useEffect(() => {
    if (!enabled || !clouds.some(cloud => cloud.folder)) return;
    tick();
    const interval = setInterval(tick, 20_000);
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') { changed(); tick(); }
    });
    return () => {
      clearInterval(interval);
      listener.remove();
      timers.current.forEach(timer => clearTimeout(timer));
      timers.current.clear();
      queued.current.clear();
      reviewing.current = undefined;
      pending.current.forEach(controller => controller.abort());
      pending.current.clear();
    };
  }, [clouds, enabled]);
  return { status, run, saved, review };
}

function PdfReader({ file }: { file: Entry }) {
  const [page, setPage] = useState(0);
  const [image, setImage] = useState<{ uri: string, pages: number }>();
  const [error, setError] = useState('');
  const { width, height } = useWindowDimensions();
  useEffect(() => {
    if (!storageAccess?.pdfPage) return;
    let active = true;
    setError('');
    setImage(undefined);
    storageAccess.pdfPage(file.uri, page).then(
      frame => { if (active) setImage(frame); },
      reason => { if (active) setError(message(reason)); },
    );
    return () => { active = false; };
  }, [file.uri, page]);

  async function quickLook() {
    try {
      const pdf = new File(file.uri);
      if (!await pdf.canPreview()) throw Error('PDF preview unavailable.');
      await pdf.preview({ title: file.name, mimeType: 'application/pdf' });
    } catch (e) {
      setError(message(e));
    }
  }

  if (error) return <Text style={styles.message}>{error} Try opening the PDF in a system app.</Text>;
  if (Platform.OS === 'ios') return <RowAction icon={FileText} label="Preview PDF" onPress={quickLook} />;
  if (!storageAccess?.pdfPage) return null;
  const label = image ? 'Page ' + (page + 1) + ' of ' + image.pages : 'Loading page ' + (page + 1);
  return <>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
      <IconButton icon={ChevronLeft} label="Previous page" disabled={!image || page === 0} onPress={() => setPage(page - 1)} />
      <Text accessibilityLiveRegion="polite" style={styles.actionLabel}>{label}</Text>
      <IconButton icon={ChevronRight} label="Next page" disabled={!image || page + 1 >= image.pages} onPress={() => setPage(page + 1)} />
    </View>
    <View style={{ height: Math.min(width * 1.4, height * 0.65), justifyContent: 'center' }}>
      {image ? <Image source={image.uri} recyclingKey={image.uri} accessible accessibilityLabel={label}
        style={{ width: '100%', height: '100%' }} contentFit="contain" cachePolicy="none"
        onError={() => setError('Could not display this page.')} /> : <ActivityIndicator color={colors.lavender} />}
    </View>
  </>;
}

// Follow the actual folder grant. A remote name is never a device path or a shell expression.
async function localCopy(folder: Entry, path: string) {
  let entry = await resolveEntry(folder);
  for (const part of path.split('/')) {
    if (entry.symlink || !entry.folder || isRootEntry(entry)) throw Error('Check the local folder.');
    const child = (await listEntries(entry)).find(item => item.name === part);
    if (!child || child.symlink) throw Error('Local copy unavailable. Try Sync now and check the folder.');
    entry = child;
  }
  return entry;
}

export function Clouds({ clouds, current, selected, picked, choose, update, open, external, systemVideoViewer, jobs }: {
  clouds: Cloud[], current?: Entry, selected?: Cloud, picked?: Entry, choose: (cloud: Cloud) => void,
  update: (value: Cloud[]) => void, open: (entry: Entry) => void, external: (entry: Entry, mime?: string) => void,
  jobs: ReturnType<typeof useClouds>, systemVideoViewer: boolean,
}) {
  const [active, setActive] = useState(selected);
  const [editing, setEditing] = useState(!clouds.length);
  const [address, setAddress] = useState('yhwhs.cloud');
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [path, setPath] = useState('');
  const [items, setItems] = useState<Listing>();
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  // A system viewer can still be reading its temporary file after the sheet closes.
  const shared = useRef<Entry | undefined>(undefined);
  useEffect(() => () => {
    if (preview && shared.current !== preview.file) preview.file.dispose();
  }, [preview]);

  function cancel() {
    request.current?.abort();
    request.current = null;
    setLoading(false);
  }

  function perform(action: (signal: AbortSignal) => Promise<void>) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError('');
    void action(controller.signal).catch(e => {
      if (!controller.signal.aborted) setError(message(e));
    }).finally(() => {
      if (request.current === controller) {
        request.current = null;
        setLoading(false);
      }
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
      if (signal.aborted) return;
      setActive(selected); setItems(rows); setPath(''); setPassword(''); setEditing(false);
    });
  }

  function browseAt(cloud: Cloud, target: string) {
    perform(async signal => {
      const rows = await browse(cloud, target, undefined, signal);
      if (signal.aborted) return;
      setItems(rows); setPath(target); setPreview(undefined);
    });
  }

  function view(cloud: Cloud, target: string) {
    perform(async signal => {
      const file = await download(cloud, target, signal);
      try {
        if (signal.aborted) { file.dispose(); return; }
        if (isVideo(file)) {
          if (systemVideoViewer) {
            shared.current = file;
            external(file);
          } else setPreview({ file, path: target });
          return;
        }
        const content = await readForOpen(file);
        if (signal.aborted) { file.dispose(); return; }
        setPreview({ file, path: target, ...('text' in content ? { text: content.text.content } : content) });
      } catch (e) {
        file.dispose();
        throw e;
      }
    });
  }

  function select(cloud: Cloud) {
    cancel();
    setActive(cloud); setPath(''); setItems(undefined);
    browseAt(cloud, '');
  }

  function change(cloud: Cloud) {
    update(clouds.map(item => item.id === cloud.id ? cloud : item));
    setActive(cloud);
    setError('');
  }

  function pair(cloud: Cloud, folder: Entry) {
    if (!folder.folder || folder.symlink || isRootEntry(folder) || isSessionFolder(folder) || folder.uri === 'file:///') {
      setError('Choose a dedicated local folder with lasting access.');
      return;
    }
    if (clouds.some(item => item.folder && (isWithin(item.folder, folder) || isWithin(folder, item.folder)))) {
      setError('This folder overlaps another cloud. Choose a separate folder.');
      return;
    }
    const publish = publishingFolder(cloud.url);
    Alert.alert((publish ? 'Publish ' : 'Sync ') + folder.name + '?',
      (publish ? 'Every visible file in this folder may become public. ' : '') +
      'Upload all visible files to ' + name(cloud) + ' and download its files here. Changes sync both ways. Deletions need confirmation.',
      [{ text: 'Cancel', style: 'cancel' }, { text: publish ? 'Publish and sync' : 'Start sync',
        style: publish ? 'destructive' : 'default', onPress: () => change({ ...cloud, folder, binding: newId() }) }]);
  }

  function back() {
    cancel();
    setError('');
    if (preview) { setPreview(undefined); return; }
    if (active && path) { browseAt(active, path.slice(0,-1).split('/').slice(0,-1).map(part => part + '/').join('')); return; }
    setActive(undefined); setEditing(false); setPassword('');
  }

  const inputStyle = { backgroundColor: colors.raised, color: colors.text, padding: 14, borderRadius: 12 };
  const top = active && new URL(active.url).pathname === '/dav/';
  const status = active && jobs.status[active.id];
  const candidate = active && selected?.id === active.id && picked ? picked : current;
  // Keep cloud playback out of the scrolling file sheet in both orientations.
  // The download stays owned by this screen until the movie closes.
  if (preview && active && isVideo(preview.file)) {
    return <Modal visible presentationStyle="fullScreen" onRequestClose={back}
      supportedOrientations={['portrait', 'portrait-upside-down', 'landscape']}
      statusBarTranslucent navigationBarTranslucent>
      <VideoViewer key={preview.file.id} entry={preview.file} onClose={back}
        remotePath={decodeURIComponent(active.url) + preview.path}
        onSystemViewer={() => { shared.current = preview.file; external(preview.file); }}>
        {active.folder && <RowAction icon={FolderOpen} label="Open local copy" detail="Use the file in your synced folder"
          onPress={() => perform(async signal => {
            const entry = await localCopy(active.folder!, preview.path);
            if (!signal.aborted) open(entry);
          })} />}
        {!!error && <Text style={[styles.message, { color: colors.danger }]}>{error}</Text>}
      </VideoViewer>
    </Modal>;
  }
  return <>
    {(editing || active) && <RowAction icon={ArrowLeft} label={preview || path ? 'Back' : 'All clouds'} onPress={back} />}
    {loading && <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <ActivityIndicator color={colors.lavender} />
      <View style={{ flex: 1 }}><RowAction icon={X} label="Cancel request" onPress={cancel} /></View>
    </View>}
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
      {preview && isImage(preview.file)
        ? <MediaTitle inline key={preview.file.id} entry={preview.file} remotePath={decodeURIComponent(active.url) + preview.path} />
        : <Text selectable style={styles.message}>{name(active)}{preview?.path ?? path}</Text>}
      {preview ? <>
        {preview.text !== undefined ? <Text selectable style={{ color: colors.text, lineHeight: 22 }}>{preview.text}</Text>
          : preview.mime === 'application/pdf' ? <PdfReader file={preview.file} />
          : !preview.mime && isImage(preview.file) ? <Image source={preview.file.uri} accessible accessibilityLabel={preview.file.name}
            style={{ width: '100%', height: 340 }} contentFit="contain" cachePolicy="none" />
          : null}
        <View style={styles.group}>
          {active.folder && <RowAction icon={FolderOpen} label="Open local copy" detail="Use the file in your synced folder"
            onPress={() => perform(async signal => {
              const entry = await localCopy(active.folder!, preview.path);
              if (!signal.aborted) open(entry);
            })} />}
          {!isVideo(preview.file) && <RowAction icon={ExternalLink} label="Open in system app" detail={preview.file.name}
            onPress={() => { shared.current = preview.file; external(preview.file, preview.mime); }} />}
        </View>
      </> : <>
        <View style={styles.group}>
          {active.folder ? <>
            <RowAction icon={Folder} label={'Open ' + active.folder.name} detail={status ?? 'Available offline'}
              onPress={() => open(active.folder!)} />
            <RowAction icon={RefreshCw} label="Sync now" onPress={() => jobs.run(active)} />
            {status?.startsWith('Review ') && status.endsWith('deletions in Sync') &&
              <RowAction icon={RefreshCw} danger label={status} onPress={() => jobs.review(active, status)} />}
            <RowAction icon={Unlink} label="Stop sync" detail="Keep both copies"
              onPress={() => change({...active, folder: undefined, binding: undefined})} />
          </> : path ? <RowAction icon={Plus} label="Save this remote folder" detail={path} onPress={() => {
            const url = active.url + path.split('/').map(encodeURIComponent).join('/');
            const found = clouds.find(item => item.url === url && item.user === active.user);
            if (found) { select(found); return; }
            perform(async signal => {
              const folder = await saveFolder(active, url);
              update([...clouds, folder]);
              if (!signal.aborted) { setActive(folder); setPath(''); }
            });
          }} /> : top ? <Text style={styles.message}>Open a remote folder below to save it for local sync.</Text> : <>
            {candidate && <RowAction icon={FolderSync} label={'Sync with ' + candidate.name}
              detail={candidate === picked ? 'Use the selected folder' : 'Use the current local folder'}
              onPress={() => pair(active, candidate)} />}
            <RowAction icon={FolderOpen} label="Choose a local folder" detail="Keep a copy on this device"
              onPress={() => choose(active)} />
          </>}
          <RowAction icon={Globe} label="Open website" onPress={() => perform(async () => Linking.openURL(new URL(active.url).origin))} />
          <RowAction icon={Unlink} label="Forget cloud" danger onPress={() => {
            cancel();
            Alert.alert('Forget this cloud?', 'All files stay in place.', [{ text:'Cancel' }, { text:'Forget', onPress:() =>
              perform(async () => { await forget(active); update(clouds.filter(item => item.id !== active.id)); setActive(undefined); setPath(''); }) }]);
          }} />
        </View>
        <RowAction icon={RefreshCw} label="Remote files" detail={items ? 'Refresh WebDAV listing' : 'Browse WebDAV'}
          onPress={() => browseAt(active, path)} />
        {items?.length === 0 && <Text style={styles.message}>This remote folder is empty.</Text>}
        <View style={styles.group}>{items?.map(item => <RowAction key={item.path} icon={item.folder ? Folder : FileText}
          label={item.name} onPress={() => item.folder ? browseAt(active, item.path) : view(active, item.path)} />)}</View>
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
