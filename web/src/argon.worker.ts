// Argon2id lavora qui, fuori dalla pagina: l'animazione della porta resta fluida mentre il conto occupa 128 MB.
import { argon2id } from "hash-wasm";
self.onmessage = async (e: MessageEvent) => {
  const { password, salt, kdf } = e.data;
  try {
    const out = await argon2id({ password, salt, memorySize: kdf.m, iterations: kdf.t, parallelism: kdf.p, hashLength: 64, outputType: "binary" });
    self.postMessage({ out });
  } catch (err) { self.postMessage({ error: String(err) }); }
};
