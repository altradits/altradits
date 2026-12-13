/* The buyer key vault: the buyer's messaging key, sealed at rest.
 * Same pattern as the Ye₿ente NWC vault: AES-GCM under a key the browser
 * keeps non-extractable in IndexedDB. A thief with a copy of the storage
 * files gets a blob they cannot open. */
(function () {
  "use strict";
  var DB = "artdm", STORE = "keys", ID = "buyer";

  function db() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB, 1);
      req.onupgradeneeded = function () {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function tx(mode, fn) {
    return db().then(function (d) {
      return new Promise(function (resolve, reject) {
        var r = fn(d.transaction(STORE, mode).objectStore(STORE));
        r.onsuccess = function () { resolve(r.result); };
        r.onerror = function () { reject(r.error); };
      });
    });
  }
  function b64(bytes) {
    var s = "";
    bytes.forEach(function (b) { s += String.fromCharCode(b); });
    return btoa(s);
  }
  function unb64(s) {
    var bin = atob(s), b = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    return b;
  }
  function hexToBytes(h) {
    var b = new Uint8Array(h.length / 2);
    for (var i = 0; i < b.length; i++) b[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
    return b;
  }
  function bytesToHex(bytes) {
    var h = "";
    bytes.forEach(function (b) { h += b.toString(16).padStart(2, "0"); });
    return h;
  }
  function vaultKey() {
    return tx("readonly", function (s) { return s.get(ID); }).then(function (have) {
      if (have) return have;
      return crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"])
        .then(function (key) { return tx("readwrite", function (s) { return s.put(key, ID); }).then(function () { return key; }); });
    }, function () {
      return crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"])
        .then(function (key) { return tx("readwrite", function (s) { return s.put(key, ID); }).then(function () { return key; }); });
    });
  }

  window.ArtDmVault = {
    encryptSecret: function (secretHex) {
      return vaultKey().then(function (key) {
        var iv = crypto.getRandomValues(new Uint8Array(12));
        return crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, key, hexToBytes(secretHex)).then(function (data) {
          return { iv: b64(iv), data: b64(new Uint8Array(data)) };
        });
      });
    },
    decryptSecret: function (sealed) {
      return vaultKey().then(function (key) {
        return crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(sealed.iv) }, key, unb64(sealed.data)).then(function (data) {
          return bytesToHex(new Uint8Array(data));
        });
      });
    },
  };
})();
