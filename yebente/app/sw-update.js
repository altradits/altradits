/* Ye₿ente app background updates: check for a new service worker every
   minute, on focus, and on return to the tab. The wallet never reloads
   itself mid-use; a ready update applies on the next cold start. */
(function () {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.ready.then(function (reg) {
    var check = function () { reg.update().catch(function () {}); };
    setInterval(check, 60_000);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) check(); });
  }).catch(function () {});
})();
