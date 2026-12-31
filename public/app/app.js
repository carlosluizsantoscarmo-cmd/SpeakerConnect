/* SpeakerConnect — app (PWA). Palestrante e empresa no mesmo aplicativo.
   Fala direto com o Supabase usando a chave pública; quem protege os dados são as regras do banco (RLS).
   Pagamentos passam pelo servidor (/api/*), que confere tudo de novo. */
(function () {
  "use strict";
  var C = window.SC || {};
  var app = document.getElementById("app");
  var TERMS = "2026-12-v4", SPEAKER_TERMS = "2026-12-v5";
  var sb = null, user = null, profile = null, me = null, cats = [], timer = null, installEvt = null, recovering = false, mpConn = null, myDoc = null, mySig = null, payActive = false, payTimer = null;

  // ---------- utilidades ----------
  function e(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function brl(c) { return "R$ " + (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function parseBrl(s) {
    s = String(s || "").trim().replace(/[R$\s]/g, "");
    if (!s) return NaN;
    if (s.indexOf(",") > -1) s = s.replace(/\./g, "").replace(",", ".");
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
    var n = Number(s);
    return isFinite(n) && n > 0 ? Math.round(n * 100) : NaN;
  }
  function date(d) { return d ? d.split("-").reverse().join("/") : "A combinar"; }
  function when(iso) { var d = new Date(iso); return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) + " " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); }
  function $(id) { return document.getElementById(id); }
  function val(id) { var el = $(id); return el ? String(el.value || "").trim() : ""; }
  // Senhas comuns demais: barradas no cadastro e na troca de senha (o plano gratuito do Supabase não confere senhas vazadas).
  var WEAK_PW = ["12345678","123456789","1234567890","87654321","11111111","00000000","12341234","senha123","senha1234","senha@123","password","password1","qwerty123","abc12345","abcd1234","mudar123","brasil123","iloveyou","palestra","palestrante","speakerconnect","admin123","asdfghjk","q1w2e3r4","1q2w3e4r","123mudar","88888888","99999999","12121212","10203040"];
  function weakPw(pw, em) {
    var p = String(pw || "").toLowerCase(), u = String(em || "").toLowerCase().split("@")[0];
    if (WEAK_PW.indexOf(p) > -1 || /^(.)\1+$/.test(p) || /^\d+$/.test(p) && "0123456789012345678909876543210".indexOf(p) > -1) return true;
    return u.length >= 4 && p.indexOf(u) > -1;
  }
  function toast(m) { var t = $("toast"); t.textContent = m; t.classList.add("show"); clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove("show"); }, 3200); }
  function initials(n) { var p = String(n || "?").trim().split(/\s+/); return ((p[0] || "?").charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : "")).toUpperCase(); }
  function avatar(name, photo) { return '<span class="av" aria-hidden="true">' + (/^https:\/\//.test(photo || "") ? '<img src="' + e(photo) + '" alt="">' : e(initials(name))) + "</span>"; }
  function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }
  function go(h) { if (location.hash === h) route(); else location.hash = h; }
  // Renovação liberada nos 30 dias antes de vencer (o servidor confere a mesma regra).
  function seloRenewable(s) { return !!(s && s.verified_until && s.verified_until !== "infinity" && new Date(s.verified_until) - Date.now() <= 30 * 864e5 && new Date(s.verified_until) > new Date()); }
  function isVerified(s) { return !!(s && s.verified_until && (s.verified_until === "infinity" || new Date(s.verified_until) > new Date())); }
  function busy(btn, on, label) { if (!btn) return; btn.disabled = on; if (on) { btn._t = btn.textContent; btn.textContent = label || "Aguarde…"; } else if (btn._t) btn.textContent = btn._t; }
  function friendly(err) {
    var m = String((err && (err.message || err.error_description || err.error)) || err || "");
    if (/invalid login/i.test(m)) return "E-mail ou senha incorretos.";
    if (/already registered|already been registered|already exists/i.test(m)) return "Este e-mail já tem cadastro. Use a opção Entrar.";
    if (/WhatsApp já está cadastrado/i.test(m)) return m;
    if (/database error saving new user/i.test(m)) return "Não foi possível criar a conta. Esse WhatsApp pode já estar cadastrado em outra conta: se você já tem conta, use a opção Entrar. Se precisar de ajuda, fale com a gente no WhatsApp (27) 99613-3207.";
    if (/not confirmed/i.test(m)) return "Confirme seu e-mail (veja a caixa de entrada) antes de entrar.";
    if (/password/i.test(m) && /(short|least|weak|characters)/i.test(m)) return "A senha precisa ter pelo menos 8 caracteres.";
    if (/captcha/i.test(m)) return "Não conseguimos confirmar que você não é um robô. Atualize a página e tente de novo (se usa bloqueador de anúncios, libere o speakerconnect.com.br).";
    if (/rate limit|too many/i.test(m)) return "Muitas tentativas. Espere um pouco e tente de novo.";
    if (/failed to fetch|network|load failed/i.test(m)) return "Sem conexão. Confira a internet e tente de novo.";
    if (/row-level security|permission denied|42501/i.test(m)) return "Sem permissão para essa ação.";
    if (/^Por segurança|Use um link do YouTube|Envie a foto pelo próprio app/.test(m)) return m;
    if (/Envie a foto do seu documento|Complete o perfil|Categoria inválida|não está disponível|Mudança|Só a|Depois da proposta|Informe o valor|Você não pode/.test(m)) return m;
    try { console.error("Erro do app:", err); } catch (x) {}
    return "Não foi possível concluir agora. Tente de novo em instantes.";
  }

  // texto recusado por conter contato: registra a tentativa para a equipe (o banco confere de novo)
  // mesmo critério do banco (private.has_contact): diz o que provavelmente travou a mensagem
  function contactWhy(t, strict) {
    var s = String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/speakerconnect\.com\.br/g, " "), out = [];
    function hit(re, label) { var m = s.match(re); if (m) out.push({ label: label, snip: m[0].trim() }); }
    hit(/[a-z0-9._%+-]+\s*(@|\(at\)|\[at\]|\barroba\b)\s*[a-z0-9-]+\s*(\.|\(dot\)|\bponto\b)\s*[a-z]{2,}/, "e-mail");
    hit(/(https?:|www\.|wa\.me|api\.whatsapp|bit\.ly|linktr\.ee|t\.me\/|instagram\.com|linkedin\.com|facebook\.com|tiktok\.com|youtube\.com\/@)\S*/, "link");
    if (!out.length) hit(/\b[a-z0-9-]{2,}\.(com|net|org|br|me|io|app|site|online|link|bio)\b/, "site ou domínio");
    hit(/(^|[^a-z0-9._])@[a-z0-9._]{3,}/, "@ de rede social");
    hit(/\b(whats\s*app|whatsapp|whats|wpp|zap|zapzap|telegram|e-?mail|gmail|hotmail|outlook|telefone|celular|ligacao|me liga|me ligue|liga pra mim|ligo pra voce|(meu|seu|teu) (contato|numero|zap|whats|fone|celular|email)|passa (o|seu|teu) (contato|numero)|numero de contato|contato direto|chave pix|meu pix|por fora|fora da plataforma|fora do app|fora do site|deposito em conta|conta bancaria|direto comigo|sem a plataforma)\b/, "palavra de contato");
    if (strict) hit(/\b(instagram|insta|ig|linkedin|facebook|fb|tiktok|youtube|direct|dm|inbox|skype|signal)\b/, "rede social citada");
    var d = s.replace(/\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b/g, " data ").replace(/\b\d{1,2}[.-]\d{1,2}[.-](19|20)\d{2}\b/g, " data ");
    var m = d.match(/(\d[\s.()_*\/-]*){9,}/) || (!/\b(19|20)\d{2}[\s.-]+(19|20)\d{2}\b/.test(d) && d.match(/\b\d{4}[\s.-]?\d{4}\b/));
    if (m) out.push({ label: "número que parece telefone", snip: m[0].trim() });
    return out;
  }
  // mensagem de bloqueio com o trecho que provavelmente travou, para a pessoa saber o que trocar
  function blockedMsg(err, body, strict) {
    var m = friendly(err);
    if (!/^Por segurança/.test(String((err && err.message) || ""))) return m;
    var w = contactWhy(body, strict)[0];
    return w ? m + " O trecho que parece contato (" + w.label + "): “" + w.snip.slice(0, 60) + "”. Se for um número de registro profissional, escreva com pontos (ex.: CRN 19.100.916)." : m;
  }
  function logBlocked(err, field, body, qid) {
    var m = String((err && err.message) || "");
    if (!/^Por segurança/.test(m) || !body) return;
    try { sb.rpc("log_contact_attempt", { p_field: field, p_body: String(body).slice(0, 4000), p_quote: qid || null }).then(function () {}, function () {}); } catch (x) {}
  }

  // ---------- Face ID / digital (passkeys do Supabase) ----------
  function pkSupported() {
    return !!(window.PublicKeyCredential && navigator.credentials && sb && sb.auth && typeof sb.auth.signInWithPasskey === "function");
  }
  function pkFriendly(err) {
    var m = String((err && (err.name || "") + " " + (err.message || err.code || "")) || err || "");
    if (/NotAllowed|abort|cancel|timed? ?out/i.test(m)) return "Entrada cancelada. Tente de novo ou use e-mail e senha.";
    if (/not enabled|disabled|not available|passkey.*off/i.test(m)) return "O Face ID ainda não está disponível. Entre com e-mail e senha.";
    if (/not found|no credential|unknown credential|InvalidState/i.test(m)) return "Este aparelho não tem Face ID cadastrado para o SpeakerConnect. Entre com e-mail e senha e ative em Conta.";
    return friendly(err);
  }
  function pkLabel() {
    var ua = navigator.userAgent;
    if (/iphone|ipad|ipod|macintosh/i.test(ua)) return "Face ID ou Touch ID";
    if (/android/i.test(ua)) return "digital ou rosto";
    if (/windows/i.test(ua)) return "Windows Hello";
    return "Face ID ou digital";
  }
  function pkList() {
    return sb.auth.passkey.list().then(function (r) {
      if (r.error) throw r.error;
      var d = r.data;
      return Array.isArray(d) ? d : (d && (d.passkeys || d.items)) || [];
    });
  }
  function pkRegister() {
    return sb.auth.registerPasskey().then(function (r) { if (r && r.error) throw r.error; return r; });
  }

  // ---------- ícones ----------
  var ICONS = {
    home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
    list: '<path d="M6 3h9l4 4v14H6z"/><path d="M9 12h7M9 16h7"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
    mic: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><path d="M12 19v3"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    send: '<path d="M3 11l18-8-8 18-2-8z"/>',
    check: '<path d="M5 12l5 5 9-10"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    phone: '<path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2"/>',
    face: '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M9 9v1M15 9v1M12 9v4h-1M9 15.5c1.7 1.3 4.3 1.3 6 0"/>'
  };
  function icon(n, s) { s = s || 22; return '<svg class="ic" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[n] || "") + "</svg>"; }
  var LOGO = '<span class="logo">' + icon("mic", 20) + "SpeakerConnect</span>";

  // ---------- situação de pedidos ----------
  var QS = {
    requested: ["Aguardando proposta", "warn"], proposed: ["Proposta recebida", ""], accepted: ["Aguardando pagamento", "warn"],
    paid: ["Contratado", "ok"], done: ["Realizado", "ok"], declined: ["Recusado", "err"], cancelled: ["Cancelado", "err"]
  };
  var QS_SPEAKER = { requested: ["Responder", "warn"], proposed: ["Proposta enviada", ""] };
  function pill(st, asSpeaker, q) {
    var m = (asSpeaker && QS_SPEAKER[st]) || QS[st] || [st, ""];
    if (st === "paid" && q && q.deposit_cents && !q.balance_paid_at) m = ["Sinal pago", "ok"];
    return '<span class="pill ' + m[1] + '">' + e(m[0]) + "</span>";
  }

  // ---------- sinal e saldo (a mesma regra do servidor; o valor cobrado de verdade vem sempre do servidor) ----------
  function todaySP() { return new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }); }
  function addDays(ymd, n) { return new Date(Date.parse(ymd + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10); }
  function daysBetween(a, b) { return Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5); }
  function ymdBr(ymd) { return ymd ? String(ymd).slice(0, 10).split("-").reverse().join("/") : ""; }
  function depPct() { var n = Number(C.depositPct); return n > 0 && n < 100 ? n : 30; }
  function balDays() { var n = Number(C.balanceDays); return n > 0 && n < 60 ? Math.round(n) : 7; }
  function chargePlan(q) {
    if (!q || !(q.amount_cents > 0)) return null;
    if (q.status === "accepted") {
      var ev = q.event_date ? String(q.event_date).slice(0, 10) : null;
      if (ev && daysBetween(todaySP(), ev) > balDays()) {
        var c = Math.round(q.amount_cents * depPct() / 100);
        if (c >= 100 && q.amount_cents - c >= 100) return { stage: "deposit", cents: c, due: addDays(ev, -balDays()) };
      }
      return { stage: "full", cents: q.amount_cents };
    }
    if (q.status === "paid" && q.deposit_cents > 0 && !q.balance_paid_at) return { stage: "balance", cents: q.amount_cents - q.deposit_cents, due: q.balance_due_on };
    return null;
  }

  // ---------- molduras ----------
  function shell(inner, tab, head) {
    var sp = profile && profile.role === "speaker";
    var items = sp
      ? [["home", "#/", "Início", "home"], ["pedidos", "#/pedidos", "Pedidos", "list"], ["perfil", "#/perfil", "Meu perfil", "mic"], ["conta", "#/conta", "Conta", "user"]]
      : [["home", "#/", "Início", "home"], ["buscar", "/#palestrantes", "Palestrantes", "search"], ["pedidos", "#/pedidos", "Pedidos", "list"], ["conta", "#/conta", "Conta", "user"]];
    var nav = items.map(function (i) { var on = tab === i[0]; return '<a href="' + i[1] + '" class="' + (on ? "on" : "") + '"' + (on ? ' aria-current="page"' : "") + ">" + icon(i[3]) + i[2] + "</a>"; }).join("");
    app.className = "";
    var side = '<a class="side-brand" href="/" aria-label="Ir para o site">' + LOGO + "</a>";
    var foot = '<div class="side-foot"><b>' + e(profile ? profile.name : "") + "</b><span>" + (sp ? "Palestrante" : "Empresa") + '</span><a href="/">Ir para o site</a><a href="#/sair">Sair</a></div>';
    app.innerHTML = (head || "") + '<div class="pad">' + inner + '</div><nav class="bottom" aria-label="Menu"><div class="in">' + side + nav + foot + "</div></nav>";
    try { window.scrollTo(0, 0); } catch (x) {}
  }
  function topbar(title, back) {
    return '<div class="topbar">' + (back ? '<a class="iconbtn" href="' + back + '" aria-label="Voltar">' + icon("back") + "</a>" : "") + "<h2>" + e(title) + "</h2></div>";
  }
  function plain(inner, title, sub) {
    var standalone = false;
    try { standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true; } catch (x) {}
    app.className = "noNav";
    app.innerHTML = '<div class="hero"><div class="hrow">' + (standalone ? LOGO : '<a href="/" style="color:inherit;text-decoration:none" aria-label="Voltar ao site">' + LOGO + "</a>") + "</div>" +
      (title ? "<h1>" + e(title) + "</h1>" + (sub ? '<p class="sub">' + e(sub) + "</p>" : "") : "") + '</div><div class="authbox">' + inner + "</div>";
  }
  function loading() { app.innerHTML = '<p class="boot">Carregando…</p>'; }
  function supportCard() {
    var wa = C.whatsapp && /^\d{12,13}$/.test(C.whatsapp) ? '<a class="btn full ghost" href="https://wa.me/' + C.whatsapp + "?text=" + encodeURIComponent("Olá! Preciso de ajuda com o SpeakerConnect.") + '" target="_blank" rel="noopener">Falar pelo WhatsApp</a>' : "";
    return '<div class="card"><h3>Precisa de ajuda?</h3><p class="muted small" style="margin:4px 0 0">Fale com a equipe do SpeakerConnect.' + (C.email ? ' E-mail: <a href="mailto:' + e(C.email) + '">' + e(C.email) + "</a>" : "") + "</p>" + wa + "</div>";
  }
  function installHint() {
    var standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
    if (standalone) return "";
    if (installEvt) return '<button class="ghost full" id="inst" type="button">Instalar o app no celular</button>';
    if (/iphone|ipad|ipod/i.test(navigator.userAgent)) return '<p class="muted small center" style="margin-top:14px">No iPhone: toque em <b>Compartilhar</b> e depois em <b>Adicionar à Tela de Início</b>.</p>';
    return "";
  }
  function bindInstall() { var b = $("inst"); if (b) b.onclick = function () { installEvt.prompt(); installEvt.userChoice.finally(function () { installEvt = null; }); }; }

  // ---------- entrar / criar conta ----------
  function screenAuth(mode, q) {
    stopTimer();
    var signup = mode === "signup";
    if (signup) route.expired = false;
    var qt = q && q.get("tipo"), tipo = qt === "palestrante" ? "speaker" : qt === "empresa" ? "company" : null;
    plain(
      '<div class="tabs" role="tablist"><button type="button" id="t1" class="' + (signup ? "" : "on") + '">Entrar</button><button type="button" id="t2" class="' + (signup ? "on" : "") + '">Criar conta</button></div>' +
      '<form class="card" id="f" novalidate>' +
      (signup
        ? '<label>Você é <span class="opt">(escolha uma opção)</span></label><div class="tabs" style="margin:0"><button type="button" id="r-speaker" class="' + (tipo === "speaker" ? "on" : "") + '">Sou palestrante</button><button type="button" id="r-company" class="' + (tipo === "company" ? "on" : "") + '">Sou empresa</button></div>' +
          '<label for="nm">Seu nome completo <span class="opt">(igual ao documento)</span></label><input id="nm" autocomplete="name" maxlength="100" required>' +
          '<div id="cwrap"' + (tipo !== "company" ? " hidden" : "") + '><label for="cn">Nome da empresa</label><input id="cn" autocomplete="organization" maxlength="120">' +
            '<label for="cj">CNPJ <span class="muted small">(opcional agora, pedimos na hora de contratar)</span></label><input id="cj" inputmode="numeric" maxlength="18">' +
            '<div class="row"><div style="flex:2"><label for="ci">Cidade</label><input id="ci" maxlength="60" autocomplete="address-level2"></div><div><label for="uf">UF</label>' + ufSelect("uf", "") + '</div></div></div>' +
          '<label for="ph">WhatsApp <span class="opt">(com DDD)</span></label><input id="ph" type="tel" inputmode="tel" autocomplete="tel" maxlength="20">'
        : "") +
      '<label for="em">E-mail</label><input id="em" type="email" autocomplete="email" required>' +
      '<label for="pw">Senha</label><input id="pw" type="password" autocomplete="' + (signup ? "new-password" : "current-password") + '" minlength="8" required>' +
      (signup ? '<p class="hint">Pelo menos 8 caracteres.</p><label class="check"><input type="checkbox" id="tc"><span>Li e aceito os <a href="/termos" target="_blank">termos de uso</a> e a <a href="/privacidade" target="_blank">política de privacidade</a>.</span></label>' : "") +
      '<input class="hp" id="hp" tabindex="-1" autocomplete="off" aria-hidden="true">' +
      '<div id="cfts" style="margin:12px 0 0"></div>' +
      '<div id="msg" role="alert">' + (!signup && route.expired ? '<div class="okmsg">O link de confirmação venceu. Entre com seu e-mail e senha: se a conta ainda não estiver confirmada, aparece um botão para receber um link novo.</div>' : "") + "</div>" +
      '<button class="full" id="go" type="submit">' + (signup ? "Criar conta" : "Entrar") + "</button>" +
      (signup ? "" : '<p class="center" style="margin:12px 0 0"><a href="#/esqueci">Esqueci minha senha</a></p>') +
      "</form>" +
      (!signup && pkSupported() ? '<button class="full ghost pkbtn" id="pk" type="button">' + icon("face", 20) + "Entrar com " + e(pkLabel()) + "</button>" : "") +
      installHint(),
      signup ? "Crie sua conta" : "Bem-vindo de volta",
      signup ? "Leva menos de um minuto." : "Entre para ver seus pedidos e propostas."
    );
    bindInstall();
    SCCaptcha.montar($("cfts"));
    var pk = $("pk");
    if (pk) pk.onclick = function () {
      var msg = $("msg");
      msg.innerHTML = "";
      busy(pk, true, "Aguardando o " + pkLabel() + "…");
      sb.auth.signInWithPasskey().then(function (r) {
        busy(pk, false);
        if (r && r.error) msg.innerHTML = '<div class="err">' + e(pkFriendly(r.error)) + "</div>";
      }, function (err) {
        busy(pk, false);
        msg.innerHTML = '<div class="err">' + e(pkFriendly(err)) + "</div>";
      });
    };
    $("t1").onclick = function () { go("#/entrar"); };
    $("t2").onclick = function () { go("#/cadastro"); };
    if (signup) {
      $("r-company").onclick = function () { tipo = "company"; this.classList.add("on"); $("r-speaker").classList.remove("on"); $("cwrap").hidden = false; };
      $("r-speaker").onclick = function () { tipo = "speaker"; this.classList.add("on"); $("r-company").classList.remove("on"); $("cwrap").hidden = true; };
    }
    $("f").onsubmit = function (ev) {
      ev.preventDefault();
      var msg = $("msg"), btn = $("go"), em = val("em"), pw = $("pw").value;
      msg.innerHTML = "";
      if (val("hp")) return;
      function fail(t) { msg.innerHTML = '<div class="err">' + e(t) + "</div>"; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) return fail("Confira o e-mail.");
      if (pw.length < 8) return fail("A senha precisa ter pelo menos 8 caracteres.");
      if (signup && weakPw(pw, em)) return fail("Essa senha é fácil de adivinhar. Escolha outra, misturando letras e números.");
      if (SCCaptcha.falta()) return fail("Aguarde a verificação anti-robô terminar (a caixa acima) e tente de novo.");
      busy(btn, true);
      if (!signup) {
        try { if (pkSupported()) sessionStorage.setItem("sc_offer_pk", "1"); } catch (x) {}
        sb.auth.signInWithPassword({ email: em, password: pw, options: { captchaToken: SCCaptcha.token() } }).then(function (r) {
          busy(btn, false);
          SCCaptcha.reset();
          if (r.error) {
            try { sessionStorage.removeItem("sc_offer_pk"); } catch (x) {}
            fail(friendly(r.error));
            if (/not confirmed/i.test(String(r.error.message || r.error.code || ""))) offerResend(em);
            return;
          }
        });
        return;
      }
      var nm = val("nm"), cn = val("cn"), ph = val("ph").replace(/\D/g, "");
      if (!tipo) { busy(btn, false); return fail("Escolha se você é palestrante ou empresa."); }
      var nmErr = nameIssue(nm, tipo === "speaker"); if (nmErr) { busy(btn, false); return fail(nmErr); }
      if (tipo === "company" && cn.length < 2) { busy(btn, false); return fail("Informe o nome da empresa."); }
      var cjs = tipo === "company" ? val("cj").replace(/\D/g, "") : "";
      if (tipo === "company" && cjs && cjs.length !== 14) { busy(btn, false); return fail("Confira o CNPJ: são 14 números. Se preferir, deixe em branco e informe na hora de contratar."); }
      if (tipo === "speaker" && !ph) { busy(btn, false); return fail("Informe seu WhatsApp com DDD. A equipe usa para falar com você sobre o perfil e os pedidos."); }
      if (tipo === "company" && !ph) { busy(btn, false); return fail("Informe seu WhatsApp com DDD. É por ele que avisamos quando a proposta chegar."); }
      if (ph && (ph.length < 10 || ph.length > 13)) { busy(btn, false); return fail("Confira o WhatsApp. Use o DDD."); }
      if (!$("tc").checked) { busy(btn, false); return fail("Marque o aceite dos termos para continuar."); }
      var data = { role: tipo, name: nm, phone: ph || null, terms_version: TERMS };
      try { if (window.SCorigin && SCorigin()) data.origin = SCorigin(); } catch (z) {}
      if (tipo === "company") { data.company_name = cn; data.cnpj = cjs || null; data.city = val("ci") || null; data.uf = val("uf") || null; }
      sb.auth.signUp({ email: em, password: pw, options: { data: data, emailRedirectTo: location.origin + "/app/", captchaToken: SCCaptcha.token() } }).then(function (r) {
        busy(btn, false);
        SCCaptcha.reset();
        if (r.error) return fail(friendly(r.error));
        if (!r.data.session) {
          plain('<div class="card"><h3>Confirme seu e-mail</h3><p class="muted" style="margin:6px 0 0">Mandamos um link para <b>' + e(em) + '</b>. Abra o e-mail e toque no link para ativar a conta. Se não chegar em alguns minutos, veja a caixa de spam.</p></div><a class="btn full ghost" href="#/entrar">Já confirmei, quero entrar</a>', "Quase lá");
        }
      });
    };
  }

  // Conta criada mas e-mail não confirmado (link vencido ou e-mail perdido): manda um link novo.
  function offerResend(em) {
    var msg = $("msg"); if (!msg) return;
    msg.insertAdjacentHTML("beforeend", '<button type="button" class="btn full ghost" id="resend" style="margin-top:10px">Reenviar e-mail de confirmação</button>');
    $("resend").onclick = function () {
      var b = this;
      if (SCCaptcha.falta()) { toast("Aguarde a verificação anti-robô terminar e toque de novo."); return; }
      busy(b, true, "Enviando…");
      sb.auth.resend({ type: "signup", email: em, options: { emailRedirectTo: location.origin + "/app/", captchaToken: SCCaptcha.token() } }).then(function (r) {
        SCCaptcha.reset();
        if (r.error) { busy(b, false); toast(friendly(r.error)); return; }
        msg.innerHTML = '<div class="okmsg">Enviamos um novo link para <b>' + e(em) + "</b>. Abra o e-mail e toque no link logo, porque ele vale por tempo limitado. Se não chegar, veja o spam ou a quarentena do e-mail da empresa.</div>";
      });
    };
  }

  function screenForgot() {
    plain('<form class="card" id="f" novalidate><label for="em">E-mail da conta</label><input id="em" type="email" autocomplete="email"><div id="cfts" style="margin:12px 0 0"></div><div id="msg" role="alert"></div><button class="full" id="go">Enviar link</button></form><p class="center"><a href="#/entrar">Voltar</a></p>',
      "Esqueci minha senha", "Mandamos um link para você criar uma nova.");
    SCCaptcha.montar($("cfts"));
    $("f").onsubmit = function (ev) {
      ev.preventDefault();
      var em = val("em"), btn = $("go");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) { $("msg").innerHTML = '<div class="err">Confira o e-mail.</div>'; return; }
      if (SCCaptcha.falta()) { $("msg").innerHTML = '<div class="err">Aguarde a verificação anti-robô terminar e tente de novo.</div>'; return; }
      busy(btn, true);
      sb.auth.resetPasswordForEmail(em, { redirectTo: location.origin + "/app/", captchaToken: SCCaptcha.token() }).then(function (r) {
        busy(btn, false);
        SCCaptcha.reset();
        $("msg").innerHTML = r.error ? '<div class="err">' + e(friendly(r.error)) + "</div>" : '<div class="okmsg">Se este e-mail tiver cadastro, o link chega em alguns minutos.</div>';
      });
    };
  }

  function screenNewPassword() {
    plain('<form class="card" id="f" novalidate><label for="pw">Nova senha</label><input id="pw" type="password" autocomplete="new-password" minlength="8"><p class="hint">Pelo menos 8 caracteres.</p><div id="msg" role="alert"></div><button class="full" id="go">Salvar nova senha</button></form>', "Crie uma nova senha");
    $("f").onsubmit = function (ev) {
      ev.preventDefault();
      var pw = $("pw").value, btn = $("go");
      if (pw.length < 8) { $("msg").innerHTML = '<div class="err">A senha precisa ter pelo menos 8 caracteres.</div>'; return; }
      if (weakPw(pw)) { $("msg").innerHTML = '<div class="err">Essa senha é fácil de adivinhar. Escolha outra, misturando letras e números.</div>'; return; }
      busy(btn, true);
      sb.auth.updateUser({ password: pw }).then(function (r) {
        busy(btn, false);
        if (r.error) { $("msg").innerHTML = '<div class="err">' + e(friendly(r.error)) + "</div>"; return; }
        recovering = false; toast("Senha alterada."); go("#/");
      });
    };
  }

  // ---------- dados ----------
  function loadMe() {
    return sb.from("profiles").select("*").eq("id", user.id).maybeSingle().then(function (r) {
      profile = r.data;
      if (!profile) return null;
      if (profile.role === "speaker") return Promise.all([
        sb.from("speakers").select("*").eq("id", user.id).maybeSingle(),
        sb.from("speaker_documents").select("*").eq("speaker_id", user.id).maybeSingle(),
        sb.from("speaker_signatures").select("url").eq("speaker_id", user.id).maybeSingle()
      ]).then(function (r) { me = r[0].data; myDoc = r[1].data || null; mySig = (r[2] && r[2].data && r[2].data.url) || null; });
      if (profile.role === "company") return sb.from("companies").select("*").eq("id", user.id).maybeSingle().then(function (c) {
        me = c.data;
        // CNPJ, cidade e UF informados no cadastro ficam guardados na conta até o primeiro acesso
        var md = (user && user.user_metadata) || {}, patch = {};
        if (me && !me.cnpj && /^\d{14}$/.test(md.cnpj || "")) patch.cnpj = md.cnpj;
        if (me && !me.city && md.city) patch.city = String(md.city).slice(0, 60);
        if (me && !me.uf && /^[A-Z]{2}$/.test(md.uf || "")) patch.uf = md.uf;
        if (!Object.keys(patch).length) return;
        return sb.from("companies").update(patch).eq("id", user.id).select("*").maybeSingle().then(function (u) { if (u.data) me = u.data; });
      });
    });
  }
  function loadCats() {
    if (cats.length) return Promise.resolve(cats);
    return sb.from("categories").select("name").eq("active", true).order("sort").then(function (r) { cats = (r.data || []).map(function (c) { return c.name; }); return cats; });
  }
  function myQuotes() {
    var col = profile.role === "speaker" ? "speaker_id" : "company_id";
    return sb.from("quotes").select("*").eq(col, user.id).order("created_at", { ascending: false }).limit(200).then(function (r) { return r.data || []; });
  }
  function quoteItem(q) {
    var sp = profile.role === "speaker";
    return '<a class="item" href="#/pedido?id=' + e(q.id) + '">' + avatar(sp ? q.company_name : q.speaker_name) +
      '<div class="grow"><h3>' + e(q.title) + '</h3><div class="sub">' + e(sp ? q.company_name : q.speaker_name) + " · " + e(date(q.event_date)) + "</div>" +
      '<div style="margin-top:6px">' + pill(q.status, sp, q) + (q.amount_cents ? ' <span class="small muted">' + brl(q.amount_cents) + "</span>" : "") + "</div></div></a>";
  }

  // ---------- início ----------
  // Vídeo aceito no perfil: o mesmo formato que o site consegue mostrar (YouTube ou Vimeo).
  // Documento completo: frente e verso. Só a frente basta para PDF (CNH digital) ou passaporte (uma página).
  // a IA confere se o arquivo é um documento de identidade legível; se a verificação falhar, não trava o envio
  function docCheck() {
    return sb.auth.getSession().then(function (r) {
      var t = r.data && r.data.session && r.data.session.access_token;
      return fetch("/api/doc-check", { method: "POST", headers: { Authorization: "Bearer " + t } });
    }).then(function (res) { return res.ok ? res.json() : { ok: null }; }).catch(function () { return { ok: null }; });
  }
  function docSingle(d) { return !!d && (/\.pdf$/i.test(d.front_path || "") || d.doc_type === "Passaporte" || d.doc_type === "CNH"); }
  function docOk(d) { return !!(d && d.front_path && (d.back_path || docSingle(d))); }
  function videoOk(u) { return !u || /(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)[\w-]{11}|vimeo\.com\/\d+/.test(u); }
  // Barra "perfil completo": os itens obrigatórios valem mais; vídeo, nota fiscal e palestras são extras que ajudam a vender.
  function profileScore(s) {
    var req = [!!s.photo_url, (s.headline || "").length >= 10, (s.bio || "").length >= 80, (s.categories || []).length > 0, !!(s.city && s.uf), !!s.fee_from_cents,
      docOk(myDoc), !!(myDoc && myDoc.terms_version)];
    var extra = [[!!(s.video_url && videoOk(s.video_url)), "um vídeo do YouTube ou Vimeo"], [!!s.invoice, "como você emite nota fiscal"], [!!(s.topics || "").trim(), "a lista de palestras"]];
    var pts = req.filter(Boolean).length * 10 + extra.filter(function (x) { return x[0]; }).length * (20 / 3);
    return { pct: Math.min(100, Math.round(pts)), tips: extra.filter(function (x) { return !x[0]; }).map(function (x) { return x[1]; }) };
  }
  function scoreBar(s) {
    var sc = profileScore(s);
    return '<div class="card"><div style="display:flex;justify-content:space-between;align-items:baseline"><h3 style="margin:0">Perfil ' + sc.pct + "% completo</h3>" + (sc.pct === 100 ? '<span class="pill ok">Completo</span>' : "") + "</div>" +
      '<div style="height:10px;border-radius:99px;background:#E4E3F1;margin:10px 0 8px;overflow:hidden"><div style="height:100%;width:' + sc.pct + '%;background:' + (sc.pct === 100 ? "#15803D" : "#F5B841") + ';border-radius:99px"></div></div>' +
      (sc.tips.length ? '<p class="muted small" style="margin:0">Para chamar mais a atenção das empresas, inclua ' + e(sc.tips.join(", ").replace(/, ([^,]*)$/, " e $1")) + ".</p>" : '<p class="muted small" style="margin:0">Ótimo! Perfis completos chamam mais a atenção das empresas.</p>') + "</div>";
  }
  function profileChecklist(s) {
    var items = [
      [!!s.photo_url, "Foto"], [(s.headline || "").length >= 10, "Título da palestra"], [(s.bio || "").length >= 80, "Apresentação (mín. 80 letras)"],
      [(s.categories || []).length > 0, "Pelo menos um tema"], [!!(s.city && s.uf), "Cidade e estado"], [!!s.fee_from_cents, "Valor de referência"],
      [docOk(myDoc), "Documento de identidade (frente e verso)"], [!!(myDoc && myDoc.terms_version), "Termo do palestrante aceito"]
    ];
    items.push([!!(myGender && myGender.gender && myGender.gender_source === "informado"), "Gênero"]);
    if (!isAbroad(s) && !manualPay) items.push([mpConn === true, "Conta do Mercado Pago conectada"]);
    return '<ul class="steps">' + items.map(function (i) { return '<li class="' + (i[0] ? "done" : "") + '"><span class="dot">' + (i[0] ? icon("check", 14) : "") + "</span>" + e(i[1]) + "</li>"; }).join("") + "</ul>";
  }
  // Termo atualizado: quem aceitou uma versão anterior vê um aviso para aceitar a nova.
  function termsUpdateCard() {
    var old = profile.role === "speaker" ? myDoc && myDoc.terms_version && myDoc.terms_version !== SPEAKER_TERMS
      : profile.role === "company" && profile.terms_version && profile.terms_version !== TERMS;
    if (!old) return "";
    var link = profile.role === "speaker" ? "/termo-palestrante" : "/termos", nome = profile.role === "speaker" ? "o termo do palestrante" : "os termos de uso";
    return '<div class="card" id="tnewcard" style="border:2px solid #F5B841"><h3>Atualizamos ' + nome + '</h3><p class="muted small" style="margin:4px 0 12px">Novas regras de cancelamento, não comparecimento, condições da proposta e contratação fora da plataforma. Leia e confirme para continuar usando a plataforma normalmente.</p>' +
      '<a class="btn slim" href="' + link + '" target="_blank">Ler as mudanças</a> <button class="btn spot slim" id="tnew">Li e aceito</button></div>';
  }
  function bindTerms() {
    if (!$("tnew")) return;
    $("tnew").onclick = function () {
      var b = this; b.disabled = true;
      var p = profile.role === "speaker" ? saveDoc({ terms_version: SPEAKER_TERMS })
        : sb.from("profiles").update({ terms_version: TERMS, terms_accepted_at: new Date().toISOString() }).eq("id", user.id).then(function (r) { if (r.error) throw r.error; profile.terms_version = TERMS; });
      p.then(function () { toast("Obrigado! Termo aceito."); var c = $("tnewcard"); if (c) c.remove(); }).catch(function (x) { b.disabled = false; toast(friendly(x)); });
    };
  }
  function speakerStatusCard() {
    var s = me || {};
    if (s.status === "approved") {
      return '<div class="card dark"><h3>Seu perfil está publicado</h3><p class="muted small" style="margin:4px 0 12px">As empresas já encontram você no site.' + (isVerified(s) ? "" : " Para aparecer primeiro na busca, veja o selo de verificado logo abaixo.") + '</p><a class="btn spot slim" href="/palestrante?id=' + e(s.id) + '">Ver minha página</a></div>' + (profileScore(s).pct < 100 ? scoreBar(s) : "") + seloCard();
    }
    if (s.status === "pending") return '<div class="card"><span class="pill warn">Em análise</span><h3 style="margin-top:10px">Recebemos seu perfil</h3><p class="muted small" style="margin:0">Nossa equipe revisa em até 2 dias úteis e avisa você por e-mail.</p></div>';
    if (s.status === "suspended") return '<div class="card"><span class="pill err">Suspenso</span><p class="muted small" style="margin:10px 0 0">Seu perfil está fora do ar. Fale com a equipe para entender o motivo.</p></div>';
    return '<div class="card">' + (s.status === "rejected" ? '<span class="pill err">Precisa de ajustes</span>' + (s.review_note ? '<p class="small" style="margin:10px 0 0"><b>O que ajustar:</b> ' + e(s.review_note) + "</p>" : "") : "<h3>Complete seu perfil</h3>") +
      '<p class="muted small" style="margin:6px 0 0">Depois envie para análise. Perfis aprovados aparecem para as empresas.</p>' +
      (s.status === "draft" ? '<p class="small" style="margin:8px 0 0"><b>Atenção:</b> cadastros não enviados para análise em 10 dias são excluídos. O seu fica disponível até <b>' + e(draftDeadline(s)) + "</b>.</p>" : "") + profileChecklist(s) +
      '<a class="btn full" href="#/perfil">Editar meu perfil</a></div>';
  }
  function draftDeadline(s) {
    var t = Math.max(Date.parse(s.created_at) || 0, Date.parse("2026-12-27T15:00:00Z")) + 10 * 864e5;
    return new Date(t).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  }
  function seloCard() {
    var s = me || {};
    if (isVerified(s)) {
      var until = s.verified_until === "infinity" ? "sem data para vencer" : "válido até " + new Date(s.verified_until).toLocaleDateString("pt-BR");
      var soon = seloRenewable(s);
      return '<div class="card"><span class="pill ok">Palestrante verificado</span><p class="muted small" style="margin:8px 0 0">Selo ativo, ' + e(until) + "." + (soon ? " Renove agora e some mais um ano a partir do vencimento, sem perder nenhum dia." : "") + "</p>" +
        (soon ? '<button class="full spot" id="selo" type="button" style="margin-top:12px">Renovar o selo</button><div id="selomsg" role="alert"></div>' : "") + "</div>";
    }
    var ok = seloOk(s);
    return '<div class="card"><h3>Selo de palestrante verificado</h3><p style="margin:6px 0 4px"><span class="pill ok">✓ Verificado</span> <span class="muted small">é assim que as empresas veem seu perfil com o selo</span></p><p class="muted small" style="margin:4px 0 8px">Para perfis completos e conferidos pela equipe. Com o selo, você aparece primeiro na busca e ganha a marca de verificado.' + (C.verifiedPrice ? " " + e(C.verifiedPrice) + "." : "") + "</p>" + seloList(s) +
      (ok ? '<button class="full spot" id="selo" type="button">Ativar o selo</button>' : '<a class="btn full" href="#/perfil">Completar meu perfil</a>') + '<div id="selomsg" role="alert"></div></div>';
  }
  // critérios do selo (o servidor confere os mesmos ao cobrar)
  function seloReq(s) {
    return [[s.status === "approved", "Perfil aprovado, com documento conferido pela equipe"], [!!(s.video_url && videoOk(s.video_url)), "Vídeo de apresentação (YouTube ou Vimeo)"],
      [!!s.invoice, "Informação sobre nota fiscal"], [!!(s.topics || "").trim(), "Lista de palestras"]];
  }
  function seloOk(s) { return seloReq(s).every(function (x) { return x[0]; }); }
  function seloList(s) { return '<ul class="small" style="margin:0 0 12px;padding-left:0;list-style:none">' + seloReq(s).map(function (x) { return "<li>" + (x[0] ? "✅ " : "⬜ ") + e(x[1]) + "</li>"; }).join("") + "</ul>"; }
  // ---------- gênero (privado: só a equipe vê, para os indicadores) ----------
  var myGender = null, manualPay = false;
  function payReady() { return mpConn === true || manualPay; }
  var GENDERS = [["feminino", "Feminino"], ["masculino", "Masculino"], ["outro", "Outro"], ["nao_informar", "Prefiro não informar"]];
  function loadGender() {
    if (!profile || profile.role !== "speaker") return Promise.resolve(null);
    return sb.from("speaker_private").select("gender,gender_source,payout_mode").eq("speaker_id", user.id).maybeSingle()
      .then(function (r) { myGender = !r.error && r.data ? r.data : null; manualPay = !!(myGender && myGender.payout_mode === "manual"); return myGender; }).catch(function () { return null; });
  }
  function genderCard() {
    var g = myGender && myGender.gender_source === "informado" ? myGender.gender : "";
    return '<div class="card"><label for="gd" style="margin-top:0">Gênero</label><select id="gd"><option value="">Selecione</option>' +
      GENDERS.map(function (o) { return '<option value="' + o[0] + '"' + (g === o[0] ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") +
      '</select><p class="hint">Obrigatório para enviar para análise. Não aparece no seu perfil: usamos só em números gerais da plataforma.</p></div>';
  }
  function saveGender() {
    var el = $("gd"); if (!el || !el.value) return Promise.resolve();
    if (myGender && myGender.gender === el.value && myGender.gender_source === "informado") return Promise.resolve();
    return sb.from("speaker_private").upsert({ speaker_id: user.id, gender: el.value }).then(function (r) { if (!r.error) myGender = { gender: el.value, gender_source: "informado" }; }).catch(function () {});
  }
  // ---------- recebimento pelo Mercado Pago (Split) ----------
  function loadMpConn() {
    if (!profile || profile.role !== "speaker") return Promise.resolve(null);
    return sb.rpc("mp_connected", { sid: user.id }).then(function (r) { mpConn = !r.error && r.data === true; return mpConn; }).catch(function () { return mpConn; });
  }
  function mpCard() {
    if (isAbroad(me)) return '<div class="card"><h3>Recebimento</h3><p class="muted small" style="margin:4px 0 0">Para palestrantes fora do Brasil, o pagamento da empresa vem para a SpeakerConnect e a equipe faz o repasse para você por transferência internacional, já descontada a comissão de ' + (Number(C.commissionPct) || 0) + '%. Combinamos os detalhes com você a cada contratação.</p></div>';
    if (manualPay && !mpConn) return '<div class="card"><span class="pill ok">Recebimento ativo: Pix</span><p class="muted small" style="margin:8px 0 0">A empresa paga pela plataforma e a equipe da SpeakerConnect faz o repasse para você por Pix, já descontada a comissão de ' + (Number(C.commissionPct) || 0) + '%. Combinamos os detalhes com você a cada contratação.</p></div>';
    if (mpConn) return '<div class="card"><span class="pill ok">Recebimento ativo</span><p class="muted small" style="margin:8px 0 0">Os pagamentos das empresas caem direto na sua conta do Mercado Pago, já descontada a comissão da plataforma.</p></div>';
    return '<div class="card"><h3>Receba pelo Mercado Pago</h3><p class="muted small" style="margin:4px 0 0">Conecte sua conta para as empresas conseguirem pagar. O valor cai direto para você, já descontada a comissão de ' + (Number(C.commissionPct) || 0) + '%. Se não tiver conta, dá para criar na hora, de graça.</p>' +
      '<p class="muted small" style="margin:8px 0 0"><b>Seu banco é outro (Banco do Brasil, Caixa, Itaú…)?</b> Sem problema: crie a conta grátis no Mercado Pago só para receber e, quando quiser, transfira por Pix para o seu banco, sem custo.</p>' +
      '<button class="full" id="mpc" type="button">Conectar minha conta do Mercado Pago</button><div id="mpcmsg" role="alert"></div></div>';
  }
  function bindMp() {
    var b = $("mpc");
    if (!b) return;
    b.onclick = function () {
      busy(b, true, "Abrindo o Mercado Pago…");
      api("/api/mp/conectar", "POST", {}).then(function (d) { location.href = d.url; }).catch(function (err) {
        busy(b, false); var m = $("mpcmsg"); if (m) m.innerHTML = '<div class="err">' + e(err.message) + "</div>";
      });
    };
  }
  // ---------- pagamento dentro do app (Pix e cartão, Mercado Pago) ----------
  var mpSdk = null, mpSec = null;
  function loadScript(src, attrs) {
    return new Promise(function (ok, bad) {
      var s = document.createElement("script"); s.src = src;
      Object.keys(attrs || {}).forEach(function (k) { s.setAttribute(k, attrs[k]); });
      s.onload = ok; s.onerror = function () { bad(new Error("Não foi possível carregar o pagamento. Confira a internet.")); };
      document.head.appendChild(s);
    });
  }
  function loadMpSdk() {
    if (window.MercadoPago) return Promise.resolve();
    if (!mpSdk) mpSdk = loadScript("https://sdk.mercadopago.com/js/v2").catch(function (x) { mpSdk = null; throw x; });
    return mpSdk;
  }
  // Script de segurança do Mercado Pago: gera o identificador do aparelho usado pelo antifraude.
  function loadMpSecurity() {
    if (window.MP_DEVICE_SESSION_ID) return Promise.resolve();
    if (!mpSec) mpSec = loadScript("https://www.mercadopago.com/v2/security.js", { view: "checkout" }).then(function () { return new Promise(function (ok) { setTimeout(ok, 600); }); }, function () {});
    return mpSec;
  }
  function stopPay() { payActive = false; if (payTimer) { clearInterval(payTimer); payTimer = null; } }
  // opts: { kind: "quote"|"verified", quoteId, amount, onPaid }
  function payPanel(box, opts) {
    payActive = true;
    box.innerHTML = '<div id="payerr" role="alert"></div><div class="row" style="margin-top:4px"><button type="button" class="spot" id="ppix">Pix</button><button type="button" class="ghost" id="pcrd">Cartão</button></div><div id="paybody"></div>' +
      '<p class="hint center" style="margin-top:12px">Pagamento seguro pelo Mercado Pago. Os dados do cartão não passam pelo SpeakerConnect.</p>';
    function err(m) { var b = $("payerr"); if (b) b.innerHTML = m ? '<div class="err" style="margin:0 0 10px">' + e(m) + "</div>" : ""; }
    function base() { var b = { kind: opts.kind }; if (opts.quoteId) b.quote_id = opts.quoteId; return b; }
    function paid() { stopPay(); toast("Pagamento confirmado!"); if (opts.onPaid) opts.onPaid(); }
    function watch(id) {
      if (payTimer) clearInterval(payTimer);
      var n = 0;
      payTimer = setInterval(function () {
        if (++n > 120 || !$("paybody")) { clearInterval(payTimer); payTimer = null; return; }
        api("/api/pagamento?id=" + encodeURIComponent(id), "GET").then(function (d) { if (d.status === "paid") paid(); }).catch(function () {});
      }, 5000);
    }
    function pixView(id, pix) {
      $("paybody").innerHTML = (pix.qr_base64 ? '<img alt="QR Code do Pix" style="width:210px;height:210px;display:block;margin:14px auto 8px;border-radius:12px" src="data:image/png;base64,' + e(pix.qr_base64) + '">' : "") +
        '<p class="small center muted" style="margin:0 0 8px">Abra o app do seu banco, escolha Pix e leia o QR Code, ou copie o código.</p>' +
        '<input id="pixcode" readonly value="' + e(pix.code || "") + '" aria-label="Código Pix copia e cola"><button type="button" class="full" id="cp">Copiar código Pix</button>' +
        '<p class="small center muted" style="margin:10px 0 0">Esta tela atualiza sozinha quando o pagamento for confirmado.' + (pix.expires_at ? " O código vale até " + new Date(pix.expires_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) + "." : "") + "</p>";
      $("cp").onclick = function () {
        var v = $("pixcode").value;
        (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(v) : Promise.reject()).then(function () { toast("Código copiado!"); }, function () { $("pixcode").select(); toast("Selecione e copie o código."); });
      };
      watch(id);
    }
    $("ppix").onclick = function () {
      err(""); var b = this; busy(b, true, "Gerando…");
      $("paybody").innerHTML = '<p class="muted small center">Gerando o Pix…</p>';
      api("/api/mp/pagar", "POST", Object.assign(base(), { method: "pix" })).then(function (d) {
        busy(b, false);
        if (d.status === "paid" || d.status === "approved") return paid();
        if (!d.pix || !d.pix.code) throw new Error(d.error || "Não foi possível gerar o Pix agora.");
        pixView(d.id, d.pix);
      }).catch(function (x) { busy(b, false); $("paybody").innerHTML = ""; err(x.message); });
    };
    $("pcrd").onclick = function () {
      err(""); stopPay(); payActive = true;
      $("paybody").innerHTML = '<p class="muted small center">Carregando o formulário do cartão…</p>';
      var cfgUrl = "/api/mp/config" + (opts.quoteId ? "?quote_id=" + encodeURIComponent(opts.quoteId) : "");
      Promise.all([api(cfgUrl, "GET"), loadMpSdk(), loadMpSecurity()]).then(function (r) {
        var mp = new window.MercadoPago(r[0].public_key, { locale: "pt-BR" });
        $("paybody").innerHTML = '<div id="cardbrick" style="margin-top:12px"></div>';
        return mp.bricks().create("cardPayment", "cardbrick", {
          initialization: { amount: opts.amount / 100, payer: { email: (user && user.email) || "" } },
          customization: { paymentMethods: { maxInstallments: 12 } },
          callbacks: {
            onReady: function () {},
            onError: function () { err("Confira os dados do cartão e tente de novo."); },
            onSubmit: function (d) {
              err("");
              return api("/api/mp/pagar", "POST", Object.assign(base(), { method: "card", token: d.token, installments: d.installments, payment_method_id: d.payment_method_id,
                issuer_id: d.issuer_id, identification: d.payer && d.payer.identification, device_id: window.MP_DEVICE_SESSION_ID || null })).then(function (res) {
                if (!res.ok) { err(res.error || "Pagamento não aprovado."); throw new Error("recusado"); }
                if (res.status === "paid" || res.status === "approved") return paid();
                toast("Pagamento em análise pelo Mercado Pago. Avisamos por e-mail."); watch(res.id);
              });
            }
          }
        });
      }).catch(function (x) { $("paybody").innerHTML = ""; err(x.message || "Não foi possível abrir o cartão. Use o Pix."); });
    };
  }

  function screenSelo() {
    stopTimer(); stopPay();
    var head = topbar("Selo de verificado", "#/conta");
    if (profile.role !== "speaker") { go("#/"); return; }
    if (isVerified(me) && !seloRenewable(me)) { shell(seloCard(), "conta", head); return; }
    if (!me || me.status !== "approved") { shell('<div class="card"><h3>Primeiro, a aprovação</h3><p class="muted small" style="margin:6px 0 0">O selo pode ser ativado depois que a equipe aprovar seu perfil.</p></div>', "conta", head); return; }
    if (!seloOk(me)) { shell(seloCard(), "conta", head); return; }
    shell('<div class="card dark"><span class="pill ok">Palestrante verificado</span><h3 style="margin-top:12px">Apareça primeiro e ganhe a marca de verificado</h3><p class="muted small" style="margin:6px 0 0">' + e(C.verifiedPrice || "") + '. Você pode desistir em até 7 dias e receber o valor de volta.</p></div>' +
      '<div class="card"><p class="muted small" style="margin:0">Valor</p><p class="price">Carregando…</p><div id="paybox"></div></div>', "conta", head);
    api("/api/mp/config", "GET").then(function (cfg) {
      document.querySelector(".price").textContent = brl(cfg.amount_cents);
      payPanel($("paybox"), { kind: "verified", amount: cfg.amount_cents, onPaid: function () { loadMe().then(function () { go("#/"); }); } });
    }).catch(function (x) { $("paybox").innerHTML = '<div class="err">' + e(x.message) + "</div>"; });
  }

  function bindSelo() {
    var b = $("selo");
    if (!b) return;
    b.onclick = function () {
      go("#/selo");
    };
  }
  function screenHome() {
    stopTimer();
    var first = (profile.name || "").split(" ")[0];
    var head = '<div class="hero"><div class="hrow">' + LOGO + "</div><p class=\"hello\">Olá, " + e(first) + "</p><h1>" +
      (profile.role === "speaker" ? "Seus palcos começam aqui" : "Encontre o palestrante do seu próximo evento") + "</h1>" +
      (profile.role === "company" ? '<a class="btn spot full" href="/#palestrantes">' + icon("search", 18) + "Ver palestrantes</a>" : "") + "</div>";
    shell('<p class="boot" style="padding:30px 0">Carregando…</p>', "home", head);
    Promise.all([myQuotes(), loadMpConn(), loadGender()]).then(function (res) {
      var qs = res[0];
      var open = qs.filter(function (q) { return ["requested", "proposed", "accepted"].indexOf(q.status) > -1; });
      var html = termsUpdateCard();
      if (profile.role === "company" && companyMissing().length) html += '<div class="card" style="border:2px solid var(--spot)"><h3>Complete o cadastro da empresa</h3><p class="muted small" style="margin:6px 0 12px">Falta: <b>' + e(companyMissing().join(", ")) + '</b>. Você pode pedir orçamentos agora; esses dados só são exigidos na hora de fechar e pagar.</p><a class="btn full ghost" href="#/conta">Completar cadastro</a></div>';
      if (profile.role === "speaker") {
        html += speakerStatusCard();
        if (me) html += mpCard();
        var todo = qs.filter(function (q) { return q.status === "requested"; });
        html += "<h2>" + (todo.length ? "Pedidos para responder" : "Pedidos recentes") + "</h2>";
        var list = todo.length ? todo : qs.slice(0, 5);
        html += list.length ? '<div class="list">' + list.map(quoteItem).join("") + "</div>" : '<div class="card empty"><h3>Nenhum pedido ainda</h3><p class="small">Quando uma empresa pedir orçamento, ele aparece aqui e chega no seu e-mail.</p></div>';
      } else {
        var pay = qs.filter(function (q) { var pl = chargePlan(q); return q.status === "accepted" || (pl && pl.stage === "balance" && pl.due && daysBetween(todaySP(), String(pl.due).slice(0, 10)) <= 10); });
        if (pay.length) html += '<div class="card dark"><h3>' + (pay[0].status === "paid" ? "Saldo a pagar" : "Falta pagar") + '</h3><p class="muted small" style="margin:4px 0 12px">' + e(pay[0].title) + " com " + e(pay[0].speaker_name) + '</p><a class="btn spot slim" href="#/pedido?id=' + e(pay[0].id) + '">Ver e pagar</a></div>';
        html += "<h2>Seus pedidos em andamento</h2>";
        html += open.length ? '<div class="list">' + open.map(quoteItem).join("") + "</div>" :
          '<div class="card empty"><h3>Nenhum pedido em andamento</h3><p class="small">Escolha um palestrante no site e toque em <b>Pedir orçamento</b>.</p><a class="btn slim" href="/#palestrantes">Ver palestrantes</a></div>';
      }
      html += supportCard();
      shell(html, "home", head);
      bindSelo(); bindMp(); bindTerms();
      offerPasskey();
    }).catch(function (err) { shell('<div class="err">' + e(friendly(err)) + "</div>", "home", head); });
  }

  // ---------- pedidos ----------
  function screenQuotes() {
    stopTimer();
    var head = topbar("Pedidos");
    shell('<p class="boot">Carregando…</p>', "pedidos", head);
    myQuotes().then(function (qs) {
      var active = qs.filter(function (q) { return ["requested", "proposed", "accepted", "paid"].indexOf(q.status) > -1; });
      var past = qs.filter(function (q) { return active.indexOf(q) < 0; });
      var html = active.length ? '<div class="list">' + active.map(quoteItem).join("") + "</div>" :
        '<div class="card empty"><h3>Nenhum pedido em andamento</h3>' + (profile.role === "company" ? '<p class="small">Escolha um palestrante no site para pedir o primeiro orçamento.</p><a class="btn slim" href="/#palestrantes">Ver palestrantes</a>' : '<p class="small">Os pedidos das empresas aparecem aqui.</p>') + "</div>";
      if (past.length) html += "<h2>Encerrados</h2><div class=\"list\">" + past.map(quoteItem).join("") + "</div>";
      shell(html, "pedidos", head);
    }).catch(function (err) { shell('<div class="err">' + e(friendly(err)) + "</div>", "pedidos", head); });
  }

  // ---------- novo pedido (empresa) ----------
  var UFS = ["AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA","PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO"];
  // Palestrantes fora do Brasil: o código do país fica no campo uf (2 letras) e o repasse é feito pela equipe.
  var ABROAD = { PT: "Portugal" };
  function isAbroad(s) { return !!(s && ABROAD[s.uf]); }
  // Google Ads: conta o pedido de orçamento como conversão (visita virtual a /orcamento-enviado).
  // A tag só é carregada aqui, no momento do pedido; a política de privacidade já cobre o uso.
  function adsConversion(kind) {
    try {
      if (!window.gtag) {
        window.dataLayer = window.dataLayer || [];
        window.gtag = function () { window.dataLayer.push(arguments); };
        var sc = document.createElement("script"); sc.async = true;
        sc.src = "https://www.googletagmanager.com/gtag/js?id=AW-18588382651";
        document.head.appendChild(sc);
        window.gtag("js", new Date());
      }
      window.gtag("config", "AW-18588382651", { send_page_view: false });
      window.gtag("event", "page_view", { send_to: "AW-18588382651", page_location: "https://speakerconnect.com.br/orcamento-enviado?tipo=" + kind, page_title: "Pedido de orçamento enviado" });
    } catch (x) {}
  }

  // Nome todo em maiúsculas ou minúsculas vira "Maria de Souza" (as partículas de/da/do/dos/das/e ficam minúsculas).
  // Nome da conta: precisa ser o nome completo da pessoa, igual ao documento (vale para contrato, pagamento e nota).
  // O nome artístico vai no "Nome público" do perfil.
  var NOME_GENERICO = /\b(mentalista|palestrante|palestras?|coach|mentor[a]?|oficial|treinamentos?|consultori[ao]|consultor[a]?|empresa|ltda|eireli|epp|grupo|instituto|academia|studio|est[uú]dio|equipe|time|rh|sesmt|contato|comercial|financeiro|admin|teste|test|dr|dra|prof|profa|professor[a]?|psic[oó]log[ao]|astr[oó]log[ao]|terapeuta|master|speaker|show|eventos?|produ[cç][oõ]es)\b/i;
  function nameIssue(n, speaker) {
    n = String(n || "").trim().replace(/\s+/g, " ");
    var tip = speaker ? " Seu nome artístico pode ir no campo Nome público, no seu perfil." : "";
    if (/[0-9@_#$%&*+=<>\/\\|]/.test(n)) return "Use só letras no seu nome completo, igual ao documento." + tip;
    var words = n.split(" ").filter(function (w) { return w.replace(/[^A-Za-zÀ-ÿ]/g, "").length >= 2 && !/^(de|da|do|das|dos|e)$/i.test(w); });
    if (words.length < 2) return "Informe seu nome completo, com nome e sobrenome, igual ao documento (ex.: Maria Souza)." + tip;
    if (NOME_GENERICO.test(n)) return "Informe seu nome completo como está no documento, sem título, profissão ou nome de empresa." + tip;
    return "";
  }
  function niceName(n) {
    n = String(n || "").trim().replace(/\s+/g, " ");
    if (!n || (n !== n.toUpperCase() && n !== n.toLowerCase())) return n;
    return n.toLowerCase().split(" ").map(function (w, i) { return i && /^(de|da|do|das|dos|e)$/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1); }).join(" ");
  }
  function ufSelect(id, cur, abroad) {
    return '<select id="' + id + '"><option value="">UF</option>' + UFS.map(function (u) { return "<option" + (u === cur ? " selected" : "") + ">" + u + "</option>"; }).join("") +
      (abroad ? '<optgroup label="Fora do Brasil">' + Object.keys(ABROAD).map(function (k) { return '<option value="' + k + '"' + (k === cur ? " selected" : "") + ">" + ABROAD[k] + "</option>"; }).join("") + "</optgroup>" : "") + "</select>";
  }
  function screenNewQuote(q) {
    stopTimer();
    var pid = q.get("p") || "";
    var head = topbar("Pedir orçamento", "/palestrante?id=" + encodeURIComponent(pid));
    if (profile.role !== "company") {
      shell('<div class="card"><h3>Pedidos são feitos por empresas</h3><p class="muted small" style="margin:6px 0 0">Você entrou como palestrante. Para pedir um orçamento, crie uma conta de empresa com outro e-mail.</p></div>', "pedidos", head);
      return;
    }
    if (!/^[0-9a-f-]{36}$/.test(pid)) { go("#/"); return; }
    shell('<p class="boot">Carregando…</p>', "pedidos", head);
    sb.from("speakers").select("id,public_name,headline,photo_url,formats,fee_from_cents").eq("id", pid).eq("status", "approved").maybeSingle().then(function (r) {
      var s = r.data;
      if (!s) { shell('<div class="card empty"><h3>Este palestrante não está disponível</h3><a class="btn slim" href="/#palestrantes">Ver outros palestrantes</a></div>', "pedidos", head); return; }
      var online = (s.formats || []).indexOf("online") > -1, pres = (s.formats || []).indexOf("presencial") > -1;
      var c = me || {};
      shell('<div class="item" style="margin-bottom:14px">' + avatar(s.public_name, s.photo_url) + '<div class="grow"><h3>' + e(s.public_name) + '</h3><div class="sub">' + e(s.headline || "") + "</div>" +
        (s.fee_from_cents ? '<div class="small muted" style="margin-top:4px">A partir de ' + brl(s.fee_from_cents) + "</div>" : "") + "</div></div>" +
        '<form class="card" id="f" novalidate>' +
        '<label for="ti">Nome do evento</label><input id="ti" maxlength="120" placeholder="Ex.: SIPAT 2026, convenção de vendas">' +
        '<div class="row"><div><label for="dt">Data <span class="opt">(se já tiver)</span></label><input id="dt" type="date"></div>' +
        '<div><label for="du">Duração</label><select id="du"><option value="">A combinar</option><option value="30">30 min</option><option value="60" selected>1 hora</option><option value="90">1h30</option><option value="120">2 horas</option><option value="240">Meio período</option></select></div></div>' +
        '<label for="fm">Formato</label><select id="fm">' + (pres ? '<option value="presencial">Presencial</option>' : "") + (online ? '<option value="online">Online</option>' : "") + "</select>" +
        '<div id="locw"><div class="row"><div style="flex:2"><label for="ci">Cidade do evento</label><input id="ci" maxlength="60" value="' + e(c.city || "") + '"></div><div><label for="uf">UF</label>' + ufSelect("uf", c.uf) + "</div></div></div>" +
        '<label for="au">Público estimado <span class="opt">(pessoas)</span></label><input id="au" type="number" inputmode="numeric" min="1" max="100000">' +
        '<label for="ms">O que vocês esperam da palestra?</label><textarea id="ms" maxlength="2000" placeholder="Objetivo, perfil do público, horário, tema que gostariam de abordar…"></textarea>' +
        '<div id="msg" role="alert"></div><button class="full" id="go">Enviar pedido</button>' +
        '<p class="hint center">Pedir não custa nada. Você só paga se aceitar a proposta.</p></form>', "pedidos", head);
      function loc() { $("locw").hidden = $("fm").value === "online"; }
      $("fm").onchange = loc; loc();
      $("f").onsubmit = function (ev) {
        ev.preventDefault();
        var btn = $("go"), title = val("ti"), fmt = $("fm").value, aud = parseInt(val("au"), 10);
        function fail(t) { $("msg").innerHTML = '<div class="err">' + e(t) + "</div>"; }
        if (title.length < 3) return fail("Dê um nome para o evento.");
        if (fmt === "presencial" && (!val("ci") || !val("uf"))) return fail("Informe a cidade e o estado do evento.");
        if (val("dt") && val("dt") < new Date().toISOString().slice(0, 10)) return fail("A data do evento já passou.");
        busy(btn, true, "Enviando…");
        sb.from("quotes").insert({
          company_id: user.id, speaker_id: s.id, title: title, event_date: val("dt") || null, format: fmt,
          city: fmt === "presencial" ? val("ci") : null, uf: fmt === "presencial" ? val("uf") : null,
          audience: aud > 0 ? aud : null, duration_min: parseInt(val("du"), 10) || null, message: val("ms") || null,
          origin: (window.SCorigin && SCorigin()) || null
        }).select("id").single().then(function (r) {
          busy(btn, false);
          if (r.error) { logBlocked(r.error, "pedido", [title, val("ms")].join("\n")); return fail(blockedMsg(r.error, [title, val("ms")].join("\n"), true)); }
          toast("Pedido enviado. Avisamos o palestrante.");
          adsConversion("orcamento");
          go("#/pedido?id=" + r.data.id);
        });
      };
    });
  }

  // ---------- detalhe do pedido ----------
  function api(path, method, body) {
    return sb.auth.getSession().then(function (r) {
      var token = r.data && r.data.session && r.data.session.access_token;
      return fetch(path, { method: method, headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: body ? JSON.stringify(body) : undefined });
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (d) { if (!res.ok) throw new Error(d.error || "Não foi possível concluir agora."); return d; });
    });
  }
  function screenQuote(q) {
    stopTimer();
    var id = q.get("id") || "";
    var head = topbar("Pedido", "#/pedidos");
    if (!/^[0-9a-f-]{36}$/.test(id)) { go("#/pedidos"); return; }
    shell('<p class="boot">Carregando…</p>', "pedidos", head);
    var sp = profile.role === "speaker";
    function load() {
      return Promise.all([
        sb.from("quotes").select("*").eq("id", id).maybeSingle(),
        sb.from("quote_messages").select("*").eq("quote_id", id).order("created_at").limit(300),
        sp ? loadMpConn() : null,
        sp ? loadGender() : null
      ]);
    }
    function render(res) {
      var Q = res[0].data, msgs = res[1].data || [];
      if (!Q) { shell('<div class="card empty"><h3>Pedido não encontrado</h3></div>', "pedidos", head); return; }
      var other = sp ? Q.company_name : Q.speaker_name;
      var pct = Number(C.commissionPct) || 0;
      var html = '<div class="card"><div style="display:flex;justify-content:space-between;gap:10px;align-items:start"><div><h3 style="font-size:19px">' + e(Q.title) + '</h3><p class="muted small" style="margin:0">' + (sp ? "Empresa: " : "Palestrante: ") + e(other) + "</p></div>" + pill(Q.status, sp, Q) + "</div>" +
        '<dl class="kv" style="margin-top:14px"><dt>Data</dt><dd>' + e(date(Q.event_date)) + "</dd><dt>Formato</dt><dd>" + (Q.format === "online" ? "Online" : "Presencial" + (Q.city ? " em " + e(Q.city) + (Q.uf ? "/" + e(Q.uf) : "") : "")) + "</dd>" +
        (Q.audience ? "<dt>Público</dt><dd>" + e(Q.audience) + " pessoas</dd>" : "") + (Q.duration_min ? "<dt>Duração</dt><dd>" + (Q.duration_min >= 60 ? (Q.duration_min / 60).toString().replace(".", ",") + " h" : Q.duration_min + " min") + "</dd>" : "") + "</dl>" +
        (Q.message ? '<p class="small" style="margin:12px 0 0;white-space:pre-wrap">' + e(Q.message) + "</p>" : "") + "</div>";

      // proposta
      if (Q.amount_cents) {
        html += '<div class="card"><p class="muted small" style="margin:0">' + (Q.status === "declined" ? "Última proposta" : "Proposta") + '</p><p class="price">' + brl(Q.amount_cents) + "</p>" +
          (Q.speaker_note ? '<p class="small" style="margin:6px 0 0;white-space:pre-wrap">' + e(Q.speaker_note) + "</p>" : "");
        if (sp && pct) {
          var com = Math.round(Q.amount_cents * pct / 100);
          html += '<div class="split"><span class="muted">Comissão da plataforma (' + pct + '%)</span><span>− ' + brl(com) + '</span><span class="tot">Você recebe</span><span class="tot">' + brl(Q.amount_cents - com) + "</span></div>" +
            '<p class="hint" style="margin-top:8px">Direto na sua conta do Mercado Pago, quando a empresa pagar. Para eventos a mais de ' + balDays() + ' dias, a empresa paga ' + depPct() + '% de sinal para confirmar a data e o restante até ' + balDays() + ' dias antes.</p>';
        }
        html += "</div>";
      } else if (Q.status === "declined" && Q.speaker_note) {
        html += '<div class="card"><p class="muted small" style="margin:0">Motivo</p><p style="margin:4px 0 0">' + e(Q.speaker_note) + "</p></div>";
      }

      // ações
      if (sp && (Q.status === "requested" || Q.status === "proposed")) {
        html += '<form class="card" id="pf" novalidate><h3>' + (Q.status === "proposed" ? "Atualizar proposta" : "Enviar proposta") + "</h3>" +
          '<label for="am">Valor total da palestra</label><input id="am" inputmode="decimal" placeholder="Ex.: 4.500,00" value="' + (Q.amount_cents ? (Q.amount_cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 }) : "") + '">' +
          '<p class="hint">Inclua deslocamento e materiais, se houver. A comissão de ' + pct + "% é descontada desse valor.</p>" +
          '<label for="nt">Observações <span class="opt">(o que está incluso)</span></label><textarea id="nt" maxlength="1000">' + e(Q.speaker_note || "") + "</textarea>" +
          '<div id="pmsg" role="alert"></div>' +
          (isAbroad(me) ? '<div class="hint">Você está fora do Brasil: nossa equipe vai falar com você para fechar valor e pagamento desta palestra.</div>' : "") +
          (isAbroad(me) ? "" : payReady() ? '<button class="full" id="psend">Enviar proposta</button>'
                  : '<div class="err">Antes de enviar a proposta, conecte sua conta do Mercado Pago. É nela que você recebe o pagamento da empresa.</div><button class="full" id="mpc" type="button">Conectar minha conta do Mercado Pago</button>') +
          '<button class="full danger" type="button" id="pdecl">Não posso atender</button></form>';
      }
      if (!sp && Q.status === "proposed") html += '<button class="full" id="acc" type="button">Aceitar proposta de ' + brl(Q.amount_cents) + "</button>";
      var PL = chargePlan(Q);
      if (!sp && PL && PL.stage === "deposit") html += '<div class="card"><h3>Sinal para confirmar a data</h3><p class="price">' + brl(PL.cents) + '</p>' +
        '<div class="split"><span class="muted">Sinal agora (' + depPct() + '%)</span><span>' + brl(PL.cents) + '</span><span class="muted">Saldo até ' + e(ymdBr(PL.due)) + '</span><span>' + brl(Q.amount_cents - PL.cents) + '</span><span class="tot">Total</span><span class="tot">' + brl(Q.amount_cents) + '</span></div>' +
        '<p class="muted small" style="margin:8px 0 8px">Pague o sinal por Pix ou cartão. A data fica garantida e o contato do palestrante é liberado na hora. O saldo é pago aqui mesmo até ' + balDays() + ' dias antes do evento, e avisamos você por e-mail antes do vencimento.</p><div id="paybox"></div></div>';
      if (!sp && PL && PL.stage === "full") html += '<div class="card"><h3>Pagamento</h3><p class="price">' + brl(Q.amount_cents) + '</p><p class="muted small" style="margin:4px 0 8px">Pague por Pix ou cartão aqui mesmo. O valor vai para o palestrante pelo Mercado Pago, e o contato dele é liberado assim que o pagamento for confirmado.</p><div id="paybox"></div></div>';
      if (!sp && PL && PL.stage === "balance") {
        var late = PL.due && daysBetween(todaySP(), String(PL.due).slice(0, 10)) < 0;
        html += '<div class="card' + (late ? " dark" : "") + '"><h3>' + (late ? "Saldo em atraso" : "Saldo da palestra") + '</h3><p class="price">' + brl(PL.cents) + '</p><p class="muted small" style="margin:4px 0 8px">Sinal de ' + brl(Q.deposit_cents) + " já pago. " + (PL.due ? (late ? "O saldo venceu em " : "Pague até ") + e(ymdBr(PL.due)) + ". " : "") + 'Pix ou cartão, aqui mesmo.</p><div id="paybox"></div></div>';
      }
      if (sp && Q.status === "accepted") html += '<div class="card"><h3>Aguardando o pagamento da empresa</h3><p class="muted small" style="margin:4px 0 0">' + (PL && PL.stage === "deposit" ? "A empresa paga " + depPct() + "% de sinal para confirmar a data e o restante até " + e(ymdBr(PL.due)) + ". " : "") + "Avisamos você por e-mail assim que o pagamento for confirmado.</p></div>";
      if (sp && Q.status === "paid" && Q.deposit_cents) html += '<div class="card"><h3>' + (Q.balance_paid_at ? "Pagamento quitado" : "Sinal pago") + '</h3><p class="muted small" style="margin:4px 0 0">' +
        (Q.balance_paid_at ? "A empresa pagou o sinal e o saldo. Bom evento!" : "Sinal de " + brl(Q.deposit_cents) + " pago. Saldo de " + brl(Q.amount_cents - Q.deposit_cents) + (Q.balance_due_on ? " até " + e(ymdBr(Q.balance_due_on)) : "") + ". Avisamos você quando for pago.") + "</p></div>";
      if (Q.status === "paid" || Q.status === "done") html += '<div class="card" id="contacts"><h3>Contato liberado</h3><p class="muted small">Carregando…</p></div>';
      if (!sp && Q.status === "paid" && (!Q.deposit_cents || Q.balance_paid_at)) html += '<button class="full ghost" id="done" type="button">A palestra já aconteceu</button>';
      if (!sp && Q.status === "done") html += '<div class="card" id="rvbox"><h3>Avalie a palestra</h3><p class="muted small">Carregando…</p></div>';

      // conversa
      var canWrite = ["declined", "cancelled"].indexOf(Q.status) < 0;
      html += "<h2>Mensagens</h2>";
      html += '<div class="chat" id="chat">' + (msgs.length ? msgs.map(function (m) {
        var mine = m.sender_id === user.id;
        return '<div class="bubble' + (mine ? " me" : "") + '">' + e(m.body) + "<small>" + (mine ? "Você" : e(other)) + ", " + e(when(m.created_at)) + "</small></div>";
      }).join("") : '<p class="muted small center">Nenhuma mensagem ainda. Use este espaço para combinar os detalhes.</p>') + "</div>";
      if (canWrite) html += '<form class="composer" id="cf"><label class="hp" for="mb">Mensagem</label><textarea id="mb" maxlength="2000" placeholder="Escreva uma mensagem"></textarea><button aria-label="Enviar mensagem">' + icon("send", 20) + "</button></form>" +
        (["paid", "done"].indexOf(Q.status) < 0 ? '<p class="hint">Telefone, e-mail, redes sociais e links só podem ser trocados depois do pagamento. Combine tudo pela plataforma: é o que garante o seu dinheiro e o evento.</p>' : "");
      if (!sp && ["requested", "proposed", "accepted"].indexOf(Q.status) > -1) html += '<button class="full linkbtn" id="cancel" type="button">Cancelar pedido</button>';

      shell(html, "pedidos", head);
      bind(Q);
    }
    function update(patch, okMsg) {
      return sb.from("quotes").update(patch).eq("id", id).select("id").then(function (r) {
        if (r.error) { logBlocked(r.error, "proposta", [patch.speaker_note, patch.message, patch.title].filter(Boolean).join("\n"), id); toast(friendly(r.error)); return; }
        if (okMsg) toast(okMsg);
        load().then(render);
      });
    }
    function bind(Q) {
      bindMp();
      if ($("pf")) {
        $("pf").onsubmit = function (ev) {
          ev.preventDefault();
          if (!mpConn) return;
          var cents = parseBrl(val("am"));
          if (!(cents >= 100)) { $("pmsg").innerHTML = '<div class="err">Informe o valor. Ex.: 4.500,00</div>'; return; }
          busy($("psend"), true);
          update({ status: "proposed", amount_cents: cents, speaker_note: val("nt") || null }, "Proposta enviada.");
        };
        $("pdecl").onclick = function () {
          var why = window.prompt("Quer dizer o motivo para a empresa? (opcional)", "Agenda indisponível nesta data.");
          if (why === null) return;
          update({ status: "declined", speaker_note: String(why).slice(0, 1000) || null }, "Pedido recusado.");
        };
      }
      if ($("acc")) $("acc").onclick = function () {
        var fl = companyMissing();
        if (fl.length) { window.alert("Para aceitar a proposta e pagar, complete o cadastro da empresa: falta " + fl.join(", ") + ". Esses dados vão na nota fiscal e na proposta do palestrante."); go("#/conta?pedido=" + encodeURIComponent(Q.id)); return; }
        var pa = chargePlan(Object.assign({}, Q, { status: "accepted" }));
        if (!window.confirm("Aceitar a proposta de " + brl(Q.amount_cents) + "? " + (pa && pa.stage === "deposit" ? "Em seguida você paga o sinal de " + brl(pa.cents) + " (" + depPct() + "%) para confirmar a data, e o saldo até " + ymdBr(pa.due) + "." : "Em seguida você poderá pagar."))) return;
        update({ status: "accepted" }, "Proposta aceita.");
      };
      if ($("paybox") && profile.role === "company" && companyMissing().length) $("paybox").outerHTML = '<div class="card" style="border:2px solid var(--spot);margin-top:10px"><p class="small" style="margin:0 0 10px">Para pagar, complete o cadastro da empresa. Falta: <b>' + e(companyMissing().join(", ")) + '</b>.</p><a class="btn full" href="#/conta?pedido=' + e(Q.id) + '">Completar cadastro</a></div>';
      if ($("paybox")) { var PP = chargePlan(Q); payPanel($("paybox"), { kind: "quote", quoteId: Q.id, amount: PP ? PP.cents : Q.amount_cents, onPaid: function () { load().then(render); } }); }
      if ($("done")) $("done").onclick = function () { update({ status: "done" }, "Que bom! Obrigado por usar o SpeakerConnect."); };
      if ($("cancel")) $("cancel").onclick = function () { if (window.confirm("Cancelar este pedido?")) update({ status: "cancelled" }, "Pedido cancelado."); };
      if ($("rvbox")) reviewBox($("rvbox"), Q);
      if ($("contacts")) sb.rpc("quote_contacts", { qid: Q.id }).then(function (r) {
        var c = (r.data || [])[0], box = $("contacts");
        if (!box) return;
        if (!c) { box.innerHTML = '<h3>Contato</h3><p class="muted small" style="margin:0">Ainda não disponível.</p>'; return; }
        var nm = sp ? c.company_contact : c.speaker_contact, ph = sp ? c.company_phone : c.speaker_phone, em = sp ? c.company_email : c.speaker_email;
        var d = String(ph || "").replace(/\D/g, ""); if (d && d.indexOf("55") !== 0) d = "55" + d;
        box.innerHTML = '<h3>Contato liberado</h3><dl class="kv" style="margin-top:10px"><dt>Nome</dt><dd>' + e(nm) + "</dd>" + (em ? '<dt>E-mail</dt><dd><a href="mailto:' + e(em) + '">' + e(em) + "</a></dd>" : "") + (ph ? "<dt>Telefone</dt><dd>" + e(ph) + "</dd>" : "") + "</dl>" +
          (d.length >= 12 ? '<a class="btn full ghost" href="https://wa.me/' + d + '" target="_blank" rel="noopener">' + icon("phone", 18) + "Chamar no WhatsApp</a>" : "");
      });
      if ($("cf")) {
        $("cf").onsubmit = function (ev) {
          ev.preventDefault();
          var body = val("mb");
          if (!body) return;
          var b = this.querySelector("button"); b.disabled = true;
          sb.from("quote_messages").insert({ quote_id: Q.id, body: body }).then(function (r) {
            b.disabled = false;
            if (r.error) { logBlocked(r.error, "chat", body, Q.id); toast(blockedMsg(r.error, body, true)); return; }
            load().then(render);
          });
        };
        $("mb").onkeydown = function (ev) { if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) $("cf").requestSubmit(); };
      }
    }
    load().then(function (res) {
      render(res);
      // novas mensagens a cada 20 s, sem atrapalhar quem está digitando
      timer = setInterval(function () {
        var typing = $("mb") && $("mb").value, editing = $("am") && document.activeElement && document.activeElement.closest && document.activeElement.closest("form");
        if (typing || editing || payActive || document.hidden) return;
        load().then(render);
      }, 20000);
    }).catch(function (err) { shell('<div class="err">' + e(friendly(err)) + "</div>", "pedidos", head); });
  }

  // logo: PNG para manter o fundo transparente
  function resizeLogo(file) {
    return new Promise(function (res, rej) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var k = Math.min(1, 600 / Math.max(img.width, img.height));
        var cv = document.createElement("canvas"); cv.width = Math.max(1, Math.round(img.width * k)); cv.height = Math.max(1, Math.round(img.height * k));
        cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        cv.toBlob(function (b) { b ? res(b) : rej(new Error("imagem")); }, "image/png");
      };
      img.onerror = function () { rej(new Error("Não consegui abrir essa imagem. Use PNG ou JPG.")); };
      img.src = url;
    });
  }
  var LOGO_ST = { pending: ["Em análise pela equipe", "warn"], approved: ["Publicada no site", "ok"], rejected: ["Recusada: envie outra imagem", "err"] };
  function companyMissing() {
    var c = me || {};
    return [!c.logo_url && "logo", !(c.cnpj && String(c.cnpj).replace(/\D/g, "").length === 14) && "CNPJ", !(c.city && c.uf) && "cidade e UF"].filter(Boolean);
  }
  function logoCard() {
    var c = me || {}, st = LOGO_ST[c.logo_status];
    return '<div class="card" id="logocard"><h3>Empresas Parceiras</h3><p class="muted small" style="margin:4px 0 12px">A logo é obrigatória para fechar a contratação: ela aparece para o palestrante na proposta. Mostrar no site, na seção Empresas Parceiras, é opcional e você pode retirar quando quiser.</p>' +
      '<div class="logobox">' + (c.logo_url ? '<img src="' + e(c.logo_url) + '" alt="Logo da empresa">' : '<span class="muted small">Sem logo</span>') + "</div>" +
      (st && c.logo_consent ? '<p style="margin:10px 0 0"><span class="pill ' + st[1] + '">' + st[0] + "</span></p>" : "") +
      '<label for="lg" class="btn slim ghost" style="margin:12px 0 0;cursor:pointer">' + (c.logo_url ? "Trocar logo" : "Enviar logo") + '</label><input type="file" id="lg" accept="image/png,image/jpeg,image/webp" hidden>' +
      '<p class="hint">Use PNG com fundo transparente, se tiver. A imagem é revisada pela equipe antes de aparecer.</p>' +
      '<label class="check"><input type="checkbox" id="lgok"' + (c.logo_consent ? " checked" : "") + (c.logo_url ? "" : " disabled") + '><span>Autorizo o SpeakerConnect a exibir o nome e a logo da empresa no site, na seção Empresas Parceiras.</span></label>' +
      "</div>";
  }
  function bindLogo() {
    var box = $("logocard");
    if (!box) return;
    function redraw() { return loadMe().then(function () { box.outerHTML = logoCard(); bindLogo(); var hq = hashParts().q, vp = hq.get("volta"), vq = hq.get("pedido"); if (!companyMissing().length) { if (vq && /^[0-9a-f-]{36}$/.test(vq)) go("#/pedido?id=" + vq); else if (vp && /^[0-9a-f-]{36}$/.test(vp)) go("#/novo-pedido?p=" + vp); } }); }
    function save(patch, ok) {
      return sb.from("companies").update(patch).eq("id", user.id).then(function (r) {
        if (r.error) throw r.error;
        return redraw().then(function () { if (ok) toast(ok); });
      }).catch(function (err) { toast(friendly(err)); });
    }
    $("lg").onchange = function () {
      var f = this.files && this.files[0];
      if (!f) return;
      if (f.size > 12 * 1024 * 1024) { toast("Imagem muito grande."); return; }
      toast("Enviando logo…");
      resizeLogo(f).then(function (blob) {
        var path = user.id + "/logo-" + Date.now() + ".png";
        return sb.storage.from("fotos").upload(path, blob, { contentType: "image/png", upsert: false }).then(function (r) {
          if (r.error) throw r.error;
          return save({ logo_url: sb.storage.from("fotos").getPublicUrl(path).data.publicUrl }, (me && me.logo_consent) ? "Logo enviada para análise." : "Logo enviada. Marque a autorização para aparecer no site.");
        });
      }).catch(function (err) { toast(friendly(err)); });
    };
    $("lgok").onchange = function () {
      save({ logo_consent: this.checked }, this.checked ? "Autorização registrada. A logo vai para análise." : "Autorização retirada. A logo saiu do site.");
    };
    if ($("lgdel")) $("lgdel").onclick = function () { save({ logo_url: null, logo_consent: false }, "Logo removida."); };
  }

  // ---------- perfil do palestrante ----------
  function resizeImage(file, maxSide) {
    return new Promise(function (res, rej) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var max = maxSide || 900, w = img.width, h = img.height, k = Math.min(1, max / Math.max(w, h));
        var cv = document.createElement("canvas"); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
        cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        cv.toBlob(function (b) { b ? res(b) : rej(new Error("imagem")); }, "image/jpeg", 0.85);
      };
      img.onerror = function () { rej(new Error("Não consegui abrir essa imagem. Use JPG ou PNG.")); };
      img.src = url;
    });
  }
  // ---------- avaliação da palestra pela empresa (depois de "A palestra já aconteceu") ----------
  var RV_LABELS = ["", "Ruim", "Regular", "Boa", "Muito boa", "Excelente"];
  function rvStar(on) { return '<svg viewBox="0 0 24 24" width="36" height="36" aria-hidden="true"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z" fill="' + (on ? "#F5B841" : "none") + '" stroke="#C88A12" stroke-width="1.5" stroke-linejoin="round"/></svg>'; }
  function reviewBox(box, Q) {
    sb.rpc("my_quote_review", { p_quote: Q.id }).then(function (r) {
      var mine = r && r.data, nota = mine ? mine.rating : 0;
      box.innerHTML = "<h3>" + (mine ? "Sua avaliação" : "Avalie a palestra") + "</h3>" +
        '<p class="muted small" style="margin:4px 0 8px">Sua avaliação aparece no perfil de ' + e(Q.speaker_name) + " com o nome da empresa e ajuda outras empresas a escolherem.</p>" +
        '<div role="radiogroup" aria-label="Nota de 1 a 5" style="display:flex;gap:4px">' + [1, 2, 3, 4, 5].map(function (n) { return '<button type="button" class="rvst" role="radio" aria-checked="false" aria-label="' + n + " estrela" + (n > 1 ? "s" : "") + " – " + RV_LABELS[n] + '" data-n="' + n + '" style="background:none;border:0;padding:4px;min-height:0;box-shadow:none;line-height:0">' + rvStar(false) + "</button>"; }).join("") + "</div>" +
        '<p class="muted small" id="rvl" style="margin:2px 0 6px;min-height:18px"></p>' +
        '<label for="rvc">Comentário <span class="opt">(opcional)</span></label><textarea id="rvc" maxlength="400" placeholder="Como foi a palestra para a sua equipe?">' + e((mine && mine.comment) || "") + "</textarea>" +
        '<div id="rve" role="alert"></div><button class="full" id="rvgo" type="button" style="margin-top:10px">' + (mine ? "Atualizar avaliação" : "Enviar avaliação") + "</button>";
      function paint() {
        box.querySelectorAll(".rvst").forEach(function (b) { var k = Number(b.getAttribute("data-n")); b.innerHTML = rvStar(k <= nota); b.setAttribute("aria-checked", k === nota ? "true" : "false"); });
        $("rvl").textContent = RV_LABELS[nota] || "";
      }
      box.querySelectorAll(".rvst").forEach(function (b) { b.onclick = function () { nota = Number(b.getAttribute("data-n")); paint(); $("rve").innerHTML = ""; }; });
      paint();
      $("rvgo").onclick = function () {
        var bt = this; $("rve").innerHTML = "";
        if (!nota) { $("rve").innerHTML = '<div class="err">Escolha de 1 a 5 estrelas.</div>'; return; }
        busy(bt, true, "Enviando…");
        sb.rpc("review_quote", { p_quote: Q.id, p_rating: nota, p_comment: $("rvc").value.trim() || null }).then(function (x) {
          busy(bt, false);
          if (x.error) { $("rve").innerHTML = '<div class="err">' + e(friendly(x.error)) + "</div>"; return; }
          toast("Obrigado pela avaliação!"); bt.textContent = "Atualizar avaliação";
        });
      };
    });
  }

  // ---------- assinatura para os certificados ----------
  // Foto da assinatura num papel branco ou desenhada com o dedo: vira PNG transparente, recortado na tinta.
  function inkPNG(src) {
    var w = src.width, h = src.height, ctx = src.getContext("2d"), px = ctx.getImageData(0, 0, w, h), d = px.data;
    var minX = w, minY = h, maxX = -1, maxY = -1;
    for (var i = 0; i < d.length; i += 4) {
      var lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2], a = d[i + 3] / 255;
      var ink = a * Math.max(0, Math.min(1, (200 - lum) / 110)); // escuro = tinta; claro = some
      d[i] = 27; d[i + 1] = 26; d[i + 2] = 75; d[i + 3] = Math.round(ink * 255);
      if (ink > 0.25) { var p = i / 4, x = p % w, y = (p - x) / w; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
    }
    if (maxX < 0 || (maxX - minX) < 20) return Promise.reject(new Error("Não encontrei a assinatura na imagem. Use caneta escura num papel branco."));
    ctx.putImageData(px, 0, 0);
    var pad = 12; minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad); maxX = Math.min(w - 1, maxX + pad); maxY = Math.min(h - 1, maxY + pad);
    var cw = maxX - minX + 1, ch = maxY - minY + 1, k = Math.min(1, 900 / cw, 320 / ch);
    var out = document.createElement("canvas"); out.width = Math.round(cw * k); out.height = Math.round(ch * k);
    out.getContext("2d").drawImage(src, minX, minY, cw, ch, 0, 0, out.width, out.height);
    return new Promise(function (res, rej) { out.toBlob(function (b) { b ? res(b) : rej(new Error("imagem")); }, "image/png"); });
  }
  function fileToCanvas(file) {
    return new Promise(function (res, rej) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () { var k = Math.min(1, 1600 / Math.max(img.width, img.height)), cv = document.createElement("canvas"); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k); var c = cv.getContext("2d"); c.fillStyle = "#fff"; c.fillRect(0, 0, cv.width, cv.height); c.drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url); res(cv); };
      img.onerror = function () { rej(new Error("Não consegui abrir essa imagem. Use JPG ou PNG.")); };
      img.src = url;
    });
  }
  function sigCard() {
    return '<div class="card sigcard"><h3>Assinatura para certificados <span class="muted small" style="font-weight:400">(opcional)</span></h3>' +
      '<p class="muted small" style="margin:4px 0 12px">Nas palestras fechadas pelo SpeakerConnect, cada participante recebe um certificado. Envie sua assinatura uma vez e ela entra sozinha em todos os seus certificados.</p>' +
      '<div class="logobox" style="min-height:90px">' + (mySig ? '<img src="' + e(mySig) + '" alt="Sua assinatura" style="max-height:80px">' : '<span class="muted small">Sem assinatura: o certificado mostra só o seu nome.</span>') + "</div>" +
      '<div id="sigpad" hidden style="margin-top:12px"><canvas id="sigcv" style="width:100%;height:180px;border:1.5px dashed var(--line);border-radius:14px;background:#fff;touch-action:none"></canvas>' +
      '<div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap"><button type="button" class="btn slim" id="sigok">Usar esta assinatura</button><button type="button" class="btn slim ghost" id="sigclr">Limpar</button><button type="button" class="btn slim ghost" id="sigx">Cancelar</button></div></div>' +
      '<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap" id="sigacts"><button type="button" class="btn slim ghost" id="sigdraw">Assinar com o dedo</button>' +
      '<label for="sigf" class="btn slim ghost" style="margin:0;cursor:pointer">Enviar foto da assinatura</label><input id="sigf" type="file" accept="image/jpeg,image/png,image/webp" hidden>' +
      (mySig ? '<button type="button" class="btn slim ghost" id="sigdel">Remover</button>' : "") + "</div>" +
      '<p class="hint">Para foto: assine com caneta preta ou azul num papel branco e fotografe de perto, com boa luz.</p></div>';
  }
  function refreshSig() { var el = document.querySelector(".sigcard"); if (!el) return; el.outerHTML = sigCard(); bindSig(); }
  function saveSig(blob) {
    toast("Salvando assinatura…");
    var path = user.id + "/assinatura-" + Date.now() + "-" + Math.random().toString(36).slice(2, 10) + ".png";
    return sb.storage.from("fotos").upload(path, blob, { contentType: "image/png", upsert: false }).then(function (r) {
      if (r.error) throw r.error;
      var url = sb.storage.from("fotos").getPublicUrl(path).data.publicUrl;
      return sb.from("speaker_signatures").upsert({ speaker_id: user.id, url: url, updated_at: new Date().toISOString() }).then(function (u) {
        if (u.error) throw u.error; mySig = url; toast("Assinatura salva."); refreshSig();
      });
    }).catch(function (x) { toast(friendly(x)); });
  }
  function bindSig() {
    if (!$("sigdraw")) return;
    var cv = $("sigcv"), ctx = null, drawing = false, drew = false, last = null;
    function setup() {
      var r = cv.getBoundingClientRect(), k = window.devicePixelRatio || 1;
      cv.width = Math.round(r.width * k); cv.height = Math.round(r.height * k);
      ctx = cv.getContext("2d"); ctx.setTransform(k, 0, 0, k, 0, 0); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, r.width, r.height);
      ctx.lineWidth = 3; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#111"; drew = false;
    }
    function pt(ev) { var r = cv.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; }
    cv.onpointerdown = function (ev) { drawing = true; last = pt(ev); cv.setPointerCapture(ev.pointerId); ev.preventDefault(); };
    cv.onpointermove = function (ev) { if (!drawing) return; var p = pt(ev); ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke(); last = p; drew = true; ev.preventDefault(); };
    cv.onpointerup = cv.onpointercancel = function () { drawing = false; };
    $("sigdraw").onclick = function () { $("sigpad").hidden = false; $("sigacts").hidden = true; setup(); };
    $("sigclr").onclick = setup;
    $("sigx").onclick = function () { $("sigpad").hidden = true; $("sigacts").hidden = false; };
    $("sigok").onclick = function () { if (!drew) { toast("Faça sua assinatura no quadro."); return; } inkPNG(cv).then(saveSig, function (x) { toast(friendly(x)); }); };
    $("sigf").onchange = function () {
      var f = this.files && this.files[0]; if (!f) return;
      if (f.size > 15 * 1024 * 1024) { toast("Imagem muito grande."); return; }
      fileToCanvas(f).then(inkPNG).then(saveSig).catch(function (x) { toast(friendly(x)); });
    };
    if ($("sigdel")) $("sigdel").onclick = function () {
      sb.from("speaker_signatures").delete().eq("speaker_id", user.id).then(function (r) { if (r.error) { toast(friendly(r.error)); return; } mySig = null; toast("Assinatura removida."); refreshSig(); });
    };
  }
  // ---------- documento de identidade e termo do palestrante (área privada) ----------
  function docCard() {
    var d = myDoc || {};
    var types = ["RG", "CNH", "RNE", "Passaporte"];
    function fileRow(side, label, path) {
      return '<div class="docrow"><div><b>' + label + "</b>" + (path ? '<span class="pill ok">Enviado</span>' : '<span class="pill warn">' + (side === "front" || !docSingle(d) ? "Falta enviar" : "Não precisa") + "</span>") + "</div>" +
        '<label for="doc-' + side + '" class="btn slim ghost" style="margin:0;cursor:pointer">' + (path ? "Trocar" : "Enviar foto") + '</label><input id="doc-' + side + '" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" hidden></div>';
    }
    return '<div class="card doccard"><h3>Documento e termo</h3><p class="muted small" style="margin:4px 0 0">Usamos o documento só para confirmar sua identidade. Ele fica numa área privada: só você e a equipe do SpeakerConnect veem.</p>' +
      '<label for="dt">Tipo de documento</label><select id="dt">' + types.map(function (t) { return "<option" + (d.doc_type === t ? " selected" : "") + ">" + t + "</option>"; }).join("") + "</select>" +
      fileRow("front", "Frente (ou PDF da CNH digital)", d.front_path) + fileRow("back", "Verso (só para RG e RNE)", d.back_path) +
      (d.sent_at ? '<p class="hint">Enviado em ' + e(new Date(d.sent_at).toLocaleDateString("pt-BR")) + ".</p>" : "") +
      '<label class="check"><input type="checkbox" id="tsp"' + (d.terms_version === SPEAKER_TERMS ? " checked" : "") + '><span>Li e aceito o <a href="/termo-palestrante" target="_blank">termo do palestrante</a>.' + (d.terms_version && d.terms_version !== SPEAKER_TERMS ? ' <b style="color:#B42318">O termo foi atualizado: marque de novo para aceitar a nova versão.</b>' : d.terms_at ? ' <span class="muted">(aceito em ' + e(new Date(d.terms_at).toLocaleDateString("pt-BR")) + ")</span>" : "") + "</span></label></div>";
  }
  function saveDoc(patch) {
    var row = Object.assign({ speaker_id: user.id, doc_type: (myDoc && myDoc.doc_type) || val("dt") || "RG" }, patch);
    var q = myDoc ? sb.from("speaker_documents").update(patch).eq("speaker_id", user.id) : sb.from("speaker_documents").insert(row);
    return q.select("*").single().then(function (r) { if (r.error) throw r.error; myDoc = r.data; return r.data; });
  }
  // Atualiza só o quadro do documento, sem perder o que a pessoa já digitou no resto do perfil.
  function refreshDoc() {
    var el = document.querySelector(".doccard");
    if (!el) return;
    el.outerHTML = docCard();
    bindDoc();
  }
  function bindDoc() {
    if (!$("dt")) return;
    $("dt").onchange = function () { if (myDoc) saveDoc({ doc_type: val("dt") }).catch(function (x) { toast(friendly(x)); }); };
    ["front", "back"].forEach(function (side) {
      $("doc-" + side).onchange = function () {
        var f = this.files && this.files[0];
        if (!f) return;
        var pdf = f.type === "application/pdf";
        if (f.size > (pdf ? 6 : 15) * 1024 * 1024) { toast(pdf ? "PDF muito grande (máx. 6 MB)." : "Imagem muito grande."); return; }
        toast("Enviando documento…");
        (pdf ? Promise.resolve(f) : resizeImage(f, 1800)).then(function (blob) {
          var path = user.id + "/doc-" + (side === "front" ? "frente" : "verso") + "-" + Date.now() + (pdf ? ".pdf" : ".jpg");
          return sb.storage.from("documentos").upload(path, blob, { contentType: pdf ? "application/pdf" : "image/jpeg", upsert: false }).then(function (r) {
            if (r.error) throw r.error;
            var patch = { doc_type: val("dt") || "RG" }; patch[side + "_path"] = path;
            return saveDoc(patch);
          });
        }).then(function () { toast("Documento enviado."); refreshDoc(); }).catch(function (x) { toast(friendly(x)); });
      };
    });
    $("tsp").onchange = function () {
      var on = this.checked;
      if ($("msg")) $("msg").innerHTML = "";
      saveDoc({ terms_version: on ? SPEAKER_TERMS : null }).then(function () { toast(on ? "Termo aceito." : "Aceite retirado."); refreshDoc(); })
        .catch(function (x) { $("tsp").checked = !on; toast(friendly(x)); });
    };
  }

  function screenProfile() {
    stopTimer();
    var head = topbar("Meu perfil público");
    if (profile.role !== "speaker") { go("#/conta"); return; }
    Promise.all([loadCats(), loadMpConn(), loadGender()]).then(function () {
      var s = me || {};
      var status = { draft: ["Rascunho", "warn"], pending: ["Em análise", "warn"], approved: ["Publicado", "ok"], rejected: ["Precisa de ajustes", "err"], suspended: ["Suspenso", "err"] }[s.status] || ["", ""];
      var html = '<p style="margin:0 0 12px"><span class="pill ' + status[1] + '">' + status[0] + "</span>" + (s.status === "approved" ? ' <a class="small" href="/palestrante?id=' + e(s.id) + '">Ver página</a>' : "") + "</p>" + scoreBar(s) +
        (s.status === "rejected" && s.review_note ? '<div class="err" style="margin:0 0 12px"><b>O que ajustar:</b> ' + e(s.review_note) + "</div>" : "") +
        '<form id="f" class="pform" novalidate><div class="card"><div class="photo">' + avatar(s.public_name, s.photo_url).replace('class="av"', 'class="av" id="pv"') +
        '<div><label for="pic" class="btn slim ghost" style="margin:0;cursor:pointer">Trocar foto</label><input id="pic" type="file" accept="image/jpeg,image/png,image/webp" hidden><p class="hint">Rosto bem visível, fundo neutro.</p></div></div>' +
        '<label for="pn">Nome público</label><input id="pn" maxlength="100" value="' + e(s.public_name || "") + '">' +
        '<label for="hl">Título <span class="opt">(uma frase sobre o que você entrega)</span></label><input id="hl" maxlength="120" value="' + e(s.headline || "") + '" placeholder="Ex.: Segurança do trabalho que as equipes levam para casa">' +
        '<label for="bi">Apresentação</label><textarea id="bi" maxlength="4000" style="min-height:160px" placeholder="Sua trajetória, experiência e o que a plateia leva da palestra.">' + e(s.bio || "") + "</textarea><p class=\"hint\" id=\"bic\"></p>" +
        '<div class="ai-help"><button type="button" class="btn slim ghost" id="aiimp">✨ Melhorar título e apresentação com IA</button><span class="hint">A IA reescreve com base no que você escreveu. Você revisa antes de salvar.</span><div id="aiprev"></div></div>' +
        '<label for="tp">Palestras e temas <span class="opt">(opcional)</span></label><textarea id="tp" maxlength="1500" placeholder="Uma palestra por linha">' + e(s.topics || "") + "</textarea></div>" +
        '<div class="card"><label style="margin-top:0">Temas <span class="opt">(até 5)</span></label><div class="chips" id="cats">' +
        cats.map(function (c) { return '<label><input type="checkbox" value="' + e(c) + '"' + ((s.categories || []).indexOf(c) > -1 ? " checked" : "") + ">" + e(c) + "</label>"; }).join("") + "</div>" +
        '<label>Formatos</label><div class="chips"><label><input type="checkbox" id="fp"' + ((s.formats || []).indexOf("presencial") > -1 ? " checked" : "") + '>Presencial</label><label><input type="checkbox" id="fo"' + ((s.formats || []).indexOf("online") > -1 ? " checked" : "") + ">Online</label></div>" +
        '<div class="row"><div style="flex:2"><label for="ci">Cidade onde você mora</label><input id="ci" maxlength="60" value="' + e(s.city || "") + '"></div><div><label for="uf">UF ou país</label>' + ufSelect("uf", s.uf, true) + "</div></div>" +
        '<p class="hint">Mora fora do Brasil? Escolha o país no fim da lista e marque o formato Online.</p>' +
        '<label for="fe">Valor de referência <span class="opt">(a partir de)</span></label><input id="fe" inputmode="decimal" placeholder="Ex.: 3.500,00" value="' + (s.fee_from_cents ? (s.fee_from_cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 }) : "") + '"><p class="hint">Aparece no seu perfil. O valor de cada evento você define na proposta.</p>' +
        '<label for="nf">Nota fiscal <span class="opt">(empresas maiores costumam exigir)</span></label><select id="nf"><option value="">Prefiro não informar</option>' +
        [["cnpj", "Emito nota fiscal (empresa com CNPJ)"], ["mei", "Emito nota fiscal como MEI"], ["rpa", "Não tenho CNPJ: recibo de autônomo (RPA)"]].map(function (o) { return '<option value="' + o[0] + '"' + (s.invoice === o[0] ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") +
        '</select><p class="hint">Quem emite nota fiscal ganha o selo "Emite NF" no perfil e aparece no filtro das empresas que exigem nota.</p></div>' +
        '<div class="card"><label for="vd" style="margin-top:0">Vídeo <span class="opt">(link do YouTube ou Vimeo)</span></label><input id="vd" type="url" inputmode="url" maxlength="300" value="' + e(s.video_url || "") + '" placeholder="https://youtube.com/…">' +
        '<p class="hint" id="vdh">Só aparecem no perfil vídeos do <b>YouTube</b> ou do <b>Vimeo</b>. Links do Instagram, TikTok ou Google Drive não funcionam: publique o vídeo no YouTube (pode ser "não listado") e cole o link aqui.</p>' +
        '<p class="hint">Para sua segurança e a da empresa, o perfil não mostra telefone, e-mail, redes sociais nem links. Os contatos são liberados depois do pagamento.</p></div>' +
        docCard() + sigCard() +
        (!profile.phone ? '<div class="card"><label for="wph" style="margin-top:0">Seu WhatsApp <span class="opt">(com DDD)</span></label><input id="wph" type="tel" inputmode="tel" autocomplete="tel" maxlength="20"><p class="hint">Obrigatório para enviar para análise. Não aparece no perfil: só a equipe e a empresa que contratar você veem.</p></div>' : "") +
        genderCard() +
        ((s.status === "draft" || s.status === "rejected") && !payReady() && !isAbroad(s) ? '<div id="mpbox">' + mpCard() + "</div>" : "") +
        '<div id="msg" role="alert"></div><button class="full" id="save">' + (s.status === "draft" || s.status === "rejected" ? "Salvar rascunho" : "Salvar") + '</button>' +
        (s.status === "draft" || s.status === "rejected" ? '<button class="full spot" type="button" id="submit">Salvar e enviar para análise</button>' : "") +
        "</form>";
      shell(html, "perfil", head);
      $("aiimp").onclick = function () {
        var b = this, out = $("aiprev");
        var catsNow = Array.prototype.map.call($("cats").querySelectorAll("input:checked"), function (i) { return i.value; });
        busy(b, true, "Escrevendo…"); out.innerHTML = "";
        api("/api/ia/perfil", "POST", { name: val("pn"), headline: val("hl"), bio: val("bi"), topics: val("tp"), categories: catsNow }).then(function (d) {
          busy(b, false);
          out.innerHTML = '<div class="card ai-prev"><p class="small muted" style="margin:0 0 6px">Sugestão da IA (confira se está tudo certo):</p><p><b>' + e(d.headline) + '</b></p><p style="white-space:pre-line">' + e(d.bio) + '</p>' +
            '<div class="row" style="gap:8px;margin-top:10px"><button type="button" class="btn slim" id="aiuse">Usar este texto</button><button type="button" class="btn slim ghost" id="aino">Descartar</button></div></div>';
          $("aiuse").onclick = function () { $("hl").value = d.headline; $("bi").value = d.bio; count(); out.innerHTML = '<p class="hint">Texto aplicado. Revise e toque em Salvar para gravar.</p>'; $("hl").scrollIntoView({ block: "center" }); };
          $("aino").onclick = function () { out.innerHTML = ""; };
        }).catch(function (err) { busy(b, false); out.innerHTML = '<div class="err">' + e(err.message) + "</div>"; });
      };
      function count() { var n = val("bi").length; $("bic").textContent = n < 80 ? "Faltam " + (80 - n) + " letras para o mínimo." : n + " letras."; }
      $("bi").oninput = count; count();
      var vdTip = $("vdh").innerHTML;
      $("vd").oninput = function () { var ok = videoOk(val("vd")); $("vdh").style.color = ok ? "" : "#B42318"; $("vdh").innerHTML = ok ? vdTip : "Este link não vai aparecer no perfil. Use um link do <b>YouTube</b> (youtube.com/watch?v=… ou youtu.be/…) ou do <b>Vimeo</b>."; };
      $("cats").onchange = function (ev) {
        var on = $("cats").querySelectorAll("input:checked");
        if (on.length > 5) { ev.target.checked = false; toast("Escolha até 5 temas."); }
      };
      $("pic").onchange = function () {
        var f = this.files && this.files[0];
        if (!f) return;
        if (f.size > 12 * 1024 * 1024) { toast("Imagem muito grande."); return; }
        toast("Enviando foto…");
        resizeImage(f).then(function (blob) {
          var path = user.id + "/foto-" + Date.now() + ".jpg";
          return sb.storage.from("fotos").upload(path, blob, { contentType: "image/jpeg", upsert: false }).then(function (r) {
            if (r.error) throw r.error;
            var url = sb.storage.from("fotos").getPublicUrl(path).data.publicUrl;
            return sb.from("speakers").update({ photo_url: url }).eq("id", user.id).then(function (u) {
              if (u.error) throw u.error;
              me.photo_url = url;
              $("pv").innerHTML = '<img src="' + e(url) + '" alt="">';
              toast("Foto atualizada.");
            });
          });
        }).catch(function (err) { toast(friendly(err)); });
      };
      bindDoc(); bindSig(); bindMp();
      function collect() {
        var catsOn = Array.prototype.map.call($("cats").querySelectorAll("input:checked"), function (i) { return i.value; });
        var formats = [];
        if ($("fp").checked) formats.push("presencial");
        if ($("fo").checked) formats.push("online");
        var fee = val("fe") ? parseBrl(val("fe")) : null;
        var https = function (u) { return u ? (/^https:\/\//.test(u) ? u : /^http:\/\//.test(u) ? u.replace(/^http:/, "https:") : "https://" + u) : null; };
        return {
          error: val("pn").length < 2 ? "Informe o nome público." : !formats.length ? "Escolha pelo menos um formato." : (val("fe") && !(fee > 0)) ? "Confira o valor de referência. Ex.: 3.500,00"
            : !videoOk(val("vd")) ? "O link do vídeo precisa ser do YouTube ou do Vimeo. Links do Instagram e de outras redes não aparecem no perfil." : null,
          data: { public_name: niceName(val("pn")), headline: val("hl") || null, bio: val("bi") || null, topics: val("tp") || null, categories: catsOn, formats: formats,
                  city: val("ci") || null, uf: val("uf") || null, fee_from_cents: fee || null, video_url: https(val("vd")), invoice: val("nf") || null }
        };
      }
      var nameOk = false;
      function save(sendReview) {
        var c = collect(), btn = sendReview ? $("submit") : $("save");
        $("msg").innerHTML = "";
        if (!c.error && sendReview && !(myDoc && myDoc.front_path)) c.error = "Envie a foto do seu documento (frente) antes de enviar para análise.";
        if (!c.error && sendReview && !docOk(myDoc)) c.error = "Envie também a foto do verso do RG (ou RNE) antes de enviar para análise.";
        if (!c.error && sendReview && !(myDoc && myDoc.terms_version)) c.error = "Marque o aceite do termo do palestrante antes de enviar para análise.";
        var wph = $("wph") ? val("wph").replace(/\D/g, "") : "";
        if (!c.error && wph && (wph.length < 10 || wph.length > 13)) c.error = "Confira o WhatsApp. Use o DDD.";
        if (!c.error && sendReview && !profile.phone && !wph) c.error = "Informe seu WhatsApp com DDD antes de enviar para análise.";
        if (!c.error && sendReview && !($("gd") && $("gd").value)) c.error = "Informe seu gênero antes de enviar para análise.";
        if (!c.error && sendReview && !payReady() && !ABROAD[c.data.uf]) c.error = "Conecte sua conta do Mercado Pago antes de enviar para análise. É por ela que as empresas pagam quando contratam você.";
        if (!c.error && sendReview && nameIssue(profile.name, true)) c.error = "Antes de enviar, corrija o nome da sua conta em Minha conta: " + nameIssue(profile.name, true);
        if (c.error) { $("msg").innerHTML = '<div class="err">' + e(c.error) + "</div>"; return; }
        if (sendReview) c.data.status = "pending";
        busy(btn, true, sendReview ? "Conferindo documento…" : "Salvando…");
        (sendReview ? docCheck() : Promise.resolve({ ok: true })).then(function (dc) {
        if (dc && dc.ok === true && dc.nome_confere === false && !nameOk) { busy(btn, false); $("msg").innerHTML = '<div class="err"><b>Não conseguimos confirmar que o nome do documento é o mesmo da sua conta.</b> Confira em <a href="#/conta">Minha conta</a> se o nome está completo, igual ao documento. Se já está certo, pode enviar assim mesmo: a equipe confere o documento antes de aprovar.<p style="margin:10px 0 0"><button class="btn sm" id="nameok" type="button">Meu nome está certo, enviar para análise</button></p></div>'; $("nameok").onclick = function () { nameOk = true; save(true); }; return; }
        if (dc && dc.ok === false) { busy(btn, false); $("msg").innerHTML = '<div class="err"><b>Confira o documento:</b> ' + e(dc.motivo || "o arquivo não parece um documento de identidade legível.") + " Envie uma foto nítida do RG, CNH, RNE ou passaporte no quadro Documento e tente de novo.</div>"; return; }
        busy(btn, true, "Salvando…");
        (wph ? sb.from("profiles").update({ phone: wph }).eq("id", user.id).then(function (r) { if (!r.error) profile.phone = wph; return r; }) : Promise.resolve({})).then(function (pr) {
        if (pr.error) { busy(btn, false); $("msg").innerHTML = '<div class="err">' + e(friendly(pr.error)) + "</div>"; return; }
        saveGender().then(function () { return sb.from("speakers").update(c.data).eq("id", user.id).select("*").single(); }).then(function (r) {
          busy(btn, false);
          if (r.error) { var bt = [c.data.public_name, c.data.headline, c.data.bio, c.data.topics].filter(Boolean).join("\n"); logBlocked(r.error, "perfil", bt); $("msg").innerHTML = '<div class="err">' + e(blockedMsg(r.error, bt, false)) + "</div>"; return; }
          me = r.data;
          var draft = !sendReview && (me.status === "draft" || me.status === "rejected");
          toast(sendReview ? "Perfil enviado para análise." : draft ? "Rascunho salvo. Para publicar, clique em \u201cSalvar e enviar para análise\u201d." : "Perfil salvo.");
          if (sendReview) go("#/"); else screenProfile();
        });
        });
        });
      }
      $("f").onsubmit = function (ev) { ev.preventDefault(); save(false); };
      if ($("submit")) $("submit").onclick = function () { save(true); };
    });
  }

  // ---------- conta ----------
  function bindPasskeyCard() {
    var box = $("pklist"), add = $("pkadd");
    function draw() {
      pkList().then(function (items) {
        if (!$("pklist")) return;
        if (!items.length) { box.innerHTML = '<p class="muted small" style="margin:10px 0 0">Ainda não está ativado em nenhum aparelho.</p>'; return; }
        box.innerHTML = '<ul class="pklist">' + items.map(function (k) {
          var nm = k.friendly_name || k.name || "Aparelho";
          var dt = k.created_at ? " · desde " + new Date(k.created_at).toLocaleDateString("pt-BR") : "";
          return '<li><span>' + icon("check", 16) + e(nm) + '<small class="muted">' + e(dt) + '</small></span><button type="button" class="linkbtn" data-pk="' + e(k.id) + '">Remover</button></li>';
        }).join("") + "</ul>";
        box.querySelectorAll("[data-pk]").forEach(function (b) {
          b.onclick = function () {
            if (!window.confirm("Remover o " + pkLabel() + " deste aparelho? Você ainda poderá entrar com e-mail e senha.")) return;
            busy(b, true, "Removendo…");
            sb.auth.passkey.delete({ passkeyId: b.getAttribute("data-pk") }).then(function (r) {
              if (r && r.error) { busy(b, false); toast(friendly(r.error)); return; }
              toast("Removido."); draw();
            }, function (err) { busy(b, false); toast(friendly(err)); });
          };
        });
      }).catch(function (err) {
        if (!$("pklist")) return;
        box.innerHTML = '<p class="muted small" style="margin:10px 0 0">' + e(pkFriendly(err)) + "</p>";
      });
    }
    add.onclick = function () {
      busy(add, true, "Aguardando o " + pkLabel() + "…");
      pkRegister().then(function () {
        busy(add, false);
        toast(pkLabel() + " ativado. Na próxima vez, toque em “Entrar com " + pkLabel() + "”.");
        draw();
      }, function (err) { busy(add, false); toast(pkFriendly(err)); });
    };
    draw();
  }
  function offerPasskey() {
    var flag = null;
    try { flag = sessionStorage.getItem("sc_offer_pk"); sessionStorage.removeItem("sc_offer_pk"); } catch (x) {}
    if (!flag || !pkSupported()) return;
    try { if (localStorage.getItem("sc_pk_skip")) return; } catch (x) {}
    pkList().then(function (items) {
      if (items.length) return;
      var pad = app.querySelector(".pad");
      if (!pad) return;
      var card = document.createElement("div");
      card.className = "card pkoffer";
      card.innerHTML = "<h3>Entrar mais rápido</h3><p class=\"muted small\" style=\"margin:4px 0 0\">Quer usar o " + e(pkLabel()) + " para entrar da próxima vez, sem digitar a senha?</p>" +
        '<div class="row" style="margin-top:12px"><button type="button" id="pkyes">' + icon("face", 20) + 'Ativar</button><button type="button" class="ghost" id="pkno">Agora não</button></div>';
      pad.insertBefore(card, pad.firstChild);
      $("pkno").onclick = function () { try { localStorage.setItem("sc_pk_skip", "1"); } catch (x) {} card.remove(); };
      $("pkyes").onclick = function () {
        var b = this;
        busy(b, true, "Aguardando…");
        pkRegister().then(function () { card.remove(); toast(pkLabel() + " ativado."); }, function (err) { busy(b, false); toast(pkFriendly(err)); });
      };
    }).catch(function () {});
  }
  function screenAccount() {
    stopTimer();
    var head = topbar("Conta");
    var co = profile.role === "company", c = me || {};
    var miss = co ? companyMissing() : [];
    var html = (miss.length ? '<div class="err" style="margin:0 0 12px"><b>Para fechar uma contratação, falta:</b> ' + e(miss.join(", ")) + (miss.indexOf("logo") > -1 ? ". A logo é enviada no quadro abaixo do formulário." : ".") + "</div>" : "") +
      '<form class="card" id="f" novalidate><h3>Seus dados</h3>' +
      '<label for="nm">Seu nome completo <span class="opt">(igual ao documento)</span></label><input id="nm" maxlength="100" value="' + e(profile.name) + '">' +
      '<label for="ph">WhatsApp</label><input id="ph" type="tel" inputmode="tel" maxlength="20" value="' + e(profile.phone || "") + '"><p class="hint">Só é mostrado para a outra parte depois do pagamento.</p>' +
      '<label>E-mail</label><input value="' + e(profile.email || user.email || "") + '" disabled>' +
      (co ? '<label for="cn">Nome da empresa</label><input id="cn" maxlength="120" value="' + e(c.company_name || "") + '">' +
        '<label for="cj">CNPJ</label><input id="cj" inputmode="numeric" maxlength="18" value="' + e(c.cnpj || "") + '">' +
        '<div class="row"><div style="flex:2"><label for="ci">Cidade</label><input id="ci" maxlength="60" value="' + e(c.city || "") + '"></div><div><label for="uf">UF</label>' + ufSelect("uf", c.uf) + "</div></div>" +
        '<label for="ws">Site <span class="opt">(opcional)</span></label><input id="ws" maxlength="200" value="' + e(c.website || "") + '">' : "") +
      '<div id="msg" role="alert"></div><button class="full" id="save">Salvar</button></form>';
    if (co) html += logoCard();
    if (profile.role === "speaker") html += '<div id="mpbox"></div>' + seloCard();
    if (pkSupported()) html += '<div class="card" id="pkcard"><h3>Entrar com ' + e(pkLabel()) + '</h3><p class="muted small" style="margin:4px 0 0">Entre no app sem digitar a senha, usando o desbloqueio do seu aparelho. A senha continua valendo.</p><div id="pklist"><p class="muted small">Carregando…</p></div><button class="full" id="pkadd" type="button">' + icon("face", 20) + "Ativar neste aparelho</button></div>";
    html += supportCard();
    html += '<button class="full ghost" id="out" type="button">Sair</button>' +
      '<button class="full linkbtn" id="del" type="button" style="color:var(--err)!important">Apagar minha conta</button>' +
      '<p class="center small muted" style="margin-top:14px"><a href="/termos">Termos</a> · <a href="/privacidade">Privacidade</a></p>';
    shell(html, "conta", head);
    bindSelo();
    var back = hashParts().q.get("mp");
    if (back === "ok") toast(me && (me.status === "draft" || me.status === "rejected") ? "Conta do Mercado Pago conectada. Agora é só enviar seu perfil para análise em Meu perfil." : "Conta do Mercado Pago conectada.");
    if (back === "erro") toast("Não foi possível conectar a conta. Tente de novo.");
    if (profile.role === "speaker") Promise.all([loadMpConn(), loadGender()]).then(function () { var bx = $("mpbox"); if (bx) { bx.innerHTML = mpCard(); bindMp(); } });
    if ($("pkcard")) bindPasskeyCard();
    bindLogo();
    $("f").onsubmit = function (ev) {
      ev.preventDefault();
      var btn = $("save"), ph = val("ph").replace(/\D/g, ""), cj = co ? val("cj").replace(/\D/g, "") : "";
      function fail(t) { $("msg").innerHTML = '<div class="err">' + e(t) + "</div>"; }
      var nmErr = nameIssue(val("nm"), !co); if (nmErr) return fail(nmErr);
      if (!ph && profile.role === "speaker") return fail("Informe seu WhatsApp com DDD.");
      if (ph && (ph.length < 10 || ph.length > 13)) return fail("Confira o WhatsApp. Use o DDD.");
      if (co && val("cn").length < 2) return fail("Informe o nome da empresa.");
      if (cj && cj.length !== 14) return fail("O CNPJ tem 14 números.");
      busy(btn, true, "Salvando…");
      var jobs = [sb.from("profiles").update({ name: val("nm"), phone: ph || null }).eq("id", user.id)];
      if (co) jobs.push(sb.from("companies").update({ company_name: val("cn"), cnpj: cj || null, city: val("ci") || null, uf: val("uf") || null, website: val("ws") || null }).eq("id", user.id));
      Promise.all(jobs).then(function (rs) {
        busy(btn, false);
        var err = rs.filter(function (r) { return r.error; })[0];
        if (err) { logBlocked(err.error, "empresa", val("cn")); return fail(friendly(err.error)); }
        loadMe().then(function () { toast("Dados salvos."); var hq = hashParts().q, vp = hq.get("volta"), vq = hq.get("pedido"); if (co && !companyMissing().length) { if (vq && /^[0-9a-f-]{36}$/.test(vq)) go("#/pedido?id=" + vq); else if (vp && /^[0-9a-f-]{36}$/.test(vp)) go("#/novo-pedido?p=" + vp); } });
      });
    };
    $("out").onclick = function () { sb.auth.signOut(); };
    $("del").onclick = function () {
      var w = window.prompt("Isso apaga sua conta, perfil, pedidos e mensagens. Registros de pagamento ficam guardados como manda a lei.\n\nPara confirmar, digite APAGAR:");
      if (w === null) return;
      if (String(w).trim().toUpperCase() !== "APAGAR") { toast("Conta mantida."); return; }
      api("/api/conta", "DELETE").then(function () { sb.auth.signOut(); toast("Conta apagada."); })
        .catch(function (err) { toast(err.message); });
    };
  }

  // ---------- rotas ----------
  function hashParts() {
    var h = location.hash || "#/", i = h.indexOf("?");
    return { path: i < 0 ? h : h.slice(0, i), q: new URLSearchParams(i < 0 ? "" : h.slice(i + 1)) };
  }
  function route() {
    stopPay();
    // o Supabase devolve o link vencido como #error=...&error_code=otp_expired: leva para "Entrar" com uma explicação
    if (/error_code=otp_expired|error=access_denied/.test(location.hash)) { route.expired = true; location.replace("#/entrar"); return; }
    var p = hashParts();
    if (p.path === "#/sair") {
      if (route.leaving) return;
      route.leaving = true;
      app.innerHTML = '<p class="boot">Saindo…</p>';
      sb.auth.signOut().then(function () { location.replace("/"); }, function () { location.replace("/"); });
      return;
    }
    if (recovering) return screenNewPassword();
    if (!user) {
      if (p.path === "#/novo-pedido") { try { sessionStorage.setItem("sc_after_login", location.hash); } catch (x) {} return screenAuth("signup", new URLSearchParams("tipo=empresa")); }
      if (p.path === "#/cadastro") return screenAuth("signup", p.q);
      if (p.path === "#/esqueci") return screenForgot();
      return screenAuth("login");
    }
    if (!profile) {
      app.className = "noNav";
      app.innerHTML = '<div class="pad"><div class="card"><h3>Não encontramos seu perfil</h3><p class="muted small">Saia e entre de novo. Se continuar, fale com a equipe.</p><button class="full" id="out">Sair</button></div></div>';
      $("out").onclick = function () { sb.auth.signOut(); };
      return;
    }
    if (profile.role === "admin") {
      // A equipe vai direto para o painel. Só explica quando ela tenta pedir orçamento (ação de empresa).
      if (p.path !== "#/novo-pedido") { location.replace("/equipe/"); return; }
      app.className = "noNav";
      app.innerHTML = '<div class="pad"><div class="card"><h3>Você entrou com a conta da equipe</h3><p class="muted small" style="margin:6px 0 0">Contas da equipe não pedem orçamento nem têm perfil de palestrante. Para testar como empresa ou palestrante, saia e entre com outra conta.</p>' +
        '<a class="btn full" href="/equipe/">Abrir o painel da equipe</a><button class="full ghost" id="out" type="button">Sair e entrar com outra conta</button></div></div>';
      $("out").onclick = function () { sb.auth.signOut(); };
      return;
    }
    var after = null; try { after = sessionStorage.getItem("sc_after_login"); if (after) sessionStorage.removeItem("sc_after_login"); } catch (x) {}
    if (after && after !== location.hash) { location.hash = after; return; }
    if (p.path === "#/pedidos") return screenQuotes();
    if (p.path === "#/pedido") return screenQuote(p.q);
    if (p.path === "#/novo-pedido") return screenNewQuote(p.q);
    if (p.path === "#/perfil") return screenProfile();
    if (p.path === "#/conta") return screenAccount();
    if (p.path === "#/selo") return screenSelo();
    return screenHome();
  }

  // ---------- início ----------
  function boot() {
    var ok = /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(C.supabaseUrl || "") && C.supabaseKey && !/COLE_AQUI/.test(C.supabaseKey);
    if (!ok || !window.supabase) {
      plain('<div class="card"><p class="muted" style="margin:0">' + (ok ? "Sem conexão. Confira a internet e atualize a página." : "O aplicativo ainda não foi ligado ao banco de dados (config.js).") + "</p></div>", "App em preparação");
      return;
    }
    sb = window.supabase.createClient(C.supabaseUrl, C.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, experimental: { passkey: true } } });
    var started = false;
    function setUser(session) {
      var nu = session ? session.user : null;
      var changed = (nu && nu.id) !== (user && user.id);
      user = nu;
      if (!user) { profile = null; me = null; route(); return; }
      if (changed || !profile) { loading(); loadMe().then(route).catch(function (err) { plain('<div class="err">' + e(friendly(err)) + "</div>", "Ops"); }); }
    }
    sb.auth.onAuthStateChange(function (ev, session) {
      if (ev === "PASSWORD_RECOVERY") { recovering = true; user = session && session.user; screenNewPassword(); return; }
      if (ev === "TOKEN_REFRESHED" || ev === "USER_UPDATED") { user = session ? session.user : user; return; }
      if (!started) return;
      setUser(session);
    });
    sb.auth.getSession().then(function (r) { started = true; setUser(r.data.session); });
    window.addEventListener("hashchange", function () { if (started) route(); });
  }

  window.addEventListener("beforeinstallprompt", function (ev) { ev.preventDefault(); installEvt = ev; });
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(function () {});
  boot();
})();
