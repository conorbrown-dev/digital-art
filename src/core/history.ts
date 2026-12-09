export interface HistoryEntry {
  label: string;
  undo(): void;
  redo(): void;
  /** Rough memory cost in bytes, used to trim old entries. */
  bytes: number;
}

const MAX_BYTES = 512 * 1024 * 1024;
const MAX_ENTRIES = 100;

export class History {
  entries: HistoryEntry[] = [];
  /** Number of entries currently applied. */
  index = 0;
  /** Goes up on every push, undo and redo, so caches can tell the pixels may have changed. */
  serial = 0;

  push(e: HistoryEntry) {
    this.serial++;
    this.entries.length = this.index;
    this.entries.push(e);
    this.index = this.entries.length;
    this.trim();
  }

  get canUndo() {
    return this.index > 0;
  }
  get canRedo() {
    return this.index < this.entries.length;
  }

  undo() {
    if (!this.canUndo) return;
    this.serial++;
    this.index--;
    this.entries[this.index].undo();
  }

  redo() {
    if (!this.canRedo) return;
    this.serial++;
    this.entries[this.index].redo();
    this.index++;
  }

  /** Step back or forward until `target` entries are applied. */
  jumpTo(target: number) {
    while (this.index > target) this.undo();
    while (this.index < target) this.redo();
  }

  private trim() {
    let total = this.entries.reduce((s, e) => s + e.bytes, 0);
    while ((this.entries.length > MAX_ENTRIES || total > MAX_BYTES) && this.entries.length > 1) {
      const e = this.entries.shift()!;
      total -= e.bytes;
      this.index--;
    }
  }
}
