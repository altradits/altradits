/* Roam tool (roam.html): the usable checker behind the story. The
   corridor list loads live from GET /api/yebente/rails. Quotes come from
   the signed-in wallet endpoints (lib/roam.js): every working rail for
   the currency, ranked health first then cheapest, down rails named.
   Quoting moves no money and creates no obligation. With no Ye₿ente
   session the quote call answers 401 and the tool says so plainly.
   Classic script, no imports. Pure helpers on window.RoamApp for tests;
   DOM wiring runs only in a browser. */
"use strict";
window.RoamApp = (() => {
  const fmt = (n) => {
    const v = Number(n);
    return Number.isFinite(v) ? v.toLocaleString("en-US", { maximumFractionDigits: 2 }) : String(n ?? "");
  };

  // One rail quote as two short lines, from the server's own fields only.
  function quoteLines(q, dir) {
    const main = `${q.name || "Rail"} · ${q.partner || ""}`;
    if (!q.ok) return [main, q.error || "Not answering right now."];
    if (dir === "on") {
      const fee = Number(q.feeLocal) > 0 ? ` · fee ${fmt(q.feeLocal)} ${q.currency}` : "";
      return [main, `${fmt(q.sats)} sats${fee} · spend ${fmt(q.spendLocal)} ${q.currency}`];
    }
    const fee = Number(q.feeSats) > 0 ? ` · fee ${fmt(q.feeSats)} sats` : "";
    return [main, `${fmt(q.sats)} sats${fee} · delivers ${fmt(q.deliverLocal)} ${q.currency}`];
  }

  if (typeof document === "undefined") return { fmt, quoteLines };

  const $ = (id) => document.getElementById(id);
  const els = {
    dirOff: $("rmDirOff"), dirOn: $("rmDirOn"), currency: $("rmCurrency"),
    amount: $("rmAmount"), phoneWrap: $("rmPhoneWrap"), phone: $("rmPhone"),
    check: $("rmCheck"), quotes: $("rmQuotes"), state: $("rmState"),
    signin: $("rmSignin"), corridors: $("rmCorridors"),
  };
  let mode = "off"; // off: sats out to a phone · on: local money in to sats

  const mk = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const setMode = (m) => {
    mode = m;
    els.dirOff.setAttribute("aria-pressed", String(m === "off"));
    els.dirOn.setAttribute("aria-pressed", String(m === "on"));
    els.phoneWrap.hidden = m !== "off";
    els.state.textContent = "";
    els.signin.hidden = true;
  };
  els.dirOff.addEventListener("click", () => setMode("off"));
  els.dirOn.addEventListener("click", () => setMode("on"));

  function renderQuotes(data) {
    els.quotes.replaceChildren();
    els.signin.hidden = true;
    const quotes = Array.isArray(data.quotes) ? data.quotes : [];
    if (!quotes.length) {
      els.state.textContent = `No rail is on for ${data.currency || els.currency.value} yet.`;
      return;
    }
    els.state.textContent = "";
    for (const q of quotes) {
      const [main, detail] = quoteLines(q, mode);
      const art = mk("article", "rm-item");
      const head = mk("p", "rm-itemhead");
      head.append(mk("span", null, main));
      if (q.railId && q.railId === data.bestRailId) head.append(mk("span", "rm-chip", "Best"));
      if (q.down) head.append(mk("span", "rm-chip", "Not answering"));
      art.append(head, mk("p", "rm-detail", detail));
      els.quotes.append(art);
    }
  }

  els.check.addEventListener("click", async () => {
    els.check.disabled = true;
    els.state.textContent = "";
    els.signin.hidden = true;
    try {
      const amountLocal = Number(els.amount.value);
      if (!Number.isFinite(amountLocal) || amountLocal <= 0) throw new Error("Enter an amount.");
      const body = { currency: els.currency.value, amountLocal };
      if (mode === "off") {
        if (!els.phone.value.trim()) throw new Error("Enter the phone number.");
        body.phone = els.phone.value.trim();
      }
      const r = await fetch(`/api/yebente/wallet/roam/${mode}-quote`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      const data = await r.json().catch(() => ({}));
      if (r.status === 401) {
        els.state.textContent = "Sign in to Ye₿ente first, then check again.";
        els.signin.hidden = false;
        return;
      }
      if (!r.ok || data.success === false) throw new Error(data.error || "Roam could not quote that right now.");
      renderQuotes(data);
    } catch (e) {
      els.state.textContent = String(e?.message || e);
    } finally {
      els.check.disabled = false;
    }
  });

  (async () => {
    // Live corridors: which currencies have a switched-on rail right now.
    try {
      const r = await fetch("/api/yebente/rails", { credentials: "include" });
      const data = await r.json();
      const rails = Array.isArray(data.rails) ? data.rails : [];
      if (!rails.length) return;
      const keep = els.currency.value;
      const curs = [...new Set(rails.map((x) => x.currency).filter(Boolean))];
      els.currency.replaceChildren(...curs.map((c) => {
        const o = mk("option", null, c);
        o.value = c;
        return o;
      }));
      if (curs.includes(keep)) els.currency.value = keep;
      els.corridors.replaceChildren();
      for (const x of rails) {
        const chip = mk("span", "rm-chip", `${x.country || ""} · ${x.currency || ""} · ${x.name || ""}${x.down ? " · not answering" : ""}`);
        els.corridors.append(chip);
      }
      els.corridors.hidden = false;
    } catch { /* static currency options stay usable */ }
  })();

  return { fmt, quoteLines };
})();
