import type { Entry } from './files';

export type FolderSummary = { count: number; cover?: Entry };

// Providers need not return children in a stable order. Use the same name
// comparison as Android's directory stream so a refresh keeps the same cover.
export function summarizeChildren(
  children: Entry[], showHidden: boolean, previewable?: (child: Entry) => boolean,
): FolderSummary {
  const result: FolderSummary = { count: 0 };
  for (const child of children) {
    if (!showHidden && child.name.startsWith('.')) continue;
    result.count++;
    if (!previewable || child.folder || child.symlink || child.regular === false || child.size === 0) continue;
    if ((!result.cover || child.name < result.cover.name) && previewable(child)) result.cover = child;
  }
  return result;
}
