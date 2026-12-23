// Una passkey nata nella parte Swift, verificata come farebbe un sito (la lancia mac/prove.sh).
import { verifyAuthenticationResponse, verifyRegistrationResponse } from "@simplewebauthn/server";
import { readFileSync } from "node:fs"; import assert from "node:assert/strict";
const p = JSON.parse(readFileSync(process.argv[2], "utf8")), site = { expectedOrigin: "https://esempio.it", expectedRPID: "esempio.it", requireUserVerification: true }, base = { id: p.id, rawId: p.id, type: "public-key", clientExtensionResults: {} };
const reg = await verifyRegistrationResponse({ response: { ...base, response: { clientDataJSON: p.client1, attestationObject: p.attestation } }, expectedChallenge: "cHJvdmEtdW5v", ...site });
assert.ok(reg.verified); const i = reg.registrationInfo; assert.equal(i.credential.id, p.id); assert.equal(i.fmt, "none"); assert.equal(i.credentialDeviceType, "multiDevice"); assert.equal(i.credentialBackedUp, true);
const get = (signature) => verifyAuthenticationResponse({ response: { ...base, response: { clientDataJSON: p.client2, authenticatorData: p.auth, signature, userHandle: p.user } }, expectedChallenge: "cHJvdmEtZHVl", credential: i.credential, ...site });
assert.ok((await get(p.signature)).verified);
const bad = Buffer.from(p.signature, "base64url"); bad[bad.length - 1] ^= 1; assert.ok(!(await get(bad.toString("base64url")).catch(() => ({ verified: false }))).verified);
console.log("Passkey: registrazione e accesso verificati");
