/** Kho nhỏ trong trình duyệt (IndexedDB) để việc đang làm không mất khi mất mạng hoặc lỡ đóng trang. */
let db: Promise<IDBDatabase> | null = null;
const open = () => (db ??= new Promise((ok, no) => { const r = indexedDB.open('qlbs', 1); r.onupgradeneeded = () => r.result.createObjectStore('kho'); r.onsuccess = () => ok(r.result); r.onerror = () => { db = null; no(r.error); }; }));
const run = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) => { const d = await open(); return new Promise<T>((ok, no) => { const t = d.transaction('kho', mode), r = f(t.objectStore('kho')); t.oncomplete = () => ok(r.result); t.onerror = () => no(t.error); t.onabort = () => no(t.error); }); };
export const keep = (key: string, value: unknown) => run('readwrite', (s) => s.put(value, key)).then(() => undefined);
export const recall = <T>(key: string) => run<T | undefined>('readonly', (s) => s.get(key) as IDBRequest<T | undefined>);
