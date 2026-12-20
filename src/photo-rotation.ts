import type { Entry } from './files';

// A swipe, a thumbnail tap and Back may arrive during the same write. Keep
// the source fixed until it finishes and let the last destination win.
export class PhotoRotation {
  private turns = 0;
  private destination?: (updated: Entry) => void;
  private writing = false;

  rotate() {
    if (!this.writing) this.turns = (this.turns + 1) % 4;
    return this.turns;
  }

  discard() {
    this.turns = 0;
    this.destination = undefined;
  }

  async leave(source: Entry, save: (entry: Entry, turns: number) => Promise<Entry>,
    proceed: (updated: Entry) => void, failed: (error: unknown) => void) {
    if (!this.turns) return proceed(source);
    this.destination = proceed;
    if (this.writing) return;
    this.writing = true;
    let updated: Entry;
    try {
      updated = await save(source, this.turns);
    } catch (error) {
      this.destination = undefined;
      failed(error);
      return;
    } finally {
      this.writing = false;
    }
    const next = this.destination;
    this.discard();
    next?.(updated);
  }
}
