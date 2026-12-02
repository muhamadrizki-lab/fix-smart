const MEMORY_CACHE_MAX = 25;
const LOCAL_STORAGE_PREFIX = "smart_dash_cache_v1:";
const MAX_LOCAL_STORAGE_CHARS = 2_200_000;

interface CachedRecord<T> {
  timestamp: number;
  data: T;
}

const memoryCache = new Map<string, CachedRecord<any>>();
const inFlightRequests = new Map<string, Promise<any>>();

function setMemoryRecord<T>(key: string, record: CachedRecord<T>) {
  if (memoryCache.has(key)) {
    memoryCache.delete(key);
  } else if (memoryCache.size >= MEMORY_CACHE_MAX) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey) memoryCache.delete(oldestKey);
  }
  memoryCache.set(key, record);
}

function evictOldStorageEntries(keepKey?: string) {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    const entries: { storageKey: string; timestamp: number }[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(LOCAL_STORAGE_PREFIX) && k !== keepKey) {
        let ts = 0;
        try {
          const raw = window.localStorage.getItem(k);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (typeof parsed?.timestamp === "number") ts = parsed.timestamp;
          }
        } catch {
          ts = 0;
        }
        entries.push({ storageKey: k, timestamp: ts });
      }
    }
    entries.sort((a, b) => a.timestamp - b.timestamp);
    for (const item of entries.slice(0, Math.max(1, Math.ceil(entries.length / 2)))) {
      window.localStorage.removeItem(item.storageKey);
    }
  } catch {
    // Ignore storage cleanup errors
  }
}

export function getCachedEntry<T>(key: string, ttlMs: number): T | null {
  const now = Date.now();
  const mem = memoryCache.get(key);
  if (mem) {
    if (now - mem.timestamp < ttlMs) {
      return mem.data as T;
    }
    memoryCache.delete(key);
  }

  if (typeof window !== "undefined" && window.localStorage) {
    const storageKey = `${LOCAL_STORAGE_PREFIX}${key}`;
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as CachedRecord<T>;
        if (parsed && typeof parsed.timestamp === "number" && now - parsed.timestamp < ttlMs) {
          setMemoryRecord(key, parsed);
          return parsed.data;
        }
        window.localStorage.removeItem(storageKey);
      }
    } catch {
      try {
        window.localStorage.removeItem(storageKey);
      } catch {
        // Ignore
      }
    }
  }

  return null;
}

export function setCachedEntry<T>(key: string, data: T): void {
  const record: CachedRecord<T> = { timestamp: Date.now(), data };
  setMemoryRecord(key, record);

  if (typeof window !== "undefined" && window.localStorage) {
    const storageKey = `${LOCAL_STORAGE_PREFIX}${key}`;
    try {
      const serialized = JSON.stringify(record);
      if (serialized.length <= MAX_LOCAL_STORAGE_CHARS) {
        try {
          window.localStorage.setItem(storageKey, serialized);
        } catch {
          evictOldStorageEntries(storageKey);
          try {
            window.localStorage.setItem(storageKey, serialized);
          } catch {
            // Storage still full; RAM cache still holds the entry cleanly
          }
        }
      }
    } catch {
      // Ignore serialization / quota errors
    }
  }
}

export function invalidateCachedEntry(key: string): void {
  memoryCache.delete(key);
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      window.localStorage.removeItem(`${LOCAL_STORAGE_PREFIX}${key}`);
    } catch {
      // Ignore storage errors
    }
  }
}

export function invalidateCachedPrefix(prefix: string): void {
  for (const key of Array.from(memoryCache.keys())) {
    if (key.startsWith(prefix)) {
      memoryCache.delete(key);
    }
  }
  if (typeof window !== "undefined" && window.localStorage) {
    const fullPrefix = `${LOCAL_STORAGE_PREFIX}${prefix}`;
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith(fullPrefix)) {
          toRemove.push(k);
        }
      }
      for (const k of toRemove) {
        window.localStorage.removeItem(k);
      }
    } catch {
      // Ignore storage errors
    }
  }
}

export async function fetchJsonCached<T>(
  cacheKey: string,
  url: string,
  options?: { ttlMs?: number; forceRefresh?: boolean; bypassClientCache?: boolean }
): Promise<T | null> {
  const ttlMs = options?.ttlMs ?? 600_000;
  const forceRefresh = Boolean(options?.forceRefresh);
  const bypassClientCache = Boolean(options?.bypassClientCache);

  if (!forceRefresh && !bypassClientCache) {
    const cached = getCachedEntry<T>(cacheKey, ttlMs);
    if (cached !== null) {
      return cached;
    }
    const pending = inFlightRequests.get(cacheKey);
    if (pending) {
      return pending as Promise<T | null>;
    }
  }

  const run = async (): Promise<T | null> => {
    try {
      const res = await fetch(url, forceRefresh ? { cache: "no-store" } : undefined);
      if (!res.ok) return null;
      const contentType = res.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) return null;
      const json = (await res.json()) as T;
      if (json && (json as any).success !== false) {
        setCachedEntry(cacheKey, json);
      }
      return json;
    } catch {
      return null;
    }
  };

  if (forceRefresh) {
    return run();
  }

  const promise = run().finally(() => {
    inFlightRequests.delete(cacheKey);
  });
  inFlightRequests.set(cacheKey, promise);
  return promise;
}
