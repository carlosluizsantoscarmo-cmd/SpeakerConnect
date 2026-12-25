/* SpeakerConnect — partes comuns do site público (topo, rodapé, catálogo e página do palestrante). */
(function () {
  "use strict";
  var C = window.SC || {};
  var ready = /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(C.supabaseUrl || "") && C.supabaseKey && !/COLE_AQUI/.test(C.supabaseKey);
  var sb = ready && window.supabase ? window.supabase.createClient(C.supabaseUrl, C.supabaseKey, { auth: { persistSession: false } }) : null;
  var COLS = "id,public_name,headline,bio,topics,categories,city,uf,formats,fee_from_cents,photo_url,video_url,verified_until,invoice";
  // Endereço do perfil com o nome: /palestrante/mirella-leao-b3802277 (os 8 primeiros caracteres do id). Igual ao worker.js.
  function slugify(t) { return String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "palestrante"; }
  function spUrl(s) { return "/palestrante/" + slugify(s.public_name) + "-" + String(s.id).slice(0, 8); }
  function emitsNF(s) { return s.invoice === "cnpj" || s.invoice === "mei"; }
  window.SCsite = window.SCsite || {};
  window.SCsite.spUrl = spUrl;

  function e(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function brl(c) { return "R$ " + (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 0 }); }
  function $(s) { return document.querySelector(s); }
  function initials(n) { var p = String(n || "?").trim().split(/\s+/); return ((p[0] || "?").charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : "")).toUpperCase(); }
  function verified(s) { return !!(s.verified_until && (s.verified_until === "infinity" || new Date(s.verified_until) > new Date())); }
  function norm(s) { return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); }
  function safeUrl(u) { return /^https:\/\//.test(u || "") ? u : ""; }
  var MIC = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><path d="M12 19v3"/></svg>';
  var CHECK = '<svg class="verified-ic" width="18" height="18" viewBox="0 0 24 24" aria-label="Verificado" role="img"><path fill="currentColor" d="M12 1.5l2.6 1.9 3.2-.2 1 3.1 2.6 1.9-1 3.1 1 3.1-2.6 1.9-1 3.1-3.2-.2L12 22.5l-2.6-1.9-3.2.2-1-3.1L2.6 15.8l1-3.1-1-3.1 2.6-1.9 1-3.1 3.2.2z"/><path d="M8 12.3l2.7 2.7L16.3 9.4" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  window.SCsite = { e: e, brl: brl, sb: sb, ready: ready, verified: verified, CHECK: CHECK };

  // Há alguém logado neste navegador? (o app guarda a sessão do Supabase no localStorage)
  function loggedIn() {
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (/^sb-.*-auth-token$/.test(k)) {
          var v = JSON.parse(localStorage.getItem(k) || "null");
          var exp = v && (v.expires_at || (v.currentSession && v.currentSession.expires_at));
          if (v && (!exp || exp * 1000 > Date.now() - 7 * 864e5)) return true;
        }
      }
    } catch (x) {}
    return false;
  }

  // ---------- topo e rodapé ----------
  function chrome() {
    var top = $("#top");
    if (top) {
      top.className = "nav";
      top.innerHTML = '<div class="wrap"><a class="logo" href="/" aria-label="SpeakerConnect, página inicial">' + MIC + "SpeakerConnect</a>" +
        '<button class="menu-btn" type="button" aria-expanded="false" aria-controls="menu" aria-label="Abrir menu"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>' +
        '<nav id="menu" aria-label="Principal"><a href="/#palestrantes">Palestrantes</a><a href="/#como-funciona">Como funciona</a><a href="/#para-palestrantes">Para palestrantes</a><a href="/sobre">Quem somos</a>' +
        (loggedIn() ? '<a href="/app/#/sair">Sair</a><a class="btn spot" href="/app/">Minha conta</a>' : '<a class="btn spot" href="/app/">Entrar ou cadastrar-se</a>') + "</nav></div>";
      var b = top.querySelector(".menu-btn"), m = top.querySelector("nav");
      b.onclick = function () { var o = m.classList.toggle("open"); b.setAttribute("aria-expanded", o ? "true" : "false"); };
      m.addEventListener("click", function (ev) { if (ev.target.tagName === "A") { m.classList.remove("open"); b.setAttribute("aria-expanded", "false"); } });
    }
    var f = $("#bottom");
    if (f) {
      f.innerHTML = '<div class="wrap"><div><a class="logo" href="/">' + MIC + "SpeakerConnect</a>" +
        '<p class="small" style="margin-top:10px;max-width:38ch">Palestrantes para eventos corporativos, SIPAT, convenções e treinamentos, com orçamento e pagamento pela plataforma.</p>' +
        '<a class="assoc" href="https://cindes.com.br" target="_blank" rel="noopener" aria-label="Empresa associada ao CINDES"><span>Empresa associada</span><img src="/midia/parceiros/cindes-branco.png" alt="FINDES CINDES" width="96" height="33" loading="lazy"></a></div>' +
        '<div><nav aria-label="Rodapé"><a href="/sobre">Quem somos</a><a href="/palestras">Temas</a><a href="/campanhas">Campanhas</a><a href="/entidades">Para entidades</a><a href="/termos">Termos de uso</a><a href="/privacidade">Privacidade</a><a href="/app/">Entrar</a></nav>' +
        (C.email ? '<p class="small" style="margin-top:12px">Contato: <a href="mailto:' + e(C.email) + '">' + e(C.email) + "</a></p>" : "") +
        socialLinks() +
        '<p class="small">© ' + new Date().getFullYear() + " SpeakerConnect · CNPJ 46.090.377/0001-80 · Serra/ES</p></div></div>";
    }
    if (C.whatsapp && /^\d{12,13}$/.test(C.whatsapp)) {
      var a = document.createElement("a");
      a.className = "wa"; a.target = "_blank"; a.rel = "noopener"; a.setAttribute("aria-label", "Falar pelo WhatsApp");
      a.href = "https://wa.me/" + C.whatsapp + "?text=" + encodeURIComponent("Olá! Vim pelo site do SpeakerConnect.");
      a.innerHTML = '<svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2c-1.5 0-3-.4-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.6.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2s.2-1.1.2-1.2-.2-.2-.4-.3z"/></svg>';
      document.body.appendChild(a);
    }
  }

  // ---------- redes sociais (rodapé) ----------
  function socialLinks() {
    var nets = [
      { url: C.instagram, label: "Instagram do SpeakerConnect", ic: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none"/>' },
      { url: C.linkedin, label: "LinkedIn do SpeakerConnect", ic: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 10v7M8 7v.01M12 17v-4a2 2 0 0 1 4 0v4M12 10v7"/>' }
    ];
    var html = nets.filter(function (n) { return n.url && /^https:\/\//.test(n.url); }).map(function (n) {
      return '<a href="' + e(n.url) + '" target="_blank" rel="noopener" aria-label="' + e(n.label) + '" title="' + e(n.label) + '">' +
        '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + n.ic + "</svg></a>";
    }).join("");
    return html ? '<div class="social">' + html + "</div>" : "";
  }

  // ---------- ícones dos temas ----------
  var TI = {
    shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
    flag: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
    flame: '<path d="M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-3 2-4 2-7 2 1 3 3 3 5"/>',
    trend: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 3-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14c2.2.6 3.5 2.8 3.5 6"/>',
    heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
    mind: '<path d="M9 21v-3H7a2 2 0 0 1-2-2v-3l-2-1 2-3a7 7 0 0 1 13.5 2c0 2.5-1 4.5-2.5 6v4"/><path d="M11 9.5a2 2 0 0 1 3.5 1.3"/>',
    scale: '<path d="M12 4v16M7 20h10"/><path d="M5 8h14"/><path d="M5 8l-3 6a3 3 0 0 0 6 0zM19 8l-3 6a3 3 0 0 0 6 0z"/>',
    bulb: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
    rocket: '<path d="M5 15c-1.5 1.5-2 5-2 5s3.5-.5 5-2"/><path d="M9 15l-3-3c1.5-5 6-9 13-9 0 7-4 11.5-9 13z"/><circle cx="15" cy="9" r="1.5"/>',
    mega: '<path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z"/><path d="M15 8a5 5 0 0 1 0 8M18 5a9 9 0 0 1 0 14"/>',
    coins: '<ellipse cx="9" cy="7" rx="6" ry="3"/><path d="M3 7v5c0 1.7 2.7 3 6 3s6-1.3 6-3V7"/><path d="M9 15v2c0 1.7 2.7 3 6 3s6-1.3 6-3v-5c0-1.7-2.7-3-6-3"/>',
    leaf: '<path d="M5 19c0-9 6-14 15-14 0 9-5 15-14 15"/><path d="M5 19l8-8"/>',
    hands: '<circle cx="7" cy="6" r="2.5"/><circle cx="17" cy="6" r="2.5"/><path d="M3 20v-4a4 4 0 0 1 8 0M13 16a4 4 0 0 1 8 0v4"/><path d="M11 13h2"/>',
    mic: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><path d="M12 19v3"/>',
    book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 21V5M19 19v2H6"/>',
    spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
    pin: '<path d="M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>'
  };
  function svg(name, size) { return '<svg width="' + (size || 22) + '" height="' + (size || 22) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (TI[name] || TI.spark) + "</svg>"; }
  function themeIcon(n) {
    n = norm(n);
    return /segur|sipat/.test(n) ? "shield" : /mental/.test(n) ? "mind" : /saude|bem-estar/.test(n) ? "heart" : /lideran/.test(n) ? "flag" : /motiva/.test(n) ? "flame" :
      /venda/.test(n) ? "trend" : /pessoas|rh/.test(n) ? "users" : /direito/.test(n) ? "scale" : /tecnolog|inova/.test(n) ? "bulb" : /empreend/.test(n) ? "rocket" :
      /marketing/.test(n) ? "mega" : /financ/.test(n) ? "coins" : /ambiente|esg/.test(n) ? "leaf" : /diversid|inclus/.test(n) ? "hands" :
      /comunica|orator/.test(n) ? "mic" : /educa/.test(n) ? "book" : "spark";
  }
  window.SCsite.svg = svg;

  // ---------- menu de temas (barra fixa com painel ao passar o mouse) ----------
  // Cada item busca no catálogo pelos termos "k" (qualquer um deles); o título da coluna filtra pelo tema "cat".
  function I(l, k) { return { l: l, k: k || [l] }; }
  var MENU = [
    { n: "SIPAT e Segurança", i: "shield", cols: [
      { t: "Segurança do Trabalho", cat: "Segurança do Trabalho e SIPAT", items: [I("SIPAT", ["sipat"]), I("Prevenção de acidentes", ["acidente"]), I("Comportamento seguro", ["comportamento seguro", "cultura de seguranca"]), I("EPI e EPC", ["epi"]), I("CIPA", ["cipa"]), I("Trabalho em altura", ["altura"]), I("Ergonomia", ["ergonomia"]), I("Primeiros socorros", ["socorro"])] },
      { t: "Saúde na SIPAT", cat: "Saúde e Bem-Estar", items: [I("Álcool e drogas", ["alcool", "droga", "dependencia"]), I("Prevenção de doenças", ["prevencao", "ist", "doenca"]), I("Qualidade de vida", ["qualidade de vida"]), I("Assédio moral e sexual", ["assedio"]), I("Trânsito seguro", ["transito"])] }
    ] },
    { n: "Liderança e Gestão", i: "flag", cols: [
      { t: "Liderança", cat: "Liderança", items: [I("Liderança de equipes", ["lideranca", "lider"]), I("Gestão de conflitos", ["conflito"]), I("Feedback", ["feedback"]), I("Tomada de decisão", ["decisao"]), I("Gestão do tempo", ["tempo", "produtividade"])] },
      { t: "Gestão de Pessoas e RH", cat: "Gestão de Pessoas e RH", items: [I("Cultura organizacional", ["cultura"]), I("Engajamento", ["engajamento"]), I("Clima organizacional", ["clima"]), I("Trabalho em equipe", ["equipe"]), I("Atendimento ao cliente", ["atendimento"])] }
    ] },
    { n: "Motivação", i: "flame", cols: [
      { t: "Motivacional", cat: "Motivacional", items: [I("Motivação", ["motiva"]), I("Superação", ["supera"]), I("Resiliência", ["resilien"]), I("Propósito", ["proposito"]), I("Mudança e adaptação", ["mudanca", "adapta"]), I("Autoconhecimento", ["autoconhecimento"])] }
    ] },
    { n: "Saúde e Bem-estar", i: "heart", cols: [
      { t: "Saúde Mental", cat: "Saúde Mental", items: [I("Ansiedade", ["ansiedade"]), I("Burnout e estresse", ["burnout", "estresse", "stress"]), I("Setembro Amarelo", ["setembro amarelo", "suicidio"]), I("Inteligência emocional", ["emocional"])] },
      { t: "Saúde e Bem-Estar", cat: "Saúde e Bem-Estar", items: [I("Alimentação saudável", ["alimenta", "nutri"]), I("Sono", ["sono"]), I("Atividade física", ["atividade fisica", "exercicio"]), I("Outubro Rosa e Novembro Azul", ["outubro rosa", "novembro azul", "cancer"])] }
    ] },
    { n: "Vendas e Marketing", i: "trend", cols: [
      { t: "Vendas", cat: "Vendas", items: [I("Técnicas de vendas", ["venda"]), I("Negociação", ["negocia"]), I("Convenção de vendas", ["convencao"]), I("Experiência do cliente", ["cliente"])] },
      { t: "Marketing", cat: "Marketing", items: [I("Marketing digital", ["marketing digital", "digital"]), I("Marca pessoal", ["marca pessoal", "personal branding"]), I("Redes sociais", ["redes sociais", "instagram", "linkedin"])] }
    ] },
    { n: "Comunicação", i: "mic", cols: [
      { t: "Comunicação e Oratória", cat: "Comunicação e Oratória", items: [I("Oratória", ["oratoria", "falar em publico"]), I("Comunicação não violenta", ["nao violenta", "cnv"]), I("Storytelling", ["storytelling", "historia"]), I("Comunicação interna", ["comunicacao interna"])] }
    ] },
    { n: "Inovação", i: "bulb", cols: [
      { t: "Tecnologia e Inovação", cat: "Tecnologia e Inovação", items: [I("Inteligência artificial", ["inteligencia artificial"]), I("Transformação digital", ["transformacao digital"]), I("Futuro do trabalho", ["futuro"]), I("Criatividade", ["criativ"]), I("Segurança da informação", ["seguranca da informacao", "ciber", "lgpd"])] }
    ] },
    { n: "Negócios e Finanças", i: "coins", cols: [
      { t: "Empreendedorismo", cat: "Empreendedorismo", items: [I("Abrir o próprio negócio", ["empreend", "negocio"]), I("Gestão de pequenas empresas", ["pequena", "gestao"]), I("Intraempreendedorismo", ["intraempreend"])] },
      { t: "Finanças", cat: "Finanças", items: [I("Educação financeira", ["financeira", "financas"]), I("Planejamento financeiro", ["planejamento"]), I("Investimentos", ["investimento"])] }
    ] },
    { n: "ESG e Sociedade", i: "leaf", cols: [
      { t: "Meio Ambiente e ESG", cat: "Meio Ambiente e ESG", items: [I("Sustentabilidade", ["sustentab"]), I("ESG na prática", ["esg"]), I("Meio ambiente", ["ambient"])] },
      { t: "Pessoas e direitos", cat: "Diversidade e Inclusão", items: [I("Diversidade e inclusão", ["diversidade", "inclus"]), I("Equidade de gênero", ["genero", "mulher"]), I("Ética e compliance", ["etica", "compliance"]), I("Direito do trabalho", ["direito", "trabalhista"])] }
    ] },
    { n: "Educação", i: "book", cols: [
      { t: "Educação", cat: "Educação", items: [I("Formação de professores", ["professor", "docente"]), I("Família e escola", ["familia", "escola"]), I("Jovens e carreira", ["jovem", "carreira"])] }
    ] }
  ];
  var KW = {};
  MENU.forEach(function (g) { g.cols.forEach(function (c) { c.items.forEach(function (it) { KW[norm(it.l)] = it.k.map(norm); }); }); });
  window.SCsite.menuTerms = function (q) { var t = norm(q).trim(); return KW[t] || (t ? [t] : []); };

  function catbar() {
    var box = $("#catbar");
    if (!box) return;
    var home = !!$("#grid");
    function href(p) { return "/?" + p + "#palestrantes"; }
    box.className = "catbar";
    box.innerHTML = '<div class="wrap"><ul class="cb-row" role="list">' + MENU.map(function (g, gi) {
      return '<li><button type="button" class="cb-top" data-g="' + gi + '" aria-expanded="false" aria-controls="cb-panel">' +
        '<span class="cb-ic">' + svg(g.i, 26) + "</span><span>" + e(g.n) + "</span></button></li>";
    }).join("") + '</ul></div><div class="cb-panel" id="cb-panel" hidden></div>';
    var panel = box.querySelector(".cb-panel"), tops = box.querySelectorAll(".cb-top"), open = -1, timer = null;
    function show(gi) {
      clearTimeout(timer);
      if (gi === open) return;
      open = gi;
      tops.forEach(function (b, i) { b.classList.toggle("on", i === gi); b.setAttribute("aria-expanded", i === gi ? "true" : "false"); });
      if (gi < 0) { panel.hidden = true; return; }
      var g = MENU[gi];
      panel.innerHTML = '<div class="wrap"><div class="cb-cols">' + g.cols.map(function (c) {
        return '<div class="cb-col"><a class="cb-h" href="' + href("tema=" + encodeURIComponent(c.cat)) + '" data-cat="' + e(c.cat) + '">' + e(c.t) + "</a><ul role=\"list\">" +
          c.items.map(function (it) { return '<li><a href="' + href("q=" + encodeURIComponent(it.l)) + '" data-q="' + e(it.l) + '">' + e(it.l) + "</a></li>"; }).join("") + "</ul></div>";
      }).join("") + '<div class="cb-col cb-help"><b>Não achou o tema?</b><p>Conte o que o seu evento precisa e a nossa equipe indica palestrantes.</p>' +
        '<a class="btn spot" href="/?indicar=' + encodeURIComponent(g.cols[0] ? g.cols[0].cat : "") + '#indicacao">Pedir indicação</a>' +
        "</div></div></div>";
      panel.hidden = false;
    }
    function later() { clearTimeout(timer); timer = setTimeout(function () { show(-1); }, 220); }
    tops.forEach(function (b) {
      var gi = +b.getAttribute("data-g");
      b.addEventListener("mouseenter", function () { if (window.matchMedia("(hover: hover)").matches) show(gi); });
      b.addEventListener("click", function () {
        // no computador o mouse já abriu o painel; no celular o toque abre e fecha
        if (window.matchMedia("(hover: hover)").matches) show(gi); else show(open === gi ? -1 : gi);
      });
    });
    box.addEventListener("mouseleave", function () { if (window.matchMedia("(hover: hover)").matches) later(); });
    box.addEventListener("mouseenter", function () { clearTimeout(timer); });
    document.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && open >= 0) { var b = tops[open]; show(-1); b.focus(); } });
    document.addEventListener("click", function (ev) { if (open >= 0 && !box.contains(ev.target)) show(-1); });
    panel.addEventListener("click", function (ev) {
      var a = ev.target.closest("a[data-q],a[data-cat]");
      if (!a || !home || !window.SCsite.filter) return;
      ev.preventDefault();
      show(-1);
      window.SCsite.filter(a.getAttribute("data-q") || "", a.getAttribute("data-cat") || "");
    });
  }

  // ---------- cartão do palestrante ----------
  // Fora do Brasil o campo uf guarda o código do país (ex.: PT).
  var COUNTRY = { PT: "Portugal" };
  function placeOf(s) { return s.city ? s.city + (COUNTRY[s.uf] ? ", " + COUNTRY[s.uf] : s.uf ? "/" + s.uf : "") : ""; }
  function fmtLabel(s) { return (s.formats || []).length === 2 ? "Presencial e online" : (s.formats || [])[0] === "online" ? "Online" : "Presencial"; }
  function card(s) {
    var photo = safeUrl(s.photo_url);
    var cats = (s.categories || []).slice(0, 2).map(function (c) { return '<span class="tag">' + e(c) + "</span>"; }).join("");
    var place = placeOf(s);
    return '<a class="sp" href="' + e(spUrl(s)) + '" aria-label="' + e(s.public_name) + (verified(s) ? ", palestrante verificado" : "") + '">' +
      '<div class="ph">' + (photo ? '<img src="' + e(photo) + '" alt="" loading="lazy">' : '<div class="mono" aria-hidden="true">' + e(initials(s.public_name)) + "</div>") +
      (verified(s) ? '<span class="badge vchip">' + CHECK.replace('class="verified-ic"', 'style="color:var(--stage)"') + "<span>Verificado</span></span>" : "") + "</div>" +
      '<div class="bd"><h3>' + e(s.public_name) + "</h3>" +
      (s.headline ? '<p class="hl">' + e(s.headline) + "</p>" : "") +
      (cats ? '<div class="tags">' + cats + "</div>" : "") +
      '<div class="where">' + svg("pin", 16) + e((place ? place + " · " : "") + fmtLabel(s)) + (emitsNF(s) ? '<span class="nf">Emite NF</span>' : "") + "</div>" +
      '<div class="foot"><span class="fee">' + (s.fee_from_cents ? "a partir de <b>" + brl(s.fee_from_cents) + "</b>" : "valor sob consulta") + '</span><span class="go">Ver perfil</span></div></div></a>';
  }

  // ---------- catálogo e temas (página inicial) ----------
  var all = [];
  function catalog() {
    var grid = $("#grid");
    if (!grid) return;
    var q = $("#f-q"), cat = $("#f-cat"), uf = $("#f-uf"), fmt = $("#f-fmt"), nf = $("#f-nf") || { value: "", addEventListener: function () {} }, cats = [];
    function themes() {
      var box = $("#themes");
      if (!box || !cats.length) return;
      var count = {};
      all.forEach(function (s) { (s.categories || []).forEach(function (c) { count[c] = (count[c] || 0) + 1; }); });
      var list = cats.slice().sort(function (a, b) { return (count[b] || 0) - (count[a] || 0); });
      box.innerHTML = list.map(function (c) {
        var n = count[c] || 0;
        return '<a class="theme' + (cat.value === c ? " on" : "") + '" href="/?tema=' + encodeURIComponent(c) + '#palestrantes" data-theme="' + e(c) + '"><span class="ti">' + svg(themeIcon(c)) + "</span><b>" + e(c) + "</b><small>" +
          (n ? n + (n === 1 ? " palestrante" : " palestrantes") : "Em breve") + "</small></a>";
      }).join("");
      box.querySelectorAll("[data-theme]").forEach(function (a) {
        a.addEventListener("click", function (ev) {
          ev.preventDefault();
          var c = a.getAttribute("data-theme");
          cat.value = cat.value === c ? "" : c;
          apply(); $("#palestrantes").scrollIntoView();
        });
      });
    }
    function apply() {
      var t = norm(q.value).trim(), terms = window.SCsite.menuTerms(q.value), c = cat.value, u = uf.value, f = fmt.value;
      var list = all.filter(function (s) {
        if (c && (s.categories || []).indexOf(c) < 0) return false;
        if (u && s.uf !== u) return false;
        if (f && (s.formats || []).indexOf(f) < 0) return false;
        if (nf.value && !emitsNF(s)) return false;
        if (t) {
          var hay = " " + norm([s.public_name, s.headline, s.topics, s.bio, (s.categories || []).join(" "), s.city].join(" ")) + " ";
          if (!terms.some(function (k) { return hay.indexOf(k) > -1; })) return false;
        }
        return true;
      });
      themes();
      var want = q.value || c;
      // Sem resultado: leva para o formulário "A gente indica", já com o tema escolhido
      var wa = want || nf.value ? '<a class="btn spot" href="#indicacao" id="ask-rec">Pedir indicação à equipe</a>' : "";
      if (!all.length) {
        grid.innerHTML = '<div class="empty"><h3>Os primeiros palestrantes estão chegando</h3><p class="muted">Estamos aprovando os perfis.' + (want ? " Enquanto isso, nossa equipe indica um palestrante sobre " + e(want) + " para o seu evento." : " Se você é palestrante, crie sua conta e saia na frente.") + '</p><div class="row-btns">' + wa + '<a class="btn' + (wa ? " line" : "") + '" href="/app/#/cadastro?tipo=palestrante">Quero ser palestrante</a></div></div>';
        return;
      }
      grid.innerHTML = list.length ? list.map(card).join("") :
        '<div class="empty"><h3>Nenhum palestrante com esses filtros</h3><p class="muted">' + (want ? "Ainda não temos perfis publicados sobre " + e(want) + ". Nossa equipe pode indicar um palestrante para o seu evento." : "Tente outro tema ou tire o filtro de estado.") + '</p><div class="row-btns">' + wa + '<button class="btn line" type="button" id="clear">Limpar filtros</button></div></div>';
      var cl = $("#clear");
      if (cl) cl.onclick = function () { q.value = ""; cat.value = ""; uf.value = ""; fmt.value = ""; nf.value = ""; apply(); };
      var ar = $("#ask-rec");
      if (ar) ar.onclick = function () {
        var f = $("#lead-form");
        if (!f) return;
        var th = f.elements.theme;
        if (c && [].some.call(th.options, function (o) { return o.text === c; })) th.value = c;
        else if (q.value && f.elements.message && !f.elements.message.value) f.elements.message.value = "Procuro um palestrante sobre: " + q.value;
        setTimeout(function () { f.elements.name.focus({ preventScroll: true }); }, 400);
      };
    }
    [q, cat, uf, fmt, nf].forEach(function (el) { el.addEventListener("input", apply); });
    window.SCsite.filter = function (text, theme) {
      q.value = text || ""; cat.value = theme && cats.indexOf(theme) > -1 ? theme : "";
      if (theme && !cat.value) q.value = theme;
      apply(); $("#palestrantes").scrollIntoView();
    };
    var hero = $("#hero-find");
    if (hero) hero.addEventListener("submit", function (ev) {
      ev.preventDefault(); q.value = $("#hero-q").value; apply();
      $("#palestrantes").scrollIntoView();
    });

    if (!sb) { grid.innerHTML = '<div class="empty"><h3>Catálogo em preparação</h3><p class="muted">O site ainda não foi ligado ao banco de dados.</p></div>'; return; }
    grid.innerHTML = '<div class="skel"></div><div class="skel"></div><div class="skel"></div>';
    sb.from("categories").select("name").eq("active", true).order("sort").then(function (r) {
      cats = (r.data || []).map(function (c) { return c.name; });
      leadThemes(cats);
      cats.forEach(function (c) { var o = document.createElement("option"); o.value = o.textContent = c; cat.appendChild(o); });
      var sp = new URLSearchParams(location.search), pre = sp.get("tema"), pq = sp.get("q");
      if (pre) { if (cats.indexOf(pre) > -1) cat.value = pre; else q.value = pre; }
      if (pq) q.value = pq;
      apply();
    });
    partners();
    sb.from("speakers").select(COLS).eq("status", "approved").order("updated_at", { ascending: false }).limit(500).then(function (r) {
      if (r.error) { grid.innerHTML = '<div class="empty"><h3>Não foi possível carregar os palestrantes</h3><p class="muted">Confira sua internet e atualize a página.</p></div>'; return; }
      all = (r.data || []).sort(function (a, b) { return verified(b) - verified(a); });
      apply();
    });
  }

  // ---------- Empresas Parceiras (aparece a partir de 4 logos aprovadas) ----------
  var PARTNERS_MIN = 4;
  function partners() {
    var box = $("#parceiras"), list = $("#plogos");
    if (!box || !list || !sb) return;
    sb.rpc("partner_logos").then(function (r) {
      var l = (r.data || []).filter(function (x) { return /^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\/fotos\//.test(x.logo_url || ""); });
      if (r.error || l.length < PARTNERS_MIN) return;
      list.innerHTML = l.map(function (x) {
        return '<div class="plogo" title="' + e(x.company_name) + '"><img src="' + e(x.logo_url) + '" alt="' + e(x.company_name) + '" loading="lazy"></div>';
      }).join("");
      box.hidden = false;
    });
  }

  // ---------- página do palestrante ----------
  function videoEmbed(u) {
    var m = String(u || "").match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/);
    if (m) return "https://www.youtube-nocookie.com/embed/" + m[1];
    m = String(u || "").match(/vimeo\.com\/(\d+)/);
    return m ? "https://player.vimeo.com/video/" + m[1] : "";
  }
  function profile() {
    var root = $("#prof");
    if (!root) return;
    var id = new URLSearchParams(location.search).get("id") || "";
    var short = (location.pathname.match(/^\/palestrante\/[a-z0-9-]*?([0-9a-f]{8})\/?$/) || [])[1];
    function missing(msg) { root.innerHTML = '<section><div class="wrap"><div class="empty"><h3>' + e(msg) + '</h3><a class="btn" href="/#palestrantes">Ver palestrantes</a></div></div></section>'; }
    if (!/^[0-9a-f-]{36}$/.test(id) && !short) return missing("Palestrante não encontrado");
    if (!sb) return missing("O site ainda não foi ligado ao banco de dados");
    var qy = sb.from("speakers").select(COLS).eq("status", "approved");
    (short ? qy.eq("id_short", short).limit(1) : qy.eq("id", id).limit(1)).then(function (r) {
      var s = (r.data || [])[0];
      if (!s) return missing("Este perfil não está disponível");
      document.title = s.public_name + " | SpeakerConnect";
      var d = document.querySelector('meta[name="description"]'); if (d) d.setAttribute("content", (s.headline || "Palestrante") + " — peça um orçamento pelo SpeakerConnect.");
      var photo = safeUrl(s.photo_url), vid = videoEmbed(s.video_url);
      var ask = "/app/#/novo-pedido?p=" + encodeURIComponent(s.id);
      var links = "";
      var from = s.fee_from_cents ? '<span class="from">Palestras a partir de <b>' + brl(s.fee_from_cents) + "</b></span>" : '<span class="from">Valor<b>sob consulta</b></span>';
      var talks = String(s.topics || "").split(/\n+/).map(function (t) { return t.replace(/^[\s•\-–*·\d.)]+/, "").trim(); }).filter(Boolean);
      root.innerHTML =
        '<div class="prof-top"><div class="wrap"><div class="ph">' + (photo ? '<img src="' + e(photo) + '" alt="Foto de ' + e(s.public_name) + '">' : '<div class="mono" aria-hidden="true">' + e(initials(s.public_name)) + "</div>") + "</div>" +
        '<div><a class="back" href="/#palestrantes">← Todos os palestrantes</a>' +
        "<h1>" + e(s.public_name) + "</h1>" + (verified(s) ? '<p style="margin:14px 0 0"><span class="badge">' + CHECK.replace('class="verified-ic"', 'style="color:var(--stage)"') + "Palestrante verificado</span></p>" : "") +
        (s.headline ? '<p class="hl">' + e(s.headline) + "</p>" : "") +
        '<div class="tags">' + (s.categories || []).map(function (c) { return '<span class="tag">' + e(c) + "</span>"; }).join("") + "</div>" +
        '<div class="facts"><span>Atende<b>' + e(fmtLabel(s)) + "</b></span>" + (s.city ? "<span>Base<b>" + e(placeOf(s)) + "</b></span>" : "") + (links ? "<span>Redes<b>" + links + "</b></span>" : "") +
        (s.invoice ? "<span>Nota fiscal<b>" + (emitsNF(s) ? "Emite NF" : "Recibo de autônomo (RPA)") + "</b></span>" : "") + "</div>" +
        '<div class="cta"><a class="btn spot" href="' + ask + '">Pedir orçamento</a>' + from + "</div></div></div></div>" +
        '<div class="prof-body"><div class="wrap"><div>' +
        (vid ? '<div class="blk"><h2>Veja em ação</h2><div class="video"><iframe src="' + e(vid) + '" title="Vídeo de ' + e(s.public_name) + '" allow="encrypted-media; picture-in-picture" allowfullscreen loading="lazy"></iframe></div></div>' : "") +
        (s.bio ? '<div class="blk"><h2>Sobre</h2><div class="bio">' + e(s.bio) + "</div></div>" : "") +
        (talks.length ? '<div class="blk"><h2>Palestras</h2><div class="talks">' + talks.map(function (t) { return '<div class="talk">' + e(t) + "</div>"; }).join("") + "</div></div>" : "") +
        "</div>" +
        '<aside><div class="card"><h3>Como contratar ' + e(s.public_name.split(" ")[0]) + '</h3><ol><li>Peça o orçamento com a data e o local do evento. Não custa nada.</li><li>Receba a proposta e combine os detalhes pelas mensagens.</li><li>Pague por Pix ou cartão. O contato é liberado na hora.</li></ol>' +
        '<a class="btn" style="width:100%" href="' + ask + '">Pedir orçamento</a></div></aside></div></div>' +
        '<div class="askbar">' + from + '<a class="btn spot" href="' + ask + '">Pedir orçamento</a></div>';
      document.body.classList.add("with-askbar");
      reviews(s);
    });
  }
  // Avaliações verificadas (participantes pelo certificado, empresas depois da palestra)
  function starRow(n) {
    var out = "";
    for (var i = 1; i <= 5; i++) out += '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z" fill="' + (i <= Math.round(n) ? "currentColor" : "none") + '" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    return '<span class="rstars" role="img" aria-label="' + String(n).replace(".", ",") + ' de 5 estrelas">' + out + "</span>";
  }
  function reviews(s) {
    sb.rpc("speaker_reviews_public", { p_speaker: s.id }).then(function (r) {
      var d = r && r.data;
      if (!d || !d.count) return;
      var avg = Number(d.avg).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
      var cnt = d.count + (d.count === 1 ? " avaliação" : " avaliações");
      var hl = document.querySelector(".prof-top h1");
      if (hl) hl.insertAdjacentHTML("afterend", '<p class="rating">' + starRow(d.avg) + "<b>" + avg + "</b> · " + cnt + " verificadas</p>");
      var items = (d.items || []).map(function (x) {
        var who = x.source === "company" ? "Empresa contratante" : "Participante";
        var when = x.event_date ? String(x.event_date).slice(0, 7).split("-").reverse().join("/") : "";
        return '<div class="review"><div class="who">' + starRow(x.rating) + "<b>" + e(x.author) + "</b><span>" + who + (when ? " · " + when : "") + '</span><span class="vf">✓ verificada</span></div>' +
          (x.comment ? "<p>" + e(x.comment) + "</p>" : "") + "</div>";
      }).join("");
      var col = document.querySelector(".prof-body .wrap > div");
      if (col) col.insertAdjacentHTML("beforeend", '<div class="blk"><h2>Avaliações</h2><div class="rsum"><b>' + avg + "</b>" + starRow(d.avg) + "<span>" + cnt + " de quem participou ou contratou</span></div>" +
        '<div class="reviews">' + items + "</div></div>");
    });
  }

  // ---------- "Nós indicamos" ----------
  function leadThemes(list) {
    var sel = $("#lf-theme");
    if (!sel || sel.options.length > 2) return;
    var last = sel.options[1];
    list.forEach(function (c) { var o = document.createElement("option"); o.textContent = c; sel.insertBefore(o, last); });
    var pre = new URLSearchParams(location.search).get("indicar");
    if (pre && list.indexOf(pre) > -1) sel.value = pre;
  }
  // Formulários "A gente indica" (página inicial) e "Para entidades": mesmo envio para /api/indicacao.
  function bindLead(f, o) {
    var F = f.elements, shown = Date.now(), msg = $(o.msg), go = $(o.go), label = go.textContent;
    function say(t, bad) { msg.textContent = t || ""; msg.className = "lf-msg" + (bad ? " err" : ""); }
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      [].forEach.call(f.querySelectorAll(".bad"), function (x) { x.classList.remove("bad"); });
      var need = o.need.filter(function (k) { return !F[k].value.trim(); });
      if (!need.length && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(F.email.value.trim())) need = ["email"];
      if (!need.length && o.kind === "indicacao") { var pd = F.phone.value.replace(/\D/g, ""); if (pd.length < 10 || pd.length > 13) { F.phone.classList.add("bad"); F.phone.focus(); return say("Informe seu WhatsApp com DDD.", true); } }
      if (need.length) { need.forEach(function (k) { F[k].classList.add("bad"); }); F[need[0]].focus(); return say(need[0] === "email" && F.email.value ? "Confira o e-mail." : "Preencha os campos destacados.", true); }
      var body = { kind: o.kind, elapsed: Date.now() - shown, source: (document.referrer || "").slice(0, 200) };
      [].forEach.call(F, function (el) { if (el.name) body[el.name] = el.value; });
      go.disabled = true; go.textContent = "Enviando…"; say("");
      fetch("/api/indicacao", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) throw new Error(d.error || "Não foi possível enviar agora."); return d; }); })
        .then(function () {
          // Página de agradecimento: também é onde o Google Ads conta a conversão
          try { location.href = "/obrigado?tipo=" + encodeURIComponent(o.kind); return; } catch (x) {}
          f.innerHTML = '<div class="lf-done"><h3>' + o.doneTitle + '</h3><p>' + o.doneText + '</p><p class="muted">Enviamos uma confirmação para o seu e-mail.</p>' +
            (C.whatsapp ? '<a class="btn" target="_blank" rel="noopener" href="https://wa.me/' + e(C.whatsapp) + "?text=" + encodeURIComponent(o.waText) + '">Falar no WhatsApp</a>' : "") + "</div>";
          f.scrollIntoView({ block: "center" });
        })
        .catch(function (x) { go.disabled = false; go.textContent = label; say(x.message || "Não foi possível enviar agora. Tente de novo ou fale pelo WhatsApp.", true); });
    });
  }
  function leadForm() {
    var f = $("#lead-form");
    // fora da página inicial (ex.: /cindes) os temas não vêm do catálogo: busca aqui
    if (f && !$("#grid") && sb) sb.from("categories").select("name").eq("active", true).order("sort").then(function (r) { leadThemes((r.data || []).map(function (c) { return c.name; })); });
    if (f) {
      var F = f.elements;
      F.event_date.min = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
      // tema vindo do link "Pedir indicação" do menu de temas (?indicar=Tema)
      var pre = new URLSearchParams(location.search).get("indicar");
      if (pre && [].some.call(F.theme.options, function (o) { return o.text === pre; })) F.theme.value = pre;
      // vindo do selo/benefício CINDES (?parceiro=cindes): já marca o associado
      if (F.partner && new URLSearchParams(location.search).get("parceiro") === "cindes") F.partner.value = "cindes";
      bindLead(f, { kind: "indicacao", msg: "#lf-msg", go: "#lf-go", need: ["name", "company", "phone", "email", "theme", "place"],
        doneTitle: "Pedido recebido! 🎤", doneText: "Nossa equipe vai responder em até 1 dia útil com sugestões de palestrantes para o seu evento.",
        waText: "Olá! Acabei de pedir uma indicação de palestrante pelo site." });
    }
    var g = $("#ent-form");
    if (g) bindLead(g, { kind: "entidade", msg: "#ent-msg", go: "#ent-go", need: ["name", "company", "email"],
      doneTitle: "Contato recebido! 🤝", doneText: "Vamos falar com você em até 1 dia útil para conversar sobre a parceria.",
      waText: "Olá! Represento uma entidade e quero conversar sobre parceria com o SpeakerConnect." });
  }


  // Cloudflare Web Analytics (só nas páginas públicas; sem cookies)
  function analytics() {
    if (!/^[a-f0-9]{32}$/.test(C.cfBeacon || "")) return;
    var s = document.createElement("script");
    s.defer = true; s.src = "https://static.cloudflareinsights.com/beacon.min.js";
    s.setAttribute("data-cf-beacon", JSON.stringify({ token: C.cfBeacon }));
    document.head.appendChild(s);
  }

  // Assistente de indicação (IA): manda a descrição do evento ao servidor e mostra os cards sugeridos.
  (function assistant() {
    var f = $("#ai-form"); if (!f) return;
    var out = $("#ai-out"), btn = $("#ai-go"), ta = $("#ai-text");
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var t = (ta.value || "").trim();
      if (t.length < 15) { out.innerHTML = '<p class="err">Conte um pouco mais sobre o evento: tema, público, data ou formato.</p>'; ta.focus(); return; }
      btn.disabled = true; btn.textContent = "Buscando…";
      out.innerHTML = '<p class="muted">Analisando os perfis da plataforma…</p>';
      fetch("/api/assistente", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ texto: t }) })
        .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
        .then(function (x) {
          var d = x.d || {};
          if (!x.ok) { out.innerHTML = '<p class="err">' + e(d.error || "Não foi possível buscar agora.") + '</p><p class="ai-more"><a href="#indicacao">Peça uma indicação da nossa equipe →</a></p>'; return; }
          var h = d.resumo ? '<p class="ai-sum">' + e(d.resumo) + "</p>" : "";
          if (d.sugestoes && d.sugestoes.length) {
            h += '<div class="grid">' + d.sugestoes.map(function (s) { return '<div class="ai-item">' + s.html + '<p class="ai-why"><b>Por que combina:</b> ' + e(s.motivo) + "</p></div>"; }).join("") + "</div>";
          }
          h += '<p class="ai-more">Quer uma curadoria feita por pessoas? <a href="#indicacao">Peça uma indicação da nossa equipe →</a></p>';
          out.innerHTML = h;
          try { gtag && gtag("event", "ai_suggest", { n: (d.sugestoes || []).length }); } catch (z) {}
        })
        .catch(function () { out.innerHTML = '<p class="err">Sem conexão. Tente de novo.</p>'; })
        .then(function () { btn.disabled = false; btn.textContent = "Ver sugestões"; });
    });
  })();

  // Tag do Google Ads: as conversões (visita a /obrigado) são definidas no próprio Google Ads.
  function googleAds() {
    var id = C.googleAds || "";
    if (!/^AW-\d+$/.test(id) || document.querySelector('script[src*="googletagmanager.com/gtag/js"]')) return; // a tag já vem no HTML
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag("js", new Date());
    window.gtag("config", id);
    var s = document.createElement("script");
    s.async = true; s.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(id);
    document.head.appendChild(s);
  }

  googleAds();

  // Conversão do Google Ads: clique em qualquer botão de WhatsApp do site (os links abrem em nova aba).
  document.addEventListener("click", function (ev) {
    var a = ev.target && ev.target.closest ? ev.target.closest('a[href*="wa.me/"]') : null;
    if (!a || typeof window.gtag !== "function") return;
    try { window.gtag("event", "conversion", { send_to: "AW-18588382651/hSdjCI_Fy9QdELvr0J9F" }); } catch (x) {}
  }, true);
  document.addEventListener("DOMContentLoaded", function () { chrome(); catbar(); catalog(); profile(); leadForm(); analytics(); });
})();
