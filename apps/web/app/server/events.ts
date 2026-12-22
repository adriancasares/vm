/**
 * Push hints for open sockets, scoped to one owner. The database stays the
 * source of truth: workers still claim and browsers still read runs over HTTP,
 * and both fall back to polling without a socket. Publishing never throws.
 */
export interface RunEvent {
  /** A run was queued for this worker: claim now. */
  wake?: string;
  /** This notebook's runs changed: refetch them. */
  notebook?: string;
  /** This worker was revoked: close its sockets. */
  revoke?: string;
}

export interface RunEvents {
  publish(owner: string, event: RunEvent): void;
}
