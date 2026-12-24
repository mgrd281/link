/** How long a request may take. What was sent may still arrive: whoever gave up asks the page afterwards. */
export const PATIENCE = 60_000;

/** The answer, or a failure once nobody would wait any longer: a bad line must not leave a button busy for ever. */
export async function inTime<T>(run: (signal: AbortSignal) => PromiseLike<T>, limit: number = PATIENCE): Promise<T> {
  const signal = AbortSignal.timeout(limit);
  const over = new Promise<never>((_, reject) => {
    signal.addEventListener("abort", () => {
      reject(new Error("timeout"));
    });
  });
  return Promise.race([run(signal), over]);
}
