"use strict";

const cachePrefix = `olenino-pwa:${self.registration.scope}`;
const assetVersion = "0.6.2";
const cacheName = `${cachePrefix}v${assetVersion}`;
const htmlPath = `./index.html?v=${assetVersion}`;
const shell = [
  htmlPath, `./styles.css?v=${assetVersion}`, `./png-filename.js?v=${assetVersion}`, `./app.js?v=${assetVersion}`,
  `./schedule-archive.js?v=${assetVersion}`, "./notebook.js?v=0.6",
  "./calendar.js?v=0.6", "./data/calendar-2027.json",
  "./photo-library.js?v=0.6", `./photo-reports.js?v=${assetVersion}`,
  `./manifest.webmanifest?v=${assetVersion}`, "./favicon.ico", "./assets/apple-touch-icon.png",
  "./assets/app-icon-192.png", "./assets/app-icon-512.png",
  "./assets/app-icon-maskable-192.png", "./assets/app-icon-maskable-512.png",
  "./assets/olenino-home-illustration.webp", "./assets/olenino-cover.png?v=5", "./assets/molodoy-tud.png"
];
const rootUrl = self.registration.scope;
const indexUrl = new URL("index.html", rootUrl).href;
const shellPage = new URL(htmlPath, rootUrl).href;
const shellUrls = new Set(shell.map((path) => new URL(path, rootUrl).href));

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
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  // Keep the installed HTML and its versioned assets together while an update waits.
  const path = new URL(url.pathname, url.origin).href;
  const key = path === rootUrl || path === indexUrl ? shellPage : url.href;
  if (!shellUrls.has(key)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    return await cache.match(key) || fetch(event.request);
  })());
});
