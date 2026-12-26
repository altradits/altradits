(function () {
  var card = document.getElementById("holdChoice");
  if (!card) return;
  try {
    if (localStorage.getItem("ye-hold-choice-dismissed") === "1") { card.hidden = true; return; }
  } catch (e) { /* storage unavailable: the card stays for this visit */ }
  var dismiss = document.getElementById("holdChoiceDismiss");
  if (dismiss) dismiss.addEventListener("click", function () {
    try { localStorage.setItem("ye-hold-choice-dismissed", "1"); } catch (e) {}
    card.hidden = true;
  });
})();
