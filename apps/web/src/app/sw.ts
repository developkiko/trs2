import { defaultCache } from '@serwist/next/worker';
import { CacheFirst, StaleWhileRevalidate, ExpirationPlugin, CacheableResponsePlugin } from 'serwist';
import type { PrecacheEntry, SerwistGlobalConfig } from 'serwist';
import { Serwist } from 'serwist';

declare const self: ServiceWorkerGlobalScope &
  SerwistGlobalConfig & {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  };

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    // Game assets are effectively immutable (hashed chunk names, static art
    // paths): cache-first with a generous ceiling so the game runs offline.
    {
      matcher: ({ url }) =>
        url.origin === self.location.origin &&
        (url.pathname.startsWith('/assets/images/') ||
          url.pathname.startsWith('/assets/metadata/') ||
          url.pathname.startsWith('/icons/') ||
          url.pathname.startsWith('/_next/static/')),
      handler: new CacheFirst({
        cacheName: 'game-assets',
        plugins: [
          new ExpirationPlugin({ maxEntries: 600, maxAgeSeconds: 60 * 60 * 24 * 30 }),
          new CacheableResponsePlugin({ statuses: [0, 200] }),
        ],
      }),
    },
    // Maps (.aem/.json): stale-while-revalidate, playable offline after first load.
    {
      matcher: ({ url }) => url.origin === self.location.origin && url.pathname.startsWith('/assets/maps/'),
      handler: new StaleWhileRevalidate({
        cacheName: 'game-maps',
        plugins: [
          new ExpirationPlugin({ maxEntries: 100, maxAgeSeconds: 60 * 60 * 24 * 7 }),
          new CacheableResponsePlugin({ statuses: [0, 200] }),
        ],
      }),
    },
    ...defaultCache,
  ],
});

serwist.addEventListeners();
