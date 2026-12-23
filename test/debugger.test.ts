// Nelle app il server gira in Node accanto alla finestra: un altro programma dello stesso utente non deve poterne accendere il
// debugger con un segnale, perche' da li' cambierebbe la pagina che legge la password.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";

test("il debugger non si accende dall'esterno", { skip: process.platform === "win32" }, async () => {
  for (const f of ["mac/Sources/Safe/Server.swift", "windows/main.cjs", "Dockerfile"]) assert.match(readFileSync(f, "utf8"), /"--disable-sigusr1", "--disable-warning/, f);
  const p = spawn(process.execPath, ["--disable-sigusr1", "-e", "setTimeout(() => {}, 3000); console.log('su')"]); let err = ""; p.stderr.on("data", (d) => (err += d));
  await new Promise((ok) => p.stdout.once("data", ok)); p.kill("SIGUSR1"); await new Promise((ok) => setTimeout(ok, 700));
  assert.ok(!/Debugger listening/.test(err), err); p.kill();
});
