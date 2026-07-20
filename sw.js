
const CACHE_NAME = 'ai-meeting-assistant-v1';
// This list should include all the files that make up the "app shell"
const urlsToCache = [
  '/',
  '/index.html',
  '/index.tsx',
  '/App.tsx',
  '/types.ts',
  '/constants.tsx',
  '/services/geminiService.ts',
  '/services/authService.ts',
  '/components/Icons.tsx',
  'https://cdn.tailwindcss.com'
  // Note: Caching external resources like Google Fonts or aistudiocdn can be complex.
  // For simplicity, this example focuses on caching local app files.
  // A production-ready service worker might use a more advanced caching strategy for external assets.
];

// Install the service worker and cache the app shell
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => {
        console.log('Opened cache and caching app shell');
        // Use addAll to fetch and cache all the specified URLs.
        // If any fetch fails, the entire service worker installation fails.
        return cache.addAll(urlsToCache).catch(error => {
          console.error('Failed to cache app shell:', error);
        });
      })
  );
});

// Intercept network requests and serve from cache if available
self.addEventListener('fetch', event => {
  event.respondWith(
    caches.match(event.request)
      .then(response => {
        // If a matching response is found in the cache, return it
        if (response) {
          return response;
        }
        // If the request is not in the cache, fetch it from the network
        return fetch(event.request);
      })
  );
});

// Clean up old caches when a new service worker is activated
self.addEventListener('activate', event => {
  const cacheWhitelist = [CACHE_NAME];
  event.waitUntil(
    caches.keys().then(cacheNames => {
      return Promise.all(
        cacheNames.map(cacheName => {
          // If the cache name is not in our whitelist, delete it
          if (cacheWhitelist.indexOf(cacheName) === -1) {
            return caches.delete(cacheName);
          }
        })
      );
    })
  );
});
