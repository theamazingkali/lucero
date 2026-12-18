'use strict';

class IpRateLimiter {
  constructor({ windowMs = 60_000, maxRequests = 5, maxEntries = 10_000 } = {}) {
    this.windowMs = windowMs;
    this.maxRequests = maxRequests;
    this.maxEntries = maxEntries;
    this.hits = new Map();
  }

  check(ip) {
    const now = Date.now();
    const key = String(ip || 'unknown');
    let timestamps = this.hits.get(key);
    if (!timestamps) {
      if (this.hits.size >= this.maxEntries) {
        this.cleanup();
        if (this.hits.size >= this.maxEntries) {
          const oldestKey = this.hits.keys().next().value;
          if (oldestKey !== undefined) this.hits.delete(oldestKey);
        }
      }
      timestamps = [];
      this.hits.set(key, timestamps);
    }
    const cutoff = now - this.windowMs;
    while (timestamps.length > 0 && timestamps[0] <= cutoff) {
      timestamps.shift();
    }
    if (timestamps.length >= this.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((timestamps[0] + this.windowMs - now) / 1000));
      return { allowed: false, retryAfterSec };
    }
    timestamps.push(now);
    return { allowed: true, retryAfterSec: 0 };
  }

  reset(ip) {
    this.hits.delete(String(ip || 'unknown'));
  }

  cleanup() {
    const cutoff = Date.now() - this.windowMs;
    for (const [ip, timestamps] of this.hits.entries()) {
      while (timestamps.length > 0 && timestamps[0] <= cutoff) timestamps.shift();
      if (timestamps.length === 0) this.hits.delete(ip);
    }
  }
}

class TokenBucket {
  constructor({ capacity, refillPerSec }) {
    this.capacity = capacity;
    this.refillPerSec = refillPerSec;
    this.tokens = capacity;
    this.lastRefill = Date.now();
  }

  consume(cost = 1) {
    const now = Date.now();
    const elapsedSec = (now - this.lastRefill) / 1000;
    if (elapsedSec > 0) {
      this.tokens = Math.min(this.capacity, this.tokens + elapsedSec * this.refillPerSec);
      this.lastRefill = now;
    }
    if (this.tokens < cost) return false;
    this.tokens -= cost;
    return true;
  }
}

module.exports = { IpRateLimiter, TokenBucket };
