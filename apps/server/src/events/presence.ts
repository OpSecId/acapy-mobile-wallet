/**
 * Counts each wallet's open apps: its live walletEvents subscriptions. In
 * process only, like the event bus.
 */
export function createPresence() {
  const open = new Map<string, number>();
  return {
    isOpen: (walletId: string) => (open.get(walletId) ?? 0) > 0,

    /**
     * Counts `iterable` as an open app until it ends or is closed. Calls
     * through to its iterator, so closing does not wait for the next event.
     */
    track<T>(walletId: string, iterable: AsyncIterable<T>): AsyncIterableIterator<T> {
      const iterator = iterable[Symbol.asyncIterator]();
      open.set(walletId, (open.get(walletId) ?? 0) + 1);
      let ended = false;
      const end = () => {
        if(!ended) {
          ended = true;
          const count = (open.get(walletId) ?? 1) - 1;
          if(count > 0) {
            open.set(walletId, count);
          } else {
            open.delete(walletId);
          }
        }
      };
      return {
        async next() {
          const result = await iterator.next();
          if(result.done) {
            end();
          }
          return result;
        },
        async return(value?: unknown) {
          end();
          return iterator.return ? iterator.return(value) : {done: true, value: undefined};
        },
        async throw(error?: unknown) {
          end();
          if(iterator.throw) {
            return iterator.throw(error);
          }
          throw error;
        },
        [Symbol.asyncIterator]() {
          return this;
        }
      };
    }
  };
}

export type Presence = ReturnType<typeof createPresence>;
