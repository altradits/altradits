/* Stock book core for the Ndalashi till: the shop's item register.
   Pure list operations over { id, name, price, stock } records (price in
   whole KES). Storage belongs to the app (nd.items on the shop phone):
   the book lives on the device, no account, no server copy. A sale
   decrements stock and never below zero; low stock flags itself so the
   shelf never surprises the owner. Classic script, no imports: it sets
   window.StockBook. Node tests load the same file in a vm context. */
"use strict";
window.StockBook = (() => {
  const LOW = 2; // at or below this many left, stock flags as low

  function parseTiers(raw) {
    let entries = [];
    if (typeof raw === "string") {
      for (const part of raw.split(/[,;\n]+/)) {
        const m = part.trim().match(/^(\d+)\s*[:=@xX-]\s*(\d+(?:\.\d+)?)$/);
        if (m) entries.push({ minQty: Math.floor(Number(m[1])), price: Math.round(Number(m[2])) });
      }
    } else if (Array.isArray(raw)) {
      entries = raw.map((t) => ({
        minQty: Math.floor(Number(t?.minQty) || 0),
        price: Math.round(Number(t?.price) || 0),
      }));
    }
    const byQty = new Map();
    for (const e of entries) {
      if (Number.isFinite(e.minQty) && e.minQty >= 2 && Number.isFinite(e.price) && e.price >= 0) {
        byQty.set(e.minQty, e.price);
      }
    }
    return [...byQty.entries()]
      .sort((a, b) => a[0] - b[0])
      .slice(0, 8)
      .map(([minQty, price]) => ({ minQty, price }));
  }

  function formatTiers(tiers) {
    return parseTiers(tiers).map((t) => `${t.minQty}:${t.price}`).join(", ");
  }

  function cleanBom(raw, selfId) {
    if (!Array.isArray(raw)) return [];
    const byId = new Map();
    for (const r of raw) {
      const itemId = String(r?.itemId || "").trim().slice(0, 48);
      const qty = Math.floor(Number(r?.qty) || 0);
      if (!itemId || itemId === selfId || !(qty >= 1)) continue;
      byId.set(itemId, qty);
    }
    return [...byId.entries()].slice(0, 20).map(([itemId, qty]) => ({ itemId, qty }));
  }

  function cleanItem(raw, id) {
    const name = String(raw?.name ?? "").trim().slice(0, 60);
    if (!name) return null;
    const price = Math.max(0, Math.round(Number(raw.price) || 0));
    const stock = Math.max(0, Math.floor(Number(raw.stock) || 0));
    const itemId = String(id ?? raw.id ?? "").trim();
    const out = { id: itemId || `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, name, price, stock, reserved: Math.max(0, Math.floor(Number(raw.reserved) || 0)), code: String(raw.code ?? "").trim().slice(0, 64) };
    if (raw.reorderAt !== undefined && raw.reorderAt !== null && raw.reorderAt !== "") {
      const ra = Math.floor(Number(raw.reorderAt));
      if (Number.isFinite(ra) && ra >= 0) out.reorderAt = ra;
    }
    if (raw.reorderQty !== undefined && raw.reorderQty !== null && raw.reorderQty !== "") {
      const rq = Math.floor(Number(raw.reorderQty));
      if (Number.isFinite(rq) && rq > 0) out.reorderQty = rq;
    }
    if (typeof raw.unit === "string" && raw.unit.trim()) out.unit = raw.unit.trim().slice(0, 16);
    if (typeof raw.supplierId === "string" && raw.supplierId.trim()) out.supplierId = raw.supplierId.trim().slice(0, 40);
    if (raw.moq !== undefined && raw.moq !== null && raw.moq !== "") {
      const mq = Math.floor(Number(raw.moq));
      if (Number.isFinite(mq) && mq >= 2) out.moq = Math.min(100000, mq);
    }
    const tiers = parseTiers(raw.tiers);
    if (tiers.length) out.tiers = tiers;
    if (typeof raw.route === "string" && raw.route.trim()) out.route = raw.route.trim().slice(0, 40);
    if (typeof raw.batchNo === "string" && raw.batchNo.trim()) out.batchNo = raw.batchNo.trim().slice(0, 32);
    if (raw.isRaw === true) out.isRaw = true;
    const bom = cleanBom(raw.bom, out.id);
    if (bom.length) out.bom = bom;
    if (typeof raw.generic === "string" && raw.generic.trim()) out.generic = raw.generic.trim().slice(0, 60);
    if (typeof raw.expiry === "string") {
      const ex = raw.expiry.trim();
      if (/^\d{4}-\d{2}(?:-\d{2})?$/.test(ex)) out.expiry = ex;
    }
    if (raw.controlled === true) out.controlled = true;
    if (raw.durationMin !== undefined && raw.durationMin !== null && raw.durationMin !== "") {
      const dm = Math.floor(Number(raw.durationMin));
      if (Number.isFinite(dm) && dm >= 1) out.durationMin = Math.min(1440, dm);
    }
    if (typeof raw.projectCode === "string" && raw.projectCode.trim()) out.projectCode = raw.projectCode.trim().slice(0, 32);
    return out;
  }

  function sanitize(list) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (const raw of list) {
      const it = cleanItem(raw);
      if (!it || seen.has(it.id)) continue;
      seen.add(it.id);
      out.push(it);
    }
    return out;
  }

  const addItem = (list, raw, id) => {
    const it = cleanItem(raw, id);
    return it ? [...sanitize(list), it] : sanitize(list);
  };

  function adjustStock(list, id, delta) {
    const d = Math.trunc(Number(delta) || 0);
    return sanitize(list).map((it) => (it.id === id ? { ...it, stock: Math.max(0, it.stock + d) } : it));
  }

  const removeItem = (list, id) => sanitize(list).filter((it) => it.id !== id);
  // Reserved units sit off the shelf for lay-by: stock is what can still
  // be sold today, reserved is already promised. Collect consumes the
  // reservation; release puts it back on the shelf. Deni deducts from
  // stock at record time (the goods have left the shelf).
  function reserve(list, id, qty = 1) {
    const q = Math.max(1, Math.floor(Number(qty) || 0));
    return sanitize(list).map((it) => (it.id === id && it.stock >= q ? { ...it, stock: it.stock - q, reserved: it.reserved + q } : it));
  }
  function release(list, id, qty = 1) {
    const q = Math.max(0, Math.floor(Number(qty) || 0));
    return sanitize(list).map((it) => (it.id === id ? { ...it, stock: it.stock + Math.min(q, it.reserved), reserved: Math.max(0, it.reserved - q) } : it));
  }
  const unreserve = (list, id, qty = 1) => {
    const q = Math.max(0, Math.floor(Number(qty) || 0));
    return sanitize(list).map((it) => (it.id === id ? { ...it, reserved: Math.max(0, it.reserved - q) } : it));
  };
  const deduct = (list, id, qty = 1) => {
    const q = Math.max(0, Math.floor(Number(qty) || 0));
    return sanitize(list).map((it) => (it.id === id ? { ...it, stock: Math.max(0, it.stock - q) } : it));
  };

  const reorderLimit = (it) => (Number.isInteger(it?.reorderAt) && it.reorderAt >= 0 ? it.reorderAt : LOW);
  const lowState = (it) => (it.stock <= 0 ? "out" : it.stock <= reorderLimit(it) ? "low" : "ok");
  const lowItems = (list) => sanitize(list).filter((it) => lowState(it) !== "ok");

  function setReorder(list, id, reorderAt, reorderQty) {
    const ra = reorderAt === "" || reorderAt === null || reorderAt === undefined ? undefined : Math.max(0, Math.floor(Number(reorderAt) || 0));
    const rq = reorderQty === "" || reorderQty === null || reorderQty === undefined ? undefined : Math.max(0, Math.floor(Number(reorderQty) || 0));
    return sanitize(list).map((it) => {
      if (it.id !== id) return it;
      const next = { ...it };
      if (ra !== undefined) next.reorderAt = ra; else delete next.reorderAt;
      if (rq && rq > 0) next.reorderQty = rq; else delete next.reorderQty;
      return next;
    });
  }

  const stockValue = (list) => sanitize(list).reduce((sum, it) => sum + it.price * (it.stock + it.reserved), 0);

  function setPrice(list, id, price) {
    const p = Math.max(0, Math.round(Number(price) || 0));
    return sanitize(list).map((it) => (it.id === id ? { ...it, price: p } : it));
  }

  const minOrderQty = (it) => (Number.isInteger(it?.moq) && it.moq >= 2 ? it.moq : 1);

  function unitPriceForQty(it, qty) {
    const base = Math.max(0, Math.round(Number(it?.price) || 0));
    const q = Math.max(1, Math.floor(Number(qty) || 0));
    const tiers = parseTiers(it?.tiers);
    let applied = null;
    for (const t of tiers) {
      if (q >= t.minQty) applied = t;
    }
    return { price: applied ? applied.price : base, tier: applied };
  }

  function quoteB2bOrder(list, itemIdOrName, qty) {
    const q = Math.max(1, Math.floor(Number(qty) || 0));
    const clean = sanitize(list);
    const key = String(itemIdOrName || "").trim();
    const keyLow = key.toLowerCase();
    const item = clean.find((it) => it.id === key) || clean.find((it) => it.name.toLowerCase() === keyLow) || null;
    if (!item) return null;
    const moq = minOrderQty(item);
    const priced = unitPriceForQty(item, q);
    return {
      item,
      qty: q,
      moq,
      belowMoq: q < moq,
      unitPrice: priced.price,
      tier: priced.tier,
      totalKes: priced.price * q,
    };
  }

  function setBom(list, finishedId, bomEntries) {
    return sanitize(list).map((it) => {
      if (it.id !== finishedId) return it;
      const next = { ...it };
      const cleaned = cleanBom(bomEntries, finishedId);
      if (cleaned.length) next.bom = cleaned;
      else delete next.bom;
      return next;
    });
  }

  function applyProductionBatch(list, finishedId, batchQty, batchNo, opts) {
    const clean = sanitize(list);
    const q = Math.max(0, Math.floor(Number(batchQty) || 0));
    const target = clean.find((it) => it.id === finishedId);
    if (!target || !(q >= 1)) return { ok: false, items: clean, shortages: [], depleted: [], lowRawItems: [] };
    const byId = new Map(clean.map((it) => [it.id, it]));
    const bom = Array.isArray(target.bom) ? target.bom : [];
    const shortages = [];
    const needMap = new Map();
    for (const ing of bom) {
      const rawIt = byId.get(ing.itemId);
      const need = ing.qty * q;
      const have = rawIt ? rawIt.stock : 0;
      if (have < need) {
        shortages.push({ itemId: ing.itemId, name: rawIt ? rawIt.name : ing.itemId, need, have });
      }
      needMap.set(ing.itemId, need);
    }
    if (shortages.length && !opts?.allowShortage) {
      return { ok: false, items: clean, shortages, depleted: [], lowRawItems: [] };
    }
    const cleanBatch = String(batchNo || "").trim().slice(0, 32);
    const depleted = [];
    const lowRawItems = [];
    const next = clean.map((it) => {
      if (it.id === finishedId) {
        const up = { ...it, stock: it.stock + q };
        if (cleanBatch) up.batchNo = cleanBatch;
        return up;
      }
      if (needMap.has(it.id)) {
        const used = needMap.get(it.id);
        const up = { ...it, stock: Math.max(0, it.stock - used) };
        depleted.push({ itemId: it.id, name: it.name, used, remaining: up.stock });
        if (lowState(up) !== "ok") lowRawItems.push(up);
        return up;
      }
      return it;
    });
    return {
      ok: true,
      items: next,
      produced: { itemId: target.id, name: target.name, qty: q, batchNo: cleanBatch },
      depleted,
      shortages,
      lowRawItems,
    };
  }

  // A basket is { itemId: qty }. Totals name the lines; a sale takes the
  // counted quantities off the shelf, floored at zero, only when called
  // (the app calls it when the payment lands, never before).
  function basketTotal(list, basket) {
    const byId = new Map(sanitize(list).map((it) => [it.id, it]));
    const lines = []; let total = 0;
    for (const [id, qty] of Object.entries(basket || {})) {
      const it = byId.get(id); const q = Math.max(0, Math.floor(Number(qty) || 0));
      if (!it || !q) continue;
      const priced = unitPriceForQty(it, q);
      lines.push({ id, name: it.name, price: priced.price, qty: q });
      total += priced.price * q;
    }
    return { lines, total };
  }

  function applySale(list, basket) {
    const dec = new Map(basketTotal(list, basket).lines.map((l) => [l.id, l.qty]));
    return sanitize(list).map((it) => (dec.has(it.id) ? { ...it, stock: Math.max(0, it.stock - dec.get(it.id)) } : it));
  }

  const findByCode = (list, code) => sanitize(list).find((it) => it.code && it.code === String(code || "").trim()) || null;

  // Deni (credit): who owes the shop what, by when. Records only; the
  // shop holds any money its customers hand over, never this book.
  function cleanDeni(raw, id) {
    const name = String(raw?.name ?? "").trim().slice(0, 60);
    if (!name) return null;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(raw.date || "")) ? String(raw.date) : "";
    return { id: String(id ?? raw.id ?? "").trim() || `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
      itemId: String(raw.itemId || ""), qty: Math.max(0, Math.floor(Number(raw.qty) || 0)),
      unitPrice: Math.max(0, Math.round(Number(raw.unitPrice) || 0)), voided: raw.voided === true,
      name, phone: String(raw.phone ?? "").trim().slice(0, 20), item: String(raw.item ?? "").trim().slice(0, 60),
      amount: Math.max(0, Math.round(Number(raw.amount) || 0)), date, paid: raw.paid === true, createdAt: String(raw.createdAt || "") };
  }
  const sanitizeDeni = (list) => (Array.isArray(list) ? list.map((r) => cleanDeni(r)).filter(Boolean) : []);
  const owedToday = (list, today) => sanitizeDeni(list)
    .filter((r) => !r.paid && !r.voided && (!r.date || r.date <= today))
    .sort((a, b) => String(a.date || "9999-99-99").localeCompare(String(b.date || "9999-99-99")));
  const markDeniPaid = (list, id) => sanitizeDeni(list).map((r) => (r.id === id ? { ...r, paid: true } : r));

  // Lay-by: reserve an item, pay for it in parts, collect at completion.
  // Records only: deposits sit in the shop's own till, never in the app.
  function cleanLayby(raw, id) {
    const total = Math.max(0, Math.round(Number(raw?.total) || 0));
    if (!total) return null;
    const payments = (Array.isArray(raw.payments) ? raw.payments : [])
      .map((p) => ({ amount: Math.max(0, Math.round(Number(p?.amount) || 0)), at: String(p?.at || "") }))
      .filter((p) => p.amount > 0);
    return { id: String(id ?? raw.id ?? "").trim() || `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
      itemId: String(raw.itemId || ""), name: String(raw.name || "").trim().slice(0, 60), total, payments,
      collected: raw.collected === true, reservedQty: Math.max(0, Math.floor(Number(raw.reservedQty) || 0)), released: raw.released === true };
  }
  const sanitizeLayby = (list) => (Array.isArray(list) ? list.map((r) => cleanLayby(r)).filter(Boolean) : []);
  const laybyPaid = (r) => (r.payments || []).reduce((sum, p) => sum + p.amount, 0);
  const laybyRemaining = (r) => Math.max(0, r.total - laybyPaid(r));

  // Supplier order draft from the low shelf: the text the shop sends its
  // supplier. The app never pays the supplier; it records what arrived.
  function supplierDraft(list) {
    const lines = sanitize(list).filter((it) => lowState(it) !== "ok");
    return { lines: lines.map((it) => ({ id: it.id, name: it.name, stock: it.stock })),
      text: lines.map((it) => `${it.name} (stock ${it.stock})`).join("\n") };
  }

  function ymToMonths(ym) {
    const m = String(ym || "").trim().match(/^(\d{4})-(\d{2})/);
    if (!m) return null;
    const y = Number(m[1]), mo = Number(m[2]);
    if (!(mo >= 1 && mo <= 12)) return null;
    return y * 12 + (mo - 1);
  }

  function expiryState(it, refYm) {
    const expM = ymToMonths(it?.expiry);
    if (expM === null) return "none";
    const nowM = ymToMonths(refYm || new Date().toISOString().slice(0, 7));
    if (nowM === null) return "ok";
    if (expM < nowM) return "expired";
    if (expM <= nowM + 3) return "soon";
    return "ok";
  }

  function expiringItems(list, refYm) {
    return sanitize(list)
      .filter((it) => {
        const st = expiryState(it, refYm);
        return st === "expired" || st === "soon";
      })
      .sort((a, b) => String(a.expiry || "9999-99").localeCompare(String(b.expiry || "9999-99")));
  }

  function matchesSearch(it, rawQuery) {
    const q = String(rawQuery || "").trim().toLowerCase();
    if (!q) return true;
    return Boolean(
      String(it?.name || "").toLowerCase().includes(q)
      || (it?.code && String(it.code).toLowerCase().includes(q))
      || (it?.generic && String(it.generic).toLowerCase().includes(q))
      || (it?.batchNo && String(it.batchNo).toLowerCase().includes(q))
      || (it?.route && String(it.route).toLowerCase().includes(q))
      || (it?.projectCode && String(it.projectCode).toLowerCase().includes(q))
    );
  }

  function calcCommission(totalKes, pct) {
    const amt = Math.max(0, Math.round(Number(totalKes) || 0));
    const p = Math.max(0, Math.min(100, Number(pct) || 0));
    return Math.round((amt * p) / 100);
  }

  return { LOW, cleanItem, sanitize, addItem, adjustStock, removeItem, lowState, lowItems, reorderLimit, setReorder, stockValue,
    setPrice, parseTiers, formatTiers, minOrderQty, unitPriceForQty, quoteB2bOrder, setBom, applyProductionBatch,
    expiryState, expiringItems, matchesSearch, calcCommission,
    basketTotal, applySale, findByCode,
    cleanDeni, sanitizeDeni, owedToday, markDeniPaid,
    cleanLayby, sanitizeLayby, reserve, release, unreserve, deduct, laybyPaid, laybyRemaining, supplierDraft };
})();
