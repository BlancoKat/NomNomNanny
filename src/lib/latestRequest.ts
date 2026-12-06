/**
 * Identifies the newest in-flight lookup so an older response is ignored.
 *
 * Closing the amount dialog, or starting another search, must drop a USDA
 * call that has not come back yet. Applying it afterwards puts results on
 * a dialog that is gone, or over a newer query.
 */
export function createLatestRequest() {
  let generation = 0;
  return {
    start(): number {
      return ++generation;
    },
    invalidate(): void {
      generation += 1;
    },
    isCurrent(token: number): boolean {
      return token === generation;
    },
  };
}
