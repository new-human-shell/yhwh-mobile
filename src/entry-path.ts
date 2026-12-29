import type { Entry } from './files';

export function entryPath(entry: Entry | null | undefined): string | undefined {
  const match = /^(?:file|yhwh-root):\/\/(\/.*)$/.exec(entry?.uri ?? '');
  if (!match) return undefined;
  try { return decodeURIComponent(match[1]); }
  catch { return undefined; }
}

// A provider may give us opaque identifiers instead of a filesystem path.
// Use its visible folder names, never a temporary file made for playback.
export function mediaPath(entry: Entry, remotePath?: string): string {
  if (remotePath) return remotePath;
  const local = entryPath(entry);
  if (local) return local;
  // Android document IDs include directories above the granted folder.
  const storage = /^com\.android\.externalstorage\.documents:([^:]+):(.+)$/.exec(entry.id);
  if (storage) return (storage[1] === 'primary' ? 'Phone storage' : storage[1]) + '/' + storage[2];
  const names: string[] = [];
  for (let item: Entry | null = entry; item; item = item.parent) names.unshift(item.name);
  return names.length > 1 ? names.join('/') : entry.uri;
}
