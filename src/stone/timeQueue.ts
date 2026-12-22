/** A queue of events that comes out in order of time (a binary heap). */
export class TimeQueue<Event> {
  private readonly times: number[] = [];
  private readonly events: Event[] = [];

  /** The time of the next event, or Infinity when there is none. */
  get next(): number {
    return this.times.length > 0 ? this.times[0] : Infinity;
  }

  push(time: number, event: Event): void {
    const { times, events } = this;
    let i = times.length;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (times[parent] <= time) break;
      times[i] = times[parent];
      events[i] = events[parent];
      i = parent;
    }
    times[i] = time;
    events[i] = event;
  }

  /** Removes and returns the next event; the queue must not be empty. */
  pop(): Event {
    const { times, events } = this;
    const first = events[0];
    const time = times.pop()!, event = events.pop()!;
    const count = times.length;
    if (count === 0) return first;
    let i = 0;
    for (;;) {
      let child = 2 * i + 1;
      if (child >= count) break;
      if (child + 1 < count && times[child + 1] < times[child]) child++;
      if (times[child] >= time) break;
      times[i] = times[child];
      events[i] = events[child];
      i = child;
    }
    times[i] = time;
    events[i] = event;
    return first;
  }
}
