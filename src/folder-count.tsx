import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { countFolderItems, type Entry } from './files';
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

export function FolderCount({ entry, visible, revision, showHidden, parentName }: {
  entry: Entry; visible: boolean; revision: number; showHidden: boolean; parentName?: string;
}) {
  const [count, setCount] = useState<number | null>();
  useEffect(() => {
    setCount(undefined);
    if (!visible) return;
    let active = true;
    async function read() {
      const total = await countFolderItems(entry, showHidden).catch(() => null);
      if (active) setCount(total);
    }
    pending.add(read);
    drain();
    return () => { active = false; pending.delete(read); };
  }, [entry, visible, revision, showHidden]);

  const label = count === undefined ? '…' : count === null ? 'Unavailable' :
    count + (count === 1 ? ' item' : ' items');
  return <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12 }}>
    {parentName ? label + ' · ' + parentName : label}
  </Text>;
}
