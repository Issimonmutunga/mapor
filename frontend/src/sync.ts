import { api, ApiError, type AssignmentOp, type AssignmentResult } from './api'
import type { SaveState } from './types'

const key = (projectId: string) => `mapor.pending.${projectId}`

export const newOperationId = () => `op_${crypto.randomUUID().replace(/-/g, '')}`

/** Pending operations for one project, persisted locally until the server confirms them. */
export function loadPending(projectId: string): AssignmentOp[] {
  try {
    return JSON.parse(localStorage.getItem(key(projectId)) || '[]')
  } catch {
    return []
  }
}

/**
 * Autosave queue. Every change gets an operation id, so a retry after a lost
 * response is recognised by the server as a duplicate and never applied twice.
 */
export class SyncQueue {
  private pending: AssignmentOp[]
  private inflight = false
  private timer: number | undefined
  private backoff = 0
  private disposed = false

  constructor(
    private projectId: string,
    private onState: (s: SaveState, pending: number) => void,
    private onResult: (r: AssignmentResult, sent: AssignmentOp[]) => void,
  ) {
    this.pending = loadPending(projectId)
    if (this.pending.length) this.schedule(0)
  }

  get size() {
    return this.pending.length
  }

  /** Units that still have an unconfirmed operation queued. */
  pendingUnits(): Set<string> {
    return new Set(this.pending.flatMap((op) => op.unit_ids))
  }

  enqueue(op: AssignmentOp) {
    this.pending.push(op)
    this.persist()
    this.onState('saving', this.pending.length)
    this.schedule(400)
  }

  retry() {
    this.backoff = 0
    this.schedule(0)
  }

  /** Drop unconfirmed changes (after a permanent failure the user chose not to keep). */
  discard() {
    this.pending = []
    this.persist()
    this.onState('idle', 0)
  }

  dispose() {
    this.disposed = true
    clearTimeout(this.timer)
  }

  private persist() {
    if (this.pending.length) localStorage.setItem(key(this.projectId), JSON.stringify(this.pending))
    else localStorage.removeItem(key(this.projectId))
  }

  private schedule(ms: number) {
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => void this.flush(), ms)
  }

  private async flush() {
    if (this.inflight || this.disposed || !this.pending.length) return
    this.inflight = true
    this.onState('saving', this.pending.length)
    const batch = this.pending.slice(0, 100)
    try {
      const result = await api.applyAssignments(this.projectId, batch)
      const sent = new Set(batch.map((op) => op.operation_id))
      this.pending = this.pending.filter((op) => !sent.has(op.operation_id))
      this.persist()
      this.backoff = 0
      if (!this.disposed) this.onResult(result, batch)
      this.onState(this.pending.length ? 'saving' : 'saved', this.pending.length)
      if (this.pending.length) this.schedule(0)
    } catch (e) {
      const permanent = e instanceof ApiError && e.status >= 400 && e.status < 500 && ![408, 429].includes(e.status)
      if (permanent) {
        this.onState('failed', this.pending.length)
      } else {
        this.backoff = Math.min(30000, (this.backoff || 1000) * 2)
        this.onState('delayed', this.pending.length)
        this.schedule(this.backoff)
      }
    } finally {
      this.inflight = false
    }
  }
}
