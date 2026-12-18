(async () => {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  let T;
  try { const r = await fetch("/api/tracker"); T = await r.json(); if (!r.ok) throw new Error(T.error); }
  catch (e) {
    const msg = `<p class="muted">${esc(e.message || "GitHub can't be reached right now.")}</p>`;
    $("#today").innerHTML = msg;
    for (const id of ["reviews", "billboard", "journey", "remembered", "rules", "projects", "done", "miles"]) {
      const el = document.getElementById(id);
      if (el) el.innerHTML = `<li>${esc(e.message || "GitHub can't be reached right now.")}</li>`;
    }
    for (const id of ["builder", "stats", "lane"]) {
      const el = document.getElementById(id);
      if (el) el.innerHTML = msg;
    }
    const tb = document.getElementById("blocks");
    if (tb) tb.innerHTML = `<tr><td colspan="4">${esc(e.message || "GitHub can't be reached right now.")}</td></tr>`;
    return;
  }
  const B = T.builder;
  if (B) {
    const res = (d) => (d.resources || []).map((r) => `<a href="${esc(r.url)}">${esc(r.label)}</a>`).join("");
    let h = "";
    if (B.repoState !== "ready") h += `<div class="banner" role="status">${B.repoState === "private" ? `The learning repo <b>${esc(B.repo)}</b> is private, so log days cannot pass. Make it public.` : `Waiting for the public learning repo <b>${esc(B.repo)}</b>. Day 1 creates it.`}</div>`;
    if (!B.started) {
      h += `<div class="today"><span class="tag">Starts ${esc(B.start)}</span><h2>Day 1: ${esc(B.first.title)}</h2><p>${esc(B.first.what)}</p><div class="links">${res(B.first)}</div></div>`;
    } else if (B.deliverable) {
      const D = B.deliverable;
      h += `<div class="today"><span class="tag">Day ${esc(B.dayNo)} of ${esc(B.of)} · ${esc(B.phase.name)}</span><h2>${esc(D.title)}</h2><p>${esc(D.what)}</p><div class="links">${res(D)}</div><p class="sm muted">${esc(D.verify)}</p></div>`;
      h += `<p class="intro sm" style="margin-top:.8rem"><b>Phase goal:</b> ${esc(B.phase.goal)} <b>Exit test:</b> ${esc(B.phase.exit)}</p>`;
    } else {
      h += `<div class="today"><span class="tag">Complete</span><h2>The path ended ${esc(B.end)}.</h2><p>${esc(B.counts.done)} days done, ${esc(B.counts.missed)} missed.</p></div>`;
    }
    if (B.yesterday && B.yesterday.verdict !== "open") {
      const y = B.yesterday;
      h += y.verdict === "done" && y.proof ? `<p><b>Yesterday: done.</b> <a href="${esc(y.proof.url)}">${esc(y.proof.title)}</a></p>`
        : y.verdict === "rest" ? `<p><b>Yesterday: rest.</b></p>` : `<p><b>Yesterday: missed.</b> ${esc(y.title)}. No proof on GitHub.</p>`;
    }
    const pct = Math.min(100, Math.round((100 * B.bar.merged) / B.bar.need));
    h += `<div class="stats">` + [[B.streak, `day${B.streak === 1 ? "" : "s"} on the path in a row`], [B.reviews.week, "reviews this week, the scarce skill"],
      [`${B.bar.merged} of ${B.bar.need}`, `merged code PRs on ${B.bar.short}`], [`${B.counts.done} done, ${B.counts.missed} missed`, "days so far"]]
      .map(([b, s]) => `<div class="stat"><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join("") + `</div>`;
    h += `<div class="barline" role="img" aria-label="${esc(B.bar.merged)} of ${esc(B.bar.need)} merged code pull requests on ${esc(B.bar.short)}"><i style="width:${pct}%"></i></div>`;
    h += `<p class="intro sm">The grant asks for code pull requests on one project, here ${esc(B.bar.short)}, no docs, no good first issues, plus reviews and community work. <a href="${esc(B.bar.listing)}">The listing</a>. The count cannot tell code from docs. Every merge, all projects: ${esc(T.totals.merged)}.</p>`;
    const months = {};
    for (const c of B.calendar) { (months[c.date.slice(0, 7)] ||= []).push(c); }
    for (const [m, cells] of Object.entries(months)) {
      const label = new Date(`${m}-15T12:00:00Z`).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
      const off = (new Date(`${cells[0].date}T12:00:00Z`).getUTCDay() + 6) % 7;
      h += `<h3 class="mon">${esc(label)}</h3><div class="dow" aria-hidden="true"><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span></div><div class="cal">`;
      for (let i = 0; i < off; i++) h += `<span class="blank"></span>`;
      for (const c of cells) {
        const num = Number(c.date.slice(8, 10)), tip = `${c.date}: ${c.status}${c.proof ? `, ${c.proof.title}` : ""}`;
        h += c.status === "done" && c.proof ? `<a class="done" href="${esc(c.proof.url)}" title="${esc(tip)}" aria-label="${esc(tip)}">${num}</a>`
          : `<span class="cell ${c.status}" title="${esc(tip)}">${num}</span>`;
      }
      h += `</div>`;
    }
    h += `<p class="key"><span><i class="b done"></i>Done</span><span><i class="b missed"></i>Missed</span><span><i class="b rest"></i>Rest</span></p>`;
    $("#builder").innerHTML = h;
  }
  const C = T.chain, KIND = { pr: "Pull request", issue: "Issue", review: "Review", comment: "Comment" };
  const LABEL = { confirmed: "Confirmed ✓ won the mempool", mempool: "In the mempool", mined: "Mined", orphaned: "Orphaned" };
  const day = (iso) => (iso ? new Date(iso).toISOString().slice(0, 10) : "");
  if (C) {
    $("#chainStats").innerHTML = [[C.confirmed, "blocks won (merged)"], [C.mempool, "in the mempool (open)"], [C.blocks, "contributions mined"], [C.orphaned, "orphaned"], [C.repos, "projects"], [C.days, "days since the first contribution"]]
      .map(([b, s]) => `<div class="stat"><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join("");
    const ago = (iso) => { const d = Math.floor((Date.now() - Date.parse(iso)) / 864e5); return d < 1 ? "today" : d === 1 ? "1 day ago" : d < 60 ? `${d} days ago` : `${Math.round(d / 30)} months ago`; };
    const short = (r) => r.split("/")[1] || r;
    const cube = (cls, i, height, href, k, repo, title, when, label) => `<a class="blk ${cls}" role="listitem" style="--i:${i}" href="${esc(href)}" aria-label="${esc(label)}"><span class="ht">${esc(height)}</span><span class="cube"><span class="face"><span class="fill"></span><span class="txt"><span class="k">${esc(k)}</span><span class="r">${esc(repo)}</span><span class="t">${esc(title)}</span><span class="w">${esc(when)}</span></span></span></span></a>`;
    // The blocks I've won (merged pull requests), numbered 1, 2, 3… in the order they won;
    // then what's in the mempool; then, after the gap, the target: block 21,000,000, the 21M day.
    const FT = C.fullTime, TARGET = 21000000;
    const won = C.list.filter((b) => b.status === "confirmed").sort((a, b) => String(a.mergedAt).localeCompare(String(b.mergedAt)));
    const waiting = C.list.filter((b) => b.status === "mempool");
    let i = 0;
    const chain = won.map((b, n) => cube("confirmed", i++, n + 1, b.url, `#${b.number}`, short(b.repo), b.title, `won ${ago(b.mergedAt || b.at)}`, `Block ${n + 1} won: ${b.title}`)).join("");
    const pending = waiting.map((b) => cube("mempool", i++, "next", b.url, `#${b.number}`, short(b.repo), b.title, `in the mempool · ${ago(b.at)}`, `In the mempool: ${b.title}`)).join("");
    const gap = `<span class="gap" aria-label="${(TARGET - won.length).toLocaleString("en-US")} blocks to go"><b>⋯</b><span>${(TARGET - won.length).toLocaleString("en-US")} blocks to go</span></span>`;
    const target = cube("future", i++, TARGET.toLocaleString("en-US"), FT ? FT.url : "/journey", "21M day", "full-time open source", FT ? FT.title : "Accepted as a full-time open-source contributor", FT ? FT.date : "the target", FT ? `Block 21,000,000: ${FT.title}` : "Block 21,000,000, the 21M day: the target");
    $("#lane").innerHTML = chain + pending + gap + target;
    const cv = $("#chainview"); requestAnimationFrame(() => { cv.scrollLeft = cv.scrollWidth; }); // the latest win and the target in view
    const F = C.fullTime;
    $("#miles").innerHTML = C.milestones.map((m) => `<li class="${m.reached ? "on" : ""}"><span class="ic">${m.reached ? "⛏️" : "○"}</span><span><b>${esc(m.title)}</b> <small>${esc(m.text)}</small>${m.block ? `<br><a href="${esc(m.block.url)}">${m.merged ? `Block ${m.merged}` : "First contribution"}: ${esc(m.block.title)}</a> <small>${esc(day(m.block.at))}</small>` : `<br><small>Not won yet.</small>`}</span></li>`).join("")
      + `<li class="final ${F ? "on" : ""}"><span class="ic">${F ? "🎉" : "₿"}</span><span><b>The 21M day</b> <small>Accepted as a full-time open-source contributor.</small><br>${F ? `<a href="${esc(F.url)}">${esc(F.title)}</a> <small>${esc(F.date)}</small>` : `<small>Block 21,000,000, the target. Block ${esc(C.confirmed + 1)} is next.</small>`}</span></li>`;
    const row = (b) => `<tr><td><b>${b.height}</b><br><small class="muted">${esc(day(b.at))}</small></td><td>${esc(KIND[b.kind])} · <a href="${esc(b.url)}">${esc(b.title)}</a><br><small class="muted">${esc(b.repo)}#${b.number}</small></td><td class="st"><i class="b ${b.status}"></i>${esc(LABEL[b.status])}</td><td><code>${esc(b.hash.slice(0, 16))}…</code></td></tr>`;
    $("#blocks").innerHTML = C.list.slice(0, 15).map(row).join("");
    if (C.list.length > 15) { $("#more").hidden = false; $("#more").onclick = () => { $("#blocks").innerHTML = C.list.map(row).join(""); $("#more").hidden = true; }; }
  }
  const n = T.next;
  $("#today").innerHTML = n ? `<span class="tag">${n.focus ? "Today's task · the focus" : "Today's task"}</span><h2>${esc(n.name)}: ${esc(n.step.title)}</h2><p>${esc(n.step.text)}</p><p><b>Challenge:</b> ${esc(n.challenge)}</p><div class="links"><a href="${esc(n.start)}">Find a task</a><a href="${esc(n.guide)}">Read the guide</a><a href="/plan">What stays free</a></div>`
    : `<span class="tag">All steps done</span><h2>Every challenge is complete.</h2><p>Time to pick harder ones.</p>`;
  $("#stats").innerHTML = [[`${T.totals.steps} of ${T.totals.of}`, "steps done on the eight projects"], [T.streak, `day${T.streak === 1 ? "" : "s"} in a row`], [T.activeDays30, "active days, last 30"], [T.totals.merged, `pull requests merged, everywhere (${T.totals.mergedProjects} on the eight projects)`]]
    .map(([b, s]) => `<div class="stat"><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join("");
  $("#rules").innerHTML = T.rules.map((r) => `<li>${esc(r)}</li>`).join("");
  const card = (p, withChallenge) => `<li><div class="who">${p.logo ? `<img src="/assets/players/${esc(p.logo)}.png" alt="" width="44" height="44">` : ""}<div><h3>${esc(p.name)}</h3><small>${esc(p.repo)}</small>${p.repo === T.focus ? '<span class="tag">My focus</span>' : ""}</div></div>
    ${withChallenge ? `<p>${esc(p.challenge)}</p>` : `<p>${esc(p.note || "")}</p>`}
    <div class="bar" role="img" aria-label="${p.done} of 4 steps done"><i style="width:${(p.done / 4) * 100}%"></i></div>
    <ul class="steps">${p.steps.map((s, i) => `<li><span class="m ${s.done ? "y" : "n"}">${s.done ? "✓" : "○"}</span><span>${esc(T.stepInfo[i].title)}${s.count > 1 ? ` ×${s.count}` : ""}${s.link ? `<br><a href="${esc(s.link.url)}">${esc(s.link.title)}</a>` : ""}</span></li>`).join("")}</ul>
    <div class="links"><a href="https://github.com/${esc(p.repo)}">Repository</a>${p.guide ? `<a href="${esc(p.guide)}">Contributing guide</a>` : ""}${p.start ? `<a href="${esc(p.start)}">First tasks</a>` : ""}</div></li>`;
  $("#projects").innerHTML = T.projects.map((p) => card(p, true)).join("");
  $("#done").innerHTML = T.done.map((p) => card(p, false)).join("");
  const PILL = { merged: "Merged", open: "Open", closed: "Closed", unknown: "Status unknown" };
  const PCLS = { merged: "rpill-merged", open: "rpill-open", closed: "rpill-closed", unknown: "rpill-unknown" };
  const RKIND = { review: "Review", research: "Research" };
  if (T.reviews) {
    let ri = 0;
    const rkey = () => `r${ri++}`;
    const rid = (r) => `review-${String(r.repo).replace(/[^a-z0-9]+/gi, "-")}-${r.number}`;
    const share = (r) => {
      const u = encodeURIComponent(`https://altradits.com/tracker#${rid(r)}`);
      const t = encodeURIComponent(`${r.title} (reviewed by @altradits)`);
      return `<span class="muted sm">Share:</span> <a href="https://x.com/intent/post?text=${t}&url=${u}&via=altradits">X</a> <a href="https://wa.me/?text=${t}%20via%20%40altradits%20${u}">WhatsApp</a>`;
    };
    const setDetail = (btn, show) => {
      const panel = document.getElementById(btn.getAttribute("aria-controls"));
      if (!panel) return;
      panel.hidden = !show;
      btn.setAttribute("aria-expanded", String(show));
      const name = String(btn.getAttribute("aria-label") || "").replace(/^(Show|Hide) detail: /, "");
      btn.setAttribute("aria-label", `${show ? "Hide" : "Show"} detail: ${name}`);
      btn.textContent = show ? "Hide detail" : "Show detail";
    };
    const timeline = (r) => {
      const steps = [`Reviewed ${esc(r.date)}: <a href="${esc(r.comment)}">the review comment</a>`];
      if (r.status === "merged") steps.push(`Merged${r.mergedAt ? ` on ${esc(String(r.mergedAt).slice(0, 10))}` : ""}${r.mergedBy ? ` by <a href="https://github.com/${esc(r.mergedBy)}">@${esc(r.mergedBy)}</a>` : ""}.`);
      else if (r.status === "closed") steps.push(r.followup ? `Closed: ${esc(r.followup)}` : "Closed without merging.");
      else if (r.status === "open") steps.push("Still open, waiting for a merge.");
      else steps.push(r.followup ? esc(r.followup) : "Status unknown right now.");
      return steps.map((s) => `<li>${s}</li>`).join("");
    };
    const ritem = (r, ri) => `<li id="${rid(r)}"><div class="who"><div><h3><span class="rpill ${PCLS[r.status] || "rpill-unknown"}">${esc(PILL[r.status] || r.status)}</span>${esc(RKIND[r.kind] || r.kind)}: ${esc(r.title)}</h3><small>${esc(r.repo)}#${r.number} · reviewed ${esc(r.date)}${r.commit ? ` · tested <code>${esc(r.commit)}</code>` : ""}</small><p class="sm">Idea by <a href="https://github.com/${esc(r.author)}">@${esc(r.author)}</a></p><button type="button" data-detail="${ri}" aria-expanded="false" aria-controls="${rid(r)}-detail-${ri}" aria-label="Show detail: ${esc(r.title)}">Show detail</button></div></div>
      <div class="rdetail" id="${rid(r)}-detail-${ri}" hidden>
      <h4>1. What the PR does</h4>
      <p><b>Claim under test:</b> ${esc(r.claim || "")}</p>
      <p><b>Pain:</b> ${esc(r.pain || "")}</p>
      <h4>2. Why it matters</h4>
      <div class="oldnew"><div class="old"><h5>Before</h5><p>${esc(r.before || "")}</p></div><div class="new"><h5>After merge</h5><p>${esc(r.after || "")}</p></div></div>
      <h4>3. Tests run</h4>
      <ul>${r.ran.map((t, ti) => { const k = rkey(); t._k = k; return `<li><code>${esc(t.run)}</code> <button type="button" data-copy="${ri}:${ti}" aria-label="Copy: ${esc(t.run)}" aria-live="polite">Copy</button><br><span>${esc(t.saw)}</span><br><small class="muted">Why: ${esc(t.why || "")}</small><div data-pract="${k}"></div></li>`; }).join("")}</ul>
      <p>${esc(r.note || "")}</p>
      ${r.gap ? `<h4>4. What the PR was missing</h4><p>${esc(r.gap)}</p>` : ""}
      <h4>5. How the review helped the merge</h4>
      <ol class="timeline">${timeline(r)}</ol>
      <p class="sm"><b>Lesson:</b> ${esc(r.lesson || "")}</p>
      <div class="links"><a href="${esc(r.comment)}">My comment</a><a href="https://github.com/${esc(r.repo)}/${r.kind === "research" ? "issues" : "pull"}/${r.number}">On GitHub</a> ${share(r)}</div></div></li>`;
    const paintReviews = (list) => { $("#reviews").innerHTML = list.map((r) => ritem(r, T.reviews.indexOf(r))).join(""); };
    const mountAll = () => {
      if (!window.PracticeTerminal) return;
      for (const r of T.reviews) for (const t of r.ran) {
        const el = document.querySelector(`[data-pract="${t._k}"]:empty`);
        if (el) window.PracticeTerminal.mount(el, t);
      }
    };
    paintReviews(T.reviews.slice(0, 5));
    const expandReviews = () => { paintReviews(T.reviews); mountAll(); $("#moreReviews").hidden = true; };
    if (T.reviews.length > 5) {
      if (location.hash.startsWith("#review-")) { expandReviews(); const t = document.getElementById(location.hash.slice(1)); if (t) { const btn = t.querySelector("button[data-detail]"); if (btn) setDetail(btn, true); if (t.scrollIntoView) t.scrollIntoView(); } }
      else { $("#moreReviews").hidden = false; $("#moreReviews").onclick = expandReviews; }
    }
    mountAll();
    const rlist = document.getElementById("reviews");
    if (rlist) rlist.addEventListener("click", (e) => {
      const tgl = e.target.closest ? e.target.closest("button[data-detail]") : null;
      if (tgl) { setDetail(tgl, tgl.getAttribute("aria-expanded") !== "true"); return; }
      const b = e.target.closest ? e.target.closest("button[data-copy]") : null;
      if (!b || !T.reviews) return;
      const [ri, ti] = String(b.getAttribute("data-copy") || "").split(":").map(Number);
      const t = T.reviews[ri] && T.reviews[ri].ran[ti];
      if (!t) return;
      const done = () => { b.textContent = "Copied"; setTimeout(() => { b.textContent = "Copy"; }, 1500); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t.run).then(done, () => {});
      else {
        const ta = document.createElement("textarea");
        ta.value = t.run;
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand("copy"); done(); } catch (_) {}
        ta.remove();
      }
    });
  }
  const say = document.getElementById("sayQuote");
  if (say && "speechSynthesis" in window) {
    say.hidden = false;
    say.addEventListener("click", () => {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(say.dataset.say || "");
      u.lang = "it-IT";
      speechSynthesis.speak(u);
    });
  }
  const BB = T.billboard;
  if (BB) {
    const cards = BB.legends.map((l) => `<li><div class="who"><div><h3>${esc(l.name || `@${l.login}`)}</h3><small>${esc(l.project)} · ${l.reviews} review${l.reviews === 1 ? "" : "s"} · ${l.merged} merged</small></div></div>
      <ul>${l.titles.map((t) => `<li><a href="${esc(t.anchor || t.url)}">${esc(t.title)}</a>` +
        `<br><small class="muted">${esc(t.repo)}#${t.number}</small>` +
        (t.lesson ? `<br><small>Lesson learned: ${esc(t.lesson)}</small>` : "") +
        `<br><small><a href="${esc(t.url)}">My comment</a>` +
        (t.pr ? ` \u00b7 <a href="${esc(t.pr)}">On GitHub</a>` : "") + `</small></li>`).join("")}</ul>
      <div class="links"><a href="${esc(l.url)}">Connect: @${esc(l.login)}</a>${l.xUrl ? ` <a href="${esc(l.xUrl)}">Follow on X</a>` : ""}</div></li>`).join("");
    const you = `<li><div class="who"><div><h3>Where things stand</h3><small>${BB.you.reviews} reviews logged · ${BB.you.authors} authors reviewed · ${BB.you.merged} merged after review</small></div></div>
      <p>Your turn: every legend started with one review. Retype one above, run it on your own machine, post what you saw.</p>
      <div class="links"><a href="https://github.com/lightningnetwork/lnd/pulls">Open LND PRs</a><a href="/plan">What stays free</a></div></li>`;
    $("#billboard").innerHTML = cards + you;
  }
  const J = T.journey;
  if (J) {
    const d = (iso) => String(iso || "").slice(0, 10);
    const first = (label, b) => b ? `<li><b>${esc(label)}:</b> <a href="${esc(b.url)}">${esc(b.title)}</a> <small class="muted">${esc(b.repo)}#${esc(String(b.number))} · ${esc(d(b.at))}</small></li>` : `<li><b>${esc(label)}:</b> <span class="muted">Not yet.</span></li>`;
    const r = J.rank;
    $("#journey").innerHTML = `<li><div class="who"><div><h3>${esc(r.title)}</h3><small>${r.reviews} reviews logged on the eight projects</small></div></div>
      <ul>${[["Genesis", J.genesis], ["First review", J.firstReview], ["First issue", J.firstIssue], ["First pull request", J.firstPr], ["First merge", J.firstMerge]].map(([l, b]) => first(l, b)).join("")}</ul>
      <p>${r.next ? `Next: <b>${esc(r.next.title)}</b>, ${r.next.toGo} review${r.next.toGo === 1 ? "" : "s"} to go. ${esc(r.next.text)}` : "Top rank reached."}</p></li>`;
  }
  if (T.remembrance) {
    $("#remembered").innerHTML = T.remembrance.map((m) => `<li><div class="who"><div><h3>${esc(m.name)} <small>${esc(m.years)}</small></h3><small>${esc(m.project)}</small></div></div>
      <p>${esc(m.contribution)}</p>
      <div class="links">${m.sources.map((x) => `<a href="${esc(x.url)}">${esc(x.label)}</a>`).join("")}</div></li>`).join("");
  }
  $("#updated").textContent = `Read from GitHub ${new Date(T.updatedAt).toLocaleString()}${T.stale ? " (GitHub didn't answer just now; showing the last result)" : ""}. Refreshes every 30 minutes.`;
})();

const subForm = $("#tracksub");
if (subForm) {
  const esc2 = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  let studentToken = "";
  try { studentToken = localStorage.getItem("tracksubToken") || ""; } catch { /* private mode */ }
  const renderPreview = (data) => {
    const box = $("#stuPreview");
    const prev = data?.preview;
    if (!box || !prev?.task) return false;
    $("#stuPrevTask").textContent = `Today: ${prev.task.title}. ${prev.task.teaser}`;
    $("#stuPrevNote").textContent = prev.note || "";
    box.hidden = false;
    return true;
  };
  const renderStudent = (data) => {
    const box = $("#myTracker");
    const B = data?.builder?.builder;
    if (!box || !B) return false;
    const who = data.student?.github || data.builder?.user || "";
    $("#stuMeta").textContent = `@${who} · streak ${B.streak ?? 0} days · ${B.counts?.done ?? 0} done, ${B.counts?.missed ?? 0} missed${B.phase ? ` · ${B.phase.name}` : ""} · log repo ${B.repo}${data.paidUntil ? ` · paid until ${data.paidUntil}` : ""}`;
    const prevBox = $("#stuPreview");
    if (prevBox) prevBox.hidden = true;
    const D = B.deliverable;
    $("#stuToday").innerHTML = D
      ? `<span class="tag">Today</span><h2>${esc2(D.title)}</h2><p>${esc2(D.what)}</p><div class="links">${(D.resources || []).map((r) => `<a href="${esc2(r.url)}">${esc2(r.label)}</a>`).join("")}</div><p class="sm muted">${esc2(D.verify)}</p>`
      : `<span class="tag">Builder Path</span><h2>Between days</h2><p>Today has no set task. Review someone else's pull request: reading and testing it is the scarce skill.</p>`;
    const cal = (B.calendar || []).slice(-14).reverse();
    $("#stuCal").innerHTML = cal.map((c) => `<li><b>${esc2(c.date)}</b> ${esc2(c.status)}${c.proof ? `: <a href="${esc2(c.proof.url)}">${esc2(c.proof.title)}</a>` : ""}</li>`).join("") || "<li>No days yet.</li>";
    box.hidden = false;
    box.scrollIntoView({ behavior: "smooth", block: "start" });
    return true;
  };
  const openStudent = async (token) => {
    const r = await fetch(`/api/trackersub?view=1&token=${encodeURIComponent(token)}`);
    const data = await r.json().catch(() => ({}));
    if (r.ok && data.status === "active" && renderStudent(data)) return true;
    if (r.ok && renderPreview(data)) {
      $("#tracksubMsg").textContent = data.status === "expired" ? "Your days ran out. Today's task is above: renew to keep going." : "Today's task is above, free to try. Pay to unlock the full task, your streak and daily mails.";
      return true;
    }
    return false;
  };
  subForm.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const msg = $("#tracksubMsg");
    msg.textContent = "Creating your invoice…";
    try {
      const pkg = (document.querySelector('input[name="trackpkg"]:checked') || {}).value || "day";
      const r = await fetch("/api/trackersub", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: $("#tracksubEmail").value.trim(), github: $("#tracksubGithub").value.trim(), package: pkg }) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) { msg.textContent = data.error || "That did not work. Try again."; return; }
      if (data.already && studentToken && await openStudent(studentToken)) { msg.textContent = "Welcome back. Your tracker is below."; return; }
      if (data.already) { msg.textContent = "You are already unlocked. Open the link from your activation mail, or use this browser again after subscribing once."; return; }
      studentToken = data.token || "";
      try { localStorage.setItem("tracksubToken", studentToken); } catch { /* private mode */ }
      $("#payBolt11").textContent = data.bolt11 || "";
      if (data.qr) $("#payQr").innerHTML = data.qr;
      $("#payTitle").textContent = `Pay ${data.sats} sats to unlock ${data.days} day${data.days === 1 ? "" : "s"}.`;
      $("#payBox").hidden = false;
      renderPreview(data);
      msg.textContent = `Invoice ready for @${data.github}. Pay ${data.sats} sats, then tap "I've paid". Today's task is above, free to try.`;
    } catch { msg.textContent = "That did not work. Try again."; }
  });
  const payBtn = $("#payPaid");
  if (payBtn) payBtn.addEventListener("click", async () => {
    const msg = $("#payMsg");
    msg.textContent = "Checking your payment…";
    try {
      const r = await fetch("/api/trackersub", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: studentToken }) });
      const data = await r.json().catch(() => ({}));
      if (r.ok && data.status === "active") {
        if (renderStudent(data)) msg.textContent = "Unlocked. Your tracker is below.";
        else msg.textContent = "Unlocked. Refresh in a moment if your days do not show yet.";
      } else if (data.status === "manual") msg.textContent = "Payment spotted but your provider cannot confirm it automatically. Write to us through the contact form with your GitHub username.";
      else msg.textContent = r.ok ? "Not paid yet. Finish the payment, then tap again." : (data.error || "That did not work. Try again.");
    } catch { msg.textContent = "That did not work. Try again."; }
  });
  const askForm = $("#stuAsk");
  if (askForm) askForm.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const box = $("#stuAnswer");
    box.textContent = "Asking the team…";
    try {
      const r = await fetch("/api/trackersub", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: studentToken, question: $("#stuAskQ").value.trim() }) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) { box.textContent = data.error || "That did not work. Try again."; return; }
      const links = (data.links || []).map((l) => `<a href="${esc2(l.url)}">${esc2(l.label)}</a>`).join(" · ");
      const by = data.answeredBy ? `<p class="hint">${esc2(data.answeredBy.name)}, ${esc2(data.answeredBy.title)} · ${(data.answeredBy.signature || []).map(esc2).join(" · ")}</p>` : "";
      box.innerHTML = `<p>${esc2(data.answer)}</p><p class="hint">${links}</p>${by}`;
    } catch { box.textContent = "That did not work. Try again."; }
  });
  const linkToken = new URLSearchParams(location.search).get("student") || studentToken;
  if (linkToken) openStudent(linkToken);
}
