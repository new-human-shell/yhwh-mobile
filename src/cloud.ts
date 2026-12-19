import { fromByteArray, toByteArray } from 'base64-js';
import { fetch } from 'expo/fetch';
import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { children, parseListing } from './cloud-listing';
import { safe, same, sync, type Call, type Stat, type State } from './cloud-sync.mjs';
import { createFile, createFolder, deleteEntry, listEntries, renameEntry, resolveEntry, type Entry } from './files';

export type Cloud = { id: string; url: string; user: string; folder?: Entry };
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const key = (cloud: Cloud) => 'yhwh.cloud.' + cloud.id;

export async function remember(cloud: Cloud, password: string) {
  const credential = JSON.stringify([cloud.url, cloud.user, password]);
  await SecureStore.setItemAsync(key(cloud), credential);
}

export async function forget(cloud: Cloud) {
  await SecureStore.deleteItemAsync(key(cloud));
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

async function dav(cloud: Cloud, password: string, path: string, method: string,
  signal?: AbortSignal, headers?: Record<string,string>, upload?: Uint8Array<ArrayBuffer>) {
  check(signal);
  if (path && !safe(path.replace(/\/$/, ''))) throw Error('Invalid cloud path.');
  const url = cloud.url + path.split('/').map(encodeURIComponent).join('/');
  const authorization = 'Basic ' + fromByteArray(encoder.encode(cloud.user + ':' + password));
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timeout = setTimeout(abort, 90_000);
  signal?.addEventListener('abort', abort);
  try {
    const response = await fetch(url, {
      method, headers: { ...headers, Authorization: authorization }, body: upload,
      signal: controller.signal, redirect: 'error', credentials: 'omit',
    });
    if (!response.ok) throw Error(response.status === 401 ? 'Check your sign-in.' : 'WebDAV ' + response.status + ' · ' + path);
    const data = new Uint8Array(await response.arrayBuffer());
    check(signal);
    return { status: response.status, etag: response.headers.get('etag'), data };
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

export async function browse(cloud: Cloud, path: string, password?: string, signal?: AbortSignal) {
  const response = await dav(cloud, password ?? await secret(cloud), path, 'PROPFIND', signal, { Depth: '1' });
  return children(decoder.decode(response.data), cloud.url, path);
}

export async function preview(cloud: Cloud, path: string, signal?: AbortSignal) {
  const response = await dav(cloud, await secret(cloud), path, 'GET', signal, { Range: 'bytes=0-524287' });
  if (response.data.length > 524288 || response.data.includes(0)) throw Error('Open this file from a synced folder.');
  return decoder.decode(response.data) + (response.status === 206 ? '\n…' : '');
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
  data: Uint8Array, signal: AbortSignal) {
  const {folder, name} = await locate(root, path, expected);
  const temp = await createFile(folder, '.incoming-' + Date.now());
  let backup: Entry | undefined;
  try {
    await new File(temp.uri).write(data);
    const {file} = await locate(root, path, expected);
    check(signal);
    if (file) backup = await renameEntry(file, '.previous-' + Date.now());
    await renameEntry(temp, name);
  } catch (error) {
    if (backup) await renameEntry(backup, name);
    await deleteEntry(temp).catch(() => {});
    throw error;
  }
  const {file} = await locate(root, path);
  const result = stat(file!, path);
  if (result.size !== data.length) throw Error('Incomplete save of ' + path);
  if (backup) await deleteEntry(backup);
  return result;
}

type Hooks = { status: (label: string) => void, changed: () => void, busy: (entry: Entry, path: string) => boolean };
export async function reconcile(cloud: Cloud, signal: AbortSignal, hooks: Hooks, confirmDeletes = false) {
  if (!cloud.folder) return;
  const root = await resolveEntry(cloud.folder);
  if (!root.folder || root.symlink) throw Error('Re-select this cloud’s local folder.');
  const password = await secret(cloud);
  const pairs = new File(Paths.document, '.cloud-' + cloud.id);
  let saved;
  try { saved = pairs.exists ? JSON.parse(await pairs.text()) : null; }
  catch { saved = null; } // Reconcile both copies afresh after an interrupted write.
  const state: State = saved?.folder === root.id ? saved.state : {};
  let dirty = false;
  const request = async (method: string, args: Call) => {
    check(signal);
    const {path,expected} = args;
    if (method === 'list') return list(root, signal);
    if (method === 'read') return fromByteArray(await read(root, path));
    if (method === 'remove') {
      const {file} = await locate(root, path, expected);
      if (!file || hooks.busy(root, path)) throw Error('File in use');
      await renameEntry(file, '.trash-' + Date.now() + '-' + file.name);
      return;
    }
    if (method !== 'dav') throw Error('Unknown cloud action.');
    const upload = args.upload ? await read(root, args.upload, expected) : undefined;
    const result = await dav(cloud, password, path, args.method, signal, args.headers, upload);
    if (args.download) {
      if (hooks.busy(root, args.download)) throw Error('File in use');
      const file = await replace(root, args.download, expected, result.data, signal);
      return { ...result, file };
    }
    if (args.compare) {
      const local = await read(root, args.compare, expected);
      return { ...result, equal: local.length === result.data.length && local.every((byte, i) => byte === result.data[i]) };
    }
    return { ...result, data: fromByteArray(result.data) };
  };
  let conflict = '';
  try {
    await sync(request, state, { compare:true, maxDeletes:0, url: cloud.url, parse: parseListing, decode: data => decoder.decode(toByteArray(data)),
      progress: (_, path) => hooks.status('Syncing · ' + path), busy: path => hooks.busy(root, path),
      changed: () => { dirty = true; }, conflict: path => { conflict = path; }, confirmDeletes });
    hooks.status(conflict ? 'Review ' + conflict : 'Synced · ' + new Date().toLocaleTimeString());
  } finally {
    if (dirty) hooks.changed();
    await pairs.write(JSON.stringify({folder:root.id, state}));
  }
}

export async function inheritAccount(parent: Cloud, child: Cloud) {
  if (!child.url.startsWith(parent.url) || child.user !== parent.user) throw Error('Unexpected server.');
  await remember(child, await secret(parent));
}
