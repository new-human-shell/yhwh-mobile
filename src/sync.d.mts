export type Pair = { local: string; remote: string };
export type SyncState = Record<string, Pair>;
export type Progress = { done: number; total: number; path?: string; conflicts?: number };
export type SyncRequest =
  | ['localList' | 'remoteList' | 'getState', {}]
  | ['putState', { state: SyncState }]
  | ['trash' | 'deleteRemote' | 'upload' | 'download', { path: string; local: string | null; remote: string | null }]
  | ['duplicate', { path: string; local: string; copy: string }];
export function safePath(path: string): boolean;
export function reconcile(
  call: (...request: SyncRequest) => Promise<unknown>,
  onProgress?: (event: Progress) => void,
): Promise<Required<Omit<Progress, 'path'>>>;
