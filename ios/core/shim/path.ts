export const sep = "/";
const norm = (p: string) => { const abs = p.startsWith("/"), out: string[] = []; for (const s of p.split("/")) { if (!s || s === ".") continue; if (s === "..") out.pop(); else out.push(s); } return (abs ? "/" : "") + out.join("/"); };
export const join = (...p: string[]) => norm(p.filter(Boolean).join("/"));
export const dirname = (p: string) => { const n = norm(p), i = n.lastIndexOf("/"); return i <= 0 ? (n.startsWith("/") ? "/" : ".") : n.slice(0, i); };
export const basename = (p: string) => norm(p).split("/").pop() ?? "";
export const extname = (p: string) => { const b = basename(p), i = b.lastIndexOf("."); return i > 0 ? b.slice(i) : ""; };
export const relative = (from: string, to: string) => { const a = norm(from).split("/"), b = norm(to).split("/"); let i = 0; while (i < a.length && a[i] === b[i]) i++; return [...a.slice(i).map(() => ".."), ...b.slice(i)].join("/"); };
export default { sep, join, dirname, basename, extname, relative };
