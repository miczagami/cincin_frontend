/** Wait for `promise` to settle, but no longer than `ms`: rejects only if `promise` does in time. */
export function waitAtMost(promise, ms) {
  return Promise.race([promise, new Promise((resolve) => setTimeout(resolve, ms))]);
}

/** Settle as `promise` does, or reject with `message` once `ms` have passed. */
export function rejectAfter(promise, ms, message) {
  return Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(message)), ms))]);
}
