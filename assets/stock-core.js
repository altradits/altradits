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

  function cleanItem(raw, id) {
    const name = String(raw?.name ?? "").trim().slice(0, 60);
    if (!name) return null;
    const price = Math.max(0, Math.round(Number(raw.price) || 0));
    const stock = Math.max(0, Math.floor(Number(raw.stock) || 0));
    const itemId = String(id ?? raw.id ?? "").trim();
    return { id: itemId || `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, name, price, stock, code: String(raw.code ?? "").trim().slice(0, 64) };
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

  const lowState = (it) => (it.stock <= 0 ? "out" : it.stock <= LOW ? "low" : "ok");

  const stockValue = (list) => sanitize(list).reduce((sum, it) => sum + it.price * it.stock, 0);

  function setPrice(list, id, price) {
    const p = Math.max(0, Math.round(Number(price) || 0));
    return sanitize(list).map((it) => (it.id === id ? { ...it, price: p } : it));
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
      lines.push({ id, name: it.name, price: it.price, qty: q });
      total += it.price * q;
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
      name, phone: String(raw.phone ?? "").trim().slice(0, 20), item: String(raw.item ?? "").trim().slice(0, 60),
      amount: Math.max(0, Math.round(Number(raw.amount) || 0)), date, paid: raw.paid === true, createdAt: String(raw.createdAt || "") };
  }
  const sanitizeDeni = (list) => (Array.isArray(list) ? list.map((r) => cleanDeni(r)).filter(Boolean) : []);
  const owedToday = (list, today) => sanitizeDeni(list)
    .filter((r) => !r.paid && (!r.date || r.date <= today))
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
      itemId: String(raw.itemId || ""), name: String(raw.name || "").trim().slice(0, 60), total, payments, collected: raw.collected === true };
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

  return { LOW, cleanItem, sanitize, addItem, adjustStock, removeItem, lowState, stockValue,
    setPrice, basketTotal, applySale, findByCode,
    cleanDeni, sanitizeDeni, owedToday, markDeniPaid,
    cleanLayby, sanitizeLayby, laybyPaid, laybyRemaining, supplierDraft };
})();
