/** Command recall: the up and down arrow keys, and the suggestion list on the input box. */

export class CommandHistory {
  private items: string[] = [];
  private index = 0;
  private draft = "";

  add(command: string): void {
    const c = command.trim();
    if (c && this.items[this.items.length - 1] !== c) this.items.push(c);
    if (this.items.length > 200) this.items.shift();
    this.index = this.items.length;
    this.draft = "";
  }

  /** Distinct commands, most recent first, for the suggestion list. */
  recent(limit: number): string[] {
    const seen = new Set<string>();
    for (let i = this.items.length - 1; i >= 0 && seen.size < limit; i--) seen.add(this.items[i]);
    return [...seen];
  }

  /** Older command, or null at the start. `current` is kept so ↓ can return to it. */
  previous(current: string): string | null {
    if (this.index === this.items.length) this.draft = current;
    if (this.index === 0) return null;
    this.index--;
    return this.items[this.index];
  }

  next(): string | null {
    if (this.index >= this.items.length) return null;
    this.index++;
    return this.index === this.items.length ? this.draft : this.items[this.index];
  }
}
