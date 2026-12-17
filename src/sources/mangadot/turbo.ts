/**
 * Decodes React Router single-fetch (turbo-stream) payloads, supporting both
 * single JSON arrays and multi-line streamed responses with deferred promise
 * chunks ("P<slot>:<json>") and pointer markers (["P", slot], ["Z", idx], ["D", ms]).
 */
export function decodeTurboStreamText<T = unknown>(rawText: string): T {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return undefined as T;
  }

  const parsedFirst = JSON.parse(lines[0]);
  if (!Array.isArray(parsedFirst) || parsedFirst.length === 0) {
    return parsedFirst as T;
  }

  const flat: unknown[] = [...parsedFirst];
  const promises = new Map<number, number>();

  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i];
    const colon = line.indexOf(":");
    if (colon <= 1) continue;

    const head = line.slice(0, colon);
    const body = line.slice(colon + 1);
    if (!head.startsWith("P")) continue;

    const slot = Number(head.slice(1));
    if (!Number.isInteger(slot)) continue;

    try {
      const value = JSON.parse(body);
      if (Array.isArray(value)) {
        const start = flat.length;
        flat.push(...value);
        promises.set(slot, start);
      } else if (typeof value === "number") {
        promises.set(slot, value);
      } else {
        const start = flat.length;
        flat.push(value);
        promises.set(slot, start);
      }
    } catch {
      // Ignore malformed trailing lines rather than failing the whole payload.
    }
  }

  return resolveFlatArray<T>(flat, promises);
}

export function decodeTurboStream<T = unknown>(payload: unknown): T {
  if (typeof payload === "string") {
    return decodeTurboStreamText<T>(payload);
  }
  if (!Array.isArray(payload) || payload.length === 0) {
    return payload as T;
  }
  return resolveFlatArray<T>(payload, new Map());
}

function resolveFlatArray<T>(
  flat: unknown[],
  promises: Map<number, number>,
): T {
  const cache = new Map<number, unknown>();

  const resolve = (index: number): unknown => {
    if (index === -5) return null;
    if (index === -7) return undefined;
    if (index < 0 || index >= flat.length) return undefined;
    if (cache.has(index)) return cache.get(index);

    const raw = flat[index];
    if (raw === null || typeof raw !== "object") {
      return raw;
    }

    if (Array.isArray(raw)) {
      if (raw.length === 2 && raw[0] === "D" && typeof raw[1] === "number") {
        const date = new Date(raw[1]);
        cache.set(index, date);
        return date;
      }
      if (raw.length === 2 && raw[0] === "P" && typeof raw[1] === "number") {
        const target = promises.get(raw[1]);
        const resolved = target !== undefined ? resolve(target) : undefined;
        cache.set(index, resolved);
        return resolved;
      }
      if (raw.length === 2 && raw[0] === "Z" && typeof raw[1] === "number") {
        const resolved = resolve(raw[1]);
        cache.set(index, resolved);
        return resolved;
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
