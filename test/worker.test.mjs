// Testes do servidor com Supabase, Mercado Pago e Resend de mentira. Rodar: node --test test/worker.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import worker, { mpSignatureValid, split, brl, seal, makeState, chargePlan, balanceStep, balanceMails, addDays, todaySP, cleanLead, imageKind, occasionHtml, OCCASIONS, themeHtml } from "../worker.js";

const SPEAKER = "00000000-0000-0000-0000-000000000001";
const COMPANY = "00000000-0000-0000-0000-000000000003";
const ADMIN = "00000000-0000-0000-0000-00000000000a";
const QUOTE = "10000000-0000-0000-0000-000000000001";

async function setup({ seloReady = true, speakerStatus = "approved", quoteStatus = "accepted", mpAmount, connected = true, cardStatus = "approved", eventDate = "2026-11-20" } = {}) {
  const db = {
    profiles: [
      { id: SPEAKER, role: "speaker", name: "Ana Palestrante", email: "ana@x.com", phone: "27999990001" },
      { id: COMPANY, role: "company", name: "Carla RH", email: "rh@x.com", phone: "27999990003" },
      { id: ADMIN, role: "admin", name: "Equipe", email: "equipe@x.com" },
    ],
    speakers: [{ id: SPEAKER, public_name: "Ana Palestrante", status: speakerStatus, verified_until: null, ...(seloReady ? { video_url: "https://youtu.be/abcdefghijk", invoice: "mei", topics: "Liderança" } : {}) }],
    quotes: [{ id: QUOTE, company_id: COMPANY, speaker_id: SPEAKER, title: "SIPAT 2026", status: quoteStatus, amount_cents: 800000,
               company_name: "Empresa Boa", speaker_name: "Ana Palestrante", event_date: eventDate, format: "presencial", city: "Serra", uf: "ES" }],
    quote_messages: [],
    payments: [],
    companies: [{ id: COMPANY, name: "Empresa Boa" }],
    deleted_accounts: [],
    speaker_mp_accounts: [],
    speaker_documents: [{ speaker_id: SPEAKER, doc_type: "CNH", front_path: SPEAKER + "/doc-frente.jpg", back_path: null }],
  };
  const tokens = { "a.b.ana": SPEAKER, "a.b.carla": COMPANY, "a.b.equipe": ADMIN };
  const mails = [], deleted = [], mpCalls = [], mpPayments = {};
  let seq = 0, mpSeq = 555000100;
  const env = {
    SUPABASE_URL: "https://sb.test", SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "service",
    MP_ACCESS_TOKEN: "mp", MP_PUBLIC_KEY: "PUB-PLATAFORMA", MP_WEBHOOK_SECRET: "whsecret", RESEND_API_KEY: "re", MAIL_FROM: "SC <a@b.c>", NOTIFY_EMAIL: "equipe@x.com",
    NOTIFY_SECRET: "segredo-de-teste-123456", SITE_URL: "https://site.test", COMMISSION_PCT: "15", VERIFIED_PRICE_CENTS: "9990", VERIFIED_DAYS: "365",
    ALLOWED_ORIGINS: "https://site.test",
    MP_CLIENT_ID: "123", MP_CLIENT_SECRET: "cs", MP_TOKEN_KEY: "chave-de-teste-com-mais-de-24-caracteres",
    ASSETS: { fetch: () => new Response("pagina") },
  };
  if (connected) db.speaker_mp_accounts.push({ speaker_id: SPEAKER, mp_user_id: "777", public_key: "PUB-ANA", access_token: await seal(env, "SELLER-TOKEN"), refresh_token: null, expires_at: null });
  const filterRows = (rows, params) => rows.filter((r) => {
    for (const [k, v] of params) {
      if (["select", "order", "limit", "on_conflict"].includes(k)) continue;
      if (k === "or") {
        const ids = [...v.matchAll(/(\w+)\.eq\.([\w-]+)/g)];
        if (!ids.some(([, f, x]) => String(r[f]) === x)) return false;
        continue;
      }
      if (v.startsWith("in.(")) { if (!v.slice(4, -1).split(",").includes(String(r[k]))) return false; continue; }
      if (v.startsWith("neq.")) { if (String(r[k]) === v.slice(4)) return false; continue; }
      const [, val] = v.split(/^eq\./);
      if (String(r[k]) !== val) return false;
    }
    return true;
  });
  globalThis.fetch = async (url, opt = {}) => {
    const u = new URL(url);
    const method = opt.method || "GET";
    const body = opt.body ? JSON.parse(opt.body) : null;
    if (u.host === "sb.test" && u.pathname === "/auth/v1/user") {
      const id = tokens[(opt.headers.Authorization || "").slice(7)];
      return id ? Response.json({ id, email: db.profiles.find((p) => p.id === id).email }) : new Response("no", { status: 401 });
    }
    if (u.host === "sb.test" && u.pathname.startsWith("/auth/v1/admin/users/")) { deleted.push(u.pathname.split("/").pop()); return Response.json({}); }
    if (u.host === "sb.test" && u.pathname === "/storage/v1/object/documentos" && method === "DELETE") { deleted.push(...body.prefixes); return Response.json([]); }
    if (u.host === "sb.test" && u.pathname.startsWith("/rest/v1/")) {
      assert.equal(opt.headers.Authorization, "Bearer service");
      const table = db[u.pathname.slice(9)];
      if (method === "GET") return Response.json(filterRows(table, u.searchParams));
      if (method === "POST" && u.pathname.endsWith("speaker_mp_accounts")) { const i = table.findIndex((r) => r.speaker_id === body.speaker_id); if (i >= 0) table[i] = body; else table.push(body); return new Response(null, { status: 201 }); }
      if (method === "POST") { const row = { id: `20000000-0000-0000-0000-00000000000${++seq}`, status: "pending", commission_cents: 0, payout_cents: 0, split: false, created_at: new Date().toISOString(), ...body }; table.push(row); return Response.json([row]); }
      if (method === "PATCH") { const hit = filterRows(table, u.searchParams); for (const r of hit) Object.assign(r, body); return /return=representation/.test(opt.headers.Prefer || "") ? Response.json(hit) : new Response(null, { status: 204 }); }
    }
    if (u.host === "api.mercadopago.com") mpCalls.push({ path: u.pathname, method, auth: opt.headers.Authorization, headers: opt.headers, body });
    if (u.host === "api.mercadopago.com" && u.pathname === "/oauth/token") return Response.json({ access_token: "NOVO-SELLER", refresh_token: "R", user_id: 888, public_key: "PUB-NOVO", expires_in: 15552000 });
    if (u.host === "api.mercadopago.com" && u.pathname.endsWith("/refunds")) return Response.json({ id: 1, status: "approved" });
    if (u.host === "api.mercadopago.com" && u.pathname === "/v1/payments" && method === "POST") {
      const pix = body.payment_method_id === "pix";
      const m = { id: ++mpSeq, status: pix ? "pending" : cardStatus, status_detail: cardStatus === "rejected" ? "cc_rejected_insufficient_amount" : "accredited",
        currency_id: "BRL", transaction_amount: (mpAmount ?? Math.round(body.transaction_amount * 100)) / 100, external_reference: body.external_reference, _owner: opt.headers.Authorization,
        ...(pix ? { date_of_expiration: new Date(Date.now() + 1800000).toISOString(), point_of_interaction: { transaction_data: { qr_code: "PIX-COPIA-E-COLA", qr_code_base64: "QRBASE64" } } } : {}) };
      mpPayments[m.id] = m;
      return Response.json(m, { status: 201 });
    }
    if (u.host === "api.mercadopago.com" && u.pathname.startsWith("/v1/payments/")) {
      const m = mpPayments[u.pathname.split("/").pop()];
      if (!m || opt.headers.Authorization !== m._owner) return new Response("{}", { status: 404 }); // cada conta só vê os próprios pagamentos
      return Response.json(m);
    }
    if (u.host === "api.resend.com") { mails.push(body); return Response.json({ id: "m" }); }
    throw new Error("rede inesperada: " + url);
  };
  const call = (path, { method = "GET", token, body, headers = {} } = {}) => {
    const h = { Origin: "https://site.test", ...headers };
    if (token) h.Authorization = "Bearer " + token;
    return worker.fetch(new Request("https://site.test" + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil: () => {} });
  };
  return { db, env, mails, deleted, call, mpCalls, mpPayments };
}

async function signed(env, dataId) {
  const ts = String(Math.floor(Date.now() / 1000));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.MP_WEBHOOK_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`id:${dataId};request-id:req-1;ts:${ts};`));
  return { "x-signature": `ts=${ts},v1=` + [...new Uint8Array(mac)].map((x) => x.toString(16).padStart(2, "0")).join(""), "x-request-id": "req-1" };
}
const tick = () => new Promise((r) => setTimeout(r, 10));
const card = { method: "card", token: "card-token-123", installments: 1, payment_method_id: "visa", device_id: "device-abc-123" };

test("valores e comissão", () => {
  assert.equal(brl(800000), "R$ 8.000,00");
  assert.deepEqual(split(800000, "15"), { commission: 120000, payout: 680000 });
});

test("cartão: cobrança na conta do palestrante, comissão por application_fee, contrato liberado", async () => {
  const t = await setup();
  const r = await t.call("/api/mp/pagar", { method: "POST", token: "a.b.carla", body: { kind: "quote", quote_id: QUOTE, amount_cents: 1, ...card } });
  const d = await r.json();
  assert.equal(r.status, 200);
  assert.equal(d.ok, true);
  const mpc = t.mpCalls.find((c) => c.path === "/v1/payments" && c.method === "POST");
  assert.equal(mpc.auth, "Bearer SELLER-TOKEN", "cobrança criada na conta do palestrante");
  assert.equal(mpc.body.transaction_amount, 8000, "valor vem do banco, não do navegador");
  assert.equal(mpc.body.application_fee, 1200, "comissão da plataforma via Split");
  assert.equal(mpc.headers["X-meli-session-id"], "device-abc-123");
  const p = t.db.payments[0];
  assert.equal(p.status, "paid");
  assert.equal(p.split, true);
  assert.ok(p.payout_done_at, "sem repasse manual");
  assert.equal(t.db.quotes[0].status, "paid");
  await tick();
  assert.deepEqual(t.mails.map((m) => m.to[0]).sort(), ["ana@x.com", "equipe@x.com", "rh@x.com"]);
  assert.match(t.mails.find((m) => m.to[0] === "ana@x.com").text, /R\$ 6\.800,00.*direto na sua conta do Mercado Pago/);
});

test("cartão recusado: mensagem clara e pedido continua aguardando pagamento", async () => {
  const t = await setup({ cardStatus: "rejected" });
  const d = await (await t.call("/api/mp/pagar", { method: "POST", token: "a.b.carla", body: { kind: "quote", quote_id: QUOTE, ...card } })).json();
  assert.equal(d.ok, false);
  assert.match(d.error, /Limite insuficiente/);
  assert.equal(t.db.quotes[0].status, "accepted");
});

test("Pix: devolve QR Code, reaproveita o mesmo código e confirma pelo aviso do Mercado Pago", async () => {
  const t = await setup();
  const d = await (await t.call("/api/mp/pagar", { method: "POST", token: "a.b.carla", body: { kind: "quote", quote_id: QUOTE, method: "pix" } })).json();
  assert.equal(d.status, "pending");
  assert.equal(d.pix.code, "PIX-COPIA-E-COLA");
  assert.equal(d.pix.qr_base64, "QRBASE64");
  const again = await (await t.call("/api/mp/pagar", { method: "POST", token: "a.b.carla", body: { kind: "quote", quote_id: QUOTE, method: "pix" } })).json();
  assert.equal(again.id, d.id, "não cria um segundo Pix");
  assert.equal(t.mpCalls.filter((c) => c.path === "/v1/payments").length, 1);
  // a empresa paga no banco; o Mercado Pago avisa
  const mpId = t.db.payments[0].mp_payment_id;
  t.mpPayments[mpId].status = "approved";
  const w = await t.call(`/api/mp-webhook?data.id=${mpId}&type=payment`, { method: "POST", body: { type: "payment", data: { id: mpId } }, headers: await signed(t.env, mpId) });
  assert.equal(w.status, 200);
  assert.equal(t.db.quotes[0].status, "paid");
  // o app consulta o status
  const s = await (await t.call(`/api/pagamento?id=${d.id}`, { token: "a.b.carla" })).json();
  assert.equal(s.status, "paid");
  assert.equal((await t.call(`/api/pagamento?id=${d.id}`, { token: "a.b.ana" })).status, 404, "outra pessoa não consulta");
});

test("Pix: se o aviso atrasar, a consulta do app confirma direto na API", async () => {
  const t = await setup();
  const d = await (await t.call("/api/mp/pagar", { method: "POST", token: "a.b.carla", body: { kind: "quote", quote_id: QUOTE, method: "pix" } })).json();
  t.mpPayments[t.db.payments[0].mp_payment_id].status = "approved";
  const s = await (await t.call(`/api/pagamento?id=${d.id}`, { token: "a.b.carla" })).json();
  assert.equal(s.status, "paid");
  assert.equal(t.db.quotes[0].status, "paid");
});

test("barreiras: sem login, pedido de outra empresa, proposta não aceita, origem estranha, valor adulterado", async () => {
  let t = await setup();
  assert.equal((await t.call("/api/mp/pagar", { method: "POST", body: { kind: "quote", quote_id: QUOTE, method: "pix" } })).status, 401);
  assert.equal((await t.call("/api/mp/pagar", { method: "POST", token: "a.b.ana", body: { kind: "quote", quote_id: QUOTE, method: "pix" } })).status, 404);
  assert.equal((await t.call("/api/mp/pagar", { method: "POST", token: "a.b.carla", body: { kind: "quote", quote_id: QUOTE, method: "boleto" } })).status, 400);
  assert.equal((await t.call("/api/mp/pagar", { method: "POST", token: "a.b.carla", body: { kind: "quote", quote_id: QUOTE, method: "pix" }, headers: { Origin: "https://ruim.test" } })).status, 403);
  t = await setup({ quoteStatus: "proposed" });
  assert.equal((await t.call("/api/mp/pagar", { method: "POST", token: "a.b.carla", body: { kind: "quote", quote_id: QUOTE, method: "pix" } })).status, 400);
  t = await setup({ mpAmount: 100 });
  await t.call("/api/mp/pagar", { method: "POST", token: "a.b.carla", body: { kind: "quote", quote_id: QUOTE, ...card } });
  assert.equal(t.db.quotes[0].status, "accepted", "valor diferente não libera");
});

test("webhook sem assinatura é recusado", async () => {
  const t = await setup();
  assert.equal((await t.call("/api/mp-webhook?data.id=1&type=payment", { method: "POST", body: {} })).status, 401);
  assert.equal(await mpSignatureValid({ secret: "s", signature: "ts=1,v1=abc", requestId: "r", dataId: "1" }), false);
});

test("palestrante sem conta Mercado Pago: empresa não consegue pagar", async () => {
  const t = await setup({ connected: false });
  const r = await t.call("/api/mp/pagar", { method: "POST", token: "a.b.carla", body: { kind: "quote", quote_id: QUOTE, method: "pix" } });
  assert.equal(r.status, 409);
  assert.equal((await r.json()).code, "speaker_not_connected");
  assert.equal(t.db.payments.length, 0);
});

test("config do cartão: chave pública do palestrante na contratação, da plataforma no selo", async () => {
  const t = await setup();
  assert.equal((await (await t.call(`/api/mp/config?quote_id=${QUOTE}`, { token: "a.b.carla" })).json()).public_key, "PUB-ANA");
  assert.equal((await (await t.call(`/api/mp/config`, { token: "a.b.ana" })).json()).public_key, "PUB-PLATAFORMA");
  assert.equal((await t.call(`/api/mp/config?quote_id=${QUOTE}`)).status, 401);
});

test("selo: só palestrante aprovado; cobrado na conta da plataforma; vale 1 ano", async () => {
  let t = await setup({ speakerStatus: "pending" });
  assert.equal((await t.call("/api/mp/pagar", { method: "POST", token: "a.b.ana", body: { kind: "verified", method: "pix" } })).status, 400);
  assert.equal((await t.call("/api/mp/pagar", { method: "POST", token: "a.b.carla", body: { kind: "verified", method: "pix" } })).status, 403);
  t = await setup({ seloReady: false });
  const r0 = await t.call("/api/mp/pagar", { method: "POST", token: "a.b.ana", body: { kind: "verified", method: "pix" } });
  assert.equal(r0.status, 400, "perfil sem vídeo, nota e palestras não compra o selo");
  assert.match((await r0.json()).error, /vídeo/);
  t = await setup();
  const d = await (await t.call("/api/mp/pagar", { method: "POST", token: "a.b.ana", body: { kind: "verified", ...card } })).json();
  assert.equal(d.ok, true);
  const mpc = t.mpCalls.find((c) => c.path === "/v1/payments");
  assert.equal(mpc.auth, "Bearer mp");
  assert.equal(mpc.body.application_fee, undefined);
  assert.equal(mpc.body.transaction_amount, 99.9);
  const days = (new Date(t.db.speakers[0].verified_until) - Date.now()) / 864e5;
  assert.ok(days > 364 && days < 366);
  assert.equal((await t.call("/api/mp/pagar", { method: "POST", token: "a.b.ana", body: { kind: "verified", method: "pix" } })).status, 400, "selo já ativo");
});

test("conectar conta: só palestrante, state assinado, token cifrado e chave pública guardada", async () => {
  const t = await setup({ connected: false });
  assert.equal((await t.call("/api/mp/conectar", { method: "POST", token: "a.b.carla" })).status, 403);
  const { url } = await (await t.call("/api/mp/conectar", { method: "POST", token: "a.b.ana" })).json();
  const u = new URL(url);
  assert.equal(u.searchParams.get("redirect_uri"), "https://site.test/api/mp-oauth/callback");
  const fake = await makeState({ MP_TOKEN_KEY: "outra-chave-qualquer-com-24-chars" }, COMPANY);
  let cb = await t.call("/api/mp-oauth/callback?code=abc&state=" + encodeURIComponent(fake));
  assert.match(cb.headers.get("Location"), /mp=erro/);
  cb = await t.call("/api/mp-oauth/callback?code=abc&state=" + encodeURIComponent(u.searchParams.get("state")));
  assert.match(cb.headers.get("Location"), /\/app\/#\/conta\?mp=ok/);
  const acc = t.db.speaker_mp_accounts[0];
  assert.equal(acc.speaker_id, SPEAKER);
  assert.equal(acc.public_key, "PUB-NOVO");
  assert.ok(acc.access_token.startsWith("v1.") && !acc.access_token.includes("NOVO-SELLER"), "token cifrado");
});

test("reembolso: só a equipe; usa a conta do palestrante e cancela o pedido", async () => {
  const t = await setup();
  await t.call("/api/mp/pagar", { method: "POST", token: "a.b.carla", body: { kind: "quote", quote_id: QUOTE, ...card } });
  const id = t.db.payments[0].id;
  assert.equal((await t.call("/api/reembolso", { method: "POST", token: "a.b.carla", body: { payment_id: id } })).status, 403);
  assert.equal((await t.call("/api/reembolso", { method: "POST", token: "a.b.equipe", body: { payment_id: id } })).status, 200);
  assert.equal(t.mpCalls.find((c) => c.path.endsWith("/refunds")).auth, "Bearer SELLER-TOKEN");
  assert.equal(t.db.payments[0].status, "refunded");
  assert.equal(t.db.quotes[0].status, "cancelled");
});

test("aviso do Supabase: exige a senha e manda o e-mail certo", async () => {
  const t = await setup({ quoteStatus: "requested" });
  assert.equal((await t.call("/api/aviso", { method: "POST", body: { type: "pedido_novo", id: QUOTE } })).status, 401);
  const r = await t.call("/api/aviso", { method: "POST", body: { type: "pedido_novo", id: QUOTE }, headers: { "x-sc-secret": "segredo-de-teste-123456" } });
  assert.equal((await r.json()).enviados, 2); // palestrante + cópia para a equipe
  await tick();
  assert.equal(t.mails[0].to[0], "ana@x.com");
  assert.match(t.mails[0].text, /20\/11\/2026/);
  assert.match(t.mails[1].subject, /^Novo pedido para /);
  assert.notEqual(t.mails[1].to[0], "ana@x.com");
});

test("excluir conta: só a própria, e não com palestra paga em aberto", async () => {
  let t = await setup({ quoteStatus: "paid" });
  assert.equal((await t.call("/api/conta", { method: "DELETE", token: "a.b.carla" })).status, 400);
  t = await setup({ quoteStatus: "done" });
  assert.equal((await t.call("/api/conta", { method: "DELETE" })).status, 401);
  assert.equal((await t.call("/api/conta", { method: "DELETE", token: "a.b.carla" })).status, 200);
  assert.deepEqual(t.deleted, [COMPANY]);
});

test("endereços desconhecidos e páginas", async () => {
  const t = await setup();
  assert.equal((await t.call("/api/nada")).status, 404);
  assert.equal((await t.call("/api/mp/pagar")).status, 405);
  assert.equal(await (await t.call("/")).text(), "pagina");
});

test("excluir conta do palestrante sem pedidos apaga também o documento", async () => {
  const t = await setup({ quoteStatus: "done" });
  t.db.quotes.length = 0;
  assert.equal((await t.call("/api/conta", { method: "DELETE", token: "a.b.ana" })).status, 200);
  assert.deepEqual(t.deleted, [SPEAKER + "/doc-frente.jpg", SPEAKER]);
  assert.equal(t.db.deleted_accounts.length, 0);
});

test("excluir conta com pedidos guarda o registro e mantém o documento", async () => {
  const t = await setup({ quoteStatus: "done" });
  t.db.quote_messages.push({ id: "m1", quote_id: QUOTE, sender_id: COMPANY, body: "Olá", created_at: "2026-11-01" });
  assert.equal((await t.call("/api/conta", { method: "DELETE", token: "a.b.ana" })).status, 200);
  assert.deepEqual(t.deleted, [SPEAKER], "documento continua no armazenamento");
  const a = t.db.deleted_accounts[0];
  assert.equal(a.user_id, SPEAKER);
  assert.deepEqual(a.doc_paths, [SPEAKER + "/doc-frente.jpg"]);
  assert.equal(a.data.quotes[0].company_name, "Empresa Boa");
  assert.equal(a.data.messages[0].body, "Olá");
  assert.equal(a.data.profile.email, "ana@x.com");
  assert.ok(a.keep_until > "2030-01-01", "guardado por 5 anos");
});

// ---------- sinal e saldo ----------
const NOW = Date.parse("2026-11-18T15:00:00Z");
test("plano de cobrança: sinal de 30% com evento distante, integral com evento perto ou sem data", () => {
  const env = {};
  const q = { status: "accepted", amount_cents: 800000, event_date: "2027-01-20" };
  assert.deepEqual(chargePlan(env, q, NOW), { stage: "deposit", cents: 240000, due: "2027-01-13" });
  assert.deepEqual(chargePlan(env, { ...q, event_date: "2026-11-25" }, NOW), { stage: "full", cents: 800000 }, "7 dias: integral");
  assert.deepEqual(chargePlan(env, { ...q, event_date: "2026-11-26" }, NOW).stage, "deposit", "8 dias: sinal");
  assert.deepEqual(chargePlan(env, { ...q, event_date: null }, NOW), { stage: "full", cents: 800000 });
  assert.deepEqual(chargePlan(env, { status: "paid", amount_cents: 800000, deposit_cents: 240000, balance_due_on: "2027-01-13" }, NOW), { stage: "balance", cents: 560000, due: "2027-01-13" });
  assert.equal(chargePlan(env, { status: "paid", amount_cents: 800000, deposit_cents: 240000, balance_paid_at: "x" }, NOW), null);
  assert.equal(chargePlan(env, { status: "paid", amount_cents: 800000 }, NOW), null, "pago integral");
  assert.equal(chargePlan({ DEPOSIT_PCT: "50" }, q, NOW).cents, 400000);
});

test("sinal e saldo: duas cobranças, pedido confirmado no sinal e quitado no saldo", async () => {
  const ev = addDays(todaySP(), 60);
  const t = await setup({ eventDate: ev });
  let d = await (await t.call("/api/mp/pagar", { method: "POST", token: "a.b.carla", body: { kind: "quote", quote_id: QUOTE, ...card } })).json();
  assert.equal(d.ok, true);
  let mpc = t.mpCalls.filter((c) => c.path === "/v1/payments" && c.method === "POST")[0];
  assert.equal(mpc.body.transaction_amount, 2400, "sinal de 30%");
  assert.equal(mpc.body.application_fee, 360, "comissão sobre o sinal");
  const q = t.db.quotes[0];
  assert.equal(q.status, "paid", "data confirmada e contato liberado");
  assert.equal(q.deposit_cents, 240000);
  assert.equal(q.balance_due_on, addDays(ev, -7));
  assert.equal(t.db.payments[0].stage, "deposit");
  await tick();
  assert.match(t.mails.find((m) => m.to[0] === "rh@x.com").text, /Saldo: R\$ 5\.600,00/);
  const cfg = await (await t.call("/api/mp/config?quote_id=" + QUOTE, { token: "a.b.carla" })).json();
  assert.deepEqual([cfg.amount_cents, cfg.stage], [560000, "balance"]);
  d = await (await t.call("/api/mp/pagar", { method: "POST", token: "a.b.carla", body: { kind: "quote", quote_id: QUOTE, ...card } })).json();
  assert.equal(d.ok, true);
  mpc = t.mpCalls.filter((c) => c.path === "/v1/payments" && c.method === "POST")[1];
  assert.equal(mpc.body.transaction_amount, 5600, "saldo");
  assert.ok(q.balance_paid_at, "saldo quitado");
  assert.equal(t.db.payments[1].stage, "balance");
  const r = await t.call("/api/mp/pagar", { method: "POST", token: "a.b.carla", body: { kind: "quote", quote_id: QUOTE, ...card } });
  assert.equal(r.status, 400, "nada mais a pagar");
});

test("reembolso com taxa: devolve o sinal menos 10% e cancela o pedido", async () => {
  const t = await setup({ eventDate: addDays(todaySP(), 60) });
  await t.call("/api/mp/pagar", { method: "POST", token: "a.b.carla", body: { kind: "quote", quote_id: QUOTE, ...card } });
  const pay = t.db.payments[0];
  const r = await t.call("/api/reembolso", { method: "POST", token: "a.b.equipe", body: { payment_id: pay.id, fee: true } });
  assert.equal(r.status, 200);
  const rc = t.mpCalls.find((c) => c.path.endsWith("/refunds"));
  assert.deepEqual(rc.body, { amount: 2160 });
  assert.equal(pay.refunded_cents, 216000);
  assert.equal(pay.status, "refunded");
  assert.equal(t.db.quotes[0].status, "cancelled");
  // o aviso do Mercado Pago continua "approved" (devolução parcial): não pode confirmar de novo
  const h = await signed(t.env, pay.mp_payment_id);
  await t.call("/api/mp-webhook?data.id=" + pay.mp_payment_id + "&type=payment", { method: "POST", headers: h, body: { type: "payment", data: { id: pay.mp_payment_id } } });
  assert.equal(pay.status, "refunded");
  assert.equal(t.db.quotes[0].status, "cancelled");
});

test("cancelamento tardio: com sinal e saldo pagos, o palestrante fica com 50% do total", async () => {
  const t = await setup({ eventDate: addDays(todaySP(), 60) });
  await t.call("/api/mp/pagar", { method: "POST", token: "a.b.carla", body: { kind: "quote", quote_id: QUOTE, ...card } });
  await t.call("/api/mp/pagar", { method: "POST", token: "a.b.carla", body: { kind: "quote", quote_id: QUOTE, ...card } });
  const [dep, bal] = t.db.payments;
  assert.equal(bal.stage, "balance");
  const bad = await t.call("/api/reembolso", { method: "POST", token: "a.b.equipe", body: { payment_id: dep.id, late: true } });
  assert.equal(bad.status, 400, "o sinal não entra no cancelamento tardio");
  const r = await t.call("/api/reembolso", { method: "POST", token: "a.b.equipe", body: { payment_id: bal.id, late: true } });
  assert.equal(r.status, 200);
  const rc = t.mpCalls.find((c) => c.path.endsWith("/refunds"));
  assert.deepEqual(rc.body, { amount: 4000 }, "total 8.000: fica 4.000 (sinal 2.400 + 1.600 do saldo)");
  assert.equal(bal.refunded_cents, 400000);
  assert.equal(dep.status, "paid", "o sinal não é devolvido");
  assert.equal(t.db.quotes[0].status, "cancelled");
});

test("cancelamento tardio: pagamento integral devolve 50%", async () => {
  const t = await setup({ eventDate: addDays(todaySP(), 3) });
  await t.call("/api/mp/pagar", { method: "POST", token: "a.b.carla", body: { kind: "quote", quote_id: QUOTE, ...card } });
  const pay = t.db.payments[0];
  assert.equal(pay.stage, "full");
  const r = await t.call("/api/reembolso", { method: "POST", token: "a.b.equipe", body: { payment_id: pay.id, late: true } });
  assert.equal(r.status, 200);
  assert.deepEqual(t.mpCalls.find((c) => c.path.endsWith("/refunds")).body, { amount: 4000 });
  assert.equal(t.db.quotes[0].status, "cancelled");
});

test("lembretes do saldo: 7 dias antes, 1 dia antes e vencido", () => {
  const q = { balance_due_on: "2026-12-10", balance_reminders: 0 };
  assert.equal(balanceStep(q, "2026-12-01"), null);
  assert.equal(balanceStep(q, "2026-12-03"), 0);
  assert.equal(balanceStep({ ...q, balance_reminders: 1 }, "2026-12-05"), null);
  assert.equal(balanceStep({ ...q, balance_reminders: 1 }, "2026-12-09"), 1);
  assert.equal(balanceStep({ ...q, balance_reminders: 2 }, "2026-12-11"), 2);
  assert.equal(balanceStep({ ...q, balance_reminders: 3 }, "2026-12-20"), null);
  assert.equal(balanceStep(q, "2026-12-09"), 1, "pulou direto para a véspera");
  const ms = balanceMails({ SITE_URL: "https://s.t", NOTIFY_EMAIL: "eq@x" }, { id: "q", title: "SIPAT", amount_cents: 800000, deposit_cents: 240000, balance_due_on: "2026-12-10", event_date: "2026-12-17", company_name: "Emp", speaker_name: "Ana" },
    { name: "Carla", email: "c@x" }, { name: "Ana", email: "a@x" }, 2);
  assert.deepEqual(ms.map((m) => m.to), ["c@x", "a@x", "eq@x"]);
  assert.match(ms[0].text, /R\$ 5\.600,00.*venceu em 10\/12\/2026/);
});

// ---------- "Nós indicamos" ----------
test("indicação: valida, grava, avisa a equipe e confirma para a empresa", async () => {
  const t = await setup();
  t.db.leads = [];
  const body = { name: "Carla Souza", company: "Porto Serra", email: "RH@Porto.com", phone: "27 99999-0000", theme: "Saúde Mental e NR-1",
    event_date: addDays(todaySP(), 30), format: "presencial", place: "Serra/ES", audience: "200", budget: "R$ 3 mil a 5 mil", message: "SIPAT de março", elapsed: 9000 };
  const r = await t.call("/api/indicacao", { method: "POST", body });
  assert.equal(r.status, 200);
  assert.equal(t.db.leads.length, 1);
  assert.equal(t.db.leads[0].email, "rh@porto.com");
  assert.equal(t.db.leads[0].audience, 200);
  assert.ok(t.db.leads[0].ip_hash && t.db.leads[0].ip_hash.length === 64);
  await tick();
  const team = t.mails.find((m) => m.to[0] === t.env.NOTIFY_EMAIL);
  assert.match(team.subject, /Pedido de indicação: Saúde Mental/);
  assert.equal(team.reply_to, "rh@porto.com");
  assert.ok(t.mails.find((m) => m.to[0] === "rh@porto.com"));
  // robô: campo escondido preenchido → finge que deu certo e não grava
  const r2 = await t.call("/api/indicacao", { method: "POST", body: { ...body, website: "http://spam" } });
  assert.equal(r2.status, 200);
  assert.equal(t.db.leads.length, 1);
  // origem de outro site é barrada
  const r3 = await t.call("/api/indicacao", { method: "POST", body, headers: { origin: "https://evil.example" } });
  assert.equal(r3.status, 403);
});

test("indicação: campos obrigatórios e data no passado", () => {
  assert.match(cleanLead({ company: "X Ltda", email: "a@b.co", theme: "x" }).error, /nome/);
  assert.equal(cleanLead({ name: "Ana", company: "X Ltda", email: "a@b.co", theme: "x", phone: "27999990000", place: "Serra/ES", partner: "cindes" }).lead.partner, "cindes");
  assert.equal(cleanLead({ name: "Ana", company: "X Ltda", email: "a@b.co", theme: "x", phone: "27999990000", place: "Serra/ES", partner: "hack" }).lead.partner, null);
  assert.match(cleanLead({ name: "Ana", company: "X Ltda", email: "a@", theme: "x" }).error, /e-mail/);
  assert.match(cleanLead({ name: "Ana", company: "X Ltda", email: "a@b.co" }).error, /tema/);
  assert.match(cleanLead({ name: "Ana", company: "X Ltda", email: "a@b.co", theme: "x", place: "Serra/ES" }).error, /WhatsApp/);
  assert.match(cleanLead({ name: "Ana", company: "X Ltda", email: "a@b.co", theme: "x", phone: "27999990000" }).error, /cidade/);
  assert.match(cleanLead({ name: "Ana", company: "X Ltda", email: "a@b.co", theme: "x", event_date: "2020-01-01" }, "2026-11-19").error, /passou/);
  assert.equal(cleanLead({ name: "Ana", company: "X Ltda", email: "a@b.co", theme: "x", phone: "27999990000", place: "Serra/ES", format: "hack", audience: "-3" }).lead.format, null);
});

test("contato de entidade: grava como entidade e manda e-mails próprios", async () => {
  const t = await setup();
  t.db.leads = [];
  const r = await t.call("/api/indicacao", { method: "POST", body: { kind: "entidade", name: "Christian", role: "Gerente", company: "CDL Vitória", email: "c@cdl.org.br", place: "Vitória/ES", audience: "800", message: "Vamos conversar", elapsed: 9000 } });
  assert.equal(r.status, 200);
  assert.equal(t.db.leads[0].kind, "entidade");
  assert.equal(t.db.leads[0].theme, "Parceria com entidade");
  assert.equal(t.db.leads[0].role, "Gerente");
  await tick();
  assert.match(t.mails.find((m) => m.to[0] === t.env.NOTIFY_EMAIL).subject, /Entidade quer parceria: CDL Vitória/);
  assert.match(t.mails.find((m) => m.to[0] === "c@cdl.org.br").text, /parceria entre CDL Vitória/);
});

test("avisos da equipe saem de avisos@ para o Responder do Gmail ir para a empresa", async () => {
  const { fromFor } = await import("../worker.js");
  const env = { MAIL_FROM: "SpeakerConnect <contato@speakerconnect.com.br>", NOTIFY_EMAIL: "admin@speakerconnect.com.br" };
  assert.equal(fromFor(env, "admin@speakerconnect.com.br"), "SpeakerConnect Avisos <avisos@speakerconnect.com.br>");
  assert.equal(fromFor(env, "ana@x.com"), "SpeakerConnect <contato@speakerconnect.com.br>");
});

test("devolução parcial feita direto no Mercado Pago: registra, avisa a equipe e não cancela o pedido sozinha", async () => {
  const t = await setup();
  await t.call("/api/mp/pagar", { method: "POST", token: "a.b.carla", body: { kind: "quote", quote_id: QUOTE, ...card } });
  const pay = t.db.payments[0], m = t.mpPayments[pay.mp_payment_id];
  assert.equal(pay.status, "paid");
  const before = t.mails.length, qst = t.db.quotes[0].status;
  m.status_detail = "partially_refunded"; m.transaction_amount_refunded = 500;
  const w = await t.call("/api/mp-webhook?data.id=" + pay.mp_payment_id + "&type=payment", { method: "POST", headers: await signed(t.env, pay.mp_payment_id), body: { type: "payment", data: { id: pay.mp_payment_id } } });
  assert.equal(w.status, 200);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(pay.status, "refunded");
  assert.equal(pay.refunded_cents, 50000);
  assert.ok(pay.refunded_at);
  assert.equal(t.db.quotes[0].status, qst, "o pedido não é cancelado automaticamente");
  assert.ok(t.mails.slice(before).some((x) => /^Devolução parcial fora do painel/.test(x.subject)));
});

test("palestrante fora do Brasil mostra o país", async () => {
  const { placeSrv } = await import("../worker.js");
  assert.equal(placeSrv({ city: "Lisboa", uf: "PT" }), "Lisboa, Portugal");
  assert.equal(placeSrv({ city: "Serra", uf: "ES" }), "Serra/ES");
});

test("www e http redirecionam para o endereço oficial", async () => {
  const { canonicalRedirect } = await import("../worker.js");
  const r1 = canonicalRedirect(new Request("http://www.speakerconnect.com.br/sobre?x=1"));
  assert.equal(r1.status, 301);
  assert.equal(r1.headers.get("Location"), "https://speakerconnect.com.br/sobre?x=1");
  assert.equal(canonicalRedirect(new Request("http://speakerconnect.com.br/")).headers.get("Location"), "https://speakerconnect.com.br/");
  assert.equal(canonicalRedirect(new Request("https://speakerconnect.com.br/")), null);
  assert.equal(canonicalRedirect(new Request("https://www.speakerconnect.com.br/api/x", { method: "POST" })), null);
  assert.equal(canonicalRedirect(new Request("https://speakerconnect.workers.dev/")), null);
});

test("assistente: catálogo e leitura da resposta da IA", async () => {
  const { aiCatalog, aiParse } = await import("../worker.js");
  const rows = [
    { id: "aaaaaaaa-1111-2222-3333-444444444444", public_name: "Ana", headline: "Saúde mental", categories: ["Saúde Mental"], city: "Serra", uf: "ES", formats: ["online"], fee_from_cents: 150000, bio: "Psicóloga" },
    { id: "bbbbbbbb-1111-2222-3333-444444444444", public_name: "Bia", categories: ["Vendas"], formats: [] },
  ];
  const cat = aiCatalog(rows);
  assert.match(cat, /id=aaaaaaaa \| nome=Ana/);
  assert.match(cat, /valor_ref=R\$ 1500/);
  const out = aiParse('ok {"resumo":"Evento de saúde mental","sugestoes":[{"id":"aaaaaaaa","motivo":"Psicóloga"},{"id":"zzzzzzzz","motivo":"inventado"},{"id":"aaaaaaaa","motivo":"repetido"}]}', rows);
  assert.equal(out.sugestoes.length, 1);
  assert.equal(out.sugestoes[0].s.public_name, "Ana");
  assert.equal(aiParse("sem json", rows), null);
});

test("revisão: sinais objetivos do perfil", async () => {
  const { profileFlags } = await import("../worker.js");
  const ok = profileFlags({ public_name: "Ana Souza", headline: "Saúde mental no trabalho", bio: "x".repeat(400), categories: ["Saúde Mental"], formats: ["online"], city: "Serra", uf: "ES", fee_from_cents: 150000, photo_url: "https://a", video_url: "https://youtu.be/x" });
  assert.deepEqual(ok, []);
  const bad = profileFlags({ public_name: "ANA SOUZA", bio: "fale comigo no @ana.palestras", categories: [], formats: [], fee_from_cents: 5000 });
  assert.ok(bad.some((x) => /maiúsculas/.test(x)));
  assert.ok(bad.some((x) => /contato/.test(x)));
  assert.ok(bad.some((x) => /fora do comum/.test(x)));
});

test("revisão: separa correções de sugestões e tira repetições da IA", async () => {
  const { profileCheck, dropRepeats } = await import("../worker.js");
  const c = profileCheck({ public_name: "Cleliane de Oliveira", headline: "Saúde mental", bio: "x".repeat(237), categories: ["Saúde Mental"], formats: ["online"], city: "Bragança Paulista", uf: "SP", fee_from_cents: 150000, photo_url: "https://a" });
  assert.deepEqual(c.fix, []);
  assert.equal(c.tip.length, 2);
  const flags = c.fix.concat(c.tip);
  const out = dropRepeats(["Apresentação abaixo do ideal (237 vs 300+ caracteres)", "Sem vídeo de apresentação", "Títulos das palestras alinhados com os temas"], flags);
  assert.deepEqual(out, ["Títulos das palestras alinhados com os temas"]);
});

test("foto pela equipe: reconhece o tipo da imagem e só a equipe pode subir", async () => {
  assert.equal(imageKind(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0])), "image/jpeg");
  assert.equal(imageKind(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])), "image/png");
  assert.equal(imageKind(new TextEncoder().encode("<svg onload=alert(1)>")), null);
  const { call } = await setup();
  const r = await call("/api/admin/foto?id=" + SPEAKER, { method: "POST", token: "a.b.ana" });
  assert.equal(r.status, 403);
  const r2 = await call("/api/admin/foto?id=" + SPEAKER, { method: "POST" });
  assert.equal(r2.status, 403);
});

test("páginas de tema e ocasião têm o formulário de indicação na própria página", () => {
  const o = occasionHtml(OCCASIONS["janeiro-branco"], []);
  assert.match(o, /id="lead-form"/);
  assert.match(o, /href="#indicacao">Quero indicações grátis/);
  assert.doesNotMatch(o, /\?indicar=/);
  const t = themeHtml("tema", ["Saúde Mental"], [], "Saúde Mental");
  assert.match(t, /id="lead-form"/);
  assert.match(t, /<option selected>Saúde Mental<\/option>/);
});

test("conferência do documento por IA exige login", async () => {
  const { call } = await setup();
  const r = await call("/api/doc-check", { method: "POST" });
  assert.ok([401, 503].includes(r.status));
});
