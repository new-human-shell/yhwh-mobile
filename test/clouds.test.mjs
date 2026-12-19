import test from 'node:test';
import assert from 'node:assert/strict';
import { cloudAddress, parseFolder, webdav } from '../src/webdav.ts';
import { reconcile } from '../src/sync.mjs';

const account = { url: 'https://cloud.example/dav/main/', user: 'κόσμος' };

function row(href, rev = '', status = '200 OK') {
  return '<D:response><D:href>' + href + '</D:href><D:propstat><D:prop>' +
    (rev ? '<D:resourcetype/><D:getetag>' + rev + '</D:getetag><D:getcontentlength>5</D:getcontentlength>' :
      '<D:resourcetype><D:collection/></D:resourcetype>') +
    '</D:prop><D:status>HTTP/1.1 ' + status + '</D:status></D:propstat></D:response>';
}
const listing = (...rows) => '<D:multistatus xmlns:D="DAV:">' + rows.join('') + '</D:multistatus>';
const root = row('/dav/main/');

test('domain defaults to /dav/ and custom collections keep escaped names', () => {
  assert.equal(cloudAddress('example.org'), 'https://example.org/dav/');
  assert.equal(cloudAddress('https://example.org:444/dav/My%20notes'), 'https://example.org:444/dav/My%20notes/');
  for (const bad of ['http://example.org', 'https://user:pass@cloud', 'https://example.org/?x=y',
    'https://cloud/#frag', 'https://example.org/dav/name%2Fsub', 'https://example.org/dav/.git/']) {
    assert.throws(() => cloudAddress(bad));
  }
});

test('DAV list distinguishes folders, UTF-8 names, literal plus, and XML-encoded ETags', () => {
  const rows = parseFolder(listing(root, row('https://cloud.example/dav/main/Child/'),
    row('Field%20notes%20%CE%B2+%23.md', '&quot;rev&quot;')), account.url, 'main');
  assert.deepEqual(rows, [
    { name: 'Child', path: 'main/Child', folder: true, rev: '', size: undefined },
    { name: 'Field notes β+#.md', path: 'main/Field notes β+#.md', folder: false, size: 5, rev: '"rev"' },
  ]);
});

test('partial, duplicate, unsafe and cross-origin listings cannot be mistaken for deletions', () => {
  for (const xml of [
    listing(), listing(root, root), '<html/>', listing(root).slice(0, -6), listing(root, row('other/', '', '403 Forbidden')),
    ...['https://evil.example/dav/main/file', '/dav/other/', 'a%2Fb', 'a%5Cb', '%2E%2E/file',
      'a/b', '%2Egit/config', 'a%00b'].map(href => listing(root, row(href, '"rev"'))),
  ]) assert.throws(() => parseFolder(xml, account.url));
});

test('use one-depth folder discovery, preconditions on writes and deletes, and refuse redirects', async () => {
  const calls = [];
  const dav = webdav(account, 'Pàss', undefined, async (address, options) => {
    const { method, headers, body } = options;
    const path = address.slice(account.url.length);
    assert.ok(address.startsWith(account.url));
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    assert.equal(headers.Authorization, 'Basic ' + Buffer.from('κόσμος:Pàss').toString('base64'));
    calls.push([method, path, headers['If-Match'] ?? headers['If-None-Match']]);
    if (method === 'PROPFIND') {
      assert.equal(headers.Depth, '1');
      return new Response(path === '' ? listing(root, row('Child/'))
        : listing(row('/dav/main/Child/'), row('/dav/main/Child/Text.md', '"a"')), { status: 207 });
    }
    if (method === 'GET') return new Response('Hello', { headers: { ETag: '"a"', 'Content-Length': '5' } });
    if (method === 'MKCOL') return new Response(null, { status: 201 });
    if (method === 'PUT') {
      assert.deepEqual(body, new TextEncoder().encode('Hello'));
      return new Response(null, { status: 204, headers: { ETag: '"b"' } });
    }
    if (method === 'HEAD') return new Response(null, { status: 404 });
    return new Response(null, { status: 204 });
  });
  assert.deepEqual(await dav.scan(), [{ path: 'Child/Text.md', rev: '"a"' }]);
  const data = await dav.get('Child/Text.md', '"a"');
  assert.equal(await dav.put('Child/Text.md', data, '"a"'), '"b"');
  assert.equal(await dav.put('Archive/A#.md', data, null), '"b"');
  await dav.remove('Child/Text.md', '"b"');
  await dav.confirmMissing('Child/Text.md');
  assert.deepEqual(calls, [
    ['PROPFIND', '', undefined], ['PROPFIND', 'Child/', undefined], ['GET', 'Child/Text.md', '"a"'],
    ['PUT', 'Child/Text.md', '"a"'], ['MKCOL', 'Archive/', undefined], ['PUT', 'Archive/A%23.md', '*'],
    ['DELETE', 'Child/Text.md', '"b"'], ['HEAD', 'Child/Text.md', undefined],
  ]);
});

test('missing or changed ETags and transport failures stop a transfer', async () => {
  const make = (status, tag) => webdav(account, 'secret', undefined, async () =>
    new Response('data', { status, headers: { ETag: tag } }));
  await assert.rejects(make(200, '"b"').get('note', '"a"'), /changed/);
  await assert.rejects(make(200, '').put('note', Uint8Array.of(1), null), /strong ETags/);
  await assert.rejects(make(412, '').remove('note', '"a"'), /changed/);
  await assert.rejects(make(401, '').list(), /Sign in/);
  await assert.rejects(make(200, '').confirmMissing('note'), /HTTP 200/);
  await assert.rejects(make(207, '').get('note', 'W/"weak"'), /strong ETags/);
});

test('offline edits survive restart, conflict copies precede replacement, deletes run last', async () => {
  const local = new Map([['note', 'draft'], ['new', 'local'], ['lost', 'same']]);
  const remote = new Map([['note', '"edit"'], ['readme', '"server"'], ['gone', '"old"']]);
  let state = {
    note: { local: 'base', remote: '"base"' }, lost: { local: 'same', remote: '"old"' },
    gone: { local: 'old', remote: '"old"' },
  };
  const events = [];
  let offline = true;
  const list = map => Array.from(map, ([path, rev]) => ({ path, rev }));
  const call = async (action, args) => {
    const { path } = args;
    if (action === 'localList') return list(local);
    if (action === 'remoteList') {
      if (offline) throw Error('offline');
      return list(remote);
    }
    if (action === 'getState') return state;
    if (action === 'putState') { state = JSON.parse(JSON.stringify(args.state)); return; }
    events.push(action);
    if (action === 'duplicate') local.set(args.copy, local.get(path));
    else if (action === 'trash') local.delete(path);
    else if (action === 'deleteRemote') remote.delete(path);
    else {
      if (action === 'upload') remote.set(path, JSON.stringify(local.get(path)));
      if (action === 'download') local.set(path, JSON.parse(remote.get(path)));
      return { local: local.get(path), remote: remote.get(path) };
    }
  };
  await assert.rejects(reconcile(call), /offline/);
  assert.deepEqual(events, []);
  offline = false;
  const result = await reconcile(call);
  assert.equal(result.conflicts, 1);
  assert.deepEqual(events.slice(0, 2), ['duplicate', 'download']);
  assert.deepEqual(events.slice(-2), ['trash', 'deleteRemote']);
  assert.equal(local.get('note'), 'edit');
  assert.equal(local.get('readme'), 'server');
  assert.equal(remote.get('new'), '"local"');
  const copy = [...local.keys()].find(name => name.includes('conflict'));
  assert.equal(local.get(copy), 'draft');
  await reconcile(call);
  assert.equal(remote.get(copy), '"draft"');
  assert.equal((await reconcile(call)).total, 0);
});
