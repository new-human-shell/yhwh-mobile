import type { Entry } from './files';
import { searchEntries } from './file-search.ts';
import { nameMatcher, type MatchMode } from './glob.ts';
import { filesOnly } from './open-files.ts';

export { nameMatcher, type MatchMode };
export type TypeFilter = 'all' | 'video' | 'image' | 'audio';
export type ListSource = { kind: 'list'; entries: Entry[] };
export type FolderSource = {
  kind: 'folder'; folder: Entry; recursive: boolean;
  mode: MatchMode; pattern: string; filter: TypeFilter;
};
export type ViewSource = ListSource | FolderSource;
export type FileView = { id: string; name: string; source: ViewSource };

type MediaChecks = { isVideo: (entry: Entry) => boolean; isImage: (entry: Entry) => boolean };
type ViewOptions = MediaChecks & {
  resolve: (entry: Entry) => Promise<Entry>;
  list: (folder: Entry) => Promise<Entry[]>;
  showHidden: boolean;
  signal?: AbortSignal;
};

export function visible(entry: Entry, includeHidden: boolean) {
  if (includeHidden) return true;
  for (let item: Entry | null = entry; item; item = item.parent) {
    if (item.name.startsWith('.')) return false;
  }
  return true;
}

export function isAudio(entry: Entry) {
  return !entry.folder && entry.regular !== false && (
    /^audio\//i.test(entry.mime) || /\.(aac|aiff?|amr|flac|m4a|m4b|mp3|oga|ogg|opus|wav|wma)$/i.test(entry.name)
  );
}

export function entryMatcher(source: FolderSource, { isVideo, isImage }: MediaChecks) {
  const matches = nameMatcher(source.mode, source.pattern);
  const checkType = { video: isVideo, image: isImage, audio: isAudio, all: () => true }[source.filter];
  return (entry: Entry) => !entry.folder && !entry.symlink && entry.regular !== false &&
    checkType(entry) && matches(entry.name);
}

// Keep the first occurrence, including the order of an explicitly saved list.
// The same filename in two different folders represents two different files.
export function appendEntries(existing: Entry[], additions: Entry[]) {
  return filesOnly(existing.concat(additions));
}

export async function resolveView(source: ViewSource, options: ViewOptions): Promise<{ entries: Entry[]; warnings: string[] }> {
  const { resolve, list, showHidden, signal } = options;
  const cancelled = { entries: [], warnings: [] };
  if (signal?.aborted) return cancelled;
  const warnings: string[] = [];
  let skipped = 0;
  // Bound the error text even if an entire storage grant has expired.
  function unavailable(entry: Entry, error: unknown) {
    if (++skipped <= 3) warnings.push(`Skipped ${entry.name} — ${error instanceof Error ? error.message : String(error)}`);
  }

  let entries: Entry[] = [];
  if (source.kind === 'folder') {
    const matches = entryMatcher(source, options);
    let folder: Entry;
    try {
      folder = await resolve(source.folder);
    } catch (error) {
      if (signal?.aborted) return cancelled;
      throw error;
    }
    if (signal?.aborted) return cancelled;
    if (!folder.folder || folder.symlink) throw new Error(`Choose a folder to scan. ${folder.name} is a file or a link.`);
    if (!visible(folder, showHidden)) throw new Error('Turn on Hidden files to open this folder.');
    const result = await searchEntries(folder, (_, item) => matches(item), list, {
      recursive: source.recursive, showHidden, signal, onSkip: unavailable,
      // A live view must include every match, even beyond the search screen's preview limit.
      limit: Infinity,
    });
    entries = result.items;
  } else {
    let hidden = 0;
    for (const saved of source.entries) {
      if (signal?.aborted) return cancelled;
      if (!visible(saved, showHidden)) {
        hidden++;
        continue;
      }
      try {
        const file = await resolve(saved);
        if (file.folder || file.regular === false) throw new Error('No longer a regular file.');
        if (visible(file, showHidden)) entries.push(file);
        else hidden++;
      } catch (error) {
        unavailable(saved, error);
      }
      if ((entries.length + skipped) % 32 === 0) await new Promise(done => setTimeout(done, 0));
    }
    if (hidden) warnings.push(`Turn on Hidden files to include ${hidden} hidden ${hidden === 1 ? 'file' : 'files'}.`);
  }
  if (signal?.aborted) return cancelled;
  if (skipped > 3) warnings.push(`Skipped ${skipped - 3} more.`);
  return { entries: filesOnly(entries), warnings };
}
