/** Where the one autosave lives. Worlds outgrow localStorage, hence IndexedDB. */
export interface Store {
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
}

const DB = 'wobblelands';
const TABLE = 'saves';
const KEY = 'autosave';
const OPEN_TIMEOUT_MS = 4000;

export function idbStore(): Store {
  let db: IDBDatabase | null = null;
  let opening: Promise<IDBDatabase> | null = null;

  const open = () => opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('the browser storage did not respond')), OPEN_TIMEOUT_MS);
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(TABLE);
    request.onsuccess = () => { clearTimeout(timer); db = request.result; resolve(db); };
    request.onerror = () => { clearTimeout(timer); reject(request.error); };
  }).catch((err) => {
    opening = null; // try again next time
    throw err;
  });

  function run<T>(on: IDBDatabase, mode: IDBTransactionMode, use: (t: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      const tx = on.transaction(TABLE, mode);
      const request = use(tx.objectStore(TABLE));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = tx.onerror = () => reject(tx.error ?? request.error ?? new Error('storage failed'));
      // Without this a save begun while the page is closing may never be committed.
      tx.commit?.();
    });
  }

  return {
    async read() {
      const value: unknown = await run(await open(), 'readonly', (t) => t.get(KEY));
      if (value === undefined) return null;
      if (typeof value !== 'string') throw new Error('the stored save is not text');
      return value;
    },
    async write(text) {
      // No await before the transaction when already open: on page hide there may be no later turn.
      await run(db ?? await open(), 'readwrite', (t) => t.put(text, KEY));
    },
  };
}
