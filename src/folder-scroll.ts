// Keep offsets outside the list. FlatList unmounts when the directory changes,
// and the next listing is initially empty while storage is being read.
export class FolderScroll {
  private readonly offsets = new Map<string, number>();

  read(key: string) {
    return this.offsets.get(key) ?? 0;
  }

  save(key: string, offset: number) {
    if (!Number.isFinite(offset)) return;
    this.offsets.delete(key);
    if (offset > 0) this.offsets.set(key, offset);
    if (this.offsets.size > 256) this.offsets.delete(this.offsets.keys().next().value!);
  }
}

// Wrapped names and grid tiles have variable heights. When only part of the
// list is laid out, advance to its end to let FlatList measure the next batch.
export class ScrollRestore {
  private target: number;
  private lastRequest = -1;
  constructor(offset: number) { this.target = offset; }

  request(viewport: number, content: number): number | undefined {
    if (!this.target || !viewport || content <= viewport) return;
    const offset = Math.min(this.target, content - viewport);
    if (offset === this.lastRequest) return;
    this.lastRequest = offset;
    return offset;
  }

  moved(y: number) {
    if (this.target && y + 0.5 < this.target) return false;
    this.cancel();
    return true;
  }

  cancel() { this.target = 0; }
}
