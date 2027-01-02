import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { shareAsync } from 'expo-sharing';
import { Alert, PermissionsAndroid, Platform } from 'react-native';
import storageAccess, { type FolderGrant, type ListedEntry } from '../modules/yhwh-storage-access/src/YhwhStorageAccessModule';
import { summarizeChildren, type FolderSummary } from './folder-summary';
import { decodeTextFile, encodeTextFile, isPdfBytes, type TextEncoding } from './text-file';

export type { FolderSummary };

export type Entry = {
  id: string;
  uri: string;
  name: string;
  folder: boolean;
  parent: Entry | null;
  size: number | null;
  modified: number | null;
  mime: string;
  bookmark?: string;
  symlink?: boolean;
  regular?: boolean;
};

export type Sort = 'name' | 'newest' | 'largest';

const folderMime = 'inode/directory';
const binaryMime = 'application/octet-stream';
const maxTextBytes = 2 * 1024 * 1024;
const localRootId = 'app-files';
const deviceRootId = 'device-storage';
const androidRootUri = 'file:///';
const elevatedRootUri = 'yhwh-root:///';
const externalStorageProvider = 'com.android.externalstorage.documents';
const pdfMime = 'application/pdf';
const imageTypes = new Map(Object.entries({
  apng: 'image/apng',
  avif: 'image/avif',
  bmp: 'image/bmp',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif',
  ico: 'image/x-icon',
  jfif: 'image/jpeg',
  jpe: 'image/jpeg',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  png: 'image/png',
  svg: 'image/svg+xml',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  webp: 'image/webp',
}));
const videoTypes = new Map(Object.entries({
  '3g2': 'video/3gpp2',
  '3gp': 'video/3gpp',
  avi: 'video/x-msvideo',
  m4v: 'video/mp4',
  mkv: 'video/x-matroska',
  mov: 'video/quicktime',
  mp4: 'video/mp4',
  mpeg: 'video/mpeg',
  mpg: 'video/mpeg',
  ogv: 'video/ogg',
  webm: 'video/webm',
}));
const previewExtensions = [...imageTypes.keys(), ...videoTypes.keys()];
const names = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const markdownName = /\.(?:md|markdown|mdown)$/i;

function contentId(uri: string): string | null {
  const match = /^content:\/\/([^/]+)\/(?:tree\/([^/]+)(?:\/document\/([^/]+))?|document\/([^/]+))\/?$/.exec(uri);
  return match ? `${match[1]}:${decodeURIComponent(match[3] ?? match[4] ?? match[2])}` : null;
}

function identity(uri: string): string {
  return contentId(uri) ?? uri.replace(/^file:\/\/\/private\/var\//, 'file:///var/').replace(/\/$/, '');
}

function labelFor(path: File | Directory): string {
  const external = `${externalStorageProvider}:`;
  const id = contentId(path.uri);
  if (!id?.startsWith(external)) return path.name;
  const document = id.slice(external.length);
  const separator = document.indexOf(':');
  if (separator < 0) return path.name;
  const relativePath = document.slice(separator + 1);
  if (relativePath) return relativePath.split('/').pop() || path.name;
  return document.startsWith('primary:') ? 'Phone storage' : document.slice(0, separator);
}

function mimeFor(name: string): string {
  const extension = /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase();
  if (extension === 'pdf') return pdfMime;
  const media = extension ? imageTypes.get(extension) ?? videoTypes.get(extension) : undefined;
  if (media) return media;
  if (markdownName.test(name)) return 'text/markdown';
  if (/\.json$/i.test(name)) return 'application/json';
  if (/\.csv$/i.test(name)) return 'text/csv';
  if (/\.html?$/i.test(name)) return 'text/html';
  return binaryMime;
}

export function makeEntry(path: File | Directory, parent: Entry | null, name = labelFor(path), id = identity(path.uri)): Entry {
  const folder = path instanceof Directory;
  let size: number | null = null;
  let modified: number | null = null;
  let mime = folder ? folderMime : mimeFor(name);

  // Directory.info() walks descendants, so browsing never queries it for a row.
  if (path instanceof File) {
    try {
      const info = path.info();
      size = info.size ?? null;
      modified = info.modificationTime ?? null;
      const type = path.type;
      if (type && type !== binaryMime) mime = type;
    } catch {
      // Some document providers omit metadata while still allowing content access.
    }
  }
  return { id, uri: path.uri, name, folder, parent, size, modified, mime };
}

function listedEntry(row: ListedEntry, parent: Entry | null): Entry {
  return {
    id: identity(row.uri), uri: row.uri, name: row.name, folder: row.folder, parent,
    size: row.size ?? null, modified: row.modified ?? null,
    mime: row.folder ? folderMime : row.mime && row.mime !== binaryMime ? row.mime : mimeFor(row.name),
    symlink: row.symlink, regular: row.regular,
  };
}

function directory(entry: Entry): Directory {
  if (!entry.folder) throw new Error(`${entry.name} is a file.`);
  return new Directory(entry.uri);
}

function file(entry: Entry): File {
  if (entry.folder) throw new Error(`${entry.name} is a folder.`);
  return new File(entry.uri);
}

function pathFor(entry: Entry): File | Directory {
  return entry.folder ? directory(entry) : file(entry);
}

async function createChildFile(folder: Entry, name: string, mime: string): Promise<Entry> {
  if (isDevicePath(folder) && storageAccess?.createPathChild) {
    return listedEntry(await storageAccess.createPathChild(folder.uri, name, false), folder);
  }
  if (entryRoot(folder).id === deviceRootId && storageAccess?.createSharedChild) {
    return createdEntry(new File(storageAccess.createSharedChild(folder.uri, name, false)), folder, name);
  }
  const target = directory(folder);
  if (target.uri.startsWith('file://')) {
    const child = new File(target, name);
    child.create();
    return createdEntry(child, folder, name);
  }
  // The system storage provider appends a default extension when the MIME
  // type disagrees with the filename. Its generic type preserves the name.
  const type = target.uri.startsWith(`content://${externalStorageProvider}/`) ? binaryMime : mime;
  return createdEntry(target.createFile(name, type), folder, name);
}

function createdEntry(path: Directory | File, folder: Entry, requestedName: string): Entry {
  return makeEntry(
    path, folder,
    path.uri.startsWith('file://') || path.uri.startsWith(`content://${externalStorageProvider}/`)
      ? labelFor(path)
      : requestedName,
  );
}

export function entryRoot(entry: Entry): Entry {
  let root = entry;
  while (root.parent) root = root.parent;
  return root;
}

export function isRootEntry(entry: Entry): boolean {
  return entry.uri.startsWith(elevatedRootUri);
}

function isDevicePath(entry: Entry): boolean {
  return Platform.OS === 'android' && (isRootEntry(entry) || entryRoot(entry).uri === androidRootUri);
}

export function supportsDevicePaths(): boolean {
  return Platform.OS === 'android' && !!storageAccess?.statPath;
}

export function supportsRootAccess(): boolean {
  return supportsDevicePaths() && !!storageAccess?.requestRoot && !!storageAccess?.releaseRoot;
}

export async function setRootAccess(enabled: boolean): Promise<void> {
  if (!supportsRootAccess()) throw new Error('Root access requires a native Android build of YHWH.');
  if (enabled) await storageAccess!.requestRoot!();
  else await storageAccess!.releaseRoot!();
}

export async function openDevicePath(path: string, asRoot = false): Promise<Entry> {
  if (!supportsDevicePaths()) throw new Error('Device paths require a native Android build of YHWH.');
  if (!path.startsWith('/') || path.includes('\u0000')) throw new Error('Enter an absolute path starting with /.');

  const parts: string[] = [];
  for (const part of path.split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }

  let uri = asRoot ? elevatedRootUri : androidRootUri;
  let parent = listedEntry({ uri, name: '/', folder: true }, null);
  for (const name of parts.slice(0, -1)) {
    uri += (uri.endsWith('/') ? '' : '/') + encodeURIComponent(name);
    parent = listedEntry({ uri, name, folder: true }, parent);
  }
  if (parts.length) uri += (uri.endsWith('/') ? '' : '/') + encodeURIComponent(parts[parts.length - 1]);
  const row = await storageAccess!.statPath!(uri);
  return listedEntry(row, parts.length ? parent : null);
}

export function isWithin(entry: Entry, ancestor: Entry): boolean {
  let current: Entry | null = entry;
  while (current) {
    if (current.id === ancestor.id || identity(current.uri) === identity(ancestor.uri)) return true;
    current = current.parent;
  }
  // A document may also be opened separately as its own root.
  const prefix = identity(ancestor.uri);
  return ancestor.folder && identity(entry.uri).startsWith(`${prefix}/`);
}

function sandboxDirectory(): Directory {
  return new Directory(Paths.document, 'Files');
}

export function isSandboxLocation(entry: Entry): boolean {
  return entryRoot(entry).id === localRootId;
}

export function isAppEntry(entry: Entry): boolean {
  if (isSandboxLocation(entry)) return true;
  const sandbox = identity(sandboxDirectory().uri);
  const path = identity(entry.uri);
  return path === sandbox || path.startsWith(sandbox + '/');
}

export function isSessionFolder(entry: Entry): boolean {
  return Platform.OS === 'ios' && !isAppEntry(entry) && !entryRoot(entry).bookmark;
}

export async function appRoot(): Promise<Entry> {
  const path = sandboxDirectory();
  path.create({ idempotent: true, intermediates: true });
  return makeEntry(path, null, 'Samuel Mode', localRootId);
}

function sharedStorageRoot(uri: string | null | undefined): Entry | null {
  return uri ? makeEntry(new Directory(uri), null, 'Phone storage', deviceRootId) : null;
}

function grantedFolder(grant: FolderGrant, previous?: Entry): Entry {
  const path = new Directory(grant.uri);
  return { ...makeEntry(path, null, undefined, previous?.id), bookmark: grant.bookmark ?? previous?.bookmark };
}

export async function deviceHome(savedHome?: Entry | null): Promise<Entry | null> {
  if (Platform.OS === 'android') return sharedStorageRoot(await storageAccess?.getHome?.());
  if (!savedHome?.folder) return null;
  return resolveEntry(savedHome).catch(() => null);
}

export async function requestDeviceHome(): Promise<Entry | null> {
  if (Platform.OS !== 'android') return pickGrantedFolder();
  if (!storageAccess?.requestHome) throw new Error('Device storage access is unavailable in this build.');
  if (Number(Platform.Version) < 30 && !await storageAccess.getHome?.()) {
    await PermissionsAndroid.requestMultiple([
      PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE,
      PermissionsAndroid.PERMISSIONS.WRITE_EXTERNAL_STORAGE,
    ]);
  }
  return sharedStorageRoot(await storageAccess.requestHome());
}

export async function pickGrantedFolder(): Promise<Entry | null> {
  try {
    if (Platform.OS === 'ios' && storageAccess?.pickFolder) {
      const granted = await storageAccess.pickFolder();
      return granted ? grantedFolder(granted) : null;
    }
    const path = await Directory.pickDirectoryAsync();
    return makeEntry(path, null);
  } catch (error) {
    if (error instanceof Error && /picking .*cancel|picker .*cancel/i.test(error.message)) return null;
    throw error;
  }
}

export async function countFolderItems(folder: Entry, showHidden: boolean): Promise<number> {
  return (await folderSummary(folder, showHidden, false)).count;
}

export async function folderSummary(folder: Entry, showHidden: boolean, wantCover: boolean): Promise<FolderSummary> {
  if (!folder.folder) throw new Error(`${folder.name} is a file.`);
  if (folder.uri.startsWith('file://') && storageAccess?.localFolderSummary) {
    const { count, cover } = await storageAccess.localFolderSummary(folder.uri, showHidden, wantCover ? previewExtensions : []);
    return cover ? { count, cover: listedEntry(cover, folder) } : { count };
  }
  const previewable = wantCover && !isRootEntry(folder)
    ? (child: Entry) => isImage(child) || (!!storageAccess?.videoThumbnail && isVideo(child))
    : undefined;
  return summarizeChildren(await listEntries(folder), showHidden, previewable);
}

export async function listEntries(folder: Entry): Promise<Entry[]> {
  if (!folder.folder) throw new Error(`${folder.name} is a file.`);
  const rows = await storageAccess?.listFolder?.(folder.uri);
  if (rows) return rows.map(row => listedEntry(row, folder));

  const path = directory(folder);
  if (!path.exists) throw new Error(`${folder.name} is unavailable. Open its location again from cd.`);
  return path.list().map(child => makeEntry(child, folder));
}

function relativeNames(entry: Entry, ancestor: Entry): string[] {
  const parts: string[] = [];
  let current = entry;
  while (current.id !== ancestor.id && current.parent) {
    parts.unshift(current.name);
    current = current.parent;
  }
  if (current.id !== ancestor.id) throw new Error('This item is outside the selected location.');
  return parts;
}

async function follow(folder: Entry, parts: string[]): Promise<Entry> {
  let current = folder;
  for (const name of parts) {
    const child = (await listEntries(current)).find(item => item.name === name);
    if (!child) throw new Error(`${name} is no longer available.`);
    current = child;
  }
  return current;
}

export async function resolveFolderPath(base: Entry, path: string): Promise<Entry> {
  let folder = path.startsWith('/') ? entryRoot(base) : base;
  for (const name of path.split('/')) {
    if (!name || name === '.') continue;
    if (name === '..') {
      folder = folder.parent ?? folder;
    } else {
      const child = (await listEntries(folder)).find(item => item.name === name && item.folder);
      if (!child) throw new Error(`${name} is not an available folder.`);
      folder = child;
    }
  }
  return folder;
}

export async function resolveEntry(entry: Entry): Promise<Entry> {
  if (isDevicePath(entry) && storageAccess?.statPath) {
    return listedEntry(await storageAccess.statPath(entry.uri), entry.parent);
  }
  const root = entryRoot(entry);
  let location = root;
  if (root.id === localRootId) location = await appRoot();
  if (root.id === deviceRootId) {
    const home = await deviceHome();
    if (!home) throw new Error('Allow access to phone storage first.');
    location = home;
  }
  const sameLocation = identity(location.uri) === identity(root.uri);
  if (sameLocation && pathFor(entry).exists) return entry === root ? location : entry;
  let available = directory(location).exists;
  if (!available && root.bookmark && storageAccess?.restoreFolder) {
    const granted = await storageAccess.restoreFolder(root.bookmark);
    if (granted) {
      location = grantedFolder(granted, root);
      available = directory(location).exists;
    }
  }
  if (!available) throw new Error(`Open ${location.name} again from cd.`);
  return follow(location, relativeNames(entry, root));
}

export async function remapEntry(entry: Entry, before: Entry, after: Entry): Promise<Entry> {
  for (let current: Entry | null = entry; current; current = current.parent) {
    if (current.id === before.id) return follow(after, relativeNames(entry, before));
  }
  return entry;
}

export function sortEntries(entries: Entry[], sort: Sort, ascending = sort === 'name', pins?: ReadonlySet<string>): Entry[] {
  const direction = ascending ? 1 : -1;
  const property = sort === 'newest' ? 'modified' : 'size';
  return [...entries].sort((left, right) => {
    if (pins?.has(left.id) !== pins?.has(right.id)) return pins?.has(left.id) ? -1 : 1;
    if (left.folder !== right.folder) return left.folder ? -1 : 1;
    if (sort === 'name') return direction * names.compare(left.name, right.name);
    return direction * ((left[property] ?? 0) - (right[property] ?? 0)) || names.compare(left.name, right.name);
  });
}

function validateName(name: string, folder: Entry): void {
  if (!name || name === '.' || name === '..' || /[/\u0000]/.test(name) ||
    (!isDevicePath(folder) && (!name.trim() || name.includes('\\')))) {
    throw new Error('Enter a single file or folder name.');
  }
}

async function expectAvailable(folder: Entry, name: string): Promise<void> {
  validateName(name, folder);
  if ((await listEntries(folder)).some(item => item.name === name)) {
    throw new Error(`${name} already exists.`);
  }
}

export async function createFolder(folder: Entry, name: string): Promise<Entry> {
  if (isDevicePath(folder) && storageAccess?.createPathChild) {
    validateName(name, folder);
    return listedEntry(await storageAccess.createPathChild(folder.uri, name, true), folder);
  }
  await expectAvailable(folder, name);
  if (entryRoot(folder).id === deviceRootId && storageAccess?.createSharedChild) {
    return createdEntry(new Directory(storageAccess.createSharedChild(folder.uri, name, true)), folder, name);
  }
  const parent = directory(folder);
  if (parent.uri.startsWith('content://')) {
    return createdEntry(parent.createDirectory(name), folder, name);
  }
  const child = new Directory(parent, name);
  child.create();
  return createdEntry(child, folder, name);
}

export async function createFile(folder: Entry, name: string, text = ''): Promise<Entry> {
  validateName(name, folder);
  if (!isDevicePath(folder)) await expectAvailable(folder, name);
  return saveChildFile(folder, name, mimeFor(name), async target => {
    if (text) await writeText(target, text);
  });
}

async function saveChildFile(folder: Entry, name: string, mime: string, write: (target: Entry) => Promise<void>): Promise<Entry> {
  const target = await createChildFile(folder, name, mime);
  try {
    await write(target);
  } catch (error) {
    await deleteEntry(target).catch(() => {});
    throw error;
  }
  return isDevicePath(target) ? resolveEntry(target) : createdEntry(file(target), folder, name);
}

export function isMarkdown(entry: Entry): boolean {
  return !entry.folder && (entry.mime === 'text/markdown' || markdownName.test(entry.name));
}

export function hasTextMime(entry: Entry): boolean {
  return !entry.folder && entry.mime.startsWith('text/');
}

function isPdf(entry: Entry): boolean {
  return !entry.folder && (entry.mime.toLowerCase() === pdfMime || /\.pdf$/i.test(entry.name));
}

export function isImage(entry: Entry): boolean {
  return !entry.folder && entry.regular !== false &&
    (entry.mime.toLowerCase().startsWith('image/') || mimeFor(entry.name).startsWith('image/'));
}

export function isVideo(entry: Entry): boolean {
  return !entry.folder && entry.regular !== false &&
    (entry.mime.toLowerCase().startsWith('video/') || mimeFor(entry.name).startsWith('video/'));
}

function requireReadableFile(entry: Entry): void {
  if (entry.folder || entry.regular === false) throw new Error(`${entry.name} is not a regular file.`);
}

async function readPrefix(entry: Entry, target: File | undefined, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  if (storageAccess?.readFilePrefix) return storageAccess.readFilePrefix(entry.uri, limit);
  if (!target) throw new Error('Rebuild YHWH to read files through root access.');
  const input = target.open(FileMode.ReadOnly);
  try {
    return await input.readBytes(limit);
  } finally {
    input.close();
  }
}

export async function readForOpen(entry: Entry): Promise<
  { text: NonNullable<ReturnType<typeof decodeTextFile>> } | { mime?: string }
> {
  requireReadableFile(entry);
  const target = isRootEntry(entry) ? undefined : file(entry);
  const size = target?.size ?? entry.size ?? 0;
  const bytes = await readPrefix(entry, target, size > maxTextBytes ? 1024 : maxTextBytes + 1);
  if (isPdfBytes(bytes)) return { mime: pdfMime };
  const text = size > maxTextBytes || bytes.length > maxTextBytes ? null : decodeTextFile(bytes);
  return text ? { text } : {};
}

export async function writeText(entry: Entry, text: string, encoding?: TextEncoding, original?: string): Promise<void> {
  requireReadableFile(entry);
  const bytes = encodeTextFile(text, encoding);
  if (bytes.length > maxTextBytes) throw new Error('This file exceeds the 2 MB editor limit.');
  const target = isRootEntry(entry) ? undefined : file(entry);
  if (original !== undefined) {
    const baseline = encodeTextFile(original, encoding);
    const current = await readPrefix(entry, target, baseline.length + 1);
    if (current.length !== baseline.length || current.some((byte, index) => byte !== baseline[index])) {
      throw new Error(`${entry.name} changed on disk. Reopen the file to review the current contents.`);
    }
  }
  if (!target) {
    if (!storageAccess?.writeRootBytes) throw new Error('Rebuild YHWH to write files through root access.');
    return storageAccess.writeRootBytes(entry.uri, bytes);
  }
  if (!target.exists) throw new Error(`${entry.name} is no longer available.`);
  if (!entry.uri.startsWith('content://')) {
    await target.write(bytes);
    return;
  }
  // SAF's normal "w" mode may retain trailing bytes when a provider does not
  // truncate. Request truncation explicitly for replacements.
  const output = target.open(FileMode.Truncate);
  try {
    await output.writeBytes(bytes);
  } finally {
    output.close();
  }
}

export async function deleteEntry(entry: Entry): Promise<void> {
  if (!entry.parent) throw new Error('Choose an item inside this location.');
  if (storageAccess?.deletePath && (isDevicePath(entry) || entry.symlink)) {
    return storageAccess.deletePath(entry.uri);
  }
  pathFor(entry).delete();
}

export async function copyFileContents(sourceUri: string, targetUri: string): Promise<void> {
  if ([sourceUri, targetUri].some(uri => uri.startsWith(elevatedRootUri))) {
    return storageAccess!.copyPathContents!(sourceUri, targetUri);
  }
  const source = new File(sourceUri);
  const target = new File(targetUri);
  if (!target.uri.startsWith('content://')) {
    await source.copy(target, { overwrite: true });
    return;
  }
  const input = source.open(FileMode.ReadOnly);
  try {
    const output = target.open(FileMode.Truncate);
    try {
      for (let bytes = await input.readBytes(64 * 1024); bytes.length; bytes = await input.readBytes(64 * 1024)) {
        await output.writeBytes(bytes);
      }
    } finally {
      output.close();
    }
  } finally {
    input.close();
  }
}

async function copyAs(entry: Entry, folder: Entry, name: string, visited = new Set<string>()): Promise<Entry> {
  if (visited.has(entry.id)) throw new Error('This folder ancestry contains a cycle.');
  if (entry.symlink) {
    if (storageAccess?.copyPathLink && !folder.uri.startsWith('content://')) {
      return listedEntry(await storageAccess.copyPathLink(entry.uri, folder.uri, name), folder);
    }
    throw new Error(`This destination does not support copying the symbolic link ${entry.name}.`);
  }
  if (!entry.folder) {
    requireReadableFile(entry);
    return saveChildFile(folder, name, entry.mime, target => copyFileContents(entry.uri, target.uri));
  }

  visited.add(entry.id);
  // Read the children before creating the destination, even when the provider
  // exposes the same directory under several grants.
  const children = await listEntries(entry);
  const target = await createFolder(folder, name);
  try {
    for (const child of children) await copyAs(child, target, child.name, visited);
    return target;
  } catch (error) {
    try { await deleteEntry(target); } catch { /* Preserve the copy error. */ }
    throw error;
  } finally {
    visited.delete(entry.id);
  }
}

async function removeOriginal(entry: Entry, copied: Entry): Promise<Entry> {
  try {
    await deleteEntry(entry);
  } catch (error) {
    throw new Error(`Copied ${entry.name}, but could not remove the original.`, { cause: error });
  }
  return copied;
}

export async function renameEntry(entry: Entry, name: string): Promise<Entry> {
  const folder = entry.parent;
  if (!folder) throw new Error('Choose an item inside this location.');
  if (entry.name === name) return entry;
  if (isDevicePath(entry) && storageAccess?.movePath) {
    validateName(name, folder);
    return listedEntry(await storageAccess.movePath(entry.uri, folder.uri, name), folder);
  }
  await expectAvailable(folder, name);
  if (entry.uri.startsWith('content://')) return removeOriginal(entry, await copyAs(entry, folder, name));
  const source = pathFor(entry);
  source.rename(name);
  return makeEntry(source, folder, name);
}

export async function copyEntry(entry: Entry, folder: Entry): Promise<Entry> {
  if (!entry.parent) throw new Error('Choose an item inside this location.');
  await guardTransfer(entry, folder);
  validateName(entry.name, folder);
  if (!isDevicePath(folder)) await expectAvailable(folder, entry.name);
  return copyAs(entry, folder, entry.name);
}

async function guardTransfer(entry: Entry, folder: Entry): Promise<void> {
  if (!entry.folder || entry.symlink) return;
  if (isWithin(folder, entry)) throw new Error('A folder cannot contain itself.');
  const canonicalPath = storageAccess?.canonicalPath;
  if (canonicalPath && (isDevicePath(entry) || isDevicePath(folder)) &&
    [entry, folder].every(item => item.uri.startsWith('file://') || isRootEntry(item))) {
    const [source, target] = await Promise.all([canonicalPath(entry.uri), canonicalPath(folder.uri)]);
    if (source === target || target.startsWith(source.endsWith('/') ? source : source + '/')) {
      throw new Error('A folder cannot contain itself.');
    }
  }
}

export async function moveEntry(entry: Entry, folder: Entry): Promise<Entry> {
  if (!entry.parent) throw new Error('Choose an item inside this location.');
  if (entry.parent.id === folder.id) return entry;
  if ((isDevicePath(entry) || isDevicePath(folder)) && storageAccess?.movePath &&
    ((entry.uri.startsWith('file://') && folder.uri.startsWith('file://')) || (isRootEntry(entry) && isRootEntry(folder)))) {
    await guardTransfer(entry, folder);
    validateName(entry.name, folder);
    try {
      return listedEntry(await storageAccess.movePath(entry.uri, folder.uri, entry.name), folder);
    } catch (error) {
      if ((error as { code?: string } | null)?.code !== 'ERR_CROSS_DEVICE_MOVE') throw error;
      return removeOriginal(entry, await copyEntry(entry, folder));
    }
  }
  if (entry.folder && isWithin(folder, entry)) throw new Error('A folder cannot contain itself.');
  if (entry.uri.startsWith('file://') && folder.uri.startsWith('file://')) {
    await expectAvailable(folder, entry.name);
    const source = pathFor(entry);
    await source.move(directory(folder));
    return makeEntry(source, folder, entry.name);
  }
  return removeOriginal(entry, await copyEntry(entry, folder));
}

export async function uriForSharing(entry: Entry): Promise<string> {
  if (entryRoot(entry).id === localRootId) {
    const source = file(entry);
    if (!source.exists) throw new Error(`${entry.name} is no longer available.`);
    return source.uri;
  }
  return (await stageFile(entry)).file.uri;
}

export function temporaryFile(name: string): { file: File; dispose: () => void } {
  const directory = new Directory(Paths.cache, `view-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  directory.create();
  const dispose = () => { try { directory.delete(); } catch { /* Android may have cleared the cache. */ } };
  try {
    const filename = name.replace(/[/\u0000]/g, '_');
    const leaf = !filename || filename === '.' || filename === '..' ? 'file' : filename;
    const target = new File(directory.uri.replace(/\/$/, '') + '/' + encodeURIComponent(leaf));
    target.create();
    return { file: target, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}

export async function stageFile(entry: Entry): Promise<ReturnType<typeof temporaryFile>> {
  requireReadableFile(entry);
  const temporary = temporaryFile(entry.name);
  try {
    await copyFileContents(entry.uri, temporary.file.uri);
    return temporary;
  } catch (error) {
    temporary.dispose();
    throw error;
  }
}

function openingMime(entry: Entry): string {
  if (isPdf(entry)) return pdfMime;
  return entry.mime && entry.mime !== binaryMime ? entry.mime : mimeFor(entry.name);
}

async function offerVlcSetup(): Promise<void> {
  const setup = await new Promise<boolean>(resolve => {
    Alert.alert('Using VLC?', 'VLC needs its own storage access to remember your place. Allow access for VLC in Android settings, then come back to play. If access is already on, tap Play now.', [
      { text: 'Play now', onPress: () => resolve(false) },
      { text: 'VLC settings', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
  if (setup) {
    try {
      await storageAccess?.openStorageSettings?.('vlc');
    } catch {
      Alert.alert('VLC settings', 'Open Android Settings → Apps → VLC to check storage permissions.');
    }
  }
}

async function androidContentUri(entry: Entry): Promise<string> {
  requireReadableFile(entry);
  if (isRootEntry(entry)) return new File(await uriForSharing(entry)).contentUri;
  if (entry.uri.startsWith('file://') && !isSandboxLocation(entry)) {
    return await storageAccess?.sharedContentUri?.(entry.uri) ?? new File(await uriForSharing(entry)).contentUri;
  }
  const source = file(entry);
  if (!source.exists) throw new Error(`${entry.name} is no longer available.`);
  return entry.uri.startsWith('content://') ? entry.uri : source.contentUri;
}

export async function shareFiles(entries: Entry[], mime: string) {
  if (!storageAccess?.shareFiles) throw new Error('Update YHWH to share multiple files.');
  const uris: string[] = [];
  for (const entry of entries) {
    requireReadableFile(entry);
    uris.push(Platform.OS === 'android' ? await androidContentUri(entry) : entry.uri);
  }
  if (!await storageAccess.shareFiles(uris, mime)) {
    throw new Error('Could not share these files together. Check file access or open one at a time.');
  }
}

async function launchAndroidViewer(entry: Entry, mime: string, chooser: boolean): Promise<boolean> {
  if (Platform.OS !== 'android' || !storageAccess?.openFile) return false;
  const uri = await androidContentUri(entry);
  let launched = await storageAccess.openFile(uri, mime, chooser, entry.name);
  if (launched === 'offer-vlc') {
    await offerVlcSetup();
    launched = await storageAccess.openFile(uri, mime, chooser, entry.name);
  }
  if (launched === 'cannot-grant' && !isSandboxLocation(entry) && !isRootEntry(entry)) {
    // A document provider can allow reading while prohibiting forwarding its URI.
    const staged = new File(await uriForSharing(entry));
    launched = await storageAccess.openFile(staged.contentUri, mime, chooser, entry.name);
  }
  if (launched === 'cannot-grant') throw new Error(`Could not give the viewer read access to ${entry.name}.`);
  if (launched === 'no-handler') throw new Error(`No installed app can open ${entry.name}.`);
  return true;
}

export async function openDefaultApp(entry: Entry, detectedMime?: string): Promise<void> {
  requireReadableFile(entry);
  const mimeType = detectedMime ?? openingMime(entry);
  if (await launchAndroidViewer(entry, mimeType, false)) return;
  const uri = await uriForSharing(entry);
  if (Platform.OS === 'ios' && await storageAccess?.openIn?.(uri, mimeType)) return;
  const target = new File(uri);
  if (!await target.canPreview({ mimeType })) {
    throw new Error(`No installed app can open ${entry.name}.`);
  }
  await target.preview({ title: entry.name, mimeType });
}

export async function openSystemVideo(entry: Entry): Promise<void> {
  if (Platform.OS !== 'ios') return openDefaultApp(entry);
  requireReadableFile(entry);
  const target = file(entry);
  const mimeType = openingMime(entry);
  if (await target.canPreview({ mimeType })) {
    await target.preview({ title: entry.name, mimeType });
    return;
  }
  // For codecs Quick Look cannot handle, offer the installed players.
  await openEntryIn(entry);
}

export async function openEntryIn(entry: Entry): Promise<void> {
  requireReadableFile(entry);
  const mime = openingMime(entry);
  if (await launchAndroidViewer(entry, mime, true)) return;
  const uri = await uriForSharing(entry);
  if (Platform.OS === 'ios' && await storageAccess?.openIn?.(uri, mime)) return;
  await shareAsync(uri, { mimeType: mime, dialogTitle: 'Open in' });
}

type StateRecord<T> = { revision: number; value: T };
let stateWrites: Promise<void> = Promise.resolve();

function stateFiles(): File[] {
  const state = new Directory(Paths.document, '.yhwh');
  state.create({ idempotent: true, intermediates: true });
  return [new File(state, 'state-0.json'), new File(state, 'state-1.json')];
}

async function readStateFile<T>(file: File): Promise<StateRecord<T> | undefined> {
  if (!file.exists) return undefined;
  try {
    const record = JSON.parse(await file.text()) as StateRecord<T>;
    if (Number.isSafeInteger(record.revision) && record.revision >= 0 && 'value' in record) return record;
  } catch {
    // A write interrupted by app termination leaves the other slot readable.
  }
  return undefined;
}

export async function loadState<T>(fallback: T): Promise<T> {
  await stateWrites;
  const records = await Promise.all(stateFiles().map(readStateFile<T>));
  const latest = records.reduce<StateRecord<T> | undefined>(
    (current, record) => record && (!current || record.revision > current.revision) ? record : current,
    undefined,
  );
  return latest ? latest.value : fallback;
}

export function saveState<T>(state: T): Promise<void> {
  const value = JSON.stringify(state);
  const write = stateWrites.then(async () => {
    const slots = stateFiles();
    const records = await Promise.all(slots.map(readStateFile));
    const revision = Math.max(-1, ...records.map(record => record?.revision ?? -1)) + 1;
    await slots[revision % slots.length].write(`{"revision":${revision},"value":${value}}`);
  });
  stateWrites = write.catch(() => {});
  return write;
}
