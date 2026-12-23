// Una passkey nata nella parte Swift, verificata come farebbe un sito (la lancia mac/prove.sh).
import { verifyAuthenticationResponse, verifyRegistrationResponse } from "@simplewebauthn/server";
import { readFileSync } from "node:fs"; import assert from "node:assert/strict";
const p = JSON.parse(readFileSync(process.argv[2], "utf8")), site = { expectedOrigin: "https://esempio.it", expectedRPID: "esempio.it", requireUserVerification: true }, base = { id: p.id, rawId: p.id, type: "public-key", clientExtensionResults: {} };
const reg = await verifyRegistrationResponse({ response: { ...base, response: { clientDataJSON: p.client1, attestationObject: p.attestation } }, expectedChallenge: "cHJvdmEtdW5v", ...site });
// Dia e Chrome buttano la passkey se un numero o una lunghezza occupa piu' byte del necessario, o se le chiavi non sono in ordine
function severo(b, i) {
  const t = b[i] >> 5, a = b[i] & 31; let n = a, j = i + 1;
  if (a >= 24) { const w = 1 << (a - 24); assert.ok(a < 28, "CBOR: lunghezza indefinita"); n = 0; for (let k = 0; k < w; k++) n = n * 256 + b[j++]; assert.ok(n >= (w === 1 ? 24 : 2 ** (4 * w)), `CBOR: ${n} scritto in ${w} byte`); }
  if (t === 2 || t === 3) return j + n;
  if (t === 4) for (let k = 0; k < n; k++) j = severo(b, j);
  if (t === 5) for (let k = 0, prima = null; k < n; k++) { const f = severo(b, j), c = b.subarray(j, f); assert.ok(!prima || prima[0] >> 5 < c[0] >> 5 || (prima[0] >> 5 === c[0] >> 5 && (prima.length - c.length || Buffer.compare(prima, c)) < 0), "CBOR: chiavi fuori ordine"); prima = c; j = severo(b, f); }
  return j;
}
const ogg = Buffer.from(p.attestation, "base64url"); assert.equal(severo(ogg, 0), ogg.length);
assert.ok(reg.verified); const i = reg.registrationInfo; assert.equal(i.credential.id, p.id); assert.equal(i.fmt, "none"); assert.equal(i.credentialDeviceType, "multiDevice"); assert.equal(i.credentialBackedUp, true);
const cose = Buffer.from(i.credential.publicKey); assert.equal(severo(cose, 0), cose.length);
const get = (signature) => verifyAuthenticationResponse({ response: { ...base, response: { clientDataJSON: p.client2, authenticatorData: p.auth, signature, userHandle: p.user } }, expectedChallenge: "cHJvdmEtZHVl", credential: i.credential, ...site });
assert.ok((await get(p.signature)).verified);
const bad = Buffer.from(p.signature, "base64url"); bad[bad.length - 1] ^= 1; assert.ok(!(await get(bad.toString("base64url")).catch(() => ({ verified: false }))).verified);
console.log("Passkey: registrazione e accesso verificati");
