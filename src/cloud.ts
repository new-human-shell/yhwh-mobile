import { fromByteArray, toByteArray } from 'base64-js';
import { fetch } from 'expo/fetch';
import { File, FileMode, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { queueSync, reviewDeletes } from './cloud-jobs';
export { pendingDeletes } from './cloud-jobs';
import { children, parseListing } from './cloud-listing';
import { safe, same, sync, type Call, type Stat, type State } from './cloud-sync.mjs';
import { copyFileContents, isRootEntry, makeEntry, temporaryFile, createFile, createFolder, deleteEntry, listEntries, renameEntry, resolveEntry, type Entry } from './files';

export type Cloud = { id: string; url: string; user: string; folder?: Entry; binding?: string };
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const key = (cloud: Cloud) => 'yhwh.cloud.' + cloud.id;

export async function remember(cloud: Cloud, password: string) {
  const credential = JSON.stringify([cloud.url, cloud.user, password]);
  await SecureStore.setItemAsync(key(cloud), credential, {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
}

export async function forget(cloud: Cloud) {
  await SecureStore.deleteItemAsync(key(cloud));
  const pairs = new File(Paths.document, '.cloud-' + cloud.id);
  if (pairs.exists) pairs.delete();
}

async function secret(cloud: Cloud) {
  const record = await SecureStore.getItemAsync(key(cloud));
  const [url, user, password] = record ? JSON.parse(record) : [];
  if (url !== cloud.url || user !== cloud.user || !password) throw Error('Reconnect this cloud to sign in.');
  return password as string;
}

function check(signal?: AbortSignal) {
  if (signal?.aborted) throw Error('Sync paused');
}

// Keep media off the JS heap. A GET writes only to a private staging file.
// The original is untouched until the transfer and local revision checks pass.
async function receive(response: Response, file: File, signal: AbortSignal) {
  if (response.status !== 200) throw Error('Incomplete WebDAV download.');
  const reader = response.body?.getReader();
  if (!reader) throw Error('Missing WebDAV response body.');
  const output = file.open(FileMode.Truncate);
  let size = 0;
  try {
    for (;;) {
      check(signal);
      const { value, done } = await reader.read();
      if (done) break;
      await output.writeBytes(value);
      size += value.length;
    }
  } finally {
    output.close();
    reader.releaseLock();
  }
  const length = response.headers.get('content-length');
  if (file.size !== size || (length && !response.headers.get('content-encoding') && Number(length) !== size))
    throw Error('Incomplete WebDAV download.');
}

async function dav(cloud: Cloud, password: string, path: string, method: string,
  signal?: AbortSignal, headers?: Record<string,string>, transfer?: File) {
  check(signal);
  if (path && !safe(path.replace(/\/$/, ''))) throw Error('Invalid cloud path.');
  const url = cloud.url + path.split('/').map(encodeURIComponent).join('/');
  const Authorization = 'Basic ' + fromByteArray(encoder.encode(cloud.user + ':' + password));
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timeout = setTimeout(abort, transfer ? 15 * 60_000 : 90_000);
  signal?.addEventListener('abort', abort);
  try {
    const options = { headers: { ...headers, Authorization }, signal: controller.signal };
    if (method === 'PUT' && transfer) {
      const result = await transfer.upload(url, { ...options, httpMethod: 'PUT', sessionType: 'foreground' });
      check(signal);
      if (result.status < 200 || result.status >= 300) throw Error('WebDAV ' + result.status + ' · ' + path);
      const etag = Object.entries(result.headers).find(([name]) => name.toLowerCase() === 'etag')?.[1];
      return { status: result.status, etag, data: new Uint8Array() };
    }
    const response = await fetch(url, { ...options, method, redirect: 'error', credentials: 'omit' });
    if (!response.ok) throw Error(response.status === 401 ? 'Check your sign-in.' : 'WebDAV ' + response.status + ' · ' + path);
    if (transfer) await receive(response, transfer, controller.signal);
    const data = transfer ? new Uint8Array() : new Uint8Array(await response.arrayBuffer());
    check(signal);
    return { status: response.status, etag: response.headers.get('etag'), data };
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

export async function download(cloud: Cloud, path: string, signal?: AbortSignal): Promise<Entry & {dispose: () => void}> {
  if (!safe(path)) throw Error('Invalid file name.');
  const name = path.split('/').pop()!;
  const temp = temporaryFile(name);
  try {
    await dav(cloud, await secret(cloud), path, 'GET', signal, undefined, temp.file);
    return { ...makeEntry(temp.file, null, name), dispose: temp.dispose };
  } catch (error) {
    temp.dispose();
    throw error;
  }
}

export async function browse(cloud: Cloud, path: string, password?: string, signal?: AbortSignal) {
  const response = await dav(cloud, password ?? await secret(cloud), path, 'PROPFIND', signal, { Depth: '1' });
  return children(decoder.decode(response.data), cloud.url, path);
}

export function isDraft(drafts: Entry[], folder: Entry, path: string) {
  return drafts.some(draft => {
    const parts: string[] = [];
    for (let item: Entry | null = draft; item; item = item.parent) {
      if (item.id === folder.id) return parts.join('/') === path;
      parts.unshift(item.name);
    }
    // A bookmark or the path dialog can open the same file as another root.
    const relative = path.split('/').map(encodeURIComponent).join('/');
    return draft.uri === folder.uri.replace(/\/$/, '') + '/' + relative;
  });
}

// A lost grant or an incomplete listing must fail the pass before propagating deletions.
function stat(entry: Entry, path: string): Stat {
  if (entry.symlink || entry.regular === false || entry.folder || entry.size == null || entry.modified == null)
    throw Error('Need a regular local file with a size and date: ' + path);
  return {path, size:entry.size, mtime:entry.modified};
}

async function list(folder: Entry, signal: AbortSignal, prefix = '', result: Stat[] = []) {
  check(signal);
  for (const item of await listEntries(folder)) {
    if (!safe(item.name) || item.symlink || item.name.includes('/')) continue;
    if (item.folder) await list(item, signal, prefix + item.name + '/', result);
    else result.push(stat(item, prefix + item.name));
  }
  return result;
}

async function locate(root: Entry, path: string, expected?: Stat | null) {
  if (!safe(path)) throw Error('Invalid local path.');
  const parts = path.split('/');
  const name = parts.pop()!;
  let folder = root;
  for (const part of parts) {
    let next = (await listEntries(folder)).find(row => row.name === part);
    if (!next && expected === null) next = await createFolder(folder, part);
    if (!next?.folder || next.symlink) throw Error('Folder changed: ' + part);
    folder = next;
  }
  const file = (await listEntries(folder)).find(row => row.name === name);
  if (file ? expected === null || expected && !same(stat(file, path), expected) : expected !== null)
    throw Error(path + ' changed during sync. Retrying later.');
  if (file) stat(file, path);
  return { folder, file, name };
}

async function read(root: Entry, path: string, expected?: Stat | null) {
  const {file} = await locate(root, path, expected);
  if (!file) throw Error('Missing ' + path);
  const data = await new File(file.uri).bytes();
  await locate(root, path, expected);
  return data;
}

async function replace(root: Entry, path: string, expected: Stat | null | undefined,
  data: File, signal: AbortSignal, busy: () => boolean) {
  const {folder, name} = await locate(root, path, expected);
  const temp = await createFile(folder, '.incoming-' + Date.now());
  let backup: Entry | undefined;
  try {
    await copyFileContents(data.uri, temp.uri);
    if (new File(temp.uri).size !== data.size) throw Error('Incomplete copy of ' + path);
    const {file} = await locate(root, path, expected);
    check(signal);
    if (busy()) throw Error('File in use');
    if (file) backup = await renameEntry(file, '.previous-' + Date.now());
    await renameEntry(temp, name);
  } catch (error) {
    if (backup) await renameEntry(backup, name);
    await deleteEntry(temp).catch(() => {});
    throw error;
  }
  const {file} = await locate(root, path);
  const result = stat(file!, path);
  if (result.size !== data.size) throw Error('Incomplete save of ' + path);
  if (backup) await deleteEntry(backup);
  return result;
}

async function equalFiles(local: File, remote: File, signal: AbortSignal) {
  if (local.size !== remote.size) return false;
  const a = local.open(FileMode.ReadOnly);
  try {
    const b = remote.open(FileMode.ReadOnly);
    try {
      for (;;) {
        check(signal);
        const x = await a.readBytes(65536);
        const y = await b.readBytes(65536);
        if (x.length !== y.length || !x.every((byte, i) => byte === y[i])) return false;
        if (!x.length) return true;
      }
    } finally { b.close(); }
  } finally { a.close(); }
}

type Hooks = { status: (label: string) => void, changed: () => void, busy: (entry: Entry, path: string) => boolean };
export function reconcile(cloud: Cloud, signal: AbortSignal, hooks: Hooks, confirmDeletes = false) {
  const review = reviewDeletes(cloud, confirmDeletes);
  return queueSync(cloud.id, () => {
    check(signal);
    return pass(cloud, signal, hooks, review);
  });
}

async function pass(cloud: Cloud, signal: AbortSignal, hooks: Hooks, review: ReturnType<typeof reviewDeletes>) {
  if (!cloud.folder) return;
  if (isRootEntry(cloud.folder)) throw Error('Choose a folder accessible without root.');
  const root = await resolveEntry(cloud.folder);
  if (!root.folder || root.symlink) throw Error('Re-select this cloud’s local folder.');
  const password = await secret(cloud);
  const pairs = new File(Paths.document, '.cloud-' + cloud.id);
  let saved;
  try { saved = pairs.exists ? JSON.parse(await pairs.text()) : null; }
  catch { saved = null; } // Reconcile both copies afresh after an interrupted write.
  const state: State = saved?.folder === root.id && saved.binding === cloud.binding ? saved.state : {};
  let dirty = false;
  const request = async (method: string, args: Call) => {
    check(signal);
    const {path,expected} = args;
    if (method === 'list') return list(root, signal);
    if (method === 'read') return fromByteArray(await read(root, path));
    if (method === 'remove') {
      const {file} = await locate(root, path, expected);
      if (!file || hooks.busy(root, path)) throw Error('File in use');
      check(signal);
      await renameEntry(file, '.trash-' + Date.now() + '-' + file.name);
      return;
    }
    if (method !== 'dav') throw Error('Unknown cloud action.');
    if (args.upload) {
      const { file } = await locate(root, path, expected);
      if (!file || hooks.busy(root, path)) throw Error('File in use');
      const result = await dav(cloud, password, path, 'PUT', signal, args.headers, new File(file.uri));
      await locate(root, path, expected);
      return result;
    }
    if (args.method !== 'GET') {
      const result = await dav(cloud, password, path, args.method, signal, args.headers);
      return { ...result, data: fromByteArray(result.data) };
    }
    const temp = temporaryFile('cloud-file');
    try {
      const result = await dav(cloud, password, path, 'GET', signal, args.headers, temp.file);
      if (args.download) {
        const target = args.download;
        const file = await replace(root, target, expected, temp.file, signal, () => hooks.busy(root, target));
        return { ...result, file };
      }
      if (args.compare) {
        const { file } = await locate(root, args.compare, expected);
        const equal = file && await equalFiles(new File(file.uri), temp.file, signal);
        await locate(root, args.compare, expected);
        return { ...result, equal };
      }
      // The shared reconciler asks for base64 only for small local files.
      const data = temp.file.size <= 2097152 ? await temp.file.base64() : undefined;
      return { ...result, data };
    } finally {
      temp.dispose();
    }
  };
  let conflict = '';
  try {
    await sync(request, state, { compare:true, maxDeletes:0, url: cloud.url, parse: parseListing, decode: data => decoder.decode(toByteArray(data)),
      progress: (_, path) => hooks.status('Syncing · ' + path), busy: path => hooks.busy(root, path),
      changed: () => { dirty = true; }, conflict: path => { conflict = path; }, reviewDeletes: review });
    hooks.status(conflict ? 'Review ' + conflict : 'Synced · ' + new Date().toLocaleTimeString());
  } finally {
    if (dirty) hooks.changed();
    if (!signal.aborted || pairs.exists)
      await pairs.write(JSON.stringify({folder:root.id, binding:cloud.binding, state}));
  }
}

export async function inheritAccount(parent: Cloud, child: Cloud) {
  if (!child.url.startsWith(parent.url) || child.user !== parent.user) throw Error('Unexpected server.');
  await remember(child, await secret(parent));
}
