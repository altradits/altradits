/* Mchoro gallery: the public directory of studios. Read-only: it lists
who sells, links each buyer page, and takes no input. Talks only to this
site's own API. */
"use strict";
const $ = Till.$;
const hideErr = Till.hideErr;
const toTop = Till.scrollTop;
const kesFmt = Till.kesFmt;

const FACE_STR = {
  en: {
    gallery: "Artists", galSub: "Storefronts on Mchoro. Pick an artist.",
    honest: "Mchoro holds no money. M-Pesa sales convert sats for a 1% rail fee. Sats sales go straight to the artist.",
    sellHere: "Sell your work here", loading: "Loading…",
    galEmpty: "No artists yet. Check back soon.",
    works: "works", work1: "1 work", visit: "Visit",
    tryLater: "Try again in a minute.", noConn: "No connection. Try again.",
  },
  sw: {
    gallery: "Wasanii", galSub: "Maduka ya Mchoro. Chagua msanii.",
    honest: "Mchoro haishiki pesa. Mauzo ya M-Pesa hubadilisha sats kwa ada ya asilimia 1. Mauzo ya sats huenda moja kwa moja kwa msanii.",
    sellHere: "Uza kazi yako hapa", loading: "Inapakia…",
    galEmpty: "Hakuna wasanii bado. Rudi tena hivi karibuni.",
    works: "kazi", work1: "kazi 1", visit: "Tembelea",
    tryLater: "Jaribu tena baada ya dakika moja.", noConn: "Hakuna mtandao. Jaribu tena.",
  },
};
let lang = localStorage.getItem("art.gallang") || "en";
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

function card(s) {
  const a = document.createElement("a");
  a.className = "btn ghost work";
  a.href = s.payUrl;
  const name = document.createElement("div");
  name.textContent = s.shop + (s.verified ? " ✓" : "");
  const bio = document.createElement("div");
  bio.className = "sub";
  bio.textContent = s.bio || "";
  const count = document.createElement("div");
  count.className = "sub";
  const n = Array.isArray(s.works) ? s.works.length : 0;
  count.textContent = n === 1 ? t("work1") : `${n} ${t("works")}`;
  a.append(name, bio, count);
  const shown = Array.isArray(s.works) ? s.works.find((w) => w && w.id && w.img) : null;
  if (shown) {
    const pic = document.createElement("img");
    pic.src = `/api/art/img/${encodeURIComponent(s.id)}/${encodeURIComponent(shown.id)}`;
    pic.alt = "";
    pic.loading = "lazy";
    a.append(pic);
  }
  a.setAttribute("aria-label", `${s.shop}. ${t("visit")}.`);
  return a;
}

async function boot() {
  const applyLang = () => {
    Till.applyBase(lang, t);
    Till.paintPressed($("lang-en"), $("lang-sw"), lang);
    $("loading").textContent = t("loading");
  };
  Till.wireLangButtons($("lang-en"), $("lang-sw"), "art.gallang", (l) => { lang = l; applyLang(); boot(); });
  applyLang();
  let studios = [];
  try {
    studios = (await get("studios")).studios || [];
  } catch (e) {
    $("loading").hidden = true;
    const f = $("fatal");
    f.textContent = (e && e.message) || t("tryLater");
    f.hidden = false;
    return;
  }
  $("loading").hidden = true;
  $("view-gallery").hidden = false;
  const box = $("gal-list");
  box.innerHTML = "";
  for (const s of studios) box.append(card(s));
  if (!studios.length) {
    $("gal-empty").textContent = t("galEmpty");
    $("gal-empty").hidden = false;
  }
  toTop();
}

document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", boot) : boot();
