import type { Entry } from './files';

export type BatchKind = 'videos' | 'images' | 'single' | 'choose' | 'empty';
export type OpenPlan = {
  kind: BatchKind;
  files: Entry[];
  videos: Entry[];
  images: Entry[];
  mime: string;
  types: string[];
};

export function filesOnly(items: Entry[]) {
  const seen = new Set<string>();
  return items.filter(item => {
    if (item.folder || item.regular === false || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

// Selection records tap order. Opening and saving follow the order on screen.
export function orderedSelection(contents: Entry[], selected: ReadonlySet<string>) {
  const items = contents.filter(item => selected.has(item.id));
  if (items.length !== selected.size) {
    throw new Error('Some selected items are no longer visible. Clear the selection and choose the files again.');
  }
  return items;
}

export function commonMime(types: string[]) {
  if (!types.length) return '*/*';
  if (types.length === 1) return types[0];
  const family = types[0].split('/')[0];
  return types.every(type => type.startsWith(family + '/')) ? family + '/*' : '*/*';
}

type MediaTests = { isVideo: (item: Entry) => boolean; isImage: (item: Entry) => boolean };

export function planOpen(items: Entry[], { isVideo, isImage }: MediaTests, systemVideo = false): OpenPlan {
  const files = filesOnly(items);
  const images = files.filter(isImage);
  const videos = files.filter(item => !isImage(item) && isVideo(item));
  const types = [...new Set(files.map(item => item.mime.split(';')[0].trim().toLowerCase() || 'application/octet-stream'))];
  // One explicit selection stays one item even if its parent has more media.
  const kind = !files.length ? 'empty'
    : images.length === files.length ? 'images'
    : videos.length === files.length && !systemVideo ? 'videos'
    : files.length === 1 ? 'single' : 'choose';
  return { kind, files, images, videos, types, mime: commonMime(types) };
}

export function explainChoice({ files, images, videos, types }: OpenPlan, ios: boolean) {
  const target = ios ? 'iOS Open In' : 'Android’s standard viewer';
  if (videos.length === files.length) {
    return `Your default is System viewer. ${target} opens one video at a time here. Play all ${files.length} in YHWH or choose one below.`;
  }
  const formats = types.slice(0, 3).join(', ') + (types.length > 3 ? ' and ' + (types.length - 3) + ' more' : '');
  if (images.length || videos.length || types.length > 1) {
    return `These files may need different apps (${formats}). ` +
      (images.length || videos.length ? 'Open a group in YHWH or pick one file below.' : 'Pick a file to open with its usual app.');
  }
  return `${files.length} files · ${formats}. YHWH opens one document at a time. ${target} also takes one file per open request. Pick one below.`;
}
