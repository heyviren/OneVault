// A tiny key-value store on IndexedDB. Only ciphertext is ever written here.
let db: Promise<IDBDatabase> | undefined;

function open(): Promise<IDBDatabase> {
  db ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('onevault', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }).catch((err) => {
    db = undefined;
    throw err;
  });
  return db;
}

async function run<T>(mode: IDBTransactionMode, action: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const tx = (await open()).transaction('kv', mode);
  const req = action(tx.objectStore('kv'));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = tx.onerror = () => reject(tx.error ?? req.error);
  });
}

export const storeGet = (key: string): Promise<unknown> => run('readonly', (s) => s.get(key));
export const storeSet = (key: string, value: unknown) => run('readwrite', (s) => s.put(value, key));
export const storeDelete = (key: string) => run('readwrite', (s) => s.delete(key));
