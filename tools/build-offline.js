import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

async function collect(directory) {
  const entries = await readdir(directory,{withFileTypes:true});
  const lists = await Promise.all(entries.map(entry => {
    const file = join(directory,entry.name);
    return entry.isDirectory() ? collect(file) : [file];
  }));
  return lists.flat();
}

const files = (await collect('dist')).filter(file => !file.endsWith('sw.js')).sort();
const hash = createHash('sha256');
for (const file of files) hash.update(await readFile(file));
const version = hash.digest('hex').slice(0,16);
const urls = files.map(file => './' + relative('dist',file).replaceAll('\\','/'));
const worker = `const cacheName = 'janbul-${version}';
const files = ${JSON.stringify(urls)};
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(files)));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(key => key.startsWith('janbul-') && key !== cacheName).map(key => caches.delete(key)))
  ).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  const scope = self.registration.scope;
  if (!request.url.startsWith(scope)) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.open(cacheName).then(cache => cache.match(new URL('index.html', scope)))));
  } else {
    event.respondWith(caches.open(cacheName).then(cache =>
      cache.match(request).then(response => response || fetch(request))
    ));
  }
});
`;
await writeFile('dist/sw.js',worker);
