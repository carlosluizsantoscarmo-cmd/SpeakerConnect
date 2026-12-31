/* SpeakerConnect: guarda de onde a visita veio (anúncio, busca, rede social), para gravar no cadastro e no pedido.
   Fica só neste navegador (localStorage), por 90 dias. Um clique novo em anúncio substitui a origem anterior. */
(function () {
  "use strict";
  var K = "sc_origin", DAYS = 90;
  function host(u) { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } }
  function read() {
    try { var o = JSON.parse(localStorage.getItem(K) || "null"); return o && Date.now() - o.t < DAYS * 864e5 ? o : null; } catch (e) { return null; }
  }
  function label(q, ref) {
    if (q.get("gclid") || q.get("gbraid") || q.get("wbraid")) return { s: "Google Ads", paid: 1 };
    var src = q.get("utm_source"), med = q.get("utm_medium");
    if (src) return { s: ["utm", src, med, q.get("utm_campaign")].filter(Boolean).join(" / ").slice(0, 80), paid: /cpc|ppc|paid|ads/i.test(med || "") ? 1 : 0 };
    var h = host(ref);
    if (!h || h === location.hostname.replace(/^www\./, "")) return null;
    if (/(^|\.)google\./.test(h)) return { s: "Google (busca orgânica)" };
    if (/bing\.com|duckduckgo|yahoo\./.test(h)) return { s: "Busca: " + h };
    if (/linkedin|lnkd\.in/.test(h)) return { s: "LinkedIn" };
    if (/instagram/.test(h)) return { s: "Instagram" };
    if (/facebook|fb\.com|fb\.me/.test(h)) return { s: "Facebook" };
    if (/whatsapp|wa\.me/.test(h)) return { s: "WhatsApp" };
    if (/chatgpt|openai|perplexity|claude\.ai|gemini/.test(h)) return { s: "IA: " + h };
    return { s: "Site: " + h.slice(0, 60) };
  }
  try {
    var q = new URLSearchParams(location.search), cur = label(q, document.referrer), old = read();
    if (cur && (!old || cur.paid)) {
      localStorage.setItem(K, JSON.stringify({ s: cur.s, p: location.pathname.slice(0, 60), t: Date.now() }));
    } else if (!old) {
      localStorage.setItem(K, JSON.stringify({ s: "Direto (link sem rastreio, WhatsApp ou digitado)", p: location.pathname.slice(0, 60), t: Date.now() }));
    }
  } catch (e) {}
  // Texto curto para gravar: "Google Ads · entrou por / · 31/12/2026"
  window.SCorigin = function () {
    var o = read(); if (!o) return null;
    return (o.s + " · entrou por " + o.p + " · " + new Date(o.t).toLocaleDateString("pt-BR")).slice(0, 200);
  };
})();
