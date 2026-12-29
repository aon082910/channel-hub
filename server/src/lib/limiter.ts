const MAX_FAILS = 10;
const WINDOW_MS = 15 * 60 * 1000;

/** Counts wrong tries per key. 10 in 15 minutes block the key until the 15 minutes are over. */
export class Limiter {
  private hits = new Map<string, { n: number; first: number }>();

  blocked(key: string): boolean {
    const hit = this.hits.get(key);
    if (hit && Date.now() - hit.first > WINDOW_MS) this.hits.delete(key);
    return (this.hits.get(key)?.n ?? 0) >= MAX_FAILS;
  }

  fail(key: string): void {
    const now = Date.now();
    const hit = this.hits.get(key);
    if (hit && now - hit.first <= WINDOW_MS) hit.n++;
    else this.hits.set(key, { n: 1, first: now });
    if (this.hits.size > 10000) {
      for (const [k, h] of this.hits) if (now - h.first > WINDOW_MS) this.hits.delete(k);
    }
  }

  success(key: string): void {
    this.hits.delete(key);
  }
}
