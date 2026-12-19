// cd and ~/bin hide entries from other storage modes. Move only the visible
// entries, leaving everything else in its original slot in the saved list.
export function moveVisibleItem<T extends { id: string }>(
  all: T[], visible: readonly T[], from: number, to: number,
): T[] {
  if (from === to || !visible[from] || !visible[to]) return all;
  const ids = new Set(visible.map(entry => entry.id));
  const ordered = all.filter(entry => ids.has(entry.id));
  if (ordered.length !== visible.length || ordered.some((entry, i) => entry.id !== visible[i].id)) return all;
  const [moved] = ordered.splice(from, 1);
  ordered.splice(to, 0, moved);
  let index = 0;
  return all.map(entry => ids.has(entry.id) ? ordered[index++] : entry);
}
