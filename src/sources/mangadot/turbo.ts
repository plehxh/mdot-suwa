/**
 * Decodes React Router single-fetch (turbo-stream) JSON array payloads.
 * Object keys use "_<index>" pointers into the flat array; negative indices
 * represent special primitives (-5 = null, -7 = undefined).
 */
export function decodeTurboStream<T = unknown>(payload: unknown): T {
  if (!Array.isArray(payload) || payload.length === 0) {
    return payload as T;
  }

  const cache = new Map<number, unknown>();

  const resolve = (index: number): unknown => {
    if (index === -5) return null;
    if (index === -7) return undefined;
    if (index < 0 || index >= payload.length) return undefined;
    if (cache.has(index)) return cache.get(index);

    const raw = payload[index];
    if (raw === null || typeof raw !== "object") {
      return raw;
    }

    if (Array.isArray(raw)) {
      if (raw.length === 2 && raw[0] === "D" && typeof raw[1] === "number") {
        const date = new Date(raw[1]);
        cache.set(index, date);
        return date;
      }

      const list: unknown[] = [];
      cache.set(index, list);
      for (const item of raw) {
        list.push(typeof item === "number" ? resolve(item) : item);
      }
      return list;
    }

    const record: Record<string, unknown> = {};
    cache.set(index, record);
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      if (key.startsWith("_")) {
        const resolvedKey = resolve(Number(key.slice(1)));
        if (typeof resolvedKey === "string") {
          record[resolvedKey] =
            typeof value === "number" ? resolve(value) : value;
        }
      } else {
        record[key] = value;
      }
    }
    return record;
  };

  return resolve(0) as T;
}
