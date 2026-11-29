/** Wait for `promise` to settle, but no longer than `ms`: rejects only if `promise` does in time. */
export function waitAtMost(promise, ms) {
  return Promise.race([promise, new Promise((resolve) => setTimeout(resolve, ms))]);
}
