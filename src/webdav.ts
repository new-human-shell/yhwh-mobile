import { DOMParser } from '@xmldom/xmldom';
import { fromByteArray } from 'base64-js';

export type CloudAccount = { url: string; user: string };
export type RemoteItem = { name: string; path: string; folder: boolean; rev: string; size?: number };
export const maxTransfer = 64 * 1024 * 1024;
const props = '<?xml version="1.0" encoding="utf-8"?>' +
  '<d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getetag/><d:getcontentlength/></d:prop></d:propfind>';

function invalidListing(): never {
  throw new Error('Incomplete WebDAV folder listing. No changes applied.');
}

function checkedName(name: string): string {
  if (!name || name.startsWith('.') || /[\\/\u0000-\u001f\u007f]/.test(name)) {
    throw new Error('Unsupported WebDAV path.');
  }
  return name;
}

function pathParts(path: string) {
  return path === '' ? [] : path.split('/').map(checkedName);
}

function decoded(path: string) {
  return path.slice(1).replace(/\/$/, '').split('/').map(part => checkedName(decodeURIComponent(part)));
}

export function cloudAddress(input: string): string {
  const address = input.trim();
  if (!address || /[\\?#\u0000-\u001f]/.test(address)) throw new Error('Enter a WebDAV server address.');
  const url = new URL(address.includes('://') ? address : 'https://' + address);
  if (url.protocol !== 'https:' || url.username || url.password || !url.host) {
    throw new Error('Use HTTPS and enter your sign-in details below.');
  }
  if (url.pathname === '/') url.pathname = '/dav/';
  return url.origin + '/' + decoded(url.pathname).map(encodeURIComponent).join('/') + '/';
}

function etag(tag?: string | null): string {
  if (!tag || !/^"[^"\u0000-\u001f\u007f]+"$/.test(tag)) {
    throw new Error('This cloud needs strong ETags for safe sync.');
  }
  return tag;
}

// Fail closed. A truncated response, unreadable child, or alias must never
// turn an inaccessible subtree into a successful listing of an empty folder.
export function parseFolder(xml: string, requested: string, parent = ''): RemoteItem[] {
  if (/<!DOCTYPE/i.test(xml)) invalidListing();
  const doc = new DOMParser({ errorHandler: invalidListing }).parseFromString(xml, 'application/xml');
  const root = doc.documentElement;
  if (!root || root.namespaceURI !== 'DAV:' || root.localName !== 'multistatus') invalidListing();
  const collection = new URL(requested);
  const prefix = decoded(collection.pathname);
  const result: RemoteItem[] = [];
  const seen = new Set<string>();
  for (const row of Array.from(root.getElementsByTagNameNS('DAV:', 'response'))) {
    const href = row.getElementsByTagNameNS('DAV:', 'href')[0]?.textContent?.trim();
    if (!href || /[?#\\]/.test(href) || /(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)/i.test(href)) invalidListing();
    const target = new URL(href, requested);
    if (target.origin !== collection.origin || target.username || target.password) invalidListing();
    const parts = decoded(target.pathname);
    if (parts.length < prefix.length || parts.length > prefix.length + 1 ||
        prefix.some((part, index) => parts[index] !== part)) invalidListing();
    const name = parts[prefix.length] ?? '';
    if (seen.has(name)) invalidListing();
    seen.add(name);
    let folder: boolean | undefined;
    let rev = '';
    let size: number | undefined;
    for (const stat of Array.from(row.getElementsByTagNameNS('DAV:', 'propstat'))) {
      const status = stat.getElementsByTagNameNS('DAV:', 'status')[0]?.textContent ?? '';
      if (/^HTTP\/\S+ 404\b/.test(status)) continue;
      if (!/^HTTP\/\S+ 200\b/.test(status)) invalidListing();
      const kind = stat.getElementsByTagNameNS('DAV:', 'resourcetype')[0];
      if (kind) folder = !!kind.getElementsByTagNameNS('DAV:', 'collection').length;
      rev = stat.getElementsByTagNameNS('DAV:', 'getetag')[0]?.textContent?.trim() || rev;
      const length = stat.getElementsByTagNameNS('DAV:', 'getcontentlength')[0]?.textContent;
      if (length && /^\d+$/.test(length)) size = Number(length);
    }
    if (folder === undefined || (!name && !folder)) invalidListing();
    if (name) result.push({ name, path: parent ? parent + '/' + name : name, folder, rev, size });
  }
  if (!seen.has('')) invalidListing();
  return result.sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name));
}

export function webdav(account: CloudAccount, password: string, cancel?: AbortSignal, send = fetch) {
  const base = cloudAddress(account.url);
  if (!account.user || /[:\r\n]/.test(account.user) || !password) throw new Error('Enter a username and password.');
  const Authorization = 'Basic ' + fromByteArray(new TextEncoder().encode(account.user + ':' + password));
  const folders = new Set<string>(['']);
  const address = (path: string, folder = false) =>
    base + pathParts(path).map(encodeURIComponent).join('/') + (path && folder ? '/' : '');

  async function request<T>(
    method: string, url: string, accepted: number[],
    read: (response: Response) => Promise<T> | T,
    headers: Record<string, string> = {}, body?: BodyInit,
  ): Promise<T> {
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (cancel?.aborted) abort();
    cancel?.addEventListener('abort', abort);
    const timer = setTimeout(abort, 90_000);
    try {
      const response = await send(url, {
        method, headers: { Authorization, ...headers }, body, credentials: 'omit',
        redirect: 'error', signal: controller.signal,
      });
      if (response.status === 401) throw new Error('Sign in again to this cloud.');
      if (response.status === 412) throw new Error('A file changed on the server. Trying again on the next sync.');
      if (!accepted.includes(response.status)) throw new Error('WebDAV ' + method + ' failed (HTTP ' + response.status + ').');
      return await read(response);
    } finally {
      clearTimeout(timer);
      cancel?.removeEventListener('abort', abort);
    }
  }

  async function list(path = '') {
    const url = address(path, true);
    const rows = await request('PROPFIND', url, [207], async res => parseFolder(await res.text(), url, path),
      { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' }, props);
    for (const row of rows) if (row.folder) folders.add(row.path);
    return rows;
  }

  async function scan() {
    if (new URL(base).pathname === '/dav/') throw new Error('Choose a folder inside this cloud.');
    const files: { path: string; rev: string }[] = [];
    const pending = [''];
    while (pending.length) {
      const parent = pending.pop()!;
      for (const row of await list(parent)) {
        if (row.folder) pending.push(row.path);
        else files.push({ path: row.path, rev: etag(row.rev) });
      }
    }
    return files;
  }

  async function get(path: string, rev: string) {
    return request('GET', address(path), [200], async res => {
      if (etag(res.headers.get('etag')) !== rev) throw new Error('The file changed during download.');
      const size = res.headers.get('content-length');
      if (size && Number(size) > maxTransfer) throw new Error('This file exceeds the 64 MiB transfer limit.');
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length > maxTransfer || (size && !res.headers.get('content-encoding') && Number(size) !== bytes.length)) {
        throw new Error('Incomplete or oversized download.');
      }
      return bytes;
    }, { 'If-Match': etag(rev) });
  }

  async function put(path: string, data: Uint8Array<ArrayBuffer>, rev: string | null) {
    if (data.length > maxTransfer) throw new Error('This file exceeds the 64 MiB transfer limit.');
    const parts = pathParts(path);
    for (let i = 1; i < parts.length; ++i) {
      const parent = parts.slice(0, i).join('/');
      if (folders.has(parent)) continue;
      await request('MKCOL', address(parent, true), [201], () => {});
      folders.add(parent);
    }
    return request('PUT', address(path), [200, 201, 204], res => etag(res.headers.get('etag')), {
      'Content-Type': 'application/octet-stream',
      ...(rev === null ? { 'If-None-Match': '*' } : { 'If-Match': etag(rev) }),
    }, data);
  }

  function remove(path: string, rev: string) {
    if (!path) throw new Error('Cannot remove a cloud.');
    return request('DELETE', address(path), [200, 204], () => {}, { 'If-Match': etag(rev) });
  }

  function confirmMissing(path: string) {
    return request('HEAD', address(path), [404], () => {});
  }

  return { address, list, scan, get, put, remove, confirmMissing };
}
