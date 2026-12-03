/**
 * Serializes asynchronous work so only one job runs at a time, in submission order
 * (arreui §826: "a job queue that serializes mutating operations per repository").
 * Read-only reads are deliberately NOT queued; only writers are, so two mutations can
 * never interleave against the same index/working tree.
 */
export interface SerialQueue {
  /** Queues `work`; it starts only after every previously enqueued job has settled. */
  readonly run: <T>(work: () => Promise<T>) => Promise<T>
}

export function createSerialQueue(): SerialQueue {
  let tail: Promise<unknown> = Promise.resolve()
  return {
    run<T>(work: () => Promise<T>): Promise<T> {
      // Run regardless of how the previous job settled, so one failure never wedges the queue.
      const result = tail.then(work, work)
      // Keep the tail settled so later jobs chain off a resolved/rejected-free promise.
      tail = result.then(() => undefined, () => undefined)
      return result
    }
  }
}
