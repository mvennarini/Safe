// Copia locale per l'uso offline (IndexedDB). Contiene gli stessi blocchi cifrati del server: senza password o
// passkey non si leggono. L'unico dato utile in chiaro e' la chiave segreta, che da sola non apre niente.
let conn: Promise<IDBDatabase> | null = null;
function base() {
  return (conn ??= new Promise((ok, no) => {
    const r = indexedDB.open("safe", 2);
    r.onupgradeneeded = (e) => { if (e.oldVersion < 1) { r.result.createObjectStore("kv"); r.result.createObjectStore("items", { keyPath: "id" }); r.result.createObjectStore("outbox", { keyPath: "id" }); } r.result.createObjectStore("files"); };
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); conn = null; }; ok(r.result); };
    r.onerror = () => no(r.error);
  }));
}
type S = "kv" | "items" | "outbox";
export const done = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
export const get = async <T>(k: string) => done((await base()).transaction("kv").objectStore("kv").get(k)) as Promise<T | undefined>;
export const all = async <T>(s: S) => done((await base()).transaction(s).objectStore(s).getAll()) as Promise<T[]>;
export const one = async <T>(s: S, k: string) => done((await base()).transaction(s).objectStore(s).get(k)) as Promise<T | undefined>;
/** Piu' scritture insieme: o tutte o nessuna, cosi' un'interruzione non lascia la copia a meta'. */
export async function write(f: (store: (s: S) => IDBObjectStore) => void | Promise<void>) {
  const tx = (await base()).transaction(["kv", "items", "outbox"], "readwrite", { durability: "strict" });
  const end = new Promise<void>((ok, no) => { tx.oncomplete = () => ok(); tx.onerror = tx.onabort = () => no(tx.error ?? new Error("archivio locale")); });
  // dentro f si puo' aspettare solo una lettura di questa stessa transazione
  try { await f((s) => tx.objectStore(s)); } catch (e) { try { tx.abort(); } catch { /* gia' chiusa */ } await end.catch(() => {}); throw e; }
  await end;
}
export const set = (k: string, v: unknown) => write((s) => { s("kv").put(v, k); });
/** Svuota tutto tranne gli allegati e, nello stesso momento, scrive cio' che resta: o entrambe le cose o nessuna. */
export const restart = (keep: Record<string, unknown>) => write((s) => { s("kv").clear(); s("items").clear(); s("outbox").clear(); for (const [k, v] of Object.entries(keep)) s("kv").put(v, k); });
export const wipe = async () => { await restart({}); await files.clear(); };
/** Gli allegati, cifrati come sul server (la chiave di ognuno sta dentro la sua voce). In transazioni loro: possono essere grandi. */
const fileStore = async (mode: IDBTransactionMode) => (await base()).transaction("files", mode).objectStore("files");
export const files = {
  get: async (id: string) => { const b = await done((await fileStore("readonly")).get(id)) as ArrayBuffer | undefined; return b ? new Uint8Array(b) : null; },
  put: async (id: string, data: Uint8Array) => { await done((await fileStore("readwrite")).put(data.slice().buffer, id)); },
  drop: async (id: string) => { await done((await fileStore("readwrite")).delete(id)); },
  ids: async () => new Set(await done((await fileStore("readonly")).getAllKeys()) as string[]),
  clear: async () => { await done((await fileStore("readwrite")).clear()); },
};
