import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { safe, type Remote } from './cloud-sync.mjs';

export function cloudUrl(address: string) {
  const input = address.trim();
  const url = new URL(input.includes('://') ? input : 'https://' + input);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !url.hostname) {
    throw Error('Enter an HTTPS server or WebDAV folder URL.');
  }
  if (/%2f|%5c/i.test(url.pathname) || /[\\\x00-\x1f]/.test(decodeURIComponent(url.pathname))) {
    throw Error('Enter a valid WebDAV folder path.');
  }
  if (url.pathname === '/') url.pathname = '/dav/';
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url.href;
}

// YHWH Cloud serves the docs space publicly. Warn for nested folders as well.
export function publishingFolder(address: string) {
  return /^\/dav\/docs(?:\/|$)/i.test(decodeURIComponent(new URL(address).pathname));
}

export function parseListing(xml: string, url: string): Remote[] {
  if (/<!DOCTYPE/i.test(xml) || XMLValidator.validate(xml) !== true) throw Error('Invalid WebDAV response.');
  const parsed = new XMLParser({ removeNSPrefix: true, parseTagValue: false,
    isArray: name => name === 'response' || name === 'propstat' }).parse(xml);
  const rows = parsed.multistatus?.response;
  if (!Array.isArray(rows)) throw Error('Expected a WebDAV folder listing.');
  return rows.map(row => {
    if (typeof row.href !== 'string' || !row.href || /%2f|%5c/i.test(row.href)) throw Error('Invalid WebDAV path.');
    const href = new URL(row.href, url);
    if (href.origin !== new URL(url).origin) throw Error('Unexpected WebDAV server.');
    const props = row.propstat?.find((item: { status: string }) => /\s200\b/.test(item.status))?.prop;
    if (!props || props.resourcetype == null) throw Error('Incomplete WebDAV folder listing.');
    return { path: decodeURIComponent(href.pathname), directory: props.resourcetype.collection != null, etag: props.getetag };
  });
}

export function children(xml: string, url: string, relative = '') {
  const base = decodeURIComponent(new URL(url).pathname) + relative;
  const rows = parseListing(xml, url);
  if (!rows.some(item => item.directory && item.path.replace(/\/$/, '') === base.slice(0, -1)))
    throw Error('Choose a WebDAV folder.');
  return rows.flatMap(item => {
    if (!item.path.startsWith(base)) return [];
    const name = item.path.slice(base.length).replace(/\/$/, '');
    if (!safe(name) || name.includes('/')) return [];
    return [{ name, folder: item.directory, path: relative + name + (item.directory ? '/' : '') }];
  }).sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name));
}
