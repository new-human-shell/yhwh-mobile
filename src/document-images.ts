import {
  entryRoot, isImage, listEntries, openDevicePath, resolveEntry, resolveFolderPath, stageFile, type Entry,
} from './files';
import type { ImageEnvironment } from '../modules/yhwh-storage-access/src/YhwhStorageAccessModule';

export type { ImageEnvironment };
export type ImageLocation = {
  cwd?: Entry;
  home?: Entry;
  grants?: readonly Entry[];
  directPaths: boolean;
  elevated: boolean;
};
type SearchLocation = { path: string; recursive: boolean };

const list = (value: string | undefined) => value?.split(':').filter(Boolean) ?? [];
const join = (root: string, name: string) => root.replace(/\/$/, '') + '/' + name;

export function entryPath(entry: Entry | null | undefined): string | undefined {
  const match = /^(?:file|yhwh-root):\/\/(\/.*)$/.exec(entry?.uri ?? '');
  return match ? decodeURIComponent(match[1]) : undefined;
}

function expandPath(path: string, { cwd, home }: ImageLocation): string {
  const cwdPath = entryPath(cwd);
  const homePath = entryPath(home);
  return path.replace(/^\$(?:PWD|\{PWD\})(?=\/|$)/, match => cwdPath ?? match)
    .replace(/^~(?=\/|$)/, match => homePath ?? match);
}

export async function lookupFolder(path: string, location: ImageLocation): Promise<Entry | undefined> {
  const { cwd, home, directPaths, elevated } = location;
  try {
    if (path === '~' || path.startsWith('~/')) {
      return home && await resolveFolderPath(home, path.slice(2));
    }
    const expanded = expandPath(path, location);
    if (/^\$(?:PWD|\{PWD\})(?:\/|$)/.test(expanded)) {
      return cwd && await resolveFolderPath(cwd, expanded.replace(/^\$(?:PWD|\{PWD\})\/?/, ''));
    }
    if (!expanded.startsWith('/')) return cwd && await resolveFolderPath(cwd, expanded);
    if (directPaths) {
      const entry = await openDevicePath(expanded, elevated).catch(() => undefined);
      if (entry?.folder) return entry;
    }
    const grants = [cwd && entryRoot(cwd), home && entryRoot(home), home, ...(location.grants ?? []).map(entryRoot)]
      .flatMap(entry => {
        const base = entryPath(entry)?.replace(/\/$/, '');
        return entry && base !== undefined && (expanded === base || expanded.startsWith(base + '/'))
          ? [{ entry, base }] : [];
      })
      .sort((left, right) => right.base.length - left.base.length);
    const grant = grants[0];
    if (grant) {
      const root = grant.entry.bookmark ? await resolveEntry(grant.entry) : grant.entry;
      const entry = await resolveFolderPath(root, expanded.slice(grant.base.length).replace(/^\//, ''));
      return entry.folder ? entry : undefined;
    }
  } catch {
    return undefined;
  }
}

function searchLocations(env: ImageEnvironment, location: ImageLocation): SearchLocation[] {
  const prefixes = [env.PREFIX, ...list(env.PREFIXES)].filter((value): value is string => !!value);
  const recursive = (env.IMAGE_PATH_IS_RECURSIVE ?? '1').length > 0;
  const configured = list(env.IMAGE_PATH).flatMap(path => {
    const expanded = expandPath(path, location);
    if (expanded.startsWith('/') || /^(?:~|\$PWD|\$\{PWD\})(?:\/|$)/.test(expanded) || !prefixes.length) {
      return [{ path: expanded, recursive }];
    }
    return prefixes.map(prefix => ({ path: join(prefix, expanded), recursive }));
  });
  if (env.IMAGE_PATH === undefined && env.PREFIX) configured.push({ path: join(env.PREFIX, 'etc'), recursive: true });
  return configured.concat(list(env.PREFIXES).map(prefix => ({ path: join(prefix, 'etc'), recursive: true })));
}

export function documentImageResolver(document: Entry, env: ImageEnvironment, location: ImageLocation) {
  const listings = new Map<string, Promise<Entry[]>>();
  function children(folder: Entry) {
    let result = listings.get(folder.id);
    if (!result) {
      result = listEntries(folder).catch(() => []);
      listings.set(folder.id, result);
    }
    return result;
  }

  async function find(folder: Entry, parts: string[]): Promise<Entry | undefined> {
    let current: Entry | undefined = folder;
    for (const part of parts) {
      if (!current?.folder) return;
      if (part === '..') current = current.parent ?? undefined;
      else if (part !== '.') current = (await children(current)).find(child => child.name === part);
    }
    return current && isImage(current) ? current : undefined;
  }

  async function findBelow(folder: Entry, name: string, recursive: boolean) {
    const pending = [folder];
    const visited = new Set<string>();
    for (let current = pending.pop(); current; current = pending.pop()) {
      if (visited.has(current.id)) continue;
      visited.add(current.id);
      const entries = await children(current);
      const image = entries.find(entry => entry.name === name && isImage(entry));
      if (image) return image;
      if (recursive) {
        const folders = entries.filter(entry => entry.folder && !entry.symlink)
          .sort((left, right) => left.name < right.name ? 1 : left.name > right.name ? -1 : 0);
        for (const child of folders) pending.push(child);
      }
    }
  }

  const roots = new Map<string, Promise<Entry | undefined>>();
  const locations = searchLocations(env, location);
  return async (target: string): Promise<Entry | undefined> => {
    if (!target || target.includes('\0')) return;
    const parts = target.split('/').filter(Boolean);
    const name = parts.at(-1);
    if (!name || name === '.' || name === '..') return;
    if (target.startsWith('/')) {
      const parent = await lookupFolder('/' + parts.slice(0, -1).join('/'), location);
      return parent && await find(parent, [name]);
    }
    if (document.parent) {
      const direct = await find(document.parent, parts);
      if (direct) return direct;
    }
    for (const { path, recursive } of locations) {
      let root = roots.get(path);
      if (!root) {
        root = lookupFolder(path, location);
        roots.set(path, root);
      }
      const folder = await root;
      if (!folder) continue;
      const nested = parts.length > 1 && !parts.includes('..') ? await find(folder, parts) : undefined;
      const found = nested ?? await findBelow(folder, name, recursive);
      if (found) return found;
    }
  };
}

export async function prepareDocumentImage(entry: Entry) {
  // The image decoder cannot read a privileged URI and some providers don't
  // share a read grant with it. Use the app's existing temporary-file path.
  if (entry.uri.startsWith('file://')) return { uri: entry.uri, dispose: () => {} };
  const { file, dispose } = await stageFile(entry);
  return { uri: file.uri, dispose };
}
