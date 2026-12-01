// IndexedDB: positions (key id), history (key date), kv (settings, last snapshot).
let dbPromise;
function open() {
  return (dbPromise ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('gold-tracker', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('positions', { keyPath: 'id' });
      r.result.createObjectStore('history', { keyPath: 'date' });
      r.result.createObjectStore('kv');
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  }));
}

/** Runs fn(stores) in one transaction; resolves after commit with fn's request result (if any). */
async function tx(names, mode, fn) {
  const t = (await open()).transaction(names, mode);
  const stores = [names].flat().map((n) => t.objectStore(n));
  const out = fn(...stores);
  await new Promise((resolve, reject) => {
    t.oncomplete = resolve;
    t.onerror = t.onabort = () => reject(t.error);
  });
  return out instanceof IDBRequest ? out.result : undefined;
}

export const getAll = (store) => tx(store, 'readonly', (s) => s.getAll());
export const getKv = (key) => tx('kv', 'readonly', (s) => s.get(key));
export const putKv = (key, value) => tx('kv', 'readwrite', (s) => { s.put(value, key); });
export const putMany = (store, items) => tx(store, 'readwrite', (s) => { items.forEach((i) => s.put(i)); });
export const delMany = (store, keys) => tx(store, 'readwrite', (s) => { keys.forEach((k) => s.delete(k)); });
export const put = (store, item) => putMany(store, [item]);

/** Replace all app data in one transaction (backup import): all or nothing. Sync keys in kv stay. */
export const replaceAll = ({ positions, history, settings, snap, deleted }) =>
  tx(['positions', 'history', 'kv'], 'readwrite', (p, h, kv) => {
    p.clear(); h.clear();
    positions.forEach((x) => p.put(x));
    history.forEach((x) => h.put(x));
    kv.put(settings, 'settings');
    kv.put(deleted, 'deleted');
    if (snap) kv.put(snap, 'snap'); else kv.delete('snap');
  });

/** Write a sync result in one transaction. */
export const syncWrite = ({ delIds, positions, history, deleted, settings }) =>
  tx(['positions', 'history', 'kv'], 'readwrite', (p, h, kv) => {
    delIds.forEach((id) => p.delete(id));
    positions.forEach((x) => p.put(x));
    history.forEach((x) => h.put(x));
    kv.put(deleted, 'deleted');
    if (settings) kv.put(settings, 'settings');
  });
