import assert from 'node:assert/strict';
import test from 'node:test';
import { appendEntries, entryMatcher, nameMatcher, resolveView } from '../src/file-views.ts';

const folder = { id: 'root', name: 'Root', folder: true, parent: null };
const file = (name, mime = 'video/mp4', parent = folder) =>
  ({ id: parent.id + '/' + name, name, mime, parent, folder: false });
const dir = name => ({ ...file(name, 'inode/directory'), folder: true });
const sub = dir('Clips');
const a = file('A.mp4');
const b = file('B.mp4');
const c = file('A.mp4', 'video/mp4', sub);
const image = file('cover.jpg', 'image/jpeg');
const folderView = { kind: 'folder', folder, recursive: false, mode: 'text', pattern: '', filter: 'all' };
const options = {
  resolve: async item => item,
  list: async item => item.id === folder.id ? [a, image, sub] : [c],
  showHidden: false,
  isVideo: item => item.mime.startsWith('video/'),
  isImage: item => item.mime.startsWith('image/'),
};

test('text is literal, globs match basenames, regex errors are readable and blank views include everything', () => {
  assert.ok(nameMatcher('text', '[1]*')('Intro [1]*.mp4'));
  assert.ok(!nameMatcher('text', '[1]*')('Intro 1.mp4'));
  assert.ok(nameMatcher('text', '.Mp4')('A.mp4.bak'));
  assert.ok(!nameMatcher('glob', '.Mp4')('A.mp4'));
  assert.ok(nameMatcher('glob', '**/[ab].mP?')('A.mp4'));
  assert.ok(nameMatcher('regex', '^A\\.(mov|mp4)$')('a.MOV'));
  assert.throws(() => nameMatcher('regex', '['), /Invalid regular expression/);
  for (const mode of ['text', 'glob', 'regex']) assert.ok(nameMatcher(mode, '')('anything'));
});

test('folder views list regular files only, re-read the folder and recurse on demand', async () => {
  let files = [a, sub, image, { ...b, regular: false }, { ...c, symlink: true }];
  const dynamic = { ...options, list: async item => item.id === folder.id ? files : [c] };
  const open = source => resolveView({ ...folderView, ...source }, dynamic).then(result => result.entries);
  assert.deepEqual(await open(), [a, image]);
  files = [b, image, sub];
  assert.deepEqual(await open({ filter: 'video' }), [b]);
  assert.deepEqual(await open({ filter: 'image' }), [image]);
  assert.deepEqual(await open({ recursive: true, pattern: '*.MP4', mode: 'glob' }), [b, c]);
  assert.deepEqual(await open({ recursive: true, filter: 'video', pattern: 'a.' }), [c]);
  const audio = entryMatcher({ ...folderView, filter: 'audio' }, options);
  assert.ok(audio(file('Recording', 'audio/aac')));
  assert.ok(audio(file('song.FLAC', 'application/octet-stream')));
  assert.ok(!audio(a));
});

test('a live view has no search preview cutoff and never follows nested links or cycles', async () => {
  const many = Array.from({ length: 1002 }, (_, i) => file(i + '.mp4'));
  const calls = [];
  const list = async item => {
    calls.push(item.name);
    return item === folder ? [folder, sub, sub, { ...dir('Elsewhere'), symlink: true }, ...many] : [a];
  };
  const result = await resolveView({ ...folderView, recursive: true }, { ...options, list });
  assert.deepEqual(calls, ['Root', 'Clips']);
  assert.deepEqual(result.entries, [...many, a]);
});

test('snapshots survive serialization, append only new files in order and do not enumerate siblings', async () => {
  const entries = appendEntries([b, a], [a, sub, c, { ...b }, { ...image, regular: false }]);
  assert.deepEqual(entries, [b, a, c]);
  const source = JSON.parse(JSON.stringify({ kind: 'list', entries }));
  const result = await resolveView(source, {
    ...options,
    list: async () => assert.fail('list views must not expand'),
    resolve: async entry => {
      if (entry.id === a.id) throw Error('File was moved.');
      return entry;
    },
  });
  assert.deepEqual(result.entries, [b, c]);
  assert.match(result.warnings.join(' '), /A.mp4.*moved/);
  assert.deepEqual(source.entries, entries);
});

test('hidden descendants respect browser settings for both lists and live views', async () => {
  const privateFolder = dir('.private');
  const hidden = file('.hidden.mp4');
  const nested = file('clip.mp4', 'video/mp4', privateFolder);
  const list = async item => item === folder ? [a, hidden, privateFolder] : [nested];
  for (const source of [{ ...folderView, recursive: true }, { kind: 'list', entries: [a, hidden, nested] }]) {
    assert.deepEqual((await resolveView(source, { ...options, list })).entries, [a]);
    assert.deepEqual((await resolveView(source, { ...options, list, showHidden: true })).entries, [a, hidden, nested]);
  }
});

test('inaccessible subfolders produce a warning, whereas an unavailable root prevents opening', async () => {
  const list = async item => {
    if (item === folder) return [a, sub];
    throw Error('Access denied.');
  };
  const result = await resolveView({ ...folderView, recursive: true }, { ...options, list });
  assert.deepEqual(result.entries, [a]);
  assert.match(result.warnings.join(' '), /Clips.*Access denied/);
  await assert.rejects(resolveView({ ...folderView, folder: sub }, { ...options, list }), /Access denied/);
});

test('cancelled live and saved lookups discard partial results', async () => {
  for (const source of [{ ...folderView, recursive: true }, { kind: 'list', entries: [a, b] }]) {
    const abort = new AbortController();
    const result = await resolveView(source, {
      ...options, signal: abort.signal,
      resolve: async item => { if (item === b) abort.abort(); return item; },
      list: async item => { if (item === sub) abort.abort(); return options.list(item); },
    });
    assert.deepEqual(result, { entries: [], warnings: [] });
  }
});

test('cancelled root failures are ignored and changed folders or links cannot expand a saved view', async () => {
  const controller = new AbortController();
  const result = await resolveView(folderView, {
    ...options,
    signal: controller.signal,
    resolve: async () => { controller.abort(); throw Error('No longer available.'); },
  });
  assert.deepEqual(result, { entries: [], warnings: [] });
  for (const changed of [a, { ...folder, symlink: true }, dir('.hidden')]) {
    await assert.rejects(resolveView(folderView, {
      ...options, resolve: async () => changed, list: async () => assert.fail('unexpected list'),
    }), /folder/);
  }
  const changed = await resolveView({ kind: 'list', entries: [a] }, { ...options, resolve: async () => sub });
  assert.deepEqual(changed.entries, []);
  assert.match(changed.warnings[0], /regular file/);
});
