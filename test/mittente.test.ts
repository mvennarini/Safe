import test from "node:test";
import assert from "node:assert/strict";

const B = "safari-web-extension://3F2A-77";
(globalThis as any).browser = { runtime: { id: "x", getURL: (p: string) => `${B}/${p}` } };
const { interno, indirizzo } = await import("../extension/src/msg.ts");

test("solo le pagine dell'estensione sono interne, comunque sia scritto il loro indirizzo", () => {
  for (const s of [{ url: `${B}/popup.html` }, { url: `${B}/popup.html`, origin: B }, { url: `${B.toLowerCase()}/popup.html`, origin: B.toLowerCase() }]) assert.equal(interno(s), true, JSON.stringify(s));
  for (const s of [undefined, {}, { url: "" }, { url: "https://sito.example/" }, { url: `https://sito.example/${B}/popup.html` }, { url: `${B}.sito.example/popup.html` }, { url: B }, { url: `${B}/popup.html`, origin: "null" }, { url: `${B}/popup.html`, origin: "https://sito.example" }]) assert.equal(interno(s), false, JSON.stringify(s));
});
test("un riquadro sandbox non ha un indirizzo che valga per le password", () => {
  assert.equal(indirizzo({ url: "https://banca.example/", origin: "null" }), undefined); assert.equal(indirizzo({ url: "https://banca.example/", origin: "https://banca.example" }), "https://banca.example/");
});
