// Settings is always reachable, even if the user removes every shortcut.
export const shortcuts = ['Browse', 'Places', 'Recent', 'new', 'search', 'file', 'folder', 'sort', 'refresh', 'layout', 'hidden', 'views'] as const;
export type Shortcut = typeof shortcuts[number];
export const defaultBar: Shortcut[] = ['Browse', 'Places', 'Recent', 'new'];

export function barItems(value: unknown): Shortcut[] {
  if (!Array.isArray(value)) return defaultBar;
  return [...new Set(value.filter((key): key is Shortcut => shortcuts.includes(key)))];
}

export function moveShortcut(items: Shortcut[], from: number, to: number) {
  if (from === to || !items[from] || !items[to]) return items;
  const result = items.slice();
  const [item] = result.splice(from, 1);
  result.splice(to, 0, item);
  return result;
}
