if (window.top !== window.self) { try { window.top.location = window.self.location; } catch (e) {} }
// Ye₿ente entry choice. A choice made this session forwards straight to
// that wallet (in-app links back to /yebente keep working); a fresh visit
// shows the choice. Custodial deep links (#create, #login, #recover=)
// belong to the custodial app and forward with their fragment intact.
(function () {
  var TARGETS = { custodial: "/yebente/app/", yourkeys: "/self-custody/" };
  function go(kind) {
    try { sessionStorage.setItem("yebente-choice", kind); } catch (e) {}
    window.location.href = TARGETS[kind] + window.location.search + window.location.hash;
  }
  document.querySelectorAll("[data-choice]").forEach(function (a) {
    a.addEventListener("click", function (ev) {
      ev.preventDefault();
      go(a.getAttribute("data-choice"));
    });
  });
  var saved = "";
  try { saved = sessionStorage.getItem("yebente-choice") || ""; } catch (e) {}
  if (saved && TARGETS[saved]) { go(saved); return; }
  var h = window.location.hash.slice(1).split("=")[0];
  if (h === "create" || h === "login" || h === "recover") go("custodial");
})();
