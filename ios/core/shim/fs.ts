// node:fs per JavaScriptCore: le poche funzioni sincrone che usano archivio, copie e cartella sincronizzata.
import { Buffer } from "buffer";
declare const N: any;
const fail = (r: unknown) => { if (typeof r === "string" && r.startsWith("!")) { const e: any = new Error(r.slice(1)); e.code = r.slice(1).split(":")[0]; throw e; } return r; };
export const existsSync = (p: string): boolean => N.fsExists(p);
export function readFileSync(p: string, enc?: string | { encoding?: string }) {
  const b = Buffer.from(fail(N.fsRead(p)) as string, "base64"), e = typeof enc === "string" ? enc : enc?.encoding;
  return e ? b.toString(e as BufferEncoding) : b;
}
export function writeFileSync(p: string, data: string | Uint8Array, o?: { flag?: string; mode?: number } | string) {
  const b = typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data);
  fail(N.fsWrite(p, b.toString("base64"), typeof o === "object" && o?.flag === "wx"));
}
export function mkdirSync(p: string, _o?: unknown) { fail(N.fsMkdir(p)); }
export function readdirSync(p: string, o?: { withFileTypes?: boolean }): any[] {
  const list = JSON.parse(fail(N.fsList(p)) as string) as { name: string; dir: boolean }[];
  return o?.withFileTypes ? list.map((f) => ({ name: f.name, isDirectory: () => f.dir, isFile: () => !f.dir })) : list.map((f) => f.name);
}
export function rmSync(p: string, o?: { force?: boolean; recursive?: boolean }) { const r = N.fsRemove(p); if (!o?.force) fail(r); }
export function renameSync(a: string, b: string) { fail(N.fsRename(a, b)); }
export function statSync(p: string) { const s = JSON.parse(fail(N.fsStat(p)) as string); return { isDirectory: () => s.dir, isFile: () => !s.dir, size: s.size, mtimeMs: s.mtime }; }
export function chmodSync(p: string, mode: number) { N.fsChmod(p, mode); }
/** Su iPhone la cartella si rilegge a giro fisso e quando l'app torna in primo piano: niente osservatori sul file system. */
export function watch(_p: string, _o?: unknown, _f?: unknown) { return { close() {}, on() { return this; } }; }
export type FSWatcher = ReturnType<typeof watch>;
export default { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, renameSync, statSync, chmodSync, watch };
