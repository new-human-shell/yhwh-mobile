export type Stat = { path: string, size: number, mtime: number };
export type Remote = { path: string, directory: boolean, etag?: string };
export type State = Record<string, Stat & { etag: string }>;
export type Call = {
  path: string, expected?: Stat | null, method: string, headers: Record<string, string>,
  upload?: string, download?: string, compare?: string,
};
export function safe(path: string): boolean;
export function same(first: Stat, second: Stat): boolean;
export function sync(
  request: (method: string, args: Call) => Promise<unknown>,
  state: State,
  options: {
    url: string, parse: (xml: string, url: string) => Remote[], decode: (data: string) => string,
    changed: () => void, conflict: (path: string) => void, progress: (n: number, path: string) => void,
    reviewDeletes?: (items: { path: string; file?: Stat; etag?: string }[]) => boolean,
    busy: (path: string) => boolean, confirmDeletes?: boolean, compare?: boolean, maxDeletes?: number,
  },
): Promise<number>;
