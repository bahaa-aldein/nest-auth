import type { ConfigService } from '@nestjs/config';
import { CacheService } from '../../../src/common/cache.service.js';
import type { EnvironmentVariables } from '../../../src/config/env.validation.js';

// Nothing listens on port 1, so every command fails.
const UNREACHABLE_REDIS_URL = 'redis://localhost:1';

// A CacheService with a fake config: the only setting it reads is REDIS_URL.
const createCache = (redisUrl?: string) =>
  new CacheService({
    get: () => redisUrl,
  } as unknown as ConfigService<EnvironmentVariables, true>);

describe('CacheService when Redis fails', () => {
  let cacheService: CacheService;

  beforeEach(() => {
    cacheService = createCache(UNREACHABLE_REDIS_URL);
  });

  // A client that cannot connect keeps trying until it is closed.
  afterEach(async () => {
    await cacheService?.onApplicationShutdown();
  });

  it('get returns null', async () => {
    const result = await cacheService.get('TEST_KEY');
    expect(result).toBe(null);
  });

  it('set and delete do not throw', async () => {
    await expect(
      cacheService.set('TEST_KEY', '{}', 300),
    ).resolves.toBeUndefined();
    await expect(cacheService.delete('TEST_KEY')).resolves.toBeUndefined();
  });
});
