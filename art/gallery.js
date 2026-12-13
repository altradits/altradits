/* Mchoro shelf: works standing on a warm shelf, click one for its card.
Real studios from the API; ?mock=1 shows the labeled sample shelf for
design (art/mock-shelf.js). Talks only to this site's own API. */
"use strict";
const $ = Till.$;
const hideErr = Till.hideErr;
const toTop = Till.scrollTop;
const kesFmt = Till.kesFmt;

const FACE_STR = {
  en: {
    gallery: "The Mchoro Shelf", galSub: "Work standing on the shelf. Pick one.",
    honest: "Mchoro holds no money. M-Pesa sales convert sats for a 1% rail fee. Sats sales go straight to the artist.",
    sellHere: "Sell your work here", loading: "Loading…",
    galEmpty: "No artists yet. Check back soon.",
    works: "works", work1: "1 work", visit: "Visit",
    buy: "Buy", backToShelf: "Back to shelf", by: "by",
    sampleShelf: "Sample shelf", sampleNote: "Sample works for design. Real artists appear here.",
    tryLater: "Try again in a minute.", noConn: "No connection. Try again.",
  },
  sw: {
    gallery: "Ghala la Mchoro", galSub: "Kazi zimesimama ghalani. Chagua moja.",
    honest: "Mchoro haishiki pesa. Mauzo ya M-Pesa hubadilisha sats kwa ada ya asilimia 1. Mauzo ya sats huenda moja kwa moja kwa msanii.",
    sellHere: "Uza kazi yako hapa", loading: "Inapakia…",
    galEmpty: "Hakuna wasanii bado. Rudi tena hivi karibuni.",
    works: "kazi", work1: "kazi 1", visit: "Tembelea",
    buy: "Nunua", backToShelf: "Rudi ghalani", by: "na",
    sampleShelf: "Ghala la sampuli", sampleNote: "Kazi za sampuli kwa muundo. Wasanii halisi huonekana hapa.",
    tryLater: "Jaribu tena baada ya dakika moja.", noConn: "Hakuna mtandao. Jaribu tena.",
  },
};
let lang = localStorage.getItem("art.gallang") || "en";
let MOCK = false;
const STR = Till.mergeStr(Till.PAY_STR, FACE_STR);
const t = Till.makeT(STR, () => lang);

async function get(path) {
  let r;
  try {
    r = await fetch(`/api/art/${path}`, { headers: { Accept: "application/json" } });
  } catch {
    throw new Error(t("noConn"));
  }
  const d = await r.json().catch(() => null);
  if (!r.ok || !d || d.success === false) {
    throw Object.assign(new Error((d && d.error) || t("tryLater")), { status: r.status });
  }
  return d;
}

const SVGNS = "http://www.w3.org/2000/svg";
// A standing cover: the work's color, its initial, its kind. Built with
// elements only, never strings, so titles stay inert.
function coverArt(color, initial, kind) {
  const svg = document.createElementNS(SVGNS, "svg");
  svg.setAttribute("viewBox", "0 0 120 160");
  svg.setAttribute("aria-hidden", "true");
  const bg = document.createElementNS(SVGNS, "rect");
  bg.setAttribute("width", "120");
  bg.setAttribute("height", "160");
  bg.setAttribute("rx", "6");
  bg.setAttribute("fill", color);
  const edge = document.createElementNS(SVGNS, "rect");
  edge.setAttribute("x", "8");
  edge.setAttribute("width", "3");
  edge.setAttribute("height", "160");
  edge.setAttribute("fill", "rgba(255,255,255,.25)");
  const letter = document.createElementNS(SVGNS, "text");
  letter.setAttribute("x", "60");
  letter.setAttribute("y", "86");
  letter.setAttribute("text-anchor", "middle");
  letter.setAttribute("font-size", "44");
  letter.setAttribute("font-family", "Georgia, serif");
  letter.setAttribute("fill", "#fff");
  letter.textContent = initial;
  const word = document.createElementNS(SVGNS, "text");
  word.setAttribute("x", "60");
  word.setAttribute("y", "140");
  word.setAttribute("text-anchor", "middle");
  word.setAttribute("font-size", "11");
  word.setAttribute("font-family", "Georgia, serif");
  word.setAttribute("fill", "rgba(255,255,255,.8)");
  word.textContent = kind;
  svg.append(bg, edge, letter, word);
  return svg;
}

function shelfCard(s, w) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "shelf-card";
  const cover = document.createElement("span");
  cover.className = "shelf-cover";
  if (!MOCK && w.id && w.img) {
    const pic = document.createElement("img");
    pic.src = `/api/art/img/${encodeURIComponent(s.id)}/${encodeURIComponent(w.id)}`;
    pic.alt = "";
    pic.loading = "lazy";
    cover.append(pic);
  } else {
    cover.append(coverArt(w.cover || "#2a5a8f", (w.title || "?").slice(0, 1), w.kind || ""));
  }
  const name = document.createElement("span");
  name.className = "shelf-title";
  name.textContent = w.title;
  const sub = document.createElement("span");
  sub.className = "sub";
  sub.textContent = `${s.shop} · ${kesFmt(w.kes)}`;
  b.append(cover, name, sub);
  b.setAttribute("aria-label", `${w.title}, ${s.shop}. ${t("visit")}.`);
  b.addEventListener("click", () => showDetail(s, w));
  return b;
}

function showDetail(s, w) {
  $("view-gallery").hidden = true;
  $("view-detail").hidden = false;
  hideErr("det-err");
  const cover = $("det-cover");
  cover.replaceChildren();
  if (!MOCK && w.id && w.img) {
    const pic = document.createElement("img");
    pic.src = `/api/art/img/${encodeURIComponent(s.id)}/${encodeURIComponent(w.id)}`;
    pic.alt = "";
    cover.append(pic);
  } else {
    cover.append(coverArt(w.cover || "#2a5a8f", (w.title || "?").slice(0, 1), w.kind || ""));
  }
  $("det-title").textContent = w.title;
  $("det-artist").textContent = `${t("by")} ${s.shop}`;
  $("det-price").textContent = kesFmt(w.kes);
  $("det-fulfil").textContent = w.fulfil || "";
  $("det-blurb").textContent = w.blurb || "";
  $("det-blurb").hidden = !w.blurb;
  const buy = $("btn-buy");
  if (MOCK) {
    buy.hidden = true;
    $("det-note").hidden = false;
  } else {
    buy.hidden = false;
    $("det-note").hidden = true;
    buy.onclick = () => { window.location.href = s.payUrl || `/a/${s.id}`; };
  }
  toTop();
}

async function boot() {
  const applyLang = () => {
    Till.applyBase(lang, t);
    Till.paintPressed($("lang-en"), $("lang-sw"), lang);
    $("loading").textContent = t("loading");
  };
  Till.wireLangButtons($("lang-en"), $("lang-sw"), "art.gallang", (l) => { lang = l; applyLang(); boot(); });
  $("btn-detail-back").onclick = () => {
    $("view-detail").hidden = true;
    $("view-gallery").hidden = false;
    toTop();
  };
  applyLang();
  MOCK = /[?&]mock=1\b/.test(window.location.search) && Array.isArray(window.MockShelf);
  let studios = [];
  if (MOCK) {
    studios = window.MockShelf;
    $("sample-note").hidden = false;
  } else {
    try {
      studios = (await get("studios")).studios || [];
    } catch (e) {
      $("loading").hidden = true;
      const f = $("fatal");
      f.textContent = (e && e.message) || t("tryLater");
      f.hidden = false;
      return;
    }
  }
  $("loading").hidden = true;
  $("view-detail").hidden = true;
  $("view-gallery").hidden = false;
  const box = $("gal-list");
  box.replaceChildren();
  const shelf = document.createElement("div");
  shelf.className = "shelf-row";
  let count = 0;
  for (const s of studios) {
    for (const w of s.works || []) {
      shelf.append(shelfCard(s, w));
      count++;
    }
  }
  box.append(shelf);
  const plank = document.createElement("div");
  plank.className = "shelf-plank";
  plank.setAttribute("aria-hidden", "true");
  box.append(plank);
  if (!count) {
    $("gal-empty").textContent = t("galEmpty");
    $("gal-empty").hidden = false;
  } else {
    $("gal-empty").hidden = true;
  }
  toTop();
}

document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", boot) : boot();
