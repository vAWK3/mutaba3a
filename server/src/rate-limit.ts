/**
 * Per-API-key rate limiting (plan §2 "API Gateway: Rate Limiting").
 *
 * Sliding window over the last 60 seconds (or the window it is given). The default implementation is
 * in-process, which on Cloud Run means the budget is per instance; it still
 * stops a runaway client from exhausting one instance and is honest about
 * what it is. The port exists so a shared store (Redis) can replace it
 * without touching routes when the service scales past one instance (MUT-872: `rate-limit-shared.ts`, on Upstash).
 */
export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Seconds until the oldest counted request leaves the window. */
  retryAfterSeconds: number;
}

export interface RateLimiter {
  check(key: string, now: Date): Promise<RateLimitDecision>;
  /** MUT-1636: the room left in the window, without using any (a dry run's "how many can go now"). */
  peek?(key: string, now: Date): Promise<RateLimitDecision>;
}

/** A limiter the server loop can prune; a shared (Redis) one has nothing to prune and does so as a no-op. */
export interface PrunableRateLimiter extends RateLimiter {
  prune(now: Date): void;
}

/**
 * MUT-872 (ADR-544): where `limiterFor` builds its limiters. Set once at start-up, before the app is built, when
 * Upstash is configured; unset (dev, tests, the browser's local mode) every limiter is the in-process one below.
 */
export interface SharedLimiterFactory {
  limiterFor(name: string, limit: number, windowMs?: number): PrunableRateLimiter;
}

let shared: SharedLimiterFactory | null = null;

export function useSharedRateLimits(factory: SharedLimiterFactory | null): void {
  shared = factory;
}

/**
 * The one way the server builds a limiter. `name` is the budget's identity across instances (two instances running the
 * same code build the same names), so it is a fixed string, never built from a request.
 */
export function limiterFor(name: string, limit: number, windowMs: number = 60_000): PrunableRateLimiter {
  return shared ? shared.limiterFor(name, limit, windowMs) : new SlidingWindowRateLimiter(limit, windowMs);
}

export class SlidingWindowRateLimiter implements PrunableRateLimiter {
  private readonly windows = new Map<string, number[]>();

  /** `limit` requests per `windowMs` (60 s unless given; MUT-366's signup budgets count per hour and per day). */
  constructor(
    private readonly limit: number,
    private readonly windowMs: number = 60_000,
  ) {}

  async check(key: string, now: Date): Promise<RateLimitDecision> {
    const t = now.getTime();
    const cutoff = t - this.windowMs;
    const stamps = (this.windows.get(key) ?? []).filter((s) => s > cutoff);
    if (stamps.length >= this.limit) {
      const oldest = stamps[0] ?? t;
      this.windows.set(key, stamps);
      return {
        allowed: false,
        limit: this.limit,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((oldest + this.windowMs - t) / 1000)),
      };
    }
    stamps.push(t);
    this.windows.set(key, stamps);
    return { allowed: true, limit: this.limit, remaining: this.limit - stamps.length, retryAfterSeconds: 0 };
  }

  async peek(key: string, now: Date): Promise<RateLimitDecision> {
    const t = now.getTime();
    const stamps = (this.windows.get(key) ?? []).filter((s) => s > t - this.windowMs);
    const remaining = Math.max(0, this.limit - stamps.length);
    return { allowed: remaining > 0, limit: this.limit, remaining, retryAfterSeconds: stamps.length ? Math.max(1, Math.ceil((stamps[0]! + this.windowMs - t) / 1000)) : 0 };
  }

  /** Drops windows with no recent activity; call periodically from the server loop. */
  prune(now: Date): void {
    const cutoff = now.getTime() - this.windowMs;
    for (const [key, stamps] of this.windows) {
      if (stamps.every((s) => s <= cutoff)) this.windows.delete(key);
    }
  }
}
