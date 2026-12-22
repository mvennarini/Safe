// Il cestino che si svuota da solo: qui un conto sbagliato cancella password, quindi si provano i bordi.
import test from "node:test";
import assert from "node:assert/strict";
import { daysLeft, goesAt, isDue, SHARED_DAYS } from "../web/src/trash.ts";
const D = 864e5, T = new Date(2026, 11, 22, 15).getTime();

test("cestino: quando scade una voce", () => {
  const rule = { days: 7, since: T, shared: T };
  assert.equal(goesAt({}, false, rule, T), null);
  assert.equal(goesAt({ trashedAt: T - 400 * D }, false, rule, T), T + 7 * D, "le voci vecchie partono da quando c'e' la regola");
  assert.equal(goesAt({ trashedAt: T + 3 * D }, false, rule, T), T + 10 * D);
  assert.equal(goesAt({ trashedAt: T }, true, rule, T), T + SHARED_DAYS * D, "la scelta personale non tocca le condivise");
  assert.equal(goesAt({ trashedAt: T }, true, { ...rule, days: 0 }, T), T + SHARED_DAYS * D);
  assert.equal(goesAt({ trashedAt: T }, false, { ...rule, days: 0 }, T), null);
  assert.equal(goesAt({ trashedAt: T - 400 * D }, false, undefined, T), T + 30 * D, "senza regola non scade niente adesso");
  for (const days of [NaN, -5]) assert.equal(goesAt({ trashedAt: T }, false, { ...rule, days }, T), null);
});
test("cestino: si elimina solo se dispositivo e server sono d'accordo", () => {
  assert.equal(isDue(T, T, T), true); assert.equal(isDue(T, T - 1, T + D), false); assert.equal(isDue(T, T + 900 * D, T - 1), false);
  assert.equal(isDue(T, T + D, null), false); assert.equal(isDue(null, T, T), false);
});
test("cestino: i giorni sono quelli del calendario, anche col cambio dell'ora", () => {
  assert.equal(daysLeft(new Date(2026, 11, 22, 23, 59).getTime(), T), 0); assert.equal(daysLeft(new Date(2026, 11, 23, 0, 1).getTime(), T), 1);
  assert.equal(daysLeft(T - 9 * D, T), 0); assert.equal(daysLeft(new Date(2026, 2, 30).getTime(), new Date(2026, 2, 28).getTime()), 2); assert.equal(daysLeft(new Date(2026, 9, 26).getTime(), new Date(2026, 9, 24).getTime()), 2);
});
