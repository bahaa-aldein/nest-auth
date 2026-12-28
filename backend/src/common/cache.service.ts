import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import { randomInt } from 'node:crypto';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { FAIL_FAST_REDIS_OPTIONS } from './throttler-options.js';

const MAX_TTL_JITTER_SECONDS = 60;

// The profile cache. Redis is optional, and a Redis error never reaches the request.
@Injectable()
export class CacheService {
  private readonly logger = new Logger(CacheService.name);
  private readonly redis: Redis | undefined;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    const url = config.get('REDIS_URL', { infer: true });
    // Without an address there is no client, and every method does nothing.
    if (!url) {
      this.logger.log('REDIS_URL is not set, the profile cache is off');
      return;
    }

    this.logger.log('Profiles are cached in Redis');
    this.redis = new Redis(url, FAIL_FAST_REDIS_OPTIONS);
    this.redis.on('error', (error: Error) => {
      this.logger.warn(
        `Redis connection problem: ${error.message || (error as NodeJS.ErrnoException).code}`,
      );
    });
  }

  async set(key: string, value: string, baseTtlSeconds: number): Promise<void> {
    try {
      // Keys written at the same moment must not expire at the same moment.
      // randomInt excludes the upper bound.
      const jitter = randomInt(0, MAX_TTL_JITTER_SECONDS + 1);
      // Without await, a failed command would escape this try and stop the process.
      await this.redis?.set(key, value, 'EX', baseTtlSeconds + jitter);
    } catch (error) {
      this.logFailure(
        `Cache write for ${key} failed or was not confirmed`,
        error,
      );
    }
  }

  async get<T>(key: string): Promise<T | null> {
    if (!this.redis) return null;

    try {
      const value = await this.redis.get(key);
      if (value !== null) return JSON.parse(value) as T;
      return null;
    } catch (error) {
      this.logFailure(
        `Cache read failed for ${key}, treating it as a miss`,
        error,
      );
      return null;
    }
  }

  async delete(key: string): Promise<void> {
    try {
      await this.redis?.del(key);
    } catch (error) {
      this.logFailure(
        `Cache delete failed for ${key}, it may be stale until it expires`,
        error,
      );
    }
  }

  async onApplicationShutdown(): Promise<void> {
    try {
      await this.redis?.quit();
    } catch {
      // Already disconnected: nothing to close.
    }
  }

  private logFailure(message: string, error: unknown): void {
    const reason = error instanceof Error ? error.message : String(error);
    this.logger.error(`${message}: ${reason}`);
  }
}
