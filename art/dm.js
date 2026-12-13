/* Buyer questions over Nostr (NIP-17 gift wrap). No account, no phone
 * number, no server: the buyer's key lives sealed on this phone
 * (dm-vault.js) and questions go straight to the relays, where the
 * seller's app reads them. Needs art/vendor/nostr.js loaded first. */
(function () {
  "use strict";
  // The same four relays as everything Nostr here (test/art-dm.test.mjs
  // pins the sets equal): one relay set, two uses.
  var RELAYS = [
    "wss://relay.getalby.com/v1",
    "wss://nos.lol",
    "wss://relay.primal.net",
    "wss://relay.snort.social",
  ];
  var STORE_KEY = "artdm_v1";
  var TEXT_MAX = 500;
  var TIMEOUT_MS = 15000;
  var HEX64 = /^[0-9a-f]{64}$/;

  function nostr() {
    if (!window.NostrArt) throw new Error("The message library did not load. Reload the page.");
    return window.NostrArt;
  }
  function hexToBytes(h) {
    var b = new Uint8Array(h.length / 2);
    for (var i = 0; i < b.length; i++) b[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
    return b;
  }
  function bytesToHex(b) {
    var h = "";
    b.forEach(function (x) { h += x.toString(16).padStart(2, "0"); });
    return h;
  }
  function cleanText(text) {
    var t = String(text || "").replace(/\s+/g, " ").trim();
    if (!t) throw new Error("Write the question first.");
    if (t.length > TEXT_MAX) throw new Error("Keep it under " + TEXT_MAX + " characters.");
    return t;
  }
  function loadStored() {
    try {
      var c = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
      if (!c || !HEX64.test(c.pubkey || "") || !c.sealed || typeof c.sealed.iv !== "string") return null;
      return c;
    } catch (e) { return null; }
  }

  var pool = null;
  function sharedPool() {
    if (!pool) pool = new (nostr().SimplePool)();
    return pool;
  }
  function closePool() {
    try { pool && pool.close(RELAYS); } catch (e) { /* sockets close themselves */ }
  }

  // The buyer's identity, made on first question. { pubkey, npub, privHex }.
  function ensureKey() {
    var lib = nostr();
    var stored = loadStored();
    if (stored) {
      return window.ArtDmVault.decryptSecret(stored.sealed).then(function (privHex) {
        if (!HEX64.test(privHex)) throw new Error("The saved identity would not open. Ask again.");
        return { pubkey: stored.pubkey, npub: stored.npub, privHex: privHex };
      }, function () { throw new Error("The saved identity would not open. Ask again."); });
    }
    var priv = lib.generateSecretKey();
    var pubkey = lib.getPublicKey(priv);
    var privHex = bytesToHex(priv);
    return window.ArtDmVault.encryptSecret(privHex).then(function (sealed) {
      var rec = { pubkey: pubkey, npub: lib.nip19.npubEncode(pubkey), sealed: sealed };
      localStorage.setItem(STORE_KEY, JSON.stringify(rec));
      return { pubkey: pubkey, npub: rec.npub, privHex: privHex };
    }, function () { throw new Error("This browser would not keep the identity. Try again."); });
  }

  function sendQuestion(npub, text) {
    var lib = nostr();
    var to;
    try {
      var d = lib.nip19.decode(String(npub || "").trim());
      if (d.type !== "npub") throw new Error("bad");
      to = d.data;
    } catch (e) { return Promise.reject(new Error("The artist address is not valid.")); }
    var body;
    try { body = cleanText(text); } catch (e) { return Promise.reject(e); }
    return ensureKey().then(function (me) {
      var wrap;
      try { wrap = lib.nip17.wrapEvent(hexToBytes(me.privHex), { publicKey: to }, body); }
      catch (e) { throw new Error("The question would not seal. Try again."); }
      var p = sharedPool();
      return Promise.allSettled(RELAYS.map(function (url) { return p.publish([url], wrap); })).then(function (rs) {
        closePool();
        if (!rs.some(function (r) { return r.status === "fulfilled"; })) throw new Error("No relay took the question. Try again.");
        return { sent: true, npub: me.npub };
      });
    });
  }

  // Newest first: [{ from, npub, text, at }]. Empty when never asked.
  function readReplies() {
    var stored = loadStored();
    if (!stored) return Promise.resolve([]);
    return window.ArtDmVault.decryptSecret(stored.sealed).then(function (privHex) {
      if (!HEX64.test(privHex)) throw new Error("The saved identity would not open. Ask again.");
      var lib = nostr();
      var seen = {};
      var out = [];
      var p = sharedPool();
      return new Promise(function (resolve) {
        var sub = null;
        var finished = false;
        var done = function () {
          if (finished) return;
          finished = true;
          try { sub && sub.close("done"); } catch (e) { /* already closed */ }
          closePool();
          out.sort(function (a, b) { return b.at - a.at; });
          resolve(out.slice(0, 50));
        };
        var timer = setTimeout(done, TIMEOUT_MS);
        var eosed = 0;
        sub = p.subscribeMany(RELAYS, { kinds: [1059], "#p": [stored.pubkey], limit: 50 }, {
          onevent: function (ev) {
            if (seen[ev.id]) return;
            seen[ev.id] = 1;
            try {
              var rumor = lib.nip17.unwrapEvent(ev, hexToBytes(privHex));
              var text = String(rumor.content || "");
              if (rumor.kind !== 14 || !text || text.length > 2000) return;
              out.push({ from: rumor.pubkey, npub: lib.nip19.npubEncode(rumor.pubkey), text: text, at: rumor.created_at || ev.created_at });
            } catch (e) { /* not ours to open */ }
          },
          oneose: function () {
            eosed += 1;
            if (eosed >= RELAYS.length) { clearTimeout(timer); done(); }
          },
        });
      });
    }, function () { throw new Error("The saved identity would not open. Ask again."); });
  }

  window.ArtDm = { relays: RELAYS, textMax: TEXT_MAX, ensureKey: ensureKey, sendQuestion: sendQuestion, readReplies: readReplies };
})();
