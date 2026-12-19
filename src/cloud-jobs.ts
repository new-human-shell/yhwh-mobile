import type { Cloud } from './cloud';
import type { Stat } from './cloud-sync.mjs';

// Closing a tab leaves an explicit undefined slot in the editor's map.
export function dirtyEntries<T>(tabs: Array<{ entry: T; original: string; draft: string } | undefined>) {
  return tabs.flatMap(doc => doc && doc.draft !== doc.original ? [doc.entry] : []);
}

type Settings = { preferences?: { samuel?: boolean }; clouds?: Cloud[] };

export async function syncInBackground(settings: Settings, signal: AbortSignal, run: (cloud: Cloud) => Promise<void>) {
  if (settings.preferences?.samuel !== false) return true;
  let success = true;
  for (const cloud of settings.clouds ?? []) {
    if (signal.aborted) return false;
    if (!cloud.folder) continue;
    try { await run(cloud); }
    catch { success = false; } // An offline account must not block the next one.
  }
  return success && !signal.aborted;
}

// A foreground resume and a scheduled wake can arrive together. Serialize
// passes for a particular account so each reads the last completed state.
const running = new Map<string, Promise<void>>();
export async function queueSync(id: string, run: () => Promise<void>) {
  const previous = running.get(id) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(run);
  running.set(id, next);
  try { await next; }
  finally { if (running.get(id) === next) running.delete(id); }
}

type Removal = { path: string; file?: Stat; etag?: string };
type Review = { binding?: string; names: string; snapshot: string };
const pending = new Map<string, Review>();

export function pendingDeletes(cloud: Cloud) {
  const review = pending.get(cloud.id);
  return review?.binding === cloud.binding ? review?.names ?? '' : '';
}

// Capture what the user saw at the time they pressed Apply. A delayed retry
// cannot extend approval to another file, revision, or local folder.
export function reviewDeletes(cloud: Cloud, confirm: boolean) {
  const approved = confirm ? pending.get(cloud.id) : undefined;
  return (items: Removal[]) => {
    const snapshot = JSON.stringify(items.map(({path, file, etag}) =>
      [path, etag, file?.size, file?.mtime]).sort(([a], [b]) => String(a).localeCompare(String(b))));
    if (approved && approved.binding === cloud.binding && snapshot === approved.snapshot) {
      pending.delete(cloud.id);
      return true;
    }
    const names = items.map(({file, path}) => (file ? 'Local trash: ' : 'Delete remotely: ') + path).join('\n');
    pending.set(cloud.id, { binding: cloud.binding, names, snapshot });
    return false;
  };
}
