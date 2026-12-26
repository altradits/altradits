// Create the Via Alpina lodge YeBente wallet and point booking at it.
//
// Run ONCE, on the machine whose store the live server uses (production),
// with wallets switched on:
//
//   VIA_ALPINA_WALLET_PIN=______ YEBENTE_WALLETS=on \
//     node bin/via-alpina-setup-wallet.mjs [--handle viaalpina] [--email you@lodge.ke] [--force]
//
// The PIN comes from the VIA_ALPINA_WALLET_PIN environment variable only:
// Stanley sets it in his own shell, so no PIN is typed into chat, code or
// a command line. The recovery phrase prints once: write it down and keep
// it with the lodge papers. The session token is never printed.
//
// Re-running without --force only reports the existing setup.
// Exit codes: 0 set up (or already set up), 1 refused.
import { getJSON, setJSON } from "../lib/store.js";
import * as yw from "../lib/ywallet.js";

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : null;
};
const handle = (opt("--handle") || process.env.VIA_ALPINA_HANDLE || "viaalpina").toLowerCase();
const email = opt("--email") || undefined;
const force = args.includes("--force");

const existing = await getJSON("va:lodge");
if (existing?.handle && !force) {
  const w = await yw.walletByHandle(existing.handle);
  console.log(`Via Alpina booking already points at a wallet:`);
  console.log(`  handle:  ${existing.handle}`);
  console.log(`  address: ${existing.handle}@${yw.DOMAIN()}`);
  console.log(`  wallet:  ${existing.walletId} (balance ${w ? w.balance : "?"} sats)`);
  console.log(`Use --force only to create a replacement wallet.`);
  process.exit(0);
}

const pin = process.env.VIA_ALPINA_WALLET_PIN || "";
if (!pin) {
  console.error("Set VIA_ALPINA_WALLET_PIN in your shell first (6 digits). Never pass it as a command-line argument.");
  process.exit(1);
}
if (!yw.walletsOn()) {
  console.error("YeBente wallets are off here. Re-run with YEBENTE_WALLETS=on in the environment.");
  process.exit(1);
}

let created;
try {
  created = await yw.createWallet({ pin, handle, email, site: process.env.SITE_URL });
} catch (e) {
  console.error(`Wallet not created: ${e.message}`);
  process.exit(1);
}
const { wallet, recovery } = created;
await setJSON("va:lodge", {
  walletId: wallet.id, handle: wallet.handle,
  address: wallet.address, createdAt: new Date().toISOString(),
});
console.log(`Lodge wallet created and booking now points at it:`);
console.log(`  address: ${wallet.address}`);
console.log(`  wallet:  ${wallet.id}`);
console.log(`\nWrite down the recovery phrase now. It is shown once:`);
console.log(`  ${recovery}`);
console.log(`\nHand the lodge the handle and address above, and keep the phrase safe.`);
