// node:sqlite per JavaScriptCore: DatabaseSync sopra la libreria SQLite di iOS, chiamata da Swift.
// I valori passano come JSON; i blob come { "$b": base64 } e tornano Buffer.
import { Buffer } from "buffer";
declare const N: any;
export type SQLInputValue = null | number | bigint | string | Uint8Array;
const enc = (v: SQLInputValue) => (v instanceof Uint8Array ? { $b: Buffer.from(v).toString("base64") } : typeof v === "bigint" ? Number(v) : v === undefined ? null : v);
const dec = (row: Record<string, any> | undefined) => { if (row) for (const k in row) { const v = row[k]; if (v && typeof v === "object" && "$b" in v) row[k] = Buffer.from(v.$b, "base64"); } return row; };
const call = (h: number, sql: string, a: SQLInputValue[], mode: string) => { const r = N.sql(h, sql, JSON.stringify(a.map(enc)), mode); if (typeof r === "string" && r.startsWith("!")) throw new Error(r.slice(1)); return JSON.parse(r); };
class Statement {
  constructor(private h: number, private sql: string) {}
  get(...a: SQLInputValue[]) { return dec(call(this.h, this.sql, a, "get") ?? undefined); }
  all(...a: SQLInputValue[]) { return (call(this.h, this.sql, a, "all") as any[]).map((r) => dec(r)); }
  iterate(...a: SQLInputValue[]) { return this.all(...a)[Symbol.iterator](); }
  run(...a: SQLInputValue[]) { return call(this.h, this.sql, a, "run") as { changes: number; lastInsertRowid: number }; }
}
export class DatabaseSync {
  private h: number;
  constructor(path: string) { const r = N.sqlOpen(path); if (typeof r === "string") throw new Error(r); this.h = r; }
  exec(sql: string) { const r = N.sqlExec(this.h, sql); if (r) throw new Error(r); }
  prepare(sql: string) { return new Statement(this.h, sql); }
  close() { N.sqlClose(this.h); }
}
