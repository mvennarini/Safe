import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { luogo, stessoSito, vale } from "../web/src/siti.ts";
import { net } from "../server/http.ts";

const P = JSON.parse(readFileSync(new URL("./siti-prove.json", import.meta.url), "utf8")) as { proprietario: [string, string | null][]; diversi: [string, string][]; uguali: [string, string][] };

test("siti: conta chi possiede il dominio, compresi quelli condivisi (duckdns.org, github.io)", () => {
  for (const [h, r] of P.proprietario) assert.equal(luogo(h)?.r ?? null, r, h);
  for (const [a, b] of P.diversi) { assert.ok(!stessoSito(luogo(a), luogo(b)), `${a} / ${b}`); assert.ok(!stessoSito(luogo(b), luogo(a)), `${b} / ${a}`); }
  for (const [a, b] of P.uguali) { assert.ok(stessoSito(luogo(a), luogo(b)), `${a} / ${b}`); assert.ok(stessoSito(luogo(b), luogo(a)), `${b} / ${a}`); }
});

test("siti: una voce https non si propone su una pagina http", () => {
  assert.ok(vale("https://esempio.it/login", "https://esempio.it/")); assert.ok(!vale("https://esempio.it", "http://esempio.it/"));
  assert.ok(!vale("esempio.it", "http://esempio.it/"), "senza schema: https"); assert.ok(vale("esempio.it", "https://www.esempio.it/"));
  assert.ok(vale("http://esempio.it", "http://esempio.it/")); assert.ok(vale("http://esempio.it", "https://esempio.it/"));
  assert.ok(vale("192.168.1.10:8080", "http://192.168.1.10:8080/")); assert.ok(vale("nas", "http://nas/")); assert.ok(vale("nas.lan:5000", "http://nas.lan:5000/")); assert.ok(vale("localhost:3000", "http://localhost:3000/"));
  for (const u of ["", undefined, "javascript:alert(1)", "file:///etc/passwd", "androidapp://com.esempio", "http://"]) assert.equal(luogo(u), null, String(u));
});

test("limiti: con IPv6 conta la rete /64, con IPv4 l'indirizzo", () => {
  assert.equal(net("2001:db8:1:2:aaaa::1"), net("2001:db8:1:2:bbbb:cccc:dddd:2")); assert.notEqual(net("2001:db8:1:2::1"), net("2001:db8:1:3::1"));
  assert.equal(net("2001:db8::1"), "2001:db8:0:0::/64"); assert.equal(net("::1"), "0:0:0:0::/64"); assert.equal(net("fe80::1%en0"), "fe80:0:0:0::/64");
  assert.equal(net("::ffff:203.0.113.7"), "203.0.113.7"); assert.equal(net("203.0.113.7"), "203.0.113.7"); assert.notEqual(net("203.0.113.7"), net("203.0.113.8"));
});
