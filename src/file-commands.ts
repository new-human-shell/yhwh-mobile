import type { Entry } from './files';

export type FileCommand = {
  id: string;
  name: string;
  transfer: 'move' | 'copy';
  pattern: string;
  source: Entry;
  destination: Entry;
};

export function planCommand(source: Entry[], destination: Entry[], matches: (name: string) => boolean) {
  const taken = new Set(destination.map(entry => entry.name));
  const files: Entry[] = [];
  let skipped = 0;
  for (const entry of source) {
    if (entry.folder || entry.symlink || entry.regular === false || !matches(entry.name)) continue;
    if (taken.has(entry.name)) {
      skipped++;
    } else {
      files.push(entry);
      taken.add(entry.name);
    }
  }
  return { files, skipped };
}

// Do not include files added after the preview, or act on a changed selection.
export function checkPreview(preview: Entry[], available: Entry[]) {
  const fresh = new Map(available.map(file => [file.id, file]));
  return preview.map(before => {
    const file = fresh.get(before.id);
    if (!file || file.name !== before.name || file.size !== before.size || file.modified !== before.modified) {
      throw new Error(before.name + ' changed or is no longer available. Run the command again.');
    }
    return file;
  });
}
