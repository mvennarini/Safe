import test from "node:test";
import assert from "node:assert/strict";
import { cleanName } from "../web/src/nomi.ts";
import type { Item } from "../web/src/types.ts";
import { covers, fitSeal, twin } from "../web/src/voci.ts";

const id = "ab".repeat(32), seal = (key: string) => ({ id, key, kind: "file" as const, name: "fattura.pdf", file: "safe-abcdefgh.age", size: 10, at: 1 });
const voce = (x: Partial<Item> = {}): Item => ({ type: "note", title: "fattura.pdf", createdAt: 1, updatedAt: 1, fav: false, ...x }) as Item;

test("due chiavi con lo stesso nome non sono doppioni, e nemmeno due note diverse", () => {
  const a = voce({ seal: seal("k1") }), b = voce({ seal: seal("k2") });
  assert.notEqual(twin(a), twin(b)); assert.notEqual(twin(voce({ notes: "uno" })), twin(voce({ notes: "due" })));
  assert.notEqual(twin(voce({ totp: "ABC" })), twin(voce())); assert.notEqual(twin(voce({ fields: [{ label: "Chiave", value: "1", hidden: true }] })), twin(voce({ fields: [{ label: "Chiave", value: "2", hidden: true }] })));
  // le copie vere restano copie: date, cartella, etichette e campi vuoti non contano
  assert.equal(twin(voce({ title: " Fattura.pdf", updatedAt: 9, folder: "A", tags: ["x"], notes: "", fields: [] })), twin(voce()));
});
test("importando si salta solo cio' che non porta niente di nuovo", () => {
  assert.equal(covers(voce({ seal: seal("k1") }), voce({ seal: seal("k2") })), false); assert.equal(covers(voce(), voce({ totp: "ABC" })), false);
  assert.equal(covers(voce({ totp: "ABC", notes: "mie" }), voce()), true); assert.equal(covers(voce({ seal: seal("k1") }), voce({ seal: seal("k1") })), true);
});
test("la chiave scritta da un'altra persona e' tutta a posto o non c'e'", () => {
  assert.deepEqual(fitSeal(seal("k")), seal("k")); assert.deepEqual(fitSeal({ ...seal("k"), altro: 1, name: "x".repeat(999), size: "9" }), { ...seal("k"), name: "x".repeat(255), size: 0 });
  for (const x of [null, 1, "x", [], {}, { ...seal("k"), id: "AB" }, { ...seal("k"), id: { toString: 1 } }, { ...seal("k"), key: { toString: 1 } }, { ...seal("k"), key: "" }, { ...seal("k"), key: "x".repeat(201) }, { ...seal("k"), kind: "html" }]) assert.equal(fitSeal(x), undefined);
  assert.equal(typeof fitSeal({ ...seal("k"), file: { toString: 1, valueOf: 1 } })!.file, "string");
});
test("i nomi dei file", () => {
  for (const [a, b] of [[".env", ".env"], ["../../x", ".._.._x"], ["..", "file"], ["  a.pdf. ", "a.pdf"], ["fattura\u202Efdp.exe", "fatturafdp.exe"], ["", "file"]] as const) assert.equal(cleanName(a), b);
  assert.ok(cleanName("x".repeat(500) + ".pdf").length <= 180 && cleanName("x".repeat(500) + ".pdf").endsWith(".pdf"));
});
