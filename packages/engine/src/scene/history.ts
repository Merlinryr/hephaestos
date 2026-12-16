export interface Edit {
  step: number
  index: number
  before: Uint32Array
  after: Uint32Array
}

/** Ring buffer of slot edits. Every edit of one `step` is undone and redone together. */
export class History {
  private ring: (Edit | undefined)[]
  private start = 0
  private end = 0
  private cursor = 0

  constructor(readonly capacity: number) {
    this.ring = Array.from({ length: capacity })
  }

  push(e: Edit): void {
    this.end = this.cursor
    this.ring[this.end++ % this.capacity] = e
    // shortcut: dropping the oldest record can split its step; raise the capacity if old undos must stay whole.
    if (this.end - this.start > this.capacity)
      this.start++
    this.cursor = this.end
  }

  undo(apply: (index: number, snap: Uint32Array) => void): boolean {
    const step = this.at(this.cursor - 1)?.step
    for (let e = this.at(this.cursor - 1); e && e.step === step; e = this.at(--this.cursor - 1))
      apply(e.index, e.before)
    return step !== undefined
  }

  redo(apply: (index: number, snap: Uint32Array) => void): boolean {
    const step = this.at(this.cursor)?.step
    for (let e = this.at(this.cursor); e && e.step === step; e = this.at(++this.cursor))
      apply(e.index, e.after)
    return step !== undefined
  }

  private at(k: number): Edit | undefined {
    return k >= this.start && k < this.end
      ? this.ring[k % this.capacity]
      : undefined
  }
}
