import { describe, expect, it } from "vitest";

import { createDemoClient, startEmptyDemo } from "./demo-client";

/** A Storage in memory, as the browser's localStorage behaves for one account. */
function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => items.delete(key),
    setItem: (key, value) => items.set(key, value),
  };
}

describe("the demo's start (plan B6 item 7)", () => {
  it("gives an account its sample on the first read", async () => {
    const storage = memoryStorage();
    const client = createDemoClient({ account: "a", locale: "de", storage });
    expect((await client.offer()).services.length).toBeGreaterThan(0);
  });

  it("replaces the sample a preview read into being when the welcome flow chose Linkyo's bookings", async () => {
    const storage = memoryStorage();
    const client = createDemoClient({ account: "a", locale: "de", storage });
    await client.state();
    startEmptyDemo("a", "de", storage);
    const offer = await client.offer();
    expect(offer.services).toEqual([]);
    expect(offer.places).toEqual([]);
    expect((await client.state()).settings.enabled).toBe(false);
  });
});
