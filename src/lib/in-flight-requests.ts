/** Share concurrent work only. Completed values, credentials and failures are never retained. */
export function createInFlightRequests<Key, Value>() {
  const pending = new Map<Key, Promise<Value>>();
  return (key: Key, work: () => Promise<Value>, fresh = false): Promise<Value> => {
    const existing = pending.get(key);
    if (!fresh && existing) return existing;
    const request = Promise.resolve().then(work).finally(() => {
      if (pending.get(key) === request) pending.delete(key);
    });
    pending.set(key, request);
    return request;
  };
}
