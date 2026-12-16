import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Text } from 'react-native';
import { folderSummary, type Entry, type FolderSummary } from './files';
import { colors } from './ui';

// Busy folders and remote providers can be slow. Only run two reads at once,
// and drop queued requests when their rows scroll out of view.
const pending = new Set<() => Promise<void>>();
let reading = 0;

function drain() {
  while (pending.size && reading < 2) {
    const task = pending.values().next().value!;
    pending.delete(task);
    reading++;
    void task().finally(() => { reading--; drain(); });
  }
}

// Share one directory read between the preview and the item count. A change of
// visibility or hidden-file preferences must also hide the previous cover immediately.
export function FolderDetails({ entry, visible, revision, showHidden, wantCover, children }: {
  entry: Entry; visible: boolean; revision: number; showHidden: boolean; wantCover: boolean;
  children: (count?: number | null, cover?: Entry) => ReactNode;
}) {
  const request = useMemo(() => ({ entry, visible, showHidden, wantCover }),
    [entry, visible, revision, showHidden, wantCover]);
  const [result, setResult] = useState<{ request: typeof request; summary: FolderSummary | null }>();
  useEffect(() => {
    if (!request.visible) return;
    let active = true;
    async function read() {
      const summary = await folderSummary(request.entry, request.showHidden, request.wantCover).catch(() => null);
      if (active) setResult({ request, summary });
    }
    pending.add(read);
    drain();
    return () => { active = false; pending.delete(read); };
  }, [request]);

  if (result?.request !== request) return children();
  return children(result.summary?.count ?? null, result.summary?.cover);
}

export function FolderCount({ count, parentName }: { count?: number | null; parentName?: string }) {
  const label = count === undefined ? '…' : count === null ? 'Unavailable' :
    count + (count === 1 ? ' item' : ' items');
  return <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12 }}>
    {parentName ? label + ' · ' + parentName : label}
  </Text>;
}
