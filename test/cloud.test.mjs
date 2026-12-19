import test from 'node:test';
import assert from 'node:assert/strict';
import { children, cloudUrl, publishingFolder } from '../src/cloud-listing.ts';
import { sync } from '../src/cloud-sync.mjs';

const xml = rows => '<D:multistatus xmlns:D="DAV:">' + rows.map(path =>
  '<D:response><D:href>' + path + '</D:href><D:propstat><D:prop><D:resourcetype>' +
  (path.endsWith('/') ? '<D:collection/>' : '') + '</D:resourcetype></D:prop>' +
  '<D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>').join('') + '</D:multistatus>';
const url = cloudUrl('yhwhs.cloud');
test('A bare server opens /dav/ and returns only children', () => {
  assert.equal(url, 'https://yhwhs.cloud/dav/');
  assert.deepEqual(children(xml(['/dav/', '/dav/a%20b/', '/dav/.git/', '/dav/a%20b/x.md']), url),
    [{ name: 'a b', folder: true, path: 'a b/' }]);
  assert.throws(() => cloudUrl('http://notes.example/'));
  assert.throws(() => cloudUrl('https://user:pass@notes.example/'));
  assert.throws(() => children(xml(['/dav/', 'https://elsewhere.example/dav/x']), url));
  assert.throws(() => children(xml(['/dav/']) + 'broken', url));
});
test('A publishing folder requires a warning even when the path is encoded', () => {
  assert.equal(publishingFolder(cloudUrl('yhwhs.cloud/dav/docs')), true);
  assert.equal(publishingFolder(cloudUrl('yhwhs.cloud/dav/%64ocs/other/')), true);
  assert.equal(publishingFolder(cloudUrl('yhwhs.cloud/dav/docs-private/')), false);
  assert.throws(() => cloudUrl('yhwhs.cloud/dav%2fdocs/'));
  assert.throws(() => cloudUrl('yhwhs.cloud/dav/%ff'));
});
test('Working remotely and locally preserves the other revision before replacing it', async () => {
  const file = {path:'note.md',size:5,mtime:2};
  const state = {'/note.md':{...file,mtime:1,etag:'"a"'}};
  const actions = [];
  const request = async (action,args) => {
    if(action==='list') return [file];
    if(action==='read') return 'mine';
    actions.push(args);
    return { status:200, data:'theirs', etag:'"c"' };
  };
  await sync(request,state,{url,decode:x=>x,parse:()=>[
    {path:'/dav/',directory:true}, {path:'/dav/note.md',directory:false,etag:'"b"'}]});
  assert.match(actions.at(-2).download,/cloud conflict/);
  assert.equal(actions.at(-1).headers['If-Match'],'"b"');
  assert.equal(state['/note.md'].etag,'"c"');
});

test('Missing local or remote files on mobile pause for confirmation without changing either copy', async () => {
  const file = { path:'local.md', size:20, mtime:2 };
  const state = {
    '/local.md': { ...file, etag:'"one"' },
    '/remote.md': { ...file, path:'remote.md', etag:'"two"' },
  };
  const operations = [];
  const request = async (method, args) => {
    if (method === 'list') return [file];
    if (args.method !== 'PROPFIND') operations.push(args.method ?? method);
    return {status:200};
  };
  const options = { url, maxDeletes:0, decode:x=>x, parse:()=>[
    {path:'/dav/', directory:true}, {path:'/dav/remote.md',directory:false,etag:'"two"'}] };
  await assert.rejects(sync(request,state,options),/Review 2 deletions/);
  assert.deepEqual(operations,[]);
  assert.equal(Object.keys(state).length,2);
  await sync(request,state,{ ...options, confirmDeletes:true });
  assert.deepEqual(operations,['remove','DELETE']);
  assert.deepEqual(state,{});
});

test('A failed upload remains pending until a new pass confirms the server revision', async () => {
  const note = {path:'a b.md', size:51, mtime:42};
  const state = {'/a b.md':{...note, size:10, mtime:10, etag:'"old"'}};
  const untouched = structuredClone(state);
  let online = false;
  const request = async (method, args) => {
    if (method === 'list') return [note];
    if (args.method === 'PROPFIND') return {status:207};
    assert.equal(args.method, 'PUT');
    assert.equal(args.upload, note.path);
    assert.equal(args.headers['If-Match'], '"old"');
    if (!online) throw Error('Offline');
    return {status:204, etag:'"saved"'};
  };
  const options = {url, maxDeletes:0, decode:x=>x, parse:()=>[
    {path:'/dav/',directory:true}, {path:'/dav/a b.md',directory:false,etag:'"old"'}]};
  await assert.rejects(sync(request,state,options), /Offline/);
  assert.deepEqual(state,untouched);
  online = true;
  await sync(request,state,options);
  assert.deepEqual(state['/a b.md'], {...note, etag:'"saved"'});
});

test('A partial listing cannot trigger a deletion even when deletion review was approved', async () => {
  const note = {path:'local.md',size:12,mtime:8};
  const state = {'/local.md':{...note,etag:'"old"'}};
  const messages = [];
  await assert.rejects(sync(async (method,args) => {
    messages.push(args.method ?? method);
    return method === 'list' ? [note] : {status:207};
  }, state, {url, parse:()=>[], decode:x=>x, confirmDeletes:true}),/Incomplete listing/);
  assert.deepEqual(messages,['list','PROPFIND']);
  assert.equal(state['/local.md'].etag,'"old"');
});

import { dirtyEntries, queueSync, syncInBackground, reviewDeletes, pendingDeletes } from '../src/cloud-jobs.ts';

test('A scheduled wake reloads paired folders, respects Samuel mode and isolates offline accounts', async () => {
  const settings = {preferences:{samuel:false},clouds:[
    {id:'offline',folder:{}}, {id:'browse only'}, {id:'online',folder:{}}
  ]};
  const controller = new AbortController();
  const attempted = [];
  const run = async cloud => {
    attempted.push(cloud.id);
    if (cloud.id === 'offline') throw Error('Offline');
  };
  await syncInBackground({...settings,preferences:{samuel:true}},controller.signal,run);
  await syncInBackground({clouds:settings.clouds},controller.signal,run);
  assert.deepEqual(attempted,[]);
  assert.equal(await syncInBackground(settings,controller.signal,run),false);
  assert.deepEqual(attempted,['offline','online']);
  controller.abort();
  await syncInBackground(settings,controller.signal,run);
  assert.equal(attempted.length,2);
});

test('Resume waits for the suspended worker on the same cloud, even after a failed transfer', async () => {
  const events = [];
  let release;
  const gate = new Promise(resolve=>{ release = resolve; });
  const first = queueSync('one', async () => {
    events.push('worker');
    await gate;
    throw Error('network lost');
  });
  const next = queueSync('one', async () => {events.push('resume');});
  await queueSync('two', async () => {events.push('another account');});
  assert.deepEqual(events,['worker','another account']);
  release();
  await assert.rejects(first,/network lost/);
  await next;
  assert.equal(events.at(-1),'resume');
});

test('Deletion approval covers the exact revisions and destination the user reviewed', () => {
  const cloud = {id:'review',binding:'first'};
  const files = [{path:'a.md',etag:'"v1"'},{path:'b.jpg',file:{size:31,mtime:1}}];
  assert.equal(reviewDeletes(cloud,false)(files),false);
  assert.match(pendingDeletes(cloud),/Delete remotely: a.md\nLocal trash: b.jpg/);
  const approve=reviewDeletes(cloud,true);
  assert.equal(approve([{path:'a.md',etag:'"v2"'},files[1]]),false);
  assert.equal(approve([{path:'other.md',etag:'"v1"'},files[1]]),false);
  reviewDeletes(cloud,false)(files);
  assert.equal(reviewDeletes({...cloud,binding:'second'},true)(files),false);
  reviewDeletes(cloud,false)(files);
  assert.equal(reviewDeletes(cloud,true)([...files].reverse()),true);
  assert.equal(pendingDeletes(cloud),'');
});

test('Opening a synced folder after closing a tab keeps only the remaining unsaved drafts busy', () => {
  const tabs = {
    Browse: undefined,
    Places: { entry: 'draft.md', original: 'before', draft: 'after' },
    Recent: { entry: 'saved.md', original: 'saved', draft: 'saved' },
  };
  assert.deepEqual(dirtyEntries(Object.values(tabs)), ['draft.md']);
  assert.deepEqual(dirtyEntries([undefined]), []);
});
