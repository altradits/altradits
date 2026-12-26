// Headless browser verification for Ndalashi Bitcoin POS:
// verifies Pick -> Buy -> Pay -> Paid, silent Spark wallet flow, stock
// decrement, recovery backup reminder, and never-scroll phone layouts
// at 390x844 and 390x560. Skips cleanly if Chrome is unavailable.
// Run: node --test test/ndalashi-browser.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), "..");

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || null;
}

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};

const STUB_SPARK = `
let stored = false;
let invoiceCounter = 0;
let pollCount = 0;
let balSats = 2450;
let claimedLn = "";
const txs = [
  { id: "tx1", kind: "RECV", status: "COMPLETE", amount_sat: 1850, fee_sat: 0, created_at_unix: 1766590000, note: "Counter sale" },
  { id: "tx2", kind: "SEND", status: "COMPLETE", amount_sat: -400, fee_sat: 2, created_at_unix: 1766593600, note: "Supplier" },
];
const WORDS = "abandon ability able about above absent absorb abstract absurd abuse access accident";
let activeWords = WORDS;
export function hasStoredWallet() { return stored || localStorage.getItem("ye-spark-wallet") === "stub"; }
export function hasPinWallet() { return false; }
export async function createWallet() { stored = true; activeWords = WORDS; localStorage.setItem("ye-spark-wallet", "stub"); return { mnemonic: WORDS }; }
export async function openStoredWallet() { if (!hasStoredWallet()) throw new Error("none"); return {}; }
export async function unlockWithPin() { return {}; }
export async function recoveryWords() { return activeWords; }
export async function sparkAddress() {
  return activeWords === WORDS
    ? "spark1pgssxhlrcwvapfhk2kwzvugx6030qhpj2n9htxt52l0lx74f96yvzzqrje43p9"
    : "spark1pgssxwrongwallet0000000000000000000000000000000000000000000000";
}
export function forgetWallet() {
  stored = false;
  localStorage.removeItem("ye-spark-wallet");
  localStorage.removeItem("ye-spark-lnname");
}
export async function restoreWallet(text) {
  const parts = String(text || "").trim().toLowerCase().split(/\\s+/).filter(Boolean);
  if (parts.length !== 12 && parts.length !== 24) throw new Error("Recovery words must be 12 or 24 words.");
  activeWords = parts.join(" ");
  stored = true;
  localStorage.setItem("ye-spark-wallet", "stub");
  return { mnemonic: activeWords };
}
export function claimedLnName() { return claimedLn || localStorage.getItem("ye-spark-lnname") || ""; }
export async function registerLightningAddress(name) {
  const res = await fetch("/api/lnaddr/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, pubkey: "02" + "a".repeat(64) }),
  });
  const d = await res.json();
  if (!res.ok) throw new Error(d.error || "failed");
  claimedLn = d.name;
  localStorage.setItem("ye-spark-lnname", d.name);
  return d.address;
}
export async function balanceSats() { return balSats; }
export async function activityItems() { return txs.slice(); }
export async function createInvoice(sats, memo) {
  invoiceCounter++;
  pollCount = 0;
  return { id: "inv_" + invoiceCounter, invoice: "lnbc" + Number(sats) + "0n1pstubtestinvoice0000000000000000000000000000000" };
}
export async function invoiceStatus() {
  pollCount++;
  return pollCount >= 2 ? "paid" : "pending";
}
export async function previewLightning(inv, sats) { return { amount_sat: Number(sats), fee_sat: 3 }; }
export async function payLightning(inv) {
  balSats = Math.max(0, balSats - 500);
  txs.unshift({ id: "tx_sent_" + Date.now(), kind: "SEND", status: "COMPLETE", amount_sat: -500, fee_sat: 3, created_at_unix: Math.floor(Date.now() / 1000), note: "Paid invoice" });
  return { amount_sat: 500, fee_sat: 3, status: "COMPLETE" };
}
export function rememberSparkAmount() {}
export async function previewSparkTransfer() { return { amount_sat: 100, fee_sat: 0 }; }
export async function sendSparkTransfer() { return { amount_sat: 100, fee_sat: 0, status: "COMPLETE" }; }
export async function resolveLightningAddress(addr, sats) { return "lnbc" + Number(sats) + "0n1pstublnaddrinvoice00000000000000000000000000"; }
`;

function startTestServer() {
  let publishedShop = null;
  let publishedKey = "";
  let opsCfg = null;
  const opsEvents = [];
  const restockOrders = [];
  let brandRec = { brandId: "br_test", brandName: "", industry: "retail", hqLnName: "othisfishrumours", royaltyBps: 0, allowPriceOverride: true, masterCatalog: [], branches: [] };
  const brandTransfers = [];
  const brandRoyalties = [];
  const remoteOrders = [];

  const srv = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (req.method === "POST" && url.pathname === "/api/lnaddr/register") {
      let raw = "";
      req.on("data", (c) => { raw += c; });
      req.on("end", () => {
        const body = JSON.parse(raw || "{}");
        const name = String(body.name || "shop").toLowerCase();
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ name, address: `${name}@altradits.com`, pubkey: body.pubkey, created: true }));
      });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/ndalashi/wallet-quote") {
      let raw = "";
      req.on("data", (c) => { raw += c; });
      req.on("end", () => {
        const body = JSON.parse(raw || "{}");
        const kes = Math.round(Number(body.amount) || 0);
        const sats = Math.max(1, Math.round(kes * 15.4));
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ success: true, kes, sats, rate: 6493500 }));
      });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/ndalashi/till-invoice") {
      let raw = "";
      req.on("data", (c) => { raw += c; });
      req.on("end", () => {
        const body = JSON.parse(raw || "{}");
        const kes = Math.round(Number(body.amount) || 0);
        const sats = Math.max(1, Math.round(kes * 15.4));
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({
          success: true,
          id: "ti_staff_1",
          invoice: `lnbc${sats}0n1pstubstaffinvoice000000000000000000000000000000`,
          kes,
          sats,
          rate: 6493500,
        }));
      });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/ndalashi/till-invoice/ti_staff_1") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ success: true, status: "paid" }));
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/ndalashi/ops/config") {
      let raw = "";
      req.on("data", (c) => { raw += c; });
      req.on("end", () => {
        const body = JSON.parse(raw || "{}");
        opsCfg = { ...body, branchId: body.branchId || "loc_test_branch_1" };
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ success: true, config: opsCfg }));
      });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/ndalashi/ops/event") {
      let raw = "";
      req.on("data", (c) => { raw += c; });
      req.on("end", () => {
        const body = JSON.parse(raw || "{}");
        if (body.event) opsEvents.unshift(body.event);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ success: true, ok: true }));
      });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/ndalashi/ops/roster") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ success: true, ...(opsCfg || { industry: "retail", branchName: "Main Branch", roster: [] }) }));
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/ndalashi/ops/dashboard") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ success: true, config: opsCfg, events: opsEvents }));
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/ndalashi/restock/request") {
      let raw = "";
      req.on("data", (c) => { raw += c; });
      req.on("end", () => {
        const body = JSON.parse(raw || "{}");
        const po = {
          id: `po_test_${restockOrders.length + 1}`,
          receiptNo: "PO-261225-A1B2C3",
          buyerShopName: body.buyerShopName || "Othis Fish Rumours",
          buyerTown: body.buyerTown || "Kasarani",
          itemId: body.itemId || "",
          itemName: body.itemName || "",
          currentStock: body.currentStock || 0,
          reorderAt: body.reorderAt || 2,
          qty: Number(body.qty) || 10,
          supplierName: body.supplierName || "",
          supplierEmail: body.supplierEmail || "",
          supplierLnName: body.supplierLnName || "",
          status: "requested",
          totalKes: 0,
          sats: 0,
          invoiceId: "",
          invoicePr: "",
          emailed: Boolean(body.supplierEmail),
        };
        restockOrders.unshift(po);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ success: true, order: po }));
      });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/ndalashi/restock/list") {
      const role = url.searchParams.get("role") || "buyer";
      const lnName = (url.searchParams.get("lnName") || "").toLowerCase();
      const list = role === "supplier"
        ? restockOrders.filter((p) => p.supplierLnName === lnName)
        : restockOrders;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ success: true, orders: list }));
      return;
    }
    const poM = req.method === "POST" && url.pathname.match(/^\/api\/ndalashi\/restock\/([^/]+)\/(accept|decline|dispatch|deliver)$/);
    if (poM) {
      let raw = "";
      req.on("data", (c) => { raw += c; });
      req.on("end", () => {
        const body = JSON.parse(raw || "{}");
        const po = restockOrders.find((p) => p.id === poM[1]);
        if (!po) { res.writeHead(404).end("{}"); return; }
        if (poM[2] === "accept") {
          po.status = "invoiced";
          po.totalKes = Math.round(Number(body.totalKes) || 0);
          po.sats = Math.round(po.totalKes * 15.4);
          po.invoiceId = "inv_po_1";
          po.invoicePr = `lnbc${po.sats}0n1pstubpoinvoice0000000000000000000000000000000`;
        } else if (poM[2] === "dispatch") {
          if (po.status !== "paid") { res.writeHead(409).end(JSON.stringify({ success: false, error: "Unpaid" })); return; }
          po.status = "dispatched";
          po.routeZone = body.routeZone || "";
          po.batchNo = body.batchNo || "";
        } else if (poM[2] === "deliver") {
          if (po.status !== "paid" && po.status !== "dispatched") { res.writeHead(409).end(JSON.stringify({ success: false, error: "Unpaid" })); return; }
          po.status = "delivered";
        } else if (poM[2] === "decline") {
          po.status = "declined";
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ success: true, order: po }));
      });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/ndalashi/supply/batch") {
      let raw = "";
      req.on("data", (c) => { raw += c; });
      req.on("end", () => {
        const body = JSON.parse(raw || "{}");
        const bat = {
          id: `bat_test_${Date.now().toString(36)}`,
          itemId: body.itemId || "",
          itemName: body.itemName || "",
          qty: Number(body.qty) || 1,
          batchNo: body.batchNo || "LOT-TEST",
          depleted: Array.isArray(body.depleted) ? body.depleted : [],
          at: new Date().toISOString(),
        };
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ success: true, batch: bat, batches: [bat] }));
      });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/ndalashi/supply/batches") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ success: true, batches: [] }));
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/ndalashi/service/ticket") {
      let raw = "";
      req.on("data", (c) => { raw += c; });
      req.on("end", () => {
        const body = JSON.parse(raw || "{}");
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ success: true, ticket: { ...body, id: body.id || "svc_test_1" }, tickets: [{ ...body, id: body.id || "svc_test_1" }] }));
      });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/ndalashi/service/tickets") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ success: true, tickets: [] }));
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/ndalashi/test-settle-po") {
      for (const po of restockOrders) {
        if (po.status === "invoiced") po.status = "paid";
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ success: true }));
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/ndalashi/brand/save") {
      let raw = "";
      req.on("data", (c) => { raw += c; });
      req.on("end", () => {
        const body = JSON.parse(raw || "{}");
        brandRec = { ...brandRec, ...body, branches: brandRec.branches };
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ success: true, brand: brandRec }));
      });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/ndalashi/brand/branch") {
      let raw = "";
      req.on("data", (c) => { raw += c; });
      req.on("end", () => {
        const body = JSON.parse(raw || "{}");
        const branch = {
          branchId: `loc_br_${brandRec.branches.length + 1}`,
          name: body.name,
          town: body.town || "",
          industry: body.industry || brandRec.industry || "retail",
          ownership: body.ownership === "franchisee" ? "franchisee" : "company",
          royaltyBps: body.ownership === "franchisee" ? (Number(body.royaltyBps) || brandRec.royaltyBps || 0) : 0,
          allowPriceOverride: body.allowPriceOverride !== false,
          active: true,
        };
        brandRec.branches.push(branch);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ success: true, branch, brand: brandRec }));
      });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/ndalashi/brand/transfer") {
      let raw = "";
      req.on("data", (c) => { raw += c; });
      req.on("end", () => {
        const body = JSON.parse(raw || "{}");
        const nameOf = (id) => (brandRec.branches.find((b) => b.branchId === id) || {}).name || id;
        const transfer = {
          id: `tr_test_${brandTransfers.length + 1}`,
          fromBranchId: body.fromBranchId,
          fromBranchName: nameOf(body.fromBranchId),
          toBranchId: body.toBranchId,
          toBranchName: nameOf(body.toBranchId),
          itemName: body.itemName,
          qty: Number(body.qty) || 1,
          at: new Date().toISOString(),
        };
        brandTransfers.unshift(transfer);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ success: true, transfer, transfers: brandTransfers }));
      });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/ndalashi/brand/royalty-invoice") {
      let raw = "";
      req.on("data", (c) => { raw += c; });
      req.on("end", () => {
        const body = JSON.parse(raw || "{}");
        const b = brandRec.branches.find((x) => x.branchId === body.branchId);
        const kes = Math.max(1, Math.round(Number(body.royaltyKes) || 50));
        const sats = Math.round(kes * 15.4);
        const royalty = {
          id: `roy_test_${brandRoyalties.length + 1}`,
          branchId: body.branchId,
          branchName: b ? b.name : body.branchId,
          royaltyBps: Number(body.royaltyBps) || 500,
          royaltyKes: kes,
          sats,
          hqAddress: `${body.hqLnName || "othisfishrumours"}@altradits.com`,
          invoiceId: "inv_roy_1",
          invoicePr: `lnbc${sats}0n1pstubroyalty000000000000000000000000000000000`,
          status: "invoiced",
        };
        brandRoyalties.unshift(royalty);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ success: true, royalty, royalties: brandRoyalties }));
      });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/ndalashi/brand/summary") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ success: true, brand: brandRec, branchStats: [], transfers: brandTransfers, royalties: brandRoyalties }));
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/ndalashi/publish") {
      let raw = "";
      req.on("data", (c) => { raw += c; });
      req.on("end", () => {
        const body = JSON.parse(raw || "{}");
        publishedKey = String(req.headers["x-ndalashi-auth"] || "");
        publishedShop = {
          tillId: "ndssparktest1",
          name: body.name,
          town: body.town || "",
          riderFee: body.riderFee || 0,
          sparkAddress: body.sparkAddress || "",
          lightningAddress: body.lightningAddress || "",
          catalog: body.catalog || [],
        };
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ success: true, shop: publishedShop }));
      });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/ndalashi/unpublish") {
      publishedShop = null;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ success: true }));
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/ndalashi/order") {
      let raw = "";
      req.on("data", (c) => { raw += c; });
      req.on("end", () => {
        const body = JSON.parse(raw || "{}");
        const order = {
          id: "no_e2e_1",
          tillId: publishedShop ? publishedShop.tillId : body.tillId,
          items: [{ name: "Unga 2kg", price: 120, qty: 2 }],
          totalKes: 240,
          fulfilment: body.fulfilment || "pickup",
          customerName: body.customerName || "Wanjiku",
          customerPhone: body.customerPhone || "0711000001",
          note: body.note || "",
          status: "accepted",
          pickupCode: "B9X4K2",
          receiptNo: "ALT-261225-B9X4K2",
          shopName: "Othis Fish Rumours",
          shopTown: "Kasarani",
          lightningAddress: "othisfishrumours@altradits.com",
          payerAddress: body.payerAddress || "wanjiku@altradits.com",
          sats: Math.round((body.items || []).reduce((s, it) => s + (it.qty || 1) * 120, 0) * 15.4),
          invoiceId: "inv_srv_1",
          invoicePr: "lnbc36960n1pstuborder00000000000000000000000000000000",
          paidAt: "",
        };
        remoteOrders.unshift(order);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ success: true, order }));
      });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/ndalashi/test-settle") {
      for (const o of remoteOrders) {
        if (o.status === "accepted") {
          o.status = "paid";
          o.paidAt = new Date().toISOString();
        }
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ success: true }));
      return;
    }
    const demoShops = [
      {
        tillId: "nds_pharma_1",
        name: "GoodLife Pharmacy",
        town: "Nairobi",
        industry: "pharmacy",
        brandName: "GoodLife",
        riderFee: 150,
        lightningAddress: "goodlife@altradits.com",
        instantPay: true,
        completedOrders: 14,
        catalog: [
          { name: "Panadol Extra", price: 150, avail: "in", generic: "Paracetamol 500mg", controlled: true },
          { name: "Vitamin C", price: 250, avail: "in" },
        ],
      },
      {
        tillId: "nds_wh_1",
        name: "Pembe Wholesale",
        town: "Nakuru",
        industry: "wholesaler",
        brandName: "Pembe Group",
        riderFee: 0,
        lightningAddress: "pembe@altradits.com",
        instantPay: true,
        completedOrders: 6,
        catalog: [
          { name: "Flour Bale", price: 2000, avail: "in", moq: 5, tiers: [{ minQty: 10, price: 1800 }] },
        ],
      },
      {
        tillId: "nds_salon_1",
        name: "Zuri Salon & Spa",
        town: "Kisumu",
        industry: "salon",
        brandName: "",
        riderFee: 0,
        lightningAddress: "zurisalon@altradits.com",
        instantPay: true,
        completedOrders: 0,
        catalog: [
          { name: "Knotless Braids", price: 3000, avail: "in", durationMin: 90 },
        ],
      },
    ];
    if (req.method === "GET" && url.pathname === "/api/ndalashi/shops") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ success: true, shops: demoShops }));
      return;
    }
    const shopM = req.method === "GET" && url.pathname.match(/^\/api\/ndalashi\/shop\/([^/]+)$/);
    if (shopM) {
      const hit = demoShops.find((s) => s.tillId === shopM[1]);
      res.writeHead(hit ? 200 : 404, { "Content-Type": "application/json" });
      res.end(JSON.stringify(hit ? { success: true, shop: hit } : { success: false, error: "Not found" }));
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/ndalashi/orders") {
      const auth = String(req.headers["x-ndalashi-auth"] || "");
      if (!publishedKey || auth !== publishedKey) {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ success: false, error: "Forbidden" }));
        return;
      }
      const paidOnly = url.searchParams.get("paidOnly") === "1";
      const list = paidOnly
        ? remoteOrders.filter((o) => ["paid", "ready", "out", "done"].includes(o.status))
        : remoteOrders;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ success: true, orders: list }));
      return;
    }
    const actM = req.method === "POST" && url.pathname.match(/^\/api\/ndalashi\/order\/([^/]+)\/(accept|decline|release|paid|advance|invoice)$/);
    if (actM) {
      let raw = "";
      req.on("data", (c) => { raw += c; });
      req.on("end", () => {
        const body = JSON.parse(raw || "{}");
        const o = remoteOrders.find((x) => x.id === actM[1]);
        if (!o) { res.writeHead(404).end("{}"); return; }
        const act = actM[2];
        if (act === "accept") { o.status = "accepted"; o.sats = Math.round(o.totalKes * 15.4); }
        else if (act === "invoice") { o.invoiceId = body.invoiceId; o.invoicePr = body.invoicePr; }
        else if (act === "paid") {
          if (!o.invoiceId || body.invoiceId !== o.invoiceId) {
            res.writeHead(409, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ success: false, error: "Order can only be settled by its paid invoice." }));
            return;
          }
          o.status = "paid";
        }
        else if (act === "advance") { o.status = o.status === "paid" ? "ready" : "done"; }
        else if (act === "decline") { o.status = "declined"; }
        else if (act === "release") { o.status = "released"; }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ success: true, order: o }));
      });
      return;
    }
    if (url.pathname === "/selfcustody/assets/spark-wallet.js") {
      res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" });
      res.end(STUB_SPARK);
      return;
    }
    let rel = url.pathname === "/ndalashi" || url.pathname === "/ndalashi/" ? "/ndalashi/index.html" : url.pathname;
    const full = path.join(ROOT, rel);
    if (!full.startsWith(ROOT) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
      res.writeHead(404).end("Not found");
      return;
    }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(full)] || "application/octet-stream" });
    fs.createReadStream(full).pipe(res);
  });
  return new Promise((resolve, reject) => {
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => resolve({ srv, port: srv.address().port }));
  });
}

async function connectCdp(chromePath) {
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), "ndalashi-chrome-"));
  const proc = spawn(chromePath, [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    "--remote-debugging-port=0",
    `--user-data-dir=${userDir}`,
    "about:blank",
  ], { stdio: ["ignore", "pipe", "pipe"] });

  const cleanupProc = () => {
    try { proc.kill("SIGKILL"); } catch {}
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {}
  };
  let ws;
  try {
    const wsUrl = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Chrome DevTools did not start")), 10000);
      let buf = "";
      const onData = (chunk) => {
        buf += String(chunk);
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) { clearTimeout(timer); resolve(m[1]); }
      };
      proc.stderr.on("data", onData);
      proc.stdout.on("data", onData);
      proc.once("exit", (code) => { clearTimeout(timer); reject(new Error(`Chrome exited (${code})`)); });
    });

    const infoUrl = wsUrl.replace(/^ws:/, "http:").replace(/\/devtools\/browser\/.*$/, "/json/list");
    const pages = await (await fetch(infoUrl)).json();
    const pageTarget = pages.find((p) => p.type === "page") || pages[0];
    ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  } catch (e) {
    try { ws?.close(); } catch {}
    cleanupProc();
    throw e;
  }

  let seq = 0;
  const pending = new Map();
  const errors = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method === "Runtime.exceptionThrown") {
      errors.push(msg.params?.exceptionDetails?.text || "Runtime exception");
    } else if (msg.method === "Log.entryAdded" && msg.params?.entry?.level === "error") {
      errors.push(msg.params.entry.text || "Console error");
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evalJs = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result?.value;
  };
  const close = async () => {
    try { ws.close(); } catch {}
    cleanupProc();
  };
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Log.enable");
  return { send, evalJs, errors, close };
}

test("Ndalashi POS browser flow and phone layouts (390x844 and 390x560)", async (t) => {
  const chrome = findChrome();
  if (!chrome || typeof WebSocket !== "function") {
    t.skip("Chrome or WebSocket unavailable in this environment");
    return;
  }
  let server, cdp;
  try {
    server = await startTestServer();
    cdp = await connectCdp(chrome);
  } catch (e) {
    if (server) { server.srv.closeAllConnections?.(); server.srv.close(); }
    t.skip(`Browser harness skipped: ${e.message}`);
    return;
  }
  const shotsDir = process.env.NDALASHI_SHOTS_DIR || "";
  const snap = async (name) => {
    if (!shotsDir) return;
    fs.mkdirSync(shotsDir, { recursive: true });
    const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(shotsDir, `${name}.png`), Buffer.from(data, "base64"));
  };
  const waitFor = async (expr, ms = 12000) => {
    const end = Date.now() + ms;
    let lastErr = null;
    while (Date.now() < end) {
      try {
        if (await cdp.evalJs(expr)) return;
        lastErr = null;
      } catch (e) {
        lastErr = e;
      }
      await new Promise((r) => setTimeout(r, 120));
    }
    throw new Error(`Timed out waiting for: ${expr}${lastErr ? ` (${lastErr.message})` : ""}`);
  };

  try {
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${server.port}/ndalashi/` });
    await waitFor(`document.getElementById("cat-empty")?.hidden === false`);
    await snap("01-empty-catalogue-390x844");

    // 1. Add item on Items -> per-item edit collapses on Save -> Pick on Catalogue (no edit button) -> Sell checkout -> Pay -> Paid
    await cdp.evalJs(`document.getElementById("btn-empty-add").click()`);
    await waitFor(`document.getElementById("pane-items")?.hidden === false && document.getElementById("add-item-box")?.hidden === false`);
    await cdp.evalJs(`
      document.getElementById("item-name").value = "Unga 2kg";
      document.getElementById("item-price").value = "120";
      document.getElementById("item-stock").value = "5";
      document.getElementById("btn-add-item").click();
    `);
    await waitFor(`document.querySelectorAll("#pos-list .pos-row").length === 1`);
    assert.equal(await cdp.evalJs(`document.getElementById("add-item-box").hidden`), true, "add form collapses after saving item");
    assert.equal(await cdp.evalJs(`document.getElementById("sell-badge").hidden`), true, "badge starts hidden at 0");

    // Inline per-item edit icon on Items adjusts Price and Stock Qty, Save collapses back to clickable row
    await cdp.evalJs(`document.querySelector("#pos-list .pos-edit-btn").click()`);
    await waitFor(`document.querySelector("#pos-list .edit-card") !== null`);
    await snap("01b-item-inline-edit-390x844");
    await cdp.evalJs(`
      document.querySelector("[data-edit-price]").value = "125";
      document.querySelector("[data-edit-stock]").value = "6";
      document.querySelector("[data-edit-save]").click();
    `);
    await waitFor(`document.querySelector("#pos-list .edit-card") === null && document.querySelectorAll("#pos-list .pos-row").length === 1`);
    assert.equal(await cdp.evalJs(`document.querySelector("#pos-list .pos-price").textContent`), "KSh 125");
    assert.match(await cdp.evalJs(`document.querySelector("#pos-list .pos-row-meta").textContent`), /Stock 6/);

    // Reset back to 120 / 5 for checkout math check
    await cdp.evalJs(`document.querySelector("#pos-list .pos-edit-btn").click()`);
    await waitFor(`document.querySelector("#pos-list .edit-card") !== null`);
    await cdp.evalJs(`
      document.querySelector("[data-edit-price]").value = "120";
      document.querySelector("[data-edit-stock]").value = "5";
      document.querySelector("[data-edit-save]").click();
    `);
    await waitFor(`document.querySelector("#pos-list .edit-card") === null`);

    // Switch to Catalogue (home): clickable rows with NO edit button
    await cdp.evalJs(`document.getElementById("nav-catalogue").click()`);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false && document.querySelectorAll("#cat-list .pos-row").length === 1`);
    assert.equal(await cdp.evalJs(`document.querySelectorAll("#cat-list .pos-edit-btn").length`), 0, "Catalogue lists clickable items without edit buttons");

    await cdp.evalJs(`document.querySelector("#cat-list .pos-row").click()`);
    assert.equal(await cdp.evalJs(`document.getElementById("sell-badge").textContent`), "1", "badge increments to 1 on first tap");
    assert.equal(await cdp.evalJs(`document.getElementById("sell-badge").hidden`), false);

    await cdp.evalJs(`document.querySelector("#cat-list .pos-row").click()`);
    assert.equal(await cdp.evalJs(`document.getElementById("sell-badge").textContent`), "2", "badge increments to 2 on second tap");
    await snap("02-catalogue-picked-badge-390x844");

    // Click Sell -> displays ONLY the basket/checkout window
    await cdp.evalJs(`document.getElementById("nav-sell").click()`);
    await waitFor(`document.getElementById("pane-sell")?.hidden === false && document.querySelectorAll("#pos-basket-lines .basket-card").length === 1`);
    assert.equal(await cdp.evalJs(`document.getElementById("pane-catalogue").hidden`), true, "catalogue hides when Sell basket opens");
    assert.equal(await cdp.evalJs(`document.getElementById("pay-bar-text").textContent`), "Pay · KSh 240");
    await snap("03-sell-basket-checkout-390x844");

    // Tap Pay -> QR renders -> settles to Paid
    await cdp.evalJs(`document.getElementById("btn-pay-now").click()`);
    await waitFor(`document.getElementById("pay-qr")?.hidden === false && document.querySelector("#pay-qr svg") !== null`);
    const payState = await cdp.evalJs(`({
      kes: document.getElementById("pay-kes").textContent,
      sats: document.getElementById("pay-sats").textContent,
      bal: document.getElementById("pay-bal").textContent,
      balHidden: document.getElementById("pay-bal").hidden,
      hasSvg: !!document.querySelector("#pay-qr svg"),
      navHidden: document.getElementById("pos-nav").hidden
    })`);
    assert.equal(payState.kes, "KSh 240");
    assert.match(payState.sats, /sats/);
    assert.equal(payState.balHidden, false, "wallet balance stays visible while receiving counter-sale payment");
    assert.match(payState.bal, /2,450 sats/);
    assert.equal(payState.hasSvg, true);
    assert.equal(payState.navHidden, true);
    await snap("04-pay-qr-390x844");

    // Stub settles on 2nd poll (~3s)
    await waitFor(`document.getElementById("view-paid")?.hidden === false && document.getElementById("paid-bal")?.hidden === false`, 8000);
    assert.match(await cdp.evalJs(`document.getElementById("paid-bal").textContent`), /2,450 sats/, "wallet balance stays visible on Paid screen");
    await snap("05-paid-390x844");
    const paidNudge = await cdp.evalJs(`!document.getElementById("paid-backup-hint").hidden`);
    assert.equal(paidNudge, true, "gentle backup nudge shows after first payment");

    // Return to Catalogue: stock decremented from 5 to 3, Sell badge hidden again
    await cdp.evalJs(`document.getElementById("btn-new-sale").click()`);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false`);
    assert.equal(await cdp.evalJs(`document.getElementById("sell-badge").hidden`), true, "badge clears after payment");
    const metaAfter = await cdp.evalJs(`document.querySelector("#cat-list .pos-row-meta").textContent`);
    assert.match(metaAfter, /Stock 3/);

    // Sales tab + Recovery backup -> confirm 12 words -> choose Lightning address -> Send sats easily
    await cdp.evalJs(`document.getElementById("nav-sales").click()`);
    await waitFor(`document.getElementById("pane-sales")?.hidden === false && document.querySelectorAll("#sales-list .sale-row").length === 1`);
    await cdp.evalJs(`document.getElementById("btn-reminder-backup").click()`);
    await waitFor(`document.getElementById("view-backup")?.hidden === false && document.querySelectorAll("#backup-words .word-chip").length === 12`);
    assert.equal(await cdp.evalJs(`document.getElementById("backup-ln-box").hidden`), true, "Lightning address step waits until owner confirms writing down the 12 words");
    await cdp.evalJs(`document.getElementById("btn-words-saved").click()`);
    await waitFor(`document.getElementById("backup-ln-box")?.hidden === false`);
    await cdp.evalJs(`
      document.getElementById("backup-ln-name").value = "mamamboga";
      document.getElementById("btn-backup-ln-save").click();
    `);
    await waitFor(`document.getElementById("backup-ln-ok")?.hidden === false && document.getElementById("backup-next-actions")?.hidden === false`);
    assert.match(await cdp.evalJs(`document.getElementById("backup-ln-ok").textContent`), /mamamboga@altradits\.com/);
    assert.equal(await cdp.evalJs(`localStorage.getItem("ye-spark-lnname")`), "mamamboga", "chosen Lightning address registered");
    await snap("08b-backup-choose-ln-address-390x844");

    // Tapping "Send sats" opens Seller Wallet straight on Send with Balance pinned, Paste, Available + Max, live KSh, and Recent chips
    await cdp.evalJs(`document.getElementById("btn-backup-send").click()`);
    await waitFor(`document.getElementById("view-wallet")?.hidden === false && document.getElementById("w-panel-send")?.hidden === false && document.getElementById("w-send-avail")?.textContent.includes("2,450")`);
    const sendHeroRect = await cdp.evalJs(`(() => { const r = document.getElementById("w-hero").getBoundingClientRect(); return { height: r.height, top: r.top, inView: r.top >= 0 && r.bottom <= window.innerHeight }; })()`);
    assert.ok(sendHeroRect.height > 40 && sendHeroRect.inView, "wallet balance hero stays pinned and visible above Send");
    await cdp.evalJs(`document.getElementById("w-send-max").click()`);
    assert.equal(await cdp.evalJs(`document.getElementById("w-send-sats").value`), "2425", "Max leaves Lightning fee reserve");
    await waitFor(`document.getElementById("w-send-kes")?.hidden === false`);
    assert.match(await cdp.evalJs(`document.getElementById("w-send-kes").textContent`), /KSh/);
    await cdp.evalJs(`
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { readText: async () => "stan@altradits.com" } });
      document.getElementById("w-send-paste").click();
    `);
    await waitFor(`document.getElementById("w-send-to").value === "stan@altradits.com"`);
    assert.equal(await cdp.evalJs(`Math.round(document.getElementById("w-send-preview").getBoundingClientRect().height)`), 0, "empty send preview box stays hidden until quoted");
    await cdp.evalJs(`
      const amt = document.getElementById("w-send-sats");
      amt.value = "100";
      amt.dispatchEvent(new Event("input"));
    `);
    assert.equal(await cdp.evalJs(`document.getElementById("w-send-review").textContent`), "Pay · 100 sats", "send button reads Pay with live sats amount instead of Review");
    await cdp.evalJs(`document.getElementById("w-send-review").click()`);
    await waitFor(`document.getElementById("w-send-preview")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("w-send-confirm").click()`);
    await waitFor(`document.getElementById("w-send-ok")?.hidden === false && document.querySelectorAll("#w-recent-list .send-chip").length === 1`);
    assert.equal(await cdp.evalJs(`document.querySelector("#w-recent-list .send-chip").textContent`), "stan@altradits.com", "sent Lightning address saved as 1-tap recent chip");
    await snap("12b-seller-wallet-send-easy-390x844");

    // Tapping recent chip fills destination cleanly
    await cdp.evalJs(`document.querySelector("#w-recent-list .send-chip").click()`);
    assert.equal(await cdp.evalJs(`document.getElementById("w-send-to").value`), "stan@altradits.com");
    await cdp.evalJs(`document.getElementById("btn-wallet-back").click()`);
    await waitFor(`document.getElementById("pane-sales")?.hidden === false`);
    const reminderGone = await cdp.evalJs(`document.getElementById("backup-reminder").hidden`);
    assert.equal(reminderGone, true, "backup reminder hides once owner confirms words saved");

    // 2. Layout stress check with 30 items on Catalogue at 390x844 and short 390x560
    await cdp.evalJs(`
      const seeded = Array.from({ length: 30 }, (_, i) => ({ id: "p" + i, name: "Product " + (i + 1), price: 50 + i * 10, stock: 12, reserved: 0, code: "" }));
      localStorage.setItem("nd.items", JSON.stringify(seeded));
      localStorage.removeItem("nd.shop");
      localStorage.removeItem("ye-spark-lnname");
      location.reload();
    `);
    await waitFor(`document.querySelectorAll("#cat-list .pos-row").length === 30`);
    assert.equal(await cdp.evalJs(`document.querySelectorAll("#cat-list .pos-edit-btn").length`), 0, "no edit buttons in 30-item Catalogue");
    await cdp.evalJs(`
      document.querySelectorAll("#cat-list .pos-row")[0].click();
      document.querySelectorAll("#cat-list .pos-row")[1].click();
      document.querySelectorAll("#cat-list .pos-row")[2].click();
    `);
    assert.equal(await cdp.evalJs(`document.getElementById("sell-badge").textContent`), "3");

    for (const [w, h] of [[390, 844], [360, 640], [390, 560]]) {
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 2, mobile: true });
      await new Promise((r) => setTimeout(r, 150));
      const m = await cdp.evalJs(`(() => {
        const list = document.getElementById("cat-list").getBoundingClientRect();
        const firstRow = document.querySelector("#cat-list .pos-row-wrap").getBoundingClientRect();
        const nav = document.getElementById("pos-nav").getBoundingClientRect();
        const btns = [...document.querySelectorAll("#pos-nav .nav-btn")].map((b) => {
          const r = b.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
        });
        return {
          bodyMinH: getComputedStyle(document.body).minHeight,
          docScrollH: document.documentElement.scrollHeight,
          docScrollW: document.documentElement.scrollWidth,
          innerH: window.innerHeight,
          innerW: window.innerWidth,
          listH: list.height,
          listScrollH: document.getElementById("cat-list").scrollHeight,
          firstRowH: firstRow.height,
          navBottom: nav.bottom,
          btns,
        };
      })()`);
      assert.equal(m.bodyMinH, "0px", `${w}x${h}: body min-height must override ktown 100vh`);
      assert.ok(m.docScrollH <= m.innerH + 1, `${w}x${h}: shell must not scroll (${m.docScrollH} <= ${m.innerH})`);
      assert.ok(m.docScrollW <= m.innerW + 1, `${w}x${h}: no horizontal overflow (${m.docScrollW} <= ${m.innerW})`);
      assert.ok(m.listH >= 150, `${w}x${h}: full-height catalogue list keeps ample scroll room (${m.listH}px)`);
      assert.ok(m.firstRowH >= 54, `${w}x${h}: item rows never squish below touch height (${m.firstRowH}px)`);
      assert.ok(m.listScrollH > m.listH, `${w}x${h}: 30-item list scrolls internally`);
      assert.ok(m.navBottom <= m.innerH + 1, `${w}x${h}: nav stays inside viewport`);
      assert.equal(m.btns.length, 4, `${w}x${h}: all 4 seller footer buttons rendered`);
      for (const b of m.btns) {
        assert.ok(b.top >= 0 && b.bottom <= m.innerH + 1 && b.left >= 0 && b.right <= m.innerW + 1, `${w}x${h}: footer button fully visible inside viewport`);
        assert.ok(b.height >= 44 && b.width >= 50, `${w}x${h}: footer button keeps touch target (${b.width}x${b.height})`);
      }
      await snap(`06-catalogue-30-${w}x${h}`);
    }

    // Check Sell checkout window layout on short 390x560 too
    await cdp.evalJs(`document.getElementById("nav-sell").click()`);
    await waitFor(`document.getElementById("pane-sell")?.hidden === false`);
    const cm = await cdp.evalJs(`(() => {
      const pay = document.getElementById("btn-pay-now").getBoundingClientRect();
      const nav = document.getElementById("pos-nav").getBoundingClientRect();
      return {
        docScrollH: document.documentElement.scrollHeight,
        innerH: window.innerHeight,
        payBottom: pay.bottom,
        navBottom: nav.bottom,
      };
    })()`);
    assert.ok(cm.docScrollH <= cm.innerH + 1, `390x560 checkout: shell must not scroll`);
    assert.ok(cm.payBottom <= cm.innerH + 1 && cm.navBottom <= cm.innerH + 1, `390x560 checkout: Pay bar and nav stay inside viewport`);
    await snap("07-sell-checkout-390x560");

    // 3. End-to-end Seller Signup/Publish (immediately reveals 12 recovery words + silent @altradits.com address)
    //    -> Incoming Buyer Order -> Accept + Invoice -> Automated invoice settlement (no manual Mark paid) -> Fulfil
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await cdp.evalJs(`localStorage.removeItem("nd.wordsSaved"); localStorage.removeItem("ye-spark-lnname"); document.getElementById("nav-items").click();`);
    await waitFor(`document.getElementById("pane-items")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("btn-pub-toggle").click()`);
    await waitFor(`document.getElementById("pub-form")?.hidden === false`);
    await cdp.evalJs(`
      document.getElementById("pub-name").value = "Othis Fish Rumours";
      document.getElementById("pub-town").value = "Kasarani";
      document.getElementById("pub-rider").value = "150";
      document.getElementById("btn-pub-save").click();
    `);
    // Signup immediately opens the 12 recovery words so the shop owner gets their keys right away
    await waitFor(`document.getElementById("view-backup")?.hidden === false && document.querySelectorAll("#backup-words .word-chip").length === 12`);
    assert.match(await cdp.evalJs(`document.getElementById("backup-intro").textContent`), /Othis Fish Rumours/);
    assert.equal(await cdp.evalJs(`localStorage.getItem("ye-spark-lnname")`), "othisfishrumours", "silent @altradits.com Lightning address claimed");
    await snap("08-signup-recovery-words-390x844");
    await cdp.evalJs(`document.getElementById("btn-words-saved").click(); document.getElementById("btn-backup-back").click();`);
    await waitFor(`document.getElementById("pane-items")?.hidden === false && document.getElementById("pub-status-text")?.textContent.includes("Online")`);
    assert.equal(await cdp.evalJs(`document.getElementById("btn-pub-share").hidden`), false, "Publish bar shows Share button once live");
    assert.match(await cdp.evalJs(`document.getElementById("btn-pub-wa").getAttribute("href")`), /^https:\/\/wa\.me\/\?text=/, "Direct WhatsApp share link wired");

    // Verify POS heading + whole-catalogue share + individual item share on Catalogue
    await cdp.evalJs(`document.getElementById("nav-catalogue").click()`);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false`);
    assert.equal(await cdp.evalJs(`document.querySelector("#pane-catalogue h1").textContent`), "POS");
    assert.equal(await cdp.evalJs(`document.getElementById("btn-cat-share").hidden`), false, "Catalogue header shows Share button when published");
    assert.equal(await cdp.evalJs(`document.querySelectorAll("#cat-list .pos-edit-btn").length`), 0, "Catalogue still has no edit buttons");
    assert.ok(await cdp.evalJs(`document.querySelectorAll("#cat-list .pos-share-btn").length >= 1`), "Published Catalogue rows have individual Share icons");
    // Test native share payload + clipboard fallback for individual item share
    await cdp.evalJs(`
      window.__shared = null;
      Object.defineProperty(navigator, "share", { configurable: true, value: async (p) => { window.__shared = p; } });
      document.querySelector("#cat-list .pos-share-btn").click();
    `);
    await waitFor(`window.__shared !== null`);
    assert.match(await cdp.evalJs(`window.__shared.url`), /\/ndalashi\/shops\?id=ndssparktest1&item=/, "individual item share includes shop id and item query param");
    await cdp.evalJs(`
      Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
      document.getElementById("btn-cat-share").click();
    `);
    await waitFor(`document.getElementById("cat-ok")?.hidden === false`);

    // Simulate an UNPAID buyer order (fake/abandoned checkout) -> MUST NEVER appear in Seller Orders
    await fetch(`http://127.0.0.1:${server.port}/api/ndalashi/order`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tillId: "ndssparktest1", items: [{ name: "Unga 2kg", qty: 2 }], fulfilment: "pickup", customerName: "Wanjiku", customerPhone: "0711000001" }),
    });

    await cdp.evalJs(`document.getElementById("nav-sell").click()`);
    await waitFor(`document.getElementById("pane-sell")?.hidden === false`);
    await cdp.evalJs(`if (!document.getElementById("btn-clear-basket").hidden) document.getElementById("btn-clear-basket").click()`);
    await cdp.evalJs(`document.getElementById("btn-orders-sync").click()`);
    await new Promise((r) => setTimeout(r, 350));
    assert.equal(await cdp.evalJs(`document.querySelectorAll('[data-buyer-order]').length`), 0, "unpaid orders never appear in Seller Orders (eliminates fake clients)");
    assert.equal(await cdp.evalJs(`document.querySelectorAll('[data-ord-accept], [data-ord-decline], [data-ord-paid]').length`), 0, "no Accept/Decline/Mark paid confirmation buttons exist");

    // Buyer pays Lightning invoice -> server marks paid -> Seller gets Paid notification + Ready for pickup + Message buyer + Altradits receipt
    await fetch(`http://127.0.0.1:${server.port}/api/ndalashi/test-settle`, { method: "POST" });
    await cdp.evalJs(`document.getElementById("btn-orders-sync").click()`);
    await waitFor(`document.querySelector('[data-ord-advance="no_e2e_1"]')?.textContent === "Ready for pickup"`);
    assert.equal(await cdp.evalJs(`document.getElementById("paid-order-alert").hidden`), false, "emerald paid-order notification banner appears automatically");
    assert.match(await cdp.evalJs(`document.getElementById("paid-order-alert").textContent`), /ALT-261225-B9X4K2/);
    assert.match(await cdp.evalJs(`document.querySelector('[data-ord-msg-buyer="no_e2e_1"]')?.getAttribute("href") || ""`), /^https:\/\/wa\.me\/254711000001\?text=/, "Seller order card offers 1-tap WhatsApp buyer coordination");
    await cdp.evalJs(`document.getElementById("paid-order-alert").click()`);
    assert.equal(await cdp.evalJs(`document.getElementById("paid-order-alert").hidden`), true, "tapping global paid-order banner jumps to Online orders and clears alert");
    await snap("09-seller-incoming-order-390x844");

    // Verify unique Altradits confirmation receipt on Seller POS
    await cdp.evalJs(`document.querySelector('[data-ord-receipt="no_e2e_1"]').click()`);
    await waitFor(`document.getElementById("view-receipt")?.hidden === false && document.querySelector("#seller-receipt-host .alt-receipt") !== null`);
    assert.equal(await cdp.evalJs(`document.querySelector("#seller-receipt-host .alt-receipt").dataset.receiptNo`), "ALT-261225-B9X4K2");
    assert.ok(await cdp.evalJs(`!!document.querySelector('#seller-receipt-host img[src="/assets/logo.png"]')`), "Seller receipt carries Altradits logo letterhead");
    const sellerRcText = await cdp.evalJs(`document.querySelector("#seller-receipt-host .alt-receipt").textContent`);
    assert.match(sellerRcText, /othisfishrumours@altradits\.com/, "Seller receipt shows Paid to payment address");
    assert.match(sellerRcText, /wanjiku@altradits\.com/, "Seller receipt shows Paid from address when present");
    await snap("09b-seller-receipt-390x844");
    await cdp.evalJs(`document.getElementById("btn-receipt-back").click()`);
    await waitFor(`document.getElementById("pane-sell")?.hidden === false`);
    await cdp.evalJs(`document.querySelector('[data-ord-advance="no_e2e_1"]').click()`);
    await waitFor(`document.querySelector('[data-ord-advance="no_e2e_1"]')?.textContent === "Collected"`);
    await cdp.evalJs(`document.querySelector('[data-ord-advance="no_e2e_1"]').click()`);
    await waitFor(`document.querySelector('[data-buyer-order="no_e2e_1"] .order-pill')?.textContent === "Completed"`);

    // 4. Simple Seller Wallet: Balance, @altradits.com address, History (CSV/PDF), Receive QR, Send invoice
    await cdp.evalJs(`document.getElementById("nav-sales").click()`);
    await waitFor(`document.getElementById("pane-sales")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("btn-sales-wallet").click()`);
    await waitFor(`document.getElementById("view-wallet")?.hidden === false && document.querySelectorAll("#w-history-list .sale-row").length >= 2`);
    assert.equal(await cdp.evalJs(`document.getElementById("w-bal-sats").textContent`), "2,450 sats");
    assert.equal(await cdp.evalJs(`document.getElementById("w-addr-btn").textContent`), "othisfishrumours@altradits.com");
    assert.equal(await cdp.evalJs(`document.getElementById("w-exp-csv").hidden`), false, "wallet CSV export visible");
    assert.equal(await cdp.evalJs(`document.getElementById("w-exp-pdf").hidden`), false, "wallet PDF export visible");
    await snap("10-seller-wallet-history-390x844");

    // Receive tab renders scannable QR and supports custom-amount invoice
    await cdp.evalJs(`document.getElementById("w-btn-receive").click()`);
    await waitFor(`document.getElementById("w-panel-receive")?.hidden === false && document.querySelector("#w-recv-qr svg") !== null`);
    await snap("11-seller-wallet-receive-390x844");
    await cdp.evalJs(`document.getElementById("w-recv-sats").value = "500"; document.getElementById("w-recv-make").click();`);
    await waitFor(`document.getElementById("w-recv-ok")?.hidden === false`);

    // Send tab parses BOLT11 amount -> auto-quotes fee straight to Confirm send (no extra Review click) -> updates balance & history
    await cdp.evalJs(`document.getElementById("w-btn-send").click()`);
    await waitFor(`document.getElementById("w-panel-send")?.hidden === false`);
    assert.equal(await cdp.evalJs(`Math.round(document.getElementById("w-send-preview").getBoundingClientRect().height)`), 0, "send preview box hidden before paste");
    await cdp.evalJs(`
      const el = document.getElementById("w-send-to");
      el.value = "lnbc5000n1pstubsendinvoice000000000000000000000000000000";
      el.dispatchEvent(new Event("input"));
    `);
    assert.equal(await cdp.evalJs(`document.getElementById("w-send-sats").value`), "500", "BOLT11 sats auto-filled");
    await waitFor(`document.getElementById("w-send-preview")?.hidden === false && document.getElementById("w-send-review")?.hidden === true`);
    await snap("12-seller-wallet-send-390x844");
    await cdp.evalJs(`document.getElementById("w-send-confirm").click()`);
    await waitFor(`document.getElementById("w-send-ok")?.hidden === false`);
    assert.equal(await cdp.evalJs(`document.getElementById("w-bal-sats").textContent`), "1,950 sats");
    assert.equal(await cdp.evalJs(`[...document.querySelectorAll("#w-recent-list .send-chip")].some((b) => b.textContent.startsWith("lnbc"))`), false, "one-time BOLT11 invoices are never saved as recent recipients");

    // Wallet layout check at short 390x560
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 560, deviceScaleFactor: 2, mobile: true });
    await new Promise((r) => setTimeout(r, 120));
    const wm = await cdp.evalJs(`({ docScrollH: document.documentElement.scrollHeight, innerH: window.innerHeight })`);
    assert.ok(wm.docScrollH <= wm.innerH + 1, `390x560 wallet: shell must not scroll (${wm.docScrollH} <= ${wm.innerH})`);

    // 5. Clear shop data: shop can clear stock, basket, and shop details (2-step confirm),
    //    while paid sales and wallet transactions remain strictly untouched
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await cdp.evalJs(`document.getElementById("btn-wallet-back").click()`);
    await waitFor(`document.getElementById("pane-sales")?.hidden === false`);
    const salesCountBefore = await cdp.evalJs(`JSON.parse(localStorage.getItem("nd.sales") || "[]").length`);
    assert.ok(salesCountBefore >= 2, `at least 2 paid sales recorded before clear (${salesCountBefore})`);

    await cdp.evalJs(`document.getElementById("nav-items").click()`);
    await waitFor(`document.getElementById("pane-items")?.hidden === false && document.getElementById("btn-clear-data")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("btn-clear-data").click()`);
    await waitFor(`document.getElementById("clear-data-box")?.hidden === false`);
    // 1st tap arms confirm (does not wipe yet); 2nd tap clears stock + basket + shop profile
    await cdp.evalJs(`document.getElementById("btn-clear-all-data").click()`);
    assert.equal(await cdp.evalJs(`document.getElementById("btn-clear-all-data").textContent`), "Tap again to confirm");
    assert.ok(await cdp.evalJs(`JSON.parse(localStorage.getItem("nd.items") || "[]").length > 0`), "1st tap does not clear data");
    await cdp.evalJs(`document.getElementById("btn-clear-all-data").click()`);
    await waitFor(`JSON.parse(localStorage.getItem("nd.items") || "[]").length === 0`);
    assert.equal(await cdp.evalJs(`JSON.parse(localStorage.getItem("nd.shop") || "{}").name || ""`), "", "shop details cleared");
    assert.equal(await cdp.evalJs(`JSON.parse(localStorage.getItem("nd.shop") || "{}").published || false`), false, "shop unpublished on clear");
    assert.equal(await cdp.evalJs(`JSON.parse(localStorage.getItem("nd.sales") || "[]").length`), salesCountBefore, "paid sales NEVER cleared");
    assert.ok(await cdp.evalJs(`JSON.parse(localStorage.getItem("nd.seenPaidOrders") || "[]").includes("no_e2e_1")`), "paid buyer order history NEVER cleared");
    // Sales tab still shows all paid sales & Wallet still shows all transactions
    await cdp.evalJs(`document.getElementById("nav-sales").click()`);
    await waitFor(`document.getElementById("pane-sales")?.hidden === false && document.querySelectorAll("#sales-list .sale-row").length === ${salesCountBefore}`);

    // 6. Quick sale inline calculator: insert directly when empty, prompt Add or Replace when Quick sale already has an amount
    await cdp.evalJs(`document.getElementById("nav-sell").click()`);
    await waitFor(`document.getElementById("pane-sell")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("btn-quick-open").click()`);
    await waitFor(`document.getElementById("view-quick")?.hidden === false && document.getElementById("quick-calc") !== null`);
    const qm = await cdp.evalJs(`({ docScrollH: document.documentElement.scrollHeight, innerH: window.innerHeight })`);
    assert.ok(qm.docScrollH <= qm.innerH + 1, `390x844 quick sale calculator: shell must not scroll (${qm.docScrollH} <= ${qm.innerH})`);

    // Empty Quick sale: 120 * 3 + 50 = 410 -> Insert puts 410 straight into Quick sale
    await cdp.evalJs(`
      for (const k of ["1","2","0","*","3","+","5","0"]) {
        document.querySelector('#calc-grid [data-calc="' + k + '"]').click();
      }
    `);
    assert.equal(await cdp.evalJs(`document.getElementById("calc-val").textContent`), "410");
    await snap("13-quick-sale-calculator-390x844");
    await cdp.evalJs(`document.getElementById("btn-calc-use").click()`);
    assert.equal(await cdp.evalJs(`document.getElementById("quick-amount").value`), "410", "inserts calculated total when Quick sale is empty");
    assert.equal(await cdp.evalJs(`document.getElementById("calc-prompt").hidden`), true, "no conflict prompt when Quick sale was empty");

    // Non-empty Quick sale (410): calculate 90 -> Insert prompts Add (+KSh 90 -> 500) or Replace
    await cdp.evalJs(`
      for (const k of ["9","0"]) document.querySelector('#calc-grid [data-calc="' + k + '"]').click();
      document.getElementById("btn-calc-use").click();
    `);
    assert.equal(await cdp.evalJs(`document.getElementById("calc-prompt").hidden`), false, "prompts Add or Replace when Quick sale already has an amount");
    await snap("14-quick-sale-calc-prompt-390x844");
    await cdp.evalJs(`document.getElementById("btn-calc-add").click()`);
    assert.equal(await cdp.evalJs(`document.getElementById("quick-amount").value`), "500", "Add adds calculator total to existing Quick sale amount");
    assert.equal(await cdp.evalJs(`document.getElementById("calc-prompt").hidden`), true);

    // Non-empty Quick sale (500): calculate 250 -> Insert -> Replace overwrites with 250
    await cdp.evalJs(`
      for (const k of ["2","5","0"]) document.querySelector('#calc-grid [data-calc="' + k + '"]').click();
      document.getElementById("btn-calc-use").click();
    `);
    assert.equal(await cdp.evalJs(`document.getElementById("calc-prompt").hidden`), false);
    await cdp.evalJs(`document.getElementById("btn-calc-replace").click()`);
    assert.equal(await cdp.evalJs(`document.getElementById("quick-amount").value`), "250", "Replace deletes old Quick sale amount and inserts new total");
    assert.equal(await cdp.evalJs(`document.getElementById("btn-quick-pay").textContent`), "Pay · KSh 250");

    // 7. Owner POS/Wallet switch + Hide wallet for Staff (receive-only, spending keys wiped) + 12-word Owner Unlock
    await cdp.evalJs(`document.getElementById("btn-quick-back").click()`);
    await waitFor(`document.getElementById("pane-sell")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("nav-catalogue").click()`);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false`);
    assert.equal(await cdp.evalJs(`document.getElementById("btn-top-wallet").hidden`), false, "owner sees top Wallet switch button on POS");

    // Switch to Wallet via top POS switch -> Hide wallet for staff (2-step confirm)
    await cdp.evalJs(`document.getElementById("btn-top-wallet").click()`);
    await waitFor(`document.getElementById("view-wallet")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("btn-wallet-hide").click()`);
    await waitFor(`document.getElementById("w-hide-box")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("btn-wallet-hide-confirm").click()`);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false && localStorage.getItem("nd.staffMode") === "1"`);
    assert.equal(await cdp.evalJs(`localStorage.getItem("ye-spark-wallet")`), null, "hiding wallet for staff wipes on-device spending keys");
    assert.equal(await cdp.evalJs(`document.getElementById("btn-top-wallet").hidden`), true, "Wallet switch hides in Staff mode");
    await snap("15-staff-mode-catalogue-390x844");

    // In Staff mode: employee takes a Quick sale payment via delegated receive with zero keys on phone & no balance shown
    await cdp.evalJs(`document.getElementById("btn-cat-amount").click()`);
    await waitFor(`document.getElementById("view-quick")?.hidden === false`);
    await cdp.evalJs(`
      const q = document.getElementById("quick-amount");
      q.value = "100";
      q.dispatchEvent(new Event("input"));
      document.getElementById("btn-quick-pay").click();
    `);
    await waitFor(`document.getElementById("view-paid")?.hidden === false`, 8000);
    assert.equal(await cdp.evalJs(`document.getElementById("pay-bal").hidden`), true, "owner balance never shown in Staff mode Receive");
    assert.equal(await cdp.evalJs(`document.getElementById("paid-bal").hidden`), true, "owner balance never shown in Staff mode Paid");
    assert.equal(await cdp.evalJs(`document.getElementById("paid-backup-hint").hidden`), true, "backup nudge never shown in Staff mode");
    await cdp.evalJs(`document.getElementById("btn-new-sale").click()`);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false`);

    // Sales tab in Staff mode hides Wallet & Recovery, shows subtle Owner wallet unlock
    await cdp.evalJs(`document.getElementById("nav-sales").click()`);
    await waitFor(`document.getElementById("pane-sales")?.hidden === false`);
    assert.equal(await cdp.evalJs(`document.getElementById("btn-sales-wallet").hidden`), true, "Sales Wallet button hidden in Staff mode");
    assert.equal(await cdp.evalJs(`document.getElementById("btn-open-recovery").hidden`), true, "Recovery button hidden in Staff mode");
    assert.equal(await cdp.evalJs(`document.getElementById("btn-owner-unlock").hidden`), false, "Owner wallet unlock entry visible in Staff mode");

    // Wrong 12 words MUST be refused and wallet stays wiped
    await cdp.evalJs(`document.getElementById("btn-owner-unlock").click()`);
    await waitFor(`document.getElementById("view-owner-unlock")?.hidden === false`);
    assert.equal(await cdp.evalJs(`document.getElementById("owner-words").type`), "password", "owner 12-word unlock input starts masked");
    await snap("16-owner-unlock-390x844");
    await cdp.evalJs(`
      document.getElementById("owner-words").value = "zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo";
      document.getElementById("btn-owner-unlock-go").click();
    `);
    await waitFor(`document.getElementById("owner-unlock-err")?.hidden === false`);
    assert.match(await cdp.evalJs(`document.getElementById("owner-unlock-err").textContent`), /do not match/);
    assert.equal(await cdp.evalJs(`localStorage.getItem("nd.staffMode")`), "1", "wrong words keep Staff mode locked");
    assert.equal(await cdp.evalJs(`localStorage.getItem("ye-spark-wallet")`), null, "wrong words are immediately forgotten");

    // Exact owner 12 words unlock Wallet and restore POS <-> Wallet switching
    await cdp.evalJs(`
      document.getElementById("owner-words").value = "abandon ability able about above absent absorb abstract absurd abuse access accident";
      document.getElementById("btn-owner-unlock-go").click();
    `);
    await waitFor(`document.getElementById("view-wallet")?.hidden === false && localStorage.getItem("nd.staffMode") === null`);
    assert.equal(await cdp.evalJs(`localStorage.getItem("ye-spark-wallet")`), "stub", "owner wallet restored on exact 12 words");
    assert.equal(await cdp.evalJs(`document.getElementById("btn-top-wallet").hidden`), false, "owner POS Wallet switch restored");

    // 8. Phase 1: Industry Templates, Employees, Role Permissions, Staff PIN Switcher & Owner Dashboard
    await cdp.evalJs(`document.getElementById("btn-wallet-dash").click()`);
    await waitFor(`document.getElementById("view-dashboard")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("dash-tab-team").click()`);
    await waitFor(`document.getElementById("dash-panel-team")?.hidden === false`);

    // Verify all 11 industry templates populate and switching template loads industry-matched roles
    const tplCount = await cdp.evalJs(`document.getElementById("dash-industry").options.length`);
    assert.ok(tplCount >= 11, `industry selector offers all templates (${tplCount})`);
    await cdp.evalJs(`(() => {
      const sel = document.getElementById("dash-industry");
      sel.value = "pharmacy";
      sel.dispatchEvent(new Event("change"));
    })()`);
    assert.ok(await cdp.evalJs(`[...document.getElementById("emp-role").options].some((o) => o.value === "pharmacist")`), "Pharmacy template loads Pharmacist role");
    await cdp.evalJs(`(() => {
      const sel = document.getElementById("dash-industry");
      sel.value = "retail";
      sel.dispatchEvent(new Event("change"));
      document.getElementById("dash-branch-name").value = "Westlands Branch";
      document.getElementById("btn-dash-save-setup").click();
    })()`);
    await waitFor(`document.getElementById("dash-team-ok")?.hidden === false`);

    // Create Cashier employee "Amina" with PIN 4321 (salted hash only; never plaintext PIN)
    await cdp.evalJs(`
      document.getElementById("emp-name").value = "Amina";
      document.getElementById("emp-pin").value = "4321";
      document.getElementById("emp-role").value = "cashier";
      document.getElementById("emp-role").dispatchEvent(new Event("change"));
      document.getElementById("btn-emp-add").click();
    `);
    await waitFor(`document.querySelectorAll("#dash-team-list .order-card").length === 1`);
    const rawOps = await cdp.evalJs(`localStorage.getItem("nd.opsConfig")`);
    assert.ok(!rawOps.includes("4321"), "employee PIN is NEVER stored in plaintext in localStorage");
    assert.match(rawOps, /"badge":\{"s":"[0-9a-f]{32}","i":"[0-9a-f]{24}","c":"[0-9a-f]+"/, "employee PIN is sealed with PBKDF2 + AES-GCM badge");
    const chkW = await cdp.evalJs(`document.querySelector('#emp-rights input[type="checkbox"]').getBoundingClientRect().width`);
    assert.ok(chkW > 10 && chkW <= 24, `duty checkbox stays compact (${chkW}px)`);
    await snap("17-owner-dashboard-team-390x844");

    // Add a low-stock item with custom reorderAt = 5 so Owner Dashboard alarm fires
    await cdp.evalJs(`document.getElementById("btn-dash-back").click()`);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("nav-items").click()`);
    await waitFor(`document.getElementById("pane-items")?.hidden === false`);
    await cdp.evalJs(`
      if (document.getElementById("add-item-box").hidden) document.getElementById("btn-toggle-add").click();
      document.getElementById("item-name").value = "Sugar 1kg";
      document.getElementById("item-price").value = "160";
      document.getElementById("item-stock").value = "3";
      document.getElementById("item-reorder").value = "5";
      document.getElementById("btn-add-item").click();
    `);
    await waitFor(`document.querySelectorAll("#pos-list .pos-row").length === 1`);

    // Switch to Cashier Amina via Staff PIN -> least-privilege enforcement hides Stock, Sales, Wallet, Dashboard
    await cdp.evalJs(`document.getElementById("nav-catalogue").click()`);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false && document.getElementById("btn-staff-switch")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("btn-staff-switch").click()`);
    await waitFor(`document.getElementById("view-staff-pin")?.hidden === false`);
    assert.equal(await cdp.evalJs(`document.getElementById("staff-pin-input").type`), "password", "staff PIN input is masked");
    await cdp.evalJs(`
      document.getElementById("staff-pin-input").value = "4321";
      document.getElementById("btn-staff-pin-go").click();
    `);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false && document.getElementById("btn-staff-switch")?.textContent === "Amina"`);
    assert.equal(await cdp.evalJs(`document.getElementById("nav-catalogue").hidden`), false, "Cashier sees Catalogue");
    assert.equal(await cdp.evalJs(`document.getElementById("nav-sell").hidden`), false, "Cashier sees Orders/Basket");
    assert.equal(await cdp.evalJs(`document.getElementById("nav-items").hidden`), true, "Cashier cannot access Stock");
    assert.equal(await cdp.evalJs(`document.getElementById("nav-sales").hidden`), true, "Cashier cannot access Total Sales");
    assert.equal(await cdp.evalJs(`document.getElementById("btn-top-wallet").hidden`), true, "Cashier cannot see Wallet switch");
    await snap("18-cashier-role-pos-390x844");

    // Cashier Amina makes a KSh 150 sale -> attributed to Amina -> Owner Dashboard shows Amina's sales & low-stock alarm
    await cdp.evalJs(`document.getElementById("btn-cat-amount").click()`);
    await waitFor(`document.getElementById("view-quick")?.hidden === false`);
    await cdp.evalJs(`(() => {
      const q = document.getElementById("quick-amount");
      q.value = "150";
      q.dispatchEvent(new Event("input"));
      document.getElementById("btn-quick-pay").click();
    })()`);
    await waitFor(`document.getElementById("view-paid")?.hidden === false`, 8000);
    await cdp.evalJs(`document.getElementById("btn-new-sale").click()`);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false`);

    // Switch back to Owner -> open Owner Dashboard Overview -> verify Amina sales + Sugar 1kg low-stock alarm
    await cdp.evalJs(`document.getElementById("btn-staff-switch").click()`);
    await waitFor(`document.getElementById("view-staff-pin")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("btn-staff-pin-owner").click()`);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false && document.getElementById("btn-top-wallet")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("nav-sales").click()`);
    await waitFor(`document.getElementById("pane-sales")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("btn-owner-dash").click()`);
    await waitFor(`document.getElementById("view-dashboard")?.hidden === false`);
    const dashText = await cdp.evalJs(`document.getElementById("dash-panel-overview").textContent`);
    assert.match(dashText, /Sugar 1kg/, "Owner Dashboard displays custom-threshold low-stock alarm");
    assert.match(dashText, /Amina \(Cashier\)KSh 150/, "Owner Dashboard counts Amina's KSh 150 sale exactly once (no local/remote double-count)");
    await snap("19-owner-dashboard-overview-390x844");

    // 9. Phase 2: Automated Low-Stock Restock -> Supplier Email + Ndalashi Invoice -> Owner Payment -> Receive Delivery Auto-Restock
    await cdp.evalJs(`document.getElementById("dash-tab-restock").click()`);
    await waitFor(`document.getElementById("dash-panel-restock")?.hidden === false`);
    await cdp.evalJs(`
      document.getElementById("sup-name").value = "Pembe Mills";
      document.getElementById("sup-email").value = "orders@pembemills.co.ke";
      document.getElementById("sup-ln").value = "othisfishrumours";
      document.getElementById("sup-auto").checked = true;
      document.getElementById("btn-sup-add").click();
    `);
    await waitFor(`document.querySelectorAll("#sup-list .order-card").length === 1`);

    // Add a low-stock item linked to Pembe Mills (stock 2 <= reorderAt 5, reorderQty 12) -> auto-triggers Restock PO + email!
    await cdp.evalJs(`document.getElementById("btn-dash-back").click()`);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("nav-items").click()`);
    await waitFor(`document.getElementById("pane-items")?.hidden === false`);
    await cdp.evalJs(`(() => {
      if (document.getElementById("add-item-box").hidden) document.getElementById("btn-toggle-add").click();
      document.getElementById("item-name").value = "Cooking Oil 1L";
      document.getElementById("item-price").value = "280";
      document.getElementById("item-stock").value = "2";
      document.getElementById("item-reorder").value = "5";
      document.getElementById("item-reorder-qty").value = "12";
      const supSel = document.getElementById("item-supplier");
      supSel.value = supSel.options[1].value;
      document.getElementById("btn-add-item").click();
    })()`);
    // The restock PO round-trips through the local server (order + email);
    // under full-suite CI load the browser waits longer, so allow for it.
    await waitFor(`JSON.parse(localStorage.getItem("nd.restockOut") || "[]").length === 1`, 30000);

    // Open Owner Dashboard -> Restock -> verify outgoing PO (with Email sent) AND Supplier Inbox request
    await cdp.evalJs(`document.getElementById("nav-sales").click()`);
    await waitFor(`document.getElementById("pane-sales")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("btn-owner-dash").click()`);
    await waitFor(`document.getElementById("view-dashboard")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("dash-tab-restock").click()`);
    await waitFor(`document.querySelector('[data-po-out="po_test_1"]') !== null && document.querySelector('[data-po-in="po_test_1"]') !== null`);
    assert.match(await cdp.evalJs(`document.querySelector('[data-po-out="po_test_1"]').textContent`), /Email sent/, "outgoing PO confirms supplier email notification");
    await snap("20-restock-supplier-inbox-390x844");

    // Supplier accepts with KSh 3,000 Lightning invoice -> Owner clicks Pay invoice -> Wallet Send Review opens prefilled
    await cdp.evalJs(`
      document.querySelector('[data-po-quote="po_test_1"]').value = "3000";
      document.querySelector('[data-po-accept="po_test_1"]').click();
    `);
    await waitFor(`document.getElementById("restock-ok")?.textContent.includes("KSh 3,000")`);
    await cdp.evalJs(`document.getElementById("btn-dash-refresh").click()`);
    await waitFor(`document.querySelector('[data-po-pay="po_test_1"]') !== null`);
    await cdp.evalJs(`document.querySelector('[data-po-pay="po_test_1"]').click()`);
    await waitFor(`document.getElementById("view-wallet")?.hidden === false && document.getElementById("w-send-preview")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("w-send-confirm").click()`);
    await waitFor(`document.getElementById("w-send-ok")?.hidden === false`);

    // Lightning settles -> Owner confirms delivery -> Cooking Oil 1L stock auto-increments from 2 to 14!
    await fetch(`http://127.0.0.1:${server.port}/api/ndalashi/test-settle-po`, { method: "POST" });
    await cdp.evalJs(`document.getElementById("btn-wallet-dash").click()`);
    await waitFor(`document.getElementById("view-dashboard")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("dash-tab-restock").click()`);
    await waitFor(`document.querySelector('[data-po-deliver="po_test_1"]') !== null`);
    await snap("21-restock-paid-receive-390x844");
    await cdp.evalJs(`document.querySelector('[data-po-deliver="po_test_1"]').click()`);
    await waitFor(`document.getElementById("restock-ok")?.textContent.includes("+12 Cooking Oil 1L")`);
    const oilStock = await cdp.evalJs(`JSON.parse(localStorage.getItem("nd.items") || "[]").find((x) => x.name === "Cooking Oil 1L")?.stock`);
    assert.equal(oilStock, 14, "confirming paid delivery auto-restocks shelf from 2 to 14");

    // 10. Phase 3: Brand HQ, Master Catalog Sync, 1-Tap New Branch from Template, Franchise Royalty Invoice & Inter-Branch Transfer
    await cdp.evalJs(`document.getElementById("dash-tab-branches").click()`);
    await waitFor(`document.getElementById("dash-panel-branches")?.hidden === false`);
    await cdp.evalJs(`
      document.getElementById("brand-name").value = "Othis Group";
      document.getElementById("brand-royalty").value = "5";
      document.getElementById("brand-price-lock").checked = false;
      document.getElementById("btn-brand-save").click();
    `);
    await waitFor(`document.getElementById("brand-ok")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("btn-brand-sync-cat").click()`);
    await waitFor(`document.getElementById("brand-cat-meta")?.textContent.includes("2")`);

    // Create Branch 1 (Company-owned Retail) and Branch 2 (Franchisee Supermarket) from industry templates
    await cdp.evalJs(`
      document.getElementById("br-new-name").value = "Westlands Flagship";
      document.getElementById("br-new-town").value = "Nairobi";
      document.getElementById("br-new-industry").value = "retail";
      document.getElementById("br-new-ownership").value = "company";
      document.getElementById("btn-br-create").click();
    `);
    await waitFor(`document.querySelectorAll("#br-list .order-card").length === 1`);
    await cdp.evalJs(`
      document.getElementById("br-new-name").value = "Kilimani Franchise";
      document.getElementById("br-new-town").value = "Nairobi";
      document.getElementById("br-new-industry").value = "supermarket";
      document.getElementById("br-new-ownership").value = "franchisee";
      document.getElementById("btn-br-create").click();
    `);
    await waitFor(`document.querySelectorAll("#br-list .order-card").length === 2 && document.getElementById("tr-box")?.hidden === false`);

    // Mint Franchise Royalty Lightning invoice for Kilimani Franchise (5.0%)
    await cdp.evalJs(`document.querySelector('[data-branch-royalty="loc_br_2"]').click()`);
    await waitFor(`document.querySelectorAll("#roy-list .order-card").length === 1 && document.querySelector('[data-roy-pay="roy_test_1"]') !== null`);

    // Record inter-branch stock transfer (Westlands Flagship -> Kilimani Franchise: 4 x Cooking Oil 1L)
    await cdp.evalJs(`
      document.getElementById("tr-item").value = "Cooking Oil 1L";
      document.getElementById("tr-qty").value = "4";
      document.getElementById("btn-tr-send").click();
    `);
    await waitFor(`document.querySelectorAll("#tr-list .sale-row").length === 1`);
    assert.match(await cdp.evalJs(`document.querySelector("#tr-list .sale-row").textContent`), /Westlands Flagship -> Kilimani Franchise/);
    await snap("22-brand-branches-royalty-390x844");

    // 11. Phase 4: Wholesaler MOQ + Bulk Tiers & Manufacturer BOM Production Batch + Cascading Upward Restock
    await cdp.evalJs(`document.getElementById("dash-tab-team").click()`);
    await waitFor(`document.getElementById("dash-panel-team")?.hidden === false`);
    await cdp.evalJs(`(() => {
      const sel = document.getElementById("dash-industry");
      sel.value = "wholesaler";
      sel.dispatchEvent(new Event("change"));
      document.getElementById("btn-dash-save-setup").click();
    })()`);
    await waitFor(`document.getElementById("cat-tier-pill")?.textContent === "Wholesaler POS"`);
    await cdp.evalJs(`document.getElementById("btn-dash-back").click()`);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false && document.getElementById("cat-tier-pill")?.hidden === false`);

    // Add Wholesale item with MOQ 5 and Bulk tier 10:1800
    await cdp.evalJs(`document.getElementById("nav-items").click()`);
    await waitFor(`document.getElementById("pane-items")?.hidden === false`);
    await cdp.evalJs(`(() => {
      if (document.getElementById("add-item-box").hidden) document.getElementById("btn-toggle-add").click();
      document.getElementById("item-name").value = "Sugar Bale 24kg";
      document.getElementById("item-price").value = "2000";
      document.getElementById("item-stock").value = "30";
      document.getElementById("item-moq").value = "5";
      document.getElementById("item-tiers").value = "10:1800, 25:1700";
      document.getElementById("btn-add-item").click();
    })()`);
    await waitFor(`JSON.parse(localStorage.getItem("nd.items") || "[]").some((x) => x.name === "Sugar Bale 24kg")`);

    // Tap once in Catalogue -> jumps to MOQ 5 (KSh 10,000); step to 10 -> bulk tier 10:1800 applies (KSh 18,000)
    await cdp.evalJs(`document.getElementById("nav-catalogue").click()`);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false`);
    await cdp.evalJs(`(() => {
      const rows = [...document.querySelectorAll("#cat-list .pos-row")];
      const bale = rows.find((r) => r.textContent.includes("Sugar Bale 24kg"));
      bale.click();
    })()`);
    await waitFor(`document.getElementById("sell-badge")?.textContent === "5"`);
    await cdp.evalJs(`document.getElementById("nav-sell").click()`);
    await waitFor(`document.getElementById("pane-sell")?.hidden === false && document.getElementById("checkout-total-val")?.textContent === "KSh 10,000"`);
    await cdp.evalJs(`(() => {
      for (let i = 0; i < 5; i++) document.querySelector('#pos-basket-lines button[aria-label="+ Sugar Bale 24kg"]').click();
    })()`);
    await waitFor(`document.getElementById("checkout-total-val")?.textContent === "KSh 18,000"`);
    assert.match(await cdp.evalJs(`document.getElementById("pos-basket-lines").textContent`), /Bulk tier/, "Wholesaler basket displays active bulk price tier");
    await cdp.evalJs(`document.getElementById("btn-clear-basket").click()`);

    // Switch to Manufacturer -> add Raw Material (linked to Pembe Mills) & Finished Product -> BOM -> Production Batch -> Cascading Auto-Restock
    await cdp.evalJs(`document.getElementById("nav-sales").click()`);
    await waitFor(`document.getElementById("pane-sales")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("btn-owner-dash").click()`);
    await waitFor(`document.getElementById("view-dashboard")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("dash-tab-team").click()`);
    await waitFor(`document.getElementById("dash-panel-team")?.hidden === false`);
    await cdp.evalJs(`(() => {
      const sel = document.getElementById("dash-industry");
      sel.value = "manufacturer";
      sel.dispatchEvent(new Event("change"));
      document.getElementById("btn-dash-save-setup").click();
    })()`);
    await waitFor(`document.getElementById("cat-tier-pill")?.textContent === "Manufacturer POS"`);

    await cdp.evalJs(`document.getElementById("btn-dash-back").click()`);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("nav-items").click()`);
    await waitFor(`document.getElementById("pane-items")?.hidden === false`);
    await cdp.evalJs(`(() => {
      if (document.getElementById("add-item-box").hidden) document.getElementById("btn-toggle-add").click();
      document.getElementById("item-name").value = "Maize Grain kg";
      document.getElementById("item-price").value = "60";
      document.getElementById("item-stock").value = "55";
      document.getElementById("item-reorder").value = "20";
      document.getElementById("item-reorder-qty").value = "100";
      const supSel = document.getElementById("item-supplier");
      supSel.value = supSel.options[1].value;
      document.getElementById("item-is-raw").checked = true;
      document.getElementById("btn-add-item").click();
    })()`);
    await waitFor(`JSON.parse(localStorage.getItem("nd.items") || "[]").some((x) => x.name === "Maize Grain kg")`);
    await cdp.evalJs(`(() => {
      if (document.getElementById("add-item-box").hidden) document.getElementById("btn-toggle-add").click();
      document.getElementById("item-name").value = "Flour Carton";
      document.getElementById("item-price").value = "1500";
      document.getElementById("item-stock").value = "0";
      document.getElementById("item-batch").value = "LOT-INIT";
      document.getElementById("btn-add-item").click();
    })()`);
    await waitFor(`JSON.parse(localStorage.getItem("nd.items") || "[]").some((x) => x.name === "Flour Carton")`);

    // Open Dashboard -> Restock -> Manufacturer BOM & Batch panel
    await cdp.evalJs(`document.getElementById("nav-sales").click()`);
    await waitFor(`document.getElementById("pane-sales")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("btn-owner-dash").click()`);
    await waitFor(`document.getElementById("view-dashboard")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("dash-tab-restock").click()`);
    await waitFor(`document.getElementById("supply-mfg-sec")?.hidden === false`);

    // Link BOM: 20 x Maize Grain kg per Flour Carton
    await cdp.evalJs(`(() => {
      const items = JSON.parse(localStorage.getItem("nd.items") || "[]");
      const fin = items.find((x) => x.name === "Flour Carton");
      const raw = items.find((x) => x.name === "Maize Grain kg");
      document.getElementById("bom-finished").value = fin.id;
      document.getElementById("bom-finished").dispatchEvent(new Event("change"));
      document.getElementById("bom-raw").value = raw.id;
      document.getElementById("bom-qty").value = "20";
      document.getElementById("btn-bom-add").click();
    })()`);
    await waitFor(`document.querySelectorAll("#bom-list .order-card").length === 1`);

    // Run production batch of 2 x Flour Carton (LOT-2026-12Z) -> depletes Maize Grain kg 55 -> 15 (<= 20) -> auto-cascades upward Restock PO!
    await cdp.evalJs(`(() => {
      const items = JSON.parse(localStorage.getItem("nd.items") || "[]");
      const fin = items.find((x) => x.name === "Flour Carton");
      document.getElementById("bat-finished").value = fin.id;
      document.getElementById("bat-qty").value = "2";
      document.getElementById("bat-no").value = "LOT-2026-12Z";
      document.getElementById("btn-bat-run").click();
    })()`);
    await waitFor(`document.querySelectorAll("#bat-list .order-card").length === 1 && JSON.parse(localStorage.getItem("nd.restockOut") || "[]").some((p) => p.itemName === "Maize Grain kg")`);
    const mfgItems = await cdp.evalJs(`JSON.parse(localStorage.getItem("nd.items") || "[]")`);
    assert.equal(mfgItems.find((x) => x.name === "Flour Carton").stock, 2, "production batch increments finished stock");
    assert.equal(mfgItems.find((x) => x.name === "Flour Carton").batchNo, "LOT-2026-12Z", "production batch stamps lot number");
    assert.equal(mfgItems.find((x) => x.name === "Maize Grain kg").stock, 15, "production batch depletes BOM raw material (55 - 40 = 15)");
    assert.match(await cdp.evalJs(`document.getElementById("supply-ok").textContent`), /Upstream restock auto-sent/, "depleting raw material below reorderAt cascades upward restock PO");
    await snap("23-manufacturer-bom-batch-390x844");

    // 12. Phase 5: Service Industry POS Faces (Pharmacy FEFO/Generic, Garage Job Cards + Spare-Parts Auto-Restock, Salon Commissions)
    // 12a. Pharmacy: generic active-ingredient search + FEFO expiry alert on Owner Dashboard
    await cdp.evalJs(`document.getElementById("dash-tab-team").click()`);
    await waitFor(`document.getElementById("dash-panel-team")?.hidden === false`);
    await cdp.evalJs(`(() => {
      const sel = document.getElementById("dash-industry");
      sel.value = "pharmacy";
      sel.dispatchEvent(new Event("change"));
      document.getElementById("btn-dash-save-setup").click();
    })()`);
    await waitFor(`document.getElementById("cat-tier-pill")?.textContent === "Pharmacy POS"`);
    await cdp.evalJs(`document.getElementById("btn-dash-back").click()`);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("nav-items").click()`);
    await waitFor(`document.getElementById("pane-items")?.hidden === false`);
    await cdp.evalJs(`(() => {
      if (document.getElementById("add-item-box").hidden) document.getElementById("btn-toggle-add").click();
      document.getElementById("item-name").value = "Panadol Extra";
      document.getElementById("item-price").value = "150";
      document.getElementById("item-stock").value = "12";
      document.getElementById("item-generic").value = "Paracetamol 500mg";
      document.getElementById("item-expiry").value = "2026-11";
      document.getElementById("item-pharma-batch").value = "B2026-09";
      document.getElementById("item-controlled").checked = true;
      document.getElementById("btn-add-item").click();
    })()`);
    await waitFor(`JSON.parse(localStorage.getItem("nd.items") || "[]").some((x) => x.name === "Panadol Extra")`);
    await cdp.evalJs(`document.getElementById("nav-catalogue").click()`);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false`);
    await cdp.evalJs(`(() => {
      const s = document.getElementById("cat-search");
      s.value = "paracetamol";
      s.dispatchEvent(new Event("input"));
    })()`);
    assert.equal(await cdp.evalJs(`document.querySelectorAll("#cat-list .pos-row").length`), 1, "Pharmacy generic active-ingredient search finds Panadol Extra");
    assert.match(await cdp.evalJs(`document.querySelector("#cat-list .pos-row").textContent`), /Expired 2026-11.*Rx/, "Pharmacy row displays FEFO expiry & Rx tag");
    await cdp.evalJs(`(() => { const s = document.getElementById("cat-search"); s.value = ""; s.dispatchEvent(new Event("input")); })()`);

    // Verify Owner Dashboard Overview flags FEFO expiry alert
    await cdp.evalJs(`document.getElementById("nav-sales").click()`);
    await waitFor(`document.getElementById("pane-sales")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("btn-owner-dash").click()`);
    await waitFor(`document.getElementById("view-dashboard")?.hidden === false && document.getElementById("svc-dash-card")?.hidden === false`);
    assert.match(await cdp.evalJs(`document.getElementById("svc-dash-list").textContent`), /Panadol Extra \(Paracetamol 500mg\)/, "Owner Dashboard displays Pharmacy FEFO expiry alert");

    // 12b. Garage: Vehicle Plate Job Card (Quoted -> Repairing -> Ready -> Paid) + Spare Parts Auto-Restock
    await cdp.evalJs(`document.getElementById("dash-tab-team").click()`);
    await waitFor(`document.getElementById("dash-panel-team")?.hidden === false`);
    await cdp.evalJs(`(() => {
      const sel = document.getElementById("dash-industry");
      sel.value = "garage";
      sel.dispatchEvent(new Event("change"));
      document.getElementById("btn-dash-save-setup").click();
    })()`);
    await waitFor(`document.getElementById("cat-tier-pill")?.textContent === "Garage POS"`);
    await cdp.evalJs(`document.getElementById("btn-dash-back").click()`);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("nav-items").click()`);
    await waitFor(`document.getElementById("pane-items")?.hidden === false`);
    await cdp.evalJs(`(() => {
      if (document.getElementById("add-item-box").hidden) document.getElementById("btn-toggle-add").click();
      document.getElementById("item-name").value = "Oil Filter";
      document.getElementById("item-price").value = "1200";
      document.getElementById("item-stock").value = "2";
      document.getElementById("item-reorder").value = "2";
      document.getElementById("item-reorder-qty").value = "15";
      const supSel = document.getElementById("item-supplier");
      supSel.value = supSel.options[1].value;
      document.getElementById("btn-add-item").click();
    })()`);
    await waitFor(`JSON.parse(localStorage.getItem("nd.items") || "[]").some((x) => x.name === "Oil Filter")`);
    await cdp.evalJs(`document.getElementById("nav-catalogue").click()`);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false`);
    await cdp.evalJs(`(() => {
      const row = [...document.querySelectorAll("#cat-list .pos-row")].find((r) => r.textContent.includes("Oil Filter"));
      row.click();
    })()`);
    await cdp.evalJs(`document.getElementById("nav-sell").click()`);
    await waitFor(`document.getElementById("pane-sell")?.hidden === false && document.getElementById("svc-basket-bar")?.hidden === false`);
    await cdp.evalJs(`
      document.getElementById("svc-ref-input").value = "KDA 456B";
      document.getElementById("svc-note-input").value = "Full service";
      document.getElementById("btn-svc-ticket").click();
    `);
    await waitFor(`document.querySelectorAll("#svc-tickets-list .order-card").length === 1`);
    // Advance Quoted -> Repairing -> Ready
    await cdp.evalJs(`document.querySelector('#svc-tickets-list [data-svc-advance]').click()`);
    await waitFor(`document.querySelector('#svc-tickets-list .order-card')?.textContent.includes("Repairing")`);
    await cdp.evalJs(`document.querySelector('#svc-tickets-list [data-svc-advance]').click()`);
    await waitFor(`document.querySelector('#svc-tickets-list .order-card')?.textContent.includes("Ready")`);
    await snap("24-garage-job-card-390x844");
    // Pay job card -> settles via Lightning, deducts Oil Filter 2 -> 1, and triggers spare-parts Supplier PO!
    await cdp.evalJs(`document.querySelector('#svc-tickets-list [data-svc-pay]').click()`);
    await waitFor(`document.getElementById("view-paid")?.hidden === false`, 8000);
    assert.equal(await cdp.evalJs(`JSON.parse(localStorage.getItem("nd.items") || "[]").find((x) => x.name === "Oil Filter")?.stock`), 1, "paying Garage job card deducts attached spare part");
    assert.ok(await cdp.evalJs(`JSON.parse(localStorage.getItem("nd.restockOut") || "[]").some((p) => p.itemName === "Oil Filter")`), "low spare part after Garage job auto-triggers Supplier Restock PO");
    await cdp.evalJs(`document.getElementById("btn-new-sale").click()`);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false`);

    // 12c. Salon: Stylist assignment + Commission % -> paid sale -> Owner Dashboard Staff Commissions
    await cdp.evalJs(`document.getElementById("nav-sales").click()`);
    await waitFor(`document.getElementById("pane-sales")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("btn-owner-dash").click()`);
    await waitFor(`document.getElementById("view-dashboard")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("dash-tab-team").click()`);
    await waitFor(`document.getElementById("dash-panel-team")?.hidden === false`);
    await cdp.evalJs(`(() => {
      const sel = document.getElementById("dash-industry");
      sel.value = "salon";
      sel.dispatchEvent(new Event("change"));
      document.getElementById("btn-dash-save-setup").click();
    })()`);
    await waitFor(`document.getElementById("cat-tier-pill")?.textContent === "Salon POS"`);
    await cdp.evalJs(`document.getElementById("btn-dash-back").click()`);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("nav-items").click()`);
    await waitFor(`document.getElementById("pane-items")?.hidden === false`);
    await cdp.evalJs(`(() => {
      if (document.getElementById("add-item-box").hidden) document.getElementById("btn-toggle-add").click();
      document.getElementById("item-name").value = "Knotless Braids";
      document.getElementById("item-price").value = "3000";
      document.getElementById("item-stock").value = "99";
      document.getElementById("item-duration").value = "90";
      document.getElementById("btn-add-item").click();
    })()`);
    await waitFor(`JSON.parse(localStorage.getItem("nd.items") || "[]").some((x) => x.name === "Knotless Braids")`);
    await cdp.evalJs(`document.getElementById("nav-catalogue").click()`);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false`);
    await cdp.evalJs(`(() => {
      const row = [...document.querySelectorAll("#cat-list .pos-row")].find((r) => r.textContent.includes("Knotless Braids"));
      row.click();
    })()`);
    await cdp.evalJs(`document.getElementById("nav-sell").click()`);
    await waitFor(`document.getElementById("pane-sell")?.hidden === false && document.getElementById("svc-basket-bar")?.hidden === false`);
    await cdp.evalJs(`
      document.getElementById("svc-staff-select").value = "Amina";
      document.getElementById("svc-comm-pct").value = "30";
      document.getElementById("btn-pay-now").click();
    `);
    await waitFor(`document.getElementById("view-paid")?.hidden === false`, 8000);
    await cdp.evalJs(`document.getElementById("btn-new-sale").click()`);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("nav-sales").click()`);
    await waitFor(`document.getElementById("pane-sales")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("btn-owner-dash").click()`);
    await waitFor(`document.getElementById("view-dashboard")?.hidden === false && document.getElementById("svc-dash-card")?.hidden === false`);
    assert.match(await cdp.evalJs(`document.getElementById("svc-dash-list").textContent`), /Amina \(1\)Comm KSh 900/, "Owner Dashboard tallies Salon stylist commission (30% of KSh 3,000 = KSh 900)");
    await snap("25-salon-commissions-390x844");

    // 12d. NGO / Community Program: Grant / Project code auto-prefill + Grant Audit Summary
    await cdp.evalJs(`document.getElementById("dash-tab-team").click()`);
    await waitFor(`document.getElementById("dash-panel-team")?.hidden === false`);
    await cdp.evalJs(`(() => {
      const sel = document.getElementById("dash-industry");
      sel.value = "ngo";
      sel.dispatchEvent(new Event("change"));
      document.getElementById("btn-dash-save-setup").click();
    })()`);
    await waitFor(`document.getElementById("cat-tier-pill")?.textContent === "NGO / Program"`);
    await cdp.evalJs(`document.getElementById("btn-dash-back").click()`);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("nav-items").click()`);
    await waitFor(`document.getElementById("pane-items")?.hidden === false`);
    await cdp.evalJs(`(() => {
      if (document.getElementById("add-item-box").hidden) document.getElementById("btn-toggle-add").click();
      document.getElementById("item-name").value = "School Feeding Kit";
      document.getElementById("item-price").value = "500";
      document.getElementById("item-stock").value = "20";
      document.getElementById("item-project-code").value = "GRANT-2026-KSM";
      document.getElementById("btn-add-item").click();
    })()`);
    await waitFor(`JSON.parse(localStorage.getItem("nd.items") || "[]").some((x) => x.name === "School Feeding Kit")`);
    await cdp.evalJs(`document.getElementById("nav-catalogue").click()`);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false`);
    await cdp.evalJs(`(() => {
      const row = [...document.querySelectorAll("#cat-list .pos-row")].find((r) => r.textContent.includes("School Feeding Kit"));
      row.click();
    })()`);
    await cdp.evalJs(`document.getElementById("nav-sell").click()`);
    await waitFor(`document.getElementById("pane-sell")?.hidden === false && document.getElementById("svc-ref-input")?.value === "GRANT-2026-KSM"`);
    await cdp.evalJs(`document.getElementById("btn-pay-now").click()`);
    await waitFor(`document.getElementById("view-paid")?.hidden === false`, 8000);
    await cdp.evalJs(`document.getElementById("btn-new-sale").click()`);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("nav-sales").click()`);
    await waitFor(`document.getElementById("pane-sales")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("btn-owner-dash").click()`);
    await waitFor(`document.getElementById("view-dashboard")?.hidden === false && document.getElementById("svc-dash-card")?.hidden === false`);
    assert.match(await cdp.evalJs(`document.getElementById("svc-dash-list").textContent`), /GRANT-2026-KSM \(1\)KSh 500/, "Owner Dashboard displays Grant / Project audit summary");
    await snap("28-ngo-grant-audit-390x844");

    // 12e. Mobile soft-keyboard visibility (390x340): Publish form inputs & CTA stay unobstructed above keyboard
    await cdp.evalJs(`document.getElementById("btn-dash-back").click()`);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("nav-items").click()`);
    await waitFor(`document.getElementById("pane-items")?.hidden === false`);
    await cdp.evalJs(`if (document.getElementById("pub-form").hidden) document.getElementById("btn-pub-toggle").click()`);
    await waitFor(`document.getElementById("pub-form")?.hidden === false`);
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 340, deviceScaleFactor: 2, mobile: true });
    await cdp.evalJs(`(() => {
      const el = document.getElementById("pub-name");
      el.focus();
      el.value = "Othis Fish Rumours";
      el.dispatchEvent(new Event("input"));
    })()`);
    await waitFor(`document.documentElement.classList.contains("nd-kb") && document.documentElement.classList.contains("nd-kb-form")`);
    await new Promise((r) => setTimeout(r, 220));
    const kbName = await cdp.evalJs(`(() => {
      const r = document.getElementById("pub-name").getBoundingClientRect();
      const nav = document.querySelector(".pos-nav").getBoundingClientRect();
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), navH: Math.round(nav.height), innerH: window.innerHeight };
    })()`);
    assert.equal(kbName.navH, 0, "bottom nav hides while typing so keyboard never covers inputs");
    assert.ok(kbName.top >= 0 && kbName.bottom <= kbName.innerH, `Shop name input stays visible above 340px keyboard (${kbName.top}..${kbName.bottom} in 0..${kbName.innerH})`);
    await cdp.evalJs(`(() => {
      const el = document.getElementById("pub-town");
      el.focus();
      el.value = "Kisumu";
      el.dispatchEvent(new Event("input"));
    })()`);
    await new Promise((r) => setTimeout(r, 220));
    const kbTown = await cdp.evalJs(`(() => {
      const r = document.getElementById("pub-town").getBoundingClientRect();
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), innerH: window.innerHeight };
    })()`);
    assert.ok(kbTown.top >= 0 && kbTown.bottom <= kbTown.innerH, `Town input stays visible above 340px keyboard (${kbTown.top}..${kbTown.bottom} in 0..${kbTown.innerH})`);
    await snap("29-publish-keyboard-390x340");
    const kbBtn = await cdp.evalJs(`(() => {
      const b = document.getElementById("btn-pub-save");
      b.scrollIntoView({ block: "nearest" });
      const r = b.getBoundingClientRect();
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), innerH: window.innerHeight };
    })()`);
    assert.ok(kbBtn.top >= 0 && kbBtn.bottom <= kbBtn.innerH, `Publish Catalogue button scrolls cleanly above keyboard (${kbBtn.top}..${kbBtn.bottom} in 0..${kbBtn.innerH})`);
    await cdp.evalJs(`document.activeElement?.blur()`);
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await waitFor(`!document.documentElement.classList.contains("nd-kb")`);
    assert.ok(await cdp.evalJs(`document.querySelector(".pos-nav").getBoundingClientRect().height > 40`), "bottom nav restores cleanly after keyboard closes");

    // 13. Buyer POS Discovery, Proof-of-Trade Trust Badges, Pharmacy Generic Search, Wholesale MOQ/Bulk Tiers & B2B Supplier Bridge
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${server.port}/ndalashi/shops.html` });
    await waitFor(`document.querySelectorAll("#shops-list .shop-row").length === 3`);
    const bm = await cdp.evalJs(`({ docScrollH: document.documentElement.scrollHeight, innerH: window.innerHeight })`);
    assert.ok(bm.docScrollH <= bm.innerH + 1, `390x844 Buyer POS: shell must not scroll (${bm.docScrollH} <= ${bm.innerH})`);
    assert.equal(await cdp.evalJs(`document.getElementById("town-filter").hidden`), false, "Town filter appears when multiple towns exist");
    assert.match(await cdp.evalJs(`document.getElementById("shops-list").textContent`), /14 verified orders/, "Proof-of-Trade settled order count displays on shop card");
    await snap("26-buyer-discovery-trust-390x844");

    // Sector filter -> Pharmacy -> search by generic active ingredient inside pharmacy shelf
    await cdp.evalJs(`document.querySelector('[data-sector-chip="pharmacy"]').click()`);
    await waitFor(`document.querySelectorAll("#shops-list .shop-row").length === 1`);
    await cdp.evalJs(`document.querySelector('[data-open-shop="nds_pharma_1"]').click()`);
    await waitFor(`document.getElementById("shop-view-name")?.textContent === "GoodLife Pharmacy"`);
    await cdp.evalJs(`(() => { const s = document.getElementById("buyer-search"); s.value = "paracetamol"; s.dispatchEvent(new Event("input")); })()`);
    assert.equal(await cdp.evalJs(`document.querySelectorAll("#shops-list .shop-row").length`), 1, "Pharmacy buyer searches by generic active ingredient");
    assert.match(await cdp.evalJs(`document.querySelector("#shops-list .shop-row").textContent`), /Paracetamol 500mg.*Rx/);

    // Switch to Wholesale -> Save favorite + Add as my supplier (B2B bridge) + MOQ 5 & Bulk tier 10:1800 in Cart
    await cdp.evalJs(`document.getElementById("btn-all-shops").click()`);
    await waitFor(`document.getElementById("shops-head")?.hidden === false`);
    await cdp.evalJs(`document.querySelector('[data-sector-chip="wholesale"]').click()`);
    await waitFor(`document.querySelectorAll("#shops-list .shop-row").length === 1`);
    await cdp.evalJs(`document.querySelector('[data-open-shop="nds_wh_1"]').click()`);
    await waitFor(`document.getElementById("btn-add-as-supplier")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("btn-shop-fav").click(); document.getElementById("btn-add-as-supplier").click();`);
    await waitFor(`document.getElementById("shops-ok")?.hidden === false`);
    assert.ok(await cdp.evalJs(`JSON.parse(localStorage.getItem("nd.suppliers") || "[]").some((s) => s.lnName === "pembe")`), "B2B 'Add as my supplier' saves Wholesaler into Seller POS suppliers");
    await snap("27-buyer-wholesale-b2b-390x844");

    // Tap Flour Bale once -> jumps to MOQ 5 (KSh 10,000); step to 10 in Cart -> Bulk tier KSh 18,000
    await cdp.evalJs(`document.querySelector('[data-pick-item="Flour Bale"]').click()`);
    await waitFor(`document.getElementById("cart-badge")?.textContent === "5"`);
    await cdp.evalJs(`document.getElementById("nav-cart").click()`);
    await waitFor(`document.getElementById("pane-cart")?.hidden === false && document.getElementById("send-order-text")?.textContent.includes("KSh 10,000")`);
    await cdp.evalJs(`(() => { for (let i = 0; i < 5; i++) document.querySelectorAll('#cart-lines .step-btn')[1].click(); })()`);
    await waitFor(`document.getElementById("send-order-text")?.textContent.includes("KSh 18,000")`);
    assert.match(await cdp.evalJs(`document.getElementById("cart-lines").textContent`), /Bulk tier/, "Buyer Cart displays active wholesale bulk tier");

    assert.deepEqual(cdp.errors, [], `zero runtime/console errors: ${cdp.errors.join("; ")}`);
  } finally {
    await cdp.close();
    server.srv.closeAllConnections?.();
    server.srv.close();
  }
});
