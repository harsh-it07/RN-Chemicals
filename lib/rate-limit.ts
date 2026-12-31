// Bounded per-instance sliding-window rate limiter & timeout/concurrency helpers.
// Note: for multi-instance/serverless production deployments, replace the in-memory Map
// with a distributed store (e.g. Redis / Upstash) or edge WAF rate limiting rules.

type Bucket = { timestamps: number[]; lastSeen: number };

const MAX_KEYS = 2000;

export class SlidingWindowLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly maxRequests: number;
  private readonly windowMs: number;
  constructor(maxRequests: number, windowMs: number) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  check(
    key: string,
    now = Date.now(),
  ): { allowed: true; remaining: number } | { allowed: false; retryAfterSec: number } {
    const cutoff = now - this.windowMs;
    const existing = this.buckets.get(key);
    const active = existing ? existing.timestamps.filter((t) => t > cutoff) : [];

    if (active.length >= this.maxRequests) {
      const oldest = active[0];
      const retryAfterSec = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
      this.buckets.set(key, { timestamps: active, lastSeen: now });
      return { allowed: false, retryAfterSec };
    }

    active.push(now);
    this.buckets.set(key, { timestamps: active, lastSeen: now });

    // Cap memory usage under high-cardinality floods by pruning expired entries.
    if (this.buckets.size > MAX_KEYS) {
      for (const [k, b] of this.buckets) {
        if (b.lastSeen <= cutoff || this.buckets.size > MAX_KEYS) {
          this.buckets.delete(k);
        }
      }
    }

    return { allowed: true, remaining: this.maxRequests - active.length };
  }
}

export class ConcurrencyGuard {
  private active = 0;
  private readonly maxConcurrent: number;
  constructor(maxConcurrent: number) {
    this.maxConcurrent = maxConcurrent;
  }

  tryAcquire(): boolean {
    if (this.active >= this.maxConcurrent) return false;
    this.active++;
    return true;
  }

  release(): void {
    if (this.active > 0) this.active--;
  }
}

export async function withTimeout<T>(promise: Promise<T>, ms: number, label = "Operation"): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function getTrustedClientIp(headers: Headers): string {
  // Only trust proxy forwarding headers when explicitly deployed behind a trusted proxy.
  if (process.env.TRUSTED_PROXY === "true") {
    const xri = headers.get("x-real-ip")?.trim();
    if (xri && xri.length <= 64) return xri;
    const xff = headers.get("x-forwarded-for");
    if (xff) {
      const parts = xff.split(",").map((p) => p.trim()).filter(Boolean);
      const rightmost = parts[parts.length - 1];
      if (rightmost && rightmost.length <= 64) return rightmost;
    }
  }
  return "direct";
}
