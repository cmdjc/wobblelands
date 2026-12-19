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
  let db: Promise<IDBDatabase> | null = null;

  const open = () => db ??= new Promise<IDBDatabase>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('the browser storage did not respond')), OPEN_TIMEOUT_MS);
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(TABLE);
    request.onsuccess = () => { clearTimeout(timer); resolve(request.result); };
    request.onerror = () => { clearTimeout(timer); reject(request.error); };
  }).catch((err) => {
    db = null; // try again next time
    throw err;
  });

  async function run<T>(mode: IDBTransactionMode, use: (t: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const tx = (await open()).transaction(TABLE, mode);
    const request = use(tx.objectStore(TABLE));
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = tx.onerror = () => reject(tx.error ?? request.error ?? new Error('storage failed'));
    });
  }

  return {
    async read() {
      const value: unknown = await run('readonly', (t) => t.get(KEY));
      if (value === undefined) return null;
      if (typeof value !== 'string') throw new Error('the stored save is not text');
      return value;
    },
    async write(text) {
      await run('readwrite', (t) => t.put(text, KEY));
    },
  };
}
