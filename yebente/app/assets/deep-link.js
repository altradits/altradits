// Wallet deep links (#create, #login, #recover=...) are read by the app
// bundle once at startup. If the app is already open, only the fragment
// changes and nothing reacts, so the link looks dead. Reloading once on
// such a fragment change lets the startup reader apply it. The bundle
// clears the fragment after reading it, so this cannot loop.
(function () {
  function wanted() {
    var key = window.location.hash.slice(1).split("=")[0];
    return key === "create" || key === "login" || key === "recover";
  }
  window.addEventListener("hashchange", function () {
    if (wanted()) window.location.reload();
  });
})();
