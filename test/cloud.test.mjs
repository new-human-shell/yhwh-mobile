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
