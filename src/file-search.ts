import type { Entry } from './files';

type SearchOptions = {
  recursive?: boolean;
  showHidden?: boolean;
  signal?: AbortSignal;
  onProgress?: (items: Entry[]) => void;
  onSkip?: (dir: Entry, error: unknown) => void;
  limit?: number;
};

export async function searchEntries(folder: Entry, matches: (name: string, item: Entry) => boolean, list: (dir: Entry) => Promise<Entry[]>, {
  recursive = true, showHidden = false, signal, onProgress, onSkip, limit = 1000,
}: SearchOptions = {}) {
  const items: Entry[] = [];
  const visited = new Set([folder.id]);
  let pending = [folder];
  let reported = 0;
  let lastUpdate = 0;
  let scanned = 0;
  let examined = 0;
  // Search breadth first. Limit results held for display, never the number of files examined.
  while (pending.length) {
    const level = pending;
    pending = [];
    for (const dir of level) {
      if (signal?.aborted) return { items: [] };
      let children: Entry[];
      try {
        children = await list(dir);
      } catch (error) {
        if (signal?.aborted) return { items: [] };
        if (dir === folder) throw error;
        onSkip?.(dir, error);
        continue;
      }
      if (signal?.aborted) return { items: [] };
      for (const child of children) {
        if (++examined % 4096 === 0) {
          await new Promise(resolve => setTimeout(resolve, 0));
          if (signal?.aborted) return { items: [] };
        }
        if (!showHidden && child.name.startsWith('.')) continue;
        if (matches(child.name, child)) {
          if (items.length === limit) return { items, limited: true };
          items.push(child);
        }
        if (recursive && child.folder && !child.symlink && !visited.has(child.id)) {
          visited.add(child.id);
          pending.push(child);
        }
      }
      const now = Date.now();
      if (onProgress && items.length > reported && now - lastUpdate >= 200) {
        onProgress(items.slice());
        reported = items.length;
        lastUpdate = now;
      }
      // Some providers list synchronously. Give input and cancellation a turn.
      if (++scanned % 16 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    }
  }
  return { items };
}
