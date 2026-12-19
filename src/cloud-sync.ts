import { randomUUID } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import storage from '../modules/yhwh-storage-access/src/YhwhStorageAccessModule';
import { forgetSyncState, isAppEntry, listEntries, loadState, resolveEntry, saveState, type Entry } from './files';
import { reconcile, type Progress, type SyncRequest, type SyncState } from './sync.mjs';
import { webdav, type CloudAccount } from './webdav';

export type Cloud = CloudAccount & {
  id: string; samuel: boolean;
  link?: { local: Entry; remote: string; key: string; canonical?: string };
  paused?: boolean;
};

function identity(cloud: Cloud) {
  return JSON.stringify([cloud.url, cloud.user, cloud.samuel, cloud.link?.local.uri, cloud.link?.remote, cloud.link?.key, cloud.link?.canonical]);
}

export async function rememberCloud(cloud: Cloud, password: string) {
  await SecureStore.setItemAsync('yhwh.' + cloud.id, JSON.stringify({ identity: identity(cloud), password }), {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

async function secret(cloud: Cloud): Promise<string> {
  const saved = await SecureStore.getItemAsync('yhwh.' + cloud.id);
  const auth = saved ? JSON.parse(saved) : null;
  // The public profile and folder grants can be restored independently of Keychain.
  if (!auth?.password || auth.identity !== identity(cloud)) throw new Error('Reconnect this cloud to continue.');
  return auth.password;
}

export async function forgetCloud(cloud: Cloud) {
  await SecureStore.deleteItemAsync('yhwh.' + cloud.id);
  if (cloud.link) await forgetSyncState(cloud.link.key);
}

export async function linkCloud(cloud: Cloud, local?: Entry, remote = ''): Promise<Cloud> {
  const canonical = local ? await storage?.canonicalPath?.(local.uri) : undefined;
  const updated = { ...cloud, link: local ? { local, remote, key: randomUUID(), canonical } : undefined, paused: false };
  await rememberCloud(updated, await secret(cloud));
  if (cloud.link) await forgetSyncState(cloud.link.key);
  return updated;
}

export async function browseCloud(cloud: Cloud, signal: AbortSignal) {
  return webdav(cloud, await secret(cloud), signal);
}

async function confirmLocalDeletion(root: Entry, path: string) {
  let dir = await resolveEntry(root);
  for (const name of path.split('/')) {
    const item = (await listEntries(dir)).find(file => file.name === name);
    if (!item) return;
    if (item.symlink || !item.folder) break;
    dir = item;
  }
  throw new Error('A local file reappeared. Will retry.');
}

export async function cloudPass(cloud: Cloud, signal: AbortSignal, progress: (event: Progress) => void, changed: () => void) {
  const { link } = cloud;
  const native = storage;
  if (!link || !native?.cloudList) throw new Error('Rebuild YHWH to enable local sync.');
  const password = await secret(cloud);
  const root = await resolveEntry(link.local);
  if (!root.folder || root.symlink || !root.uri.startsWith('file:///') || cloud.samuel !== isAppEntry(root)) {
    throw new Error('Choose a regular folder in this mode.');
  }
  if (link.canonical && link.canonical !== await native.canonicalPath?.(root.uri)) {
    throw new Error('Local folder moved. Choose a new sync location.');
  }
  const url = webdav(cloud, password).address(link.remote, true);
  const dav = webdav({ user: cloud.user, url }, password, signal);
  const stateFile = 'cloud-' + link.key;
  const check = () => { if (signal.aborted) throw new Error('Paused'); };
  const { uri } = root;
  return reconcile(async (...[method, args]: SyncRequest) => {
    check();
    switch (method) {
      case 'getState': return loadState<SyncState>({}, stateFile);
      case 'putState': return saveState(args.state, stateFile);
      case 'localList': return native.cloudList(uri);
      case 'remoteList': return dav.scan();
      case 'upload': {
        const bytes = await native.cloudRead(uri, args.path, args.local!);
        check();
        return { local: args.local, remote: await dav.put(args.path, bytes, args.remote) };
      }
      case 'download': {
        const data = await dav.get(args.path, args.remote!);
        check();
        const local = await native.cloudWrite(uri, args.path, args.local, data);
        changed();
        return { local, remote: args.remote };
      }
      case 'duplicate': {
        const data = await native.cloudRead(uri, args.path, args.local);
        check();
        await native.cloudWrite(uri, args.copy, null, data);
        changed();
        return;
      }
      case 'trash':
        await dav.confirmMissing(args.path);
        check();
        await native.cloudTrash(uri, args.path, args.local!);
        changed();
        return;
      case 'deleteRemote':
        await confirmLocalDeletion(root, args.path);
        check();
        return dav.remove(args.path, args.remote!);
    }
  }, progress);
}

type Status = { busy?: boolean; text: string; error?: boolean };
type Job = { controller: AbortController; key: string };

// Continue while the user edits or browses elsewhere, never on the file
// manager's serialized busy queue. Resume outstanding work on foreground.
export function useCloudSync(clouds: Cloud[], active: boolean, revision: number, refresh: () => void) {
  const [status, setStatus] = useState<Record<string, Status>>({});
  const jobs = useRef(new Map<string, Job>());
  const stop = useCallback((id: string) => {
    jobs.current.get(id)?.controller.abort();
    jobs.current.delete(id);
    setStatus(before => { const next = { ...before }; delete next[id]; return next; });
  }, []);
  const run = useCallback((cloud: Cloud) => {
    if (!active || !cloud.link || cloud.paused || jobs.current.has(cloud.id) || AppState.currentState === 'background') return;
    const controller = new AbortController();
    jobs.current.set(cloud.id, { controller, key: cloud.link.key });
    const report = (update: Status) => {
      if (!controller.signal.aborted) setStatus(before => ({ ...before, [cloud.id]: update }));
    };
    report({ text: 'Checking files…', busy: true });
    let dirty = false;
    let last = 0;
    void cloudPass(cloud, controller.signal, ({ done, total }) => {
      if (Date.now() - last < 250) return;
      last = Date.now();
      report({ text: 'Syncing ' + done + ' / ' + total, busy: true });
    }, () => { dirty = true; }).then(({ conflicts }) => {
      report({ text: conflicts ? 'Saved conflict copies · ' + conflicts : 'Up to date · ' + new Date().toLocaleTimeString() });
    }, error => report({ text: error instanceof Error ? error.message : String(error), error: true })).finally(() => {
      if (controller.signal.aborted) return;
      jobs.current.delete(cloud.id);
      if (dirty) refresh();
    });
  }, [active, refresh]);
  useEffect(() => {
    const jobsAtMount = jobs.current;
    return () => {
      for (const job of jobsAtMount.values()) job.controller.abort();
      jobsAtMount.clear();
    };
  }, []);
  useEffect(() => {
    for (const [id, job] of jobs.current) {
      if (!active || !clouds.some(cloud => cloud.id === id && !cloud.paused && cloud.link?.key === job.key)) stop(id);
    }
    if (!active || !clouds.some(cloud => cloud.link && !cloud.paused)) return;
    const all = () => clouds.forEach(run);
    const timer = setTimeout(all, 1800);
    const interval = setInterval(all, 60_000);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') all(); });
    return () => { clearTimeout(timer); clearInterval(interval); subscription.remove(); };
  }, [active, clouds, run, stop, revision]);
  return { run, stop, status };
}
