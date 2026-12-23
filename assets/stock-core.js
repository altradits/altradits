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
    return { id: itemId || `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, name, price, stock };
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

  return { LOW, cleanItem, sanitize, addItem, adjustStock, removeItem, lowState, stockValue };
})();
