// Le esportazioni degli altri gestori, con dati inventati nella forma che ognuno scrive davvero.
import test from "node:test";
import assert from "node:assert/strict";
import { strToU8, zipSync } from "fflate";
import type { Item } from "../web/src/types.ts";

// i testi in due lingue guardano la pagina: qui se ne finge una
Object.assign(globalThis, { localStorage: { getItem: () => "it", setItem() {} }, document: { documentElement: {} } });
const { ImportError, parseCsv, readImport } = await import("../web/src/import.ts");

const read = (s: string | object) => readImport(strToU8(typeof s === "string" ? s : JSON.stringify(s)));
const by = (l: Item[], title: string) => { const i = l.find((x) => x.title === title); assert.ok(i, `manca "${title}" fra ${l.map((x) => x.title)}`); return i; };
const field = (i: Item, label: string) => i.fields?.find((f) => f.label === label);
const why = (w: string) => (e: unknown) => e instanceof ImportError && (e as { why?: string }).why === w;

test("importa: Bitwarden e Vaultwarden, con identita', chiavi SSH e cestino", () => {
  const r = read({ encrypted: false, folders: [{ id: "f", name: "Casa/Rete" }], items: [
    { type: 1, name: "Posta", folderId: "f", favorite: true, notes: "nota", creationDate: "2024-01-02T03:04:05Z", revisionDate: "2025-01-02T03:04:05Z", fields: [{ name: "PIN", value: "9", type: 1 }, { name: "Piano", value: "2", type: 0 }], login: { username: "anna", password: " p w ", totp: "JBSWY3DPEHPK3PXP", uris: [{ uri: "https://posta.example" }], fido2Credentials: [{}] }, passwordHistory: [{ password: "vecchia", lastUsedDate: "2024-06-01T00:00:00Z" }] },
    { type: 3, name: "Visa", card: { cardholderName: "Anna", number: "4111", expMonth: "3", expYear: "2029", code: "123" } }, { type: 2, name: "Nota", notes: "testo" },
    { type: 4, name: "Io", identity: { firstName: "Anna", lastName: "Verdi", ssn: "XYZ", address1: "Via 1", city: "Roma", company: "Ditta" } }, { type: 5, name: "Chiave", sshKey: { privateKey: "PRIV", publicKey: "ssh-ed25519 A", keyFingerprint: "SHA256:x" } }, { type: 1, name: "Buttata", deletedDate: "2025-01-01T00:00:00Z", login: { username: "x" } }] });
  assert.equal(r.from, "Bitwarden"); assert.equal(r.items.length, 6); assert.equal(r.passkeys, 1);
  const p = by(r.items, "Posta"); assert.equal(p.password, " p w ", "gli spazi di una password contano"); assert.equal(p.folder, "Casa/Rete"); assert.ok(p.fav); assert.equal(p.createdAt, Date.UTC(2024, 0, 2, 3, 4, 5)); assert.equal(p.history?.[0]?.password, "vecchia"); assert.equal(field(p, "PIN")?.hidden, true); assert.equal(field(p, "Piano")?.hidden, false);
  assert.deepEqual(by(r.items, "Visa").card, { holder: "Anna", number: "4111", expiry: "03/29", cvv: "123", pin: "" });
  const io = by(r.items, "Io"); assert.equal(io.type, "identity"); assert.equal(io.extra?.tax, "XYZ"); assert.match(io.extra?.address ?? "", /Via 1\nRoma/); assert.equal(field(io, "company")?.value, "Ditta");
  assert.equal(by(r.items, "Chiave").extra?.private, "PRIV"); assert.ok(by(r.items, "Buttata").trashedAt); assert.throws(() => read({ encrypted: true, data: "x" }), why("cifrato"));
});

const PROTON = { version: "1.21.2", userId: "u", encrypted: false, vaults: {
  a: { name: "Personale", items: [
    { state: 1, pinned: true, createTime: 1700000000, modifyTime: 1710000000, aliasEmail: null, data: { type: "login", metadata: { name: "Forum", note: "n" }, extraFields: [{ fieldName: "Codice", type: "hidden", data: { content: "42" } }, { fieldName: "Altro 2FA", type: "totp", data: { totpUri: "otpauth://totp/a?secret=JBSWY3DPEHPK3PXP" } }], content: { itemEmail: "anna@posta.example", itemUsername: "anna", password: "pw1", urls: ["https://forum.example/"], totpUri: "otpauth://totp/x?secret=JBSWY3DPEHPK3PXP", passkeys: [{}] } } },
    { state: 2, createTime: 1, modifyTime: 1, data: { type: "note", metadata: { name: "Cestinata", note: "x" }, extraFields: [], content: {} } }, { state: 1, aliasEmail: "alias@passmail.example", data: { type: "alias", metadata: { name: "Alias", note: "" }, extraFields: [], content: {} } }] },
  b: { name: "Lavoro", items: [
    { state: 1, data: { type: "creditCard", metadata: { name: "Carta", note: "" }, extraFields: [], content: { cardholderName: "Anna", number: "5500", verificationNumber: "321", expirationDate: "2030-07", pin: "1234" } } },
    { state: 1, data: { type: "wifi", metadata: { name: "Ufficio", note: "" }, extraFields: [], content: { ssid: "rete", password: "wpw", security: 2, sections: [{ sectionName: "Altro", sectionFields: [{ fieldName: "Piano", type: "text", data: { content: "3" } }] }] } } },
    { state: 1, data: { type: "identity", metadata: { name: "Io", note: "" }, extraFields: [], content: { fullName: "Anna Maria Verdi", birthdate: "1990-02-03", streetAddress: "Via 1", city: "Roma", company: "Ditta" } } },
    { state: 1, data: { type: "sshKey", metadata: { name: "SSH", note: "" }, extraFields: [], content: { privateKey: "PRIV", publicKey: "PUB", sections: [] } } }] } } };
test("importa: Proton Pass, JSON, ZIP e CSV; quello cifrato con PGP si rifiuta", () => {
  const zip = readImport(zipSync({ "Proton Pass/data.json": strToU8(JSON.stringify(PROTON)), "Proton Pass/files/foto.png": strToU8("x") }));
  assert.equal(zip.files, 1);
  for (const r of [read(PROTON), zip]) {
    assert.equal(r.from, "Proton Pass"); assert.equal(r.items.length, 7); assert.equal(r.passkeys, 1);
    const f = by(r.items, "Forum"); assert.equal(f.username, "anna"); assert.equal(field(f, "Email")?.value, "anna@posta.example"); assert.equal(f.folder, "Personale"); assert.ok(f.fav); assert.equal(f.createdAt, 1700000000000); assert.match(f.totp ?? "", /^otpauth/); assert.equal(field(f, "Codice")?.value, "42"); assert.match(field(f, "Altro 2FA")?.value ?? "", /^otpauth/);
    assert.ok(by(r.items, "Cestinata").trashedAt); assert.equal(by(r.items, "Alias").username, "alias@passmail.example"); assert.equal(by(r.items, "Carta").card?.expiry, "07/30"); assert.equal(by(r.items, "Carta").card?.pin, "1234");
    const w = by(r.items, "Ufficio"); assert.deepEqual(w.wifi, { ssid: "rete", security: "WPA" }); assert.equal(w.password, "wpw"); assert.equal(field(w, "Altro: Piano")?.value, "3"); assert.equal(by(r.items, "Io").extra?.last, "Verdi"); assert.equal(by(r.items, "SSH").extra?.private, "PRIV");
  }
  const c = read('type,name,url,email,username,password,note,totp,createTime,modifyTime,vault\nlogin,Forum,"https://a.example, https://b.example",a@x.example,,pw,"riga 1\nriga 2",,1700000000,1700000000,Casa\nnote,Appunti,,,,,ciao,,1700000000,1700000000,Casa\n');
  assert.equal(c.from, "Proton Pass"); assert.deepEqual(by(c.items, "Forum").urls, ["https://a.example", "https://b.example"]); assert.equal(by(c.items, "Forum").username, "a@x.example"); assert.equal(by(c.items, "Forum").notes, "riga 1\nriga 2"); assert.equal(by(c.items, "Appunti").type, "note"); assert.equal(by(c.items, "Appunti").folder, "Casa");
  assert.throws(() => readImport(zipSync({ "Proton Pass/data.pgp": strToU8("x") })), why("cifrato")); assert.throws(() => read("-----BEGIN PGP MESSAGE-----\nabc"), why("cifrato"));
});

test("importa: 1Password .1pux e CSV", () => {
  const f = (id: string, title: string, value: object) => ({ id, title, value }), it = (categoryUuid: string, title: string, details: object, more: object = {}) => ({ uuid: title, favIndex: 0, createdAt: 1600000000, updatedAt: 1650000000, state: "active", categoryUuid, details, overview: { title, url: "" }, ...more });
  const data = { accounts: [{ attrs: {}, vaults: [{ attrs: { name: "Privata" }, items: [
    it("001", "Forum", { loginFields: [{ designation: "username", value: "anna", fieldType: "T", name: "u" }, { designation: "password", value: "pw", fieldType: "P", name: "p" }, { name: "ricordami", value: "on", fieldType: "C" }], notesPlain: "nota", sections: [{ title: "Altro", fields: [f("TOTP_1", "one-time password", { totp: "otpauth://totp/x?secret=JBSWY3DPEHPK3PXP" }), f("x", "Domanda", { concealed: "gatto" }), f("e", "Contatto", { email: { email_address: "a@x.example", provider: null } })] }], passwordHistory: [{ value: "prima", time: 1610000000 }] }, { favIndex: 1, overview: { title: "Forum", url: "https://forum.example", urls: [{ label: "sito", url: "https://forum.example" }, { label: "app", url: "https://app.forum.example" }], tags: ["web"] } }),
    it("002", "Carta", { sections: [{ title: "", fields: [f("cardholder", "nome", { string: "Anna" }), f("ccnum", "numero", { creditCardNumber: "4111" }), f("cvv", "cvv", { concealed: "123" }), f("expiry", "scade", { monthYear: 202907 }), f("bank", "banca", { string: "Banca X" })] }] }),
    it("114", "SSH", { sections: [{ title: "", fields: [f("private_key", "k", { sshKey: { privateKey: "PRIV", metadata: { publicKey: "PUB", fingerprint: "FP" } } })] }] }), it("003", "Nota", { notesPlain: "testo" }, { state: "archived" }), it("006", "Contratto", { documentAttributes: { fileName: "c.pdf" } }),
    it("110", "Server", { sections: [{ title: "", fields: [f("url", "URL", { string: "10.0.0.1" }), f("username", "u", { string: "root" }), f("password", "p", { concealed: "toor" })] }] })] }] }] };
  const r = readImport(zipSync({ "export.attributes": strToU8('{"version":3}'), "export.data": strToU8(JSON.stringify(data)), "files/abc___c.pdf": strToU8("pdf") }));
  assert.equal(r.from, "1Password"); assert.equal(r.items.length, 6); assert.equal(r.files, 1);
  const a = by(r.items, "Forum"); assert.equal(a.username, "anna"); assert.equal(a.password, "pw"); assert.deepEqual(a.urls, ["https://forum.example", "https://app.forum.example"]); assert.match(a.totp ?? "", /^otpauth/); assert.deepEqual(a.tags, ["web"]); assert.ok(a.fav); assert.equal(field(a, "Domanda")?.hidden, true); assert.equal(field(a, "Contatto")?.value, "a@x.example"); assert.equal(field(a, "ricordami"), undefined); assert.equal(a.history?.[0]?.at, 1610000000000);
  assert.deepEqual(by(r.items, "Carta").card, { holder: "Anna", number: "4111", expiry: "07/29", cvv: "123", pin: "" }); assert.equal(field(by(r.items, "Carta"), "banca")?.value, "Banca X"); assert.equal(by(r.items, "SSH").extra?.public, "PUB");
  const s = by(r.items, "Server"); assert.equal(s.type, "server"); assert.equal(s.password, "toor"); assert.equal(s.extra?.host, "10.0.0.1"); assert.equal(by(r.items, "Nota").tags?.length, 1);
  const c = read("Title,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes\nForum,https://forum.example,anna,pw,otpauth://totp/x?secret=JBSWY3DPEHPK3PXP,true,false,web;casa,ciao\n"); assert.equal(c.from, "1Password"); assert.deepEqual(c.items[0]!.tags, ["web", "casa"]); assert.ok(c.items[0]!.fav);
});

test("importa: Keeper, CSV senza intestazioni e JSON", () => {
  const c = read('"Casa\\Rete","Router","admin","pw","https://192.168.1.1","nota","","TFC:Keeper","otpauth://totp/x?secret=JBSWY3DPEHPK3PXP","PIN","77"\n"","Forum","anna","pw2","","",""\n');
  assert.equal(c.from, "Keeper"); const r = by(c.items, "Router"); assert.equal(r.folder, "Casa/Rete"); assert.equal(r.username, "admin"); assert.match(r.totp ?? "", /^otpauth/); assert.equal(field(r, "PIN")?.value, "77"); assert.equal(by(c.items, "Forum").password, "pw2");
  const j = read({ shared_folders: [{ uid: "s1", path: "Famiglia" }], records: [
    { title: "Forum", $type: "login", login: "anna", password: "pw", login_url: "https://forum.example", folders: [{ folder: "Web\\Forum" }], custom_fields: { "$oneTimeCode::1": "otpauth://totp/x?secret=JBSWY3DPEHPK3PXP", "$text:Nota:1": "ciao", "$url::1": "https://due.example" } },
    { title: "Carta", $type: "bankCard", custom_fields: { "$paymentCard::1": { cardNumber: "4111", cardExpirationDate: "03/2029", cardSecurityCode: "123" }, "$text:cardholderName:1": "Anna", "$pinCode::1": "9999" } },
    { title: "Passaporto", $type: "passport", folders: [{ shared_folder: "Famiglia" }], custom_fields: { "$accountNumber:passportNumber:1": "YA1", "$name::1": { first: "Anna", last: "Verdi" }, "$expirationDate::1": 1893456000000 } },
    { title: "Server", $type: "serverCredentials", login: "root", password: "toor", custom_fields: { "$host::1": { hostName: "10.0.0.1", port: "22" } } }] });
  assert.equal(j.from, "Keeper"); const f = by(j.items, "Forum"); assert.equal(f.folder, "Web/Forum"); assert.deepEqual(f.urls, ["https://forum.example", "https://due.example"]); assert.match(f.totp ?? "", /^otpauth/); assert.ok(f.fields?.some((x) => x.value === "ciao"));
  assert.deepEqual(by(j.items, "Carta").card, { holder: "Anna", number: "4111", expiry: "03/29", cvv: "123", pin: "9999" }); const p = by(j.items, "Passaporto"); assert.equal(p.extra?.number, "YA1"); assert.equal(p.extra?.holder, "Anna Verdi"); assert.equal(p.expires, "2030-01-01"); assert.equal(p.folder, "Famiglia"); assert.equal(by(j.items, "Server").extra?.host, "10.0.0.1");
});

test("importa: Apple, Chrome, Firefox e un CSV qualsiasi (anche col punto e virgola)", () => {
  const a = read("Title,URL,Username,Password,Notes,OTPAuth\nforum.example (anna),https://forum.example/,anna,\"p,\"\"w\",nota,otpauth://totp/x?secret=JBSWY3DPEHPK3PXP\n"); assert.equal(a.from, "Apple"); assert.equal(a.items[0]!.password, 'p,"w'); assert.match(a.items[0]!.totp ?? "", /^otpauth/);
  const c = read("name,url,username,password,note\nforum.example,https://forum.example/,anna,pw,\nApp,android://abc==@com.esempio/,anna,pw,\n"); assert.equal(c.from, "Chrome"); assert.equal(c.items.length, 2);
  const f = read('"url","username","password","httpRealm","formActionOrigin","guid","timeCreated","timeLastUsed","timePasswordChanged"\n"https://forum.example","anna","pw",,"https://forum.example","{x}","1700000000000","1700000000000","1710000000000"\n'); assert.equal(f.from, "Firefox"); assert.equal(f.items[0]!.title, "forum.example"); assert.equal(f.items[0]!.passwordAt, 1710000000000); assert.equal(f.items[0]!.fields, undefined);
  const g = read("Nome;Sito;Utente;Password;Reparto\nForum;https://forum.example;anna;a,b;Vendite\n"); assert.equal(g.items[0]!.password, "a,b"); assert.equal(field(g.items[0]!, "Reparto")?.value, "Vendite", "una colonna sconosciuta non si perde");
  const u = readImport(new Uint8Array([0xff, 0xfe, ...new Uint8Array(new Uint16Array([..."name,password\nx,è1"].map((x) => x.charCodeAt(0))).buffer)])); assert.equal(u.items[0]!.password, "è1");
  assert.deepEqual(parseCsv('a,"b\r\nc"\r\nd,e"f'), [["a", "b\r\nc"], ["d", 'e"f']]);
});

test("importa: LastPass, con le note che hanno un tipo", () => {
  const r = read('url,username,password,totp,extra,name,grouping,fav\nhttps://forum.example,anna,pw,JBSWY3DPEHPK3PXP,nota,Forum,Casa\\Web,1\nhttp://sn,,,,"NoteType:Credit Card\nLanguage:en-US\nName on Card:Anna\nType:Visa\nNumber:4111\nSecurity Code:123\nStart Date:,\nExpiration Date:March,2029\nNotes:prima\nseconda",Carta,(none),0\nhttp://sn,,,,testo libero,Nota,,0\nhttp://sn,,,,"NoteType:Server\nHostname:10.0.0.1\nUsername:root\nPassword:toor\nNotes:",Server,,0\n');
  assert.equal(r.from, "LastPass"); assert.equal(by(r.items, "Forum").folder, "Casa/Web"); const c = by(r.items, "Carta"); assert.deepEqual(c.card, { holder: "Anna", number: "4111", expiry: "03/29", cvv: "123", pin: "" }); assert.equal(c.notes, "prima\nseconda"); assert.equal(c.folder, undefined); assert.equal(by(r.items, "Nota").type, "note"); assert.equal(by(r.items, "Server").password, "toor");
});

test("importa: Dashlane, ZIP e file singoli", () => {
  const r = readImport(zipSync({ "credentials.csv": strToU8("username,username2,username3,title,password,note,url,category,otpUrl\nanna,anna2,,Forum,pw,,https://forum.example,Web,otpauth://totp/x?secret=JBSWY3DPEHPK3PXP\n"), "securenotes.csv": strToU8("title,note\nAppunti,ciao\n"), "ids.csv": strToU8("type,number,name,issue_date,expiration_date,place_of_issue,state\npassport,YA1,Anna Verdi,2020-01-01,2030-01-01,Roma,\n"),
    "payments.csv": strToU8("type,account_name,account_holder,cc_number,code,expiration_month,expiration_year,routing_number,account_number,country,issuing_bank,name\ncredit_card,Visa,Anna,4111,123,3,2029,,,IT,Banca X,\nbank,Conto,Anna,,,,,BIC1,IT60X,IT,Banca X,\n"), "personalInfo.csv": strToU8("type,title,first_name,middle_name,last_name,login,date_of_birth,place_of_birth,email,email_type,item_name,phone_number,address,country,state,city,zip,address_recipient,address_building,address_apartment,address_floor,address_door_code,job_title,url\nname,MRS,Anna,,Verdi,,1990-02-03,Roma,,,,,,,,,,,,,,,,\n") }));
  assert.equal(r.from, "Dashlane"); assert.equal(r.items.length, 6); const f = by(r.items, "Forum"); assert.equal(f.folder, "Web"); assert.equal(field(f, "username2")?.value, "anna2"); assert.match(f.totp ?? "", /^otpauth/); assert.equal(by(r.items, "Appunti").type, "note"); assert.equal(by(r.items, "Visa").card?.expiry, "03/29"); assert.equal(by(r.items, "Conto").extra?.iban, "IT60X"); assert.ok(r.items.some((i) => i.type === "identity" && i.extra?.last === "Verdi" && i.extra.birth === "1990-02-03"));
  assert.ok(r.items.some((i) => i.type === "document" && i.expires === "2030-01-01"));
});

test("importa: NordPass, Enpass e RoboForm", () => {
  const n = read('name,url,additional_urls,username,password,note,cardholdername,cardnumber,cvc,pin,expirydate,zipcode,folder,full_name,phone_number,email,address1,address2,city,country,state,type,custom_fields\nForum,https://forum.example,"[""https://due.example""]",anna,pw,,,,,,,,Web,,,,,,,,,password,"[{""label"":""PIN"",""type"":""hidden"",""value"":""7""}]"\nVisa,,,,,,Anna,4111,123,,03/29,00100,,,,,,,,,,credit_card,\nWeb,,,,,,,,,,,,,,,,,,,,,folder,\nIo,,,,,,,,,,,00100,,Anna Verdi,,a@x.example,Via 1,,Roma,IT,,identity,\n');
  assert.equal(n.from, "NordPass"); assert.equal(n.items.length, 3); assert.deepEqual(by(n.items, "Forum").urls, ["https://forum.example", "https://due.example"]); assert.equal(field(by(n.items, "Forum"), "PIN")?.hidden, true); assert.equal(by(n.items, "Visa").card?.expiry, "03/29"); assert.equal(by(n.items, "Io").extra?.last, "Verdi");
  const e = read({ folders: [{ uuid: "a", title: "Casa", parent_uuid: "" }, { uuid: "b", title: "Web", parent_uuid: "a" }], items: [{ title: "Forum", template_type: "login.default", category: "login", favorite: 1, folders: ["b"], note: "", trashed: 0, archived: 0, updated_at: 1700000000, fields: [{ type: "username", label: "Username", value: "anna" }, { type: "password", label: "Password", value: "pw", sensitive: 1, history: [{ value: "prima", updated_at: 1600000000 }] }, { type: "url", label: "Website", value: "https://forum.example" }, { type: "text", label: "Risposta", value: "gatto", sensitive: 1 }, { type: ".Android#", label: "a", value: "com.esempio.app" }] }, { title: "Visa", template_type: "creditcard.default", category: "creditcard", fields: [{ type: "ccName", value: "Anna" }, { type: "ccNumber", value: "4111" }, { type: "ccExpiry", value: "03/2029" }, { type: "ccCvc", value: "123" }] }] });
  assert.equal(e.from, "Enpass"); const f = by(e.items, "Forum"); assert.equal(f.folder, "Casa/Web"); assert.deepEqual(f.urls, ["https://forum.example", "androidapp://com.esempio.app"]); assert.equal(f.history?.[0]?.password, "prima"); assert.equal(field(f, "Risposta")?.hidden, true); assert.equal(by(e.items, "Visa").card?.number, "4111");
  const k = read('"Forum","Username","anna","*Password","pw","Website","https://forum.example","nota finale"\n"Due","Username","b","*Password","pw2"\n'); assert.equal(k.from, "Enpass"); assert.equal(k.items[0]!.notes, "nota finale"); assert.equal(k.items[0]!.password, "pw"); assert.equal(k.items[1]!.username, "b");
  const r = read('Name,Url,MatchUrl,Login,Pwd,Note,Folder,RfFieldsV2\nForum,https://forum.example,https://forum.example,anna,pw,,/Casa/Web,"User ID$,,,txt,anna","Password$,,,pwd,pw","TOTP KEY$,,,txt,JBSWY3DPEHPK3PXP","Domanda$,,,txt,gatto"\n'); assert.equal(r.from, "RoboForm"); const q = r.items[0]!; assert.equal(q.folder, "Casa/Web"); assert.equal(q.totp, "JBSWY3DPEHPK3PXP"); assert.deepEqual(q.fields?.map((x) => [x.label, x.value]), [["Domanda", "gatto"]]);
});

test("importa: KeePass XML e CSV; il database .kdbx si rifiuta con una spiegazione", () => {
  const s = (k: string, v: string, a = "") => `<String><Key>${k}</Key><Value${a}>${v}</Value></String>`;
  const xml = `<?xml version="1.0" encoding="utf-8"?>\n<KeePassFile><Meta><RecycleBinUUID>BIN=</RecycleBinUUID></Meta><Root><Group><UUID>R</UUID><Name>Database</Name><Entry><Times><LastModificationTime>2024-01-01T00:00:00Z</LastModificationTime></Times><Tags>web;casa</Tags>${s("Title", "Forum &amp; C.")}${s("UserName", "anna")}${s("Password", "p&lt;w&#x20AC;", ' ProtectInMemory="True"')}${s("URL", "https://forum.example")}${s("Notes", "")}${s("PIN", "1", ' ProtectInMemory="True"')}${s("otp", "key=JBSWY3DPEHPK3PXP&amp;step=30")}<History><Entry>${s("Password", "prima")}</Entry></History></Entry><Group><UUID>G</UUID><Name>Web</Name><Group><UUID>H</UUID><Name>Forum</Name><Entry>${s("Title", "Dentro")}${s("Password", "x")}</Entry></Group></Group><Group><UUID>BIN=</UUID><Name>Cestino</Name><Entry>${s("Title", "Via")}${s("Password", "x")}</Entry></Group></Group></Root></KeePassFile>`;
  const r = read(xml); assert.equal(r.from, "KeePass"); assert.equal(r.items.length, 3); const f = by(r.items, "Forum & C."); assert.equal(f.password, "p<w€"); assert.equal(f.totp, "JBSWY3DPEHPK3PXP"); assert.deepEqual(f.tags, ["web", "casa"]); assert.equal(f.history?.[0]?.password, "prima"); assert.equal(field(f, "PIN")?.hidden, true); assert.equal(by(r.items, "Dentro").folder, "Web/Forum"); assert.ok(by(r.items, "Via").trashedAt);
  const c = read('"Group","Title","Username","Password","URL","Notes","TOTP","Icon","Last Modified","Created"\n"Root/Web","Forum","anna","pw","https://forum.example","","","0","2024-01-01T00:00:00Z","2023-01-01T00:00:00Z"\n'); assert.equal(c.from, "KeePassXC"); assert.equal(c.items[0]!.folder, "Web"); assert.equal(c.items[0]!.createdAt, Date.UTC(2023, 0, 1)); assert.equal(c.items[0]!.fields, undefined);
  assert.throws(() => readImport(new Uint8Array([0x03, 0xd9, 0xa2, 0x9a, 1, 2])), why("database"));
});

test("importa: file rotti o ostili danno un errore chiaro, mai un blocco", () => {
  for (const x of ["", "ciao", "{", "{}", "[]", "<html></html>", "<a><b></a>", "a,b\n1,2", '{"items":3}']) assert.throws(() => read(x), why("formato"), x);
  assert.throws(() => read('<!DOCTYPE x [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;">]><KeePassFile>&b;</KeePassFile>'), why("formato"));
  assert.throws(() => readImport(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0])), why("formato"));
  assert.throws(() => readImport(zipSync({ "data.json": new Uint8Array(70 * 1024 * 1024) }, { level: 1 })), why("grande"), "un archivio che si gonfia");
  const big = read({ items: [{ type: 2, name: "Enorme", notes: "x".repeat(300_000) }, { type: 2, name: "Giusta", notes: "x" }] }); assert.deepEqual(big.big, ["Enorme"]); assert.equal(big.items.length, 1);
  const j = read({ items: [{ type: 1, name: "X", login: { username: 5, password: "p", uris: [{ uri: "javascript:alert(1)" }] }, fields: [null, { name: {}, value: "v" }] }] }); assert.equal(j.items[0]!.username, "5"); assert.equal(j.items[0]!.fields?.length, 1);
});
