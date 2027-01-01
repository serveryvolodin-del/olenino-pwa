"use strict";

const cachePrefix = `olenino-pwa:${self.registration.scope}`;
const cacheName = `${cachePrefix}v11`;
const shell = ["./", "./index.html", "./styles.css?v=11", "./app.js?v=8", "./notebook.js?v=2",
  "./photo-reports.js?v=1", "./manifest.webmanifest",
  "./assets/parish-logo.png", "./assets/olenino-cover.png?v=5", "./assets/molodoy-tud.png"];
const shellUrls = new Set(shell.map((path) => new URL(path, self.registration.scope).href));

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) =>
    cache.addAll(shell.map((path) => new Request(path, { cache: "reload" })))));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith(cachePrefix) && name !== cacheName)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (!shellUrls.has(url.href)) url.search = "";
  if (event.request.method !== "GET" || !shellUrls.has(url.href)) return;

  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    try {
      const response = await fetch(event.request);
      if (response.ok && response.type === "basic") {
        await cache.put(url.href, response.clone());
      }
      return response;
    } catch (error) {
      const cached = await cache.match(url.href);
      if (cached) return cached;
      throw error;
    }
  })());
});
