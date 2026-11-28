// Job post check (Extras tab): paste job posts; code finds warning signs (quoting the post), private AI on this device
// adds fit and other signs (each must quote the post). A proposal for one post can be written in the cloud after the
// user approves the exact data (contact details removed). Quiet Proof never says a post is safe.
import { esc, icon, badge, snackbar } from "../ui.js";
import { splitPosts, screenPrompt, validateScreen, mergeScreen, bestPost, matchedSkills, proposalPayload, fitWord, PROPOSAL_INSTRUCTIONS, MAX_POSTS } from "../jobs/screen.js";
import { unexpectedNumbers } from "../cloud/payloads.js";
import { cloudWrite } from "../cloud/receipt.js";
import { getSettings, setSetting } from "../settings.js";
import { t as tr, th } from "../i18n/i18n.js";
import { xlText, xlBar } from "../i18n/translate-ui.js";

const SAMPLE = [
  "Packaging designer wanted for a small tea brand (fictional sample). Four labels, two revision rounds, print-ready files. We pay through the platform after each milestone.",
  "Easy design job, quick money! Pay a small registration fee of $50 to start. Contact us on Telegram and send a photo of your ID.",
  "Senior React developer for a fintech dashboard (fictional sample). Six months, full time, remote.",
].join("\n---\n");

// The fit word on screen (jobs/screen.js keeps "high" / "medium" / "low").
const FIT = () => ({ high: tr("Fit: high"), medium: tr("Fit: medium"), low: tr("Fit: low") });
// The warning-sign names on screen, by kind (jobs/screen.js keeps its English labels, kinds and checks).
const SIGN = () => ({
  fee: tr("Asks you to pay"), cheque: tr("Check or overpayment trick"), "odd-payment": tr("Odd way to pay"), "off-platform": tr("Wants to move off the platform"),
  "personal-data": tr("Asks for private data"), "too-good": tr("Pay that sounds too good"), urgent: tr("Pressure to act now"), ai: tr("Private AI noticed"),
});

export function mountJobs(slot, ctx) {
  const skills0 = getSettings().skills || "brand identity, packaging, labels, logo design";
  slot.innerHTML = `<div class="card wide" id="jb-card">
    <h2>${icon("search")} ${th("Job post check")}</h2>
    <p class="small muted">${th("Paste up to {n} job posts, separated by a line with --- .", { n: MAX_POSTS })} ${th("Warning signs are found on this device; nothing is sent.")}</p>
    <label class="jb-label">${th("Your skills")}<input id="jb-skills" value="${esc(skills0)}" maxlength="300"></label>
    <label class="jb-label">${th("Job posts")}<textarea id="jb-posts" rows="7" placeholder="${th("Paste a job post")}&#10;---&#10;${th("Paste another job post")}"></textarea></label>
    <div class="btn-row"><button class="btn" id="jb-check">${icon("search")}${th("Check the posts")}</button>
      <button class="btn ghost small-btn" id="jb-sample">${th("Fill in fictional examples")}</button></div>
    <div id="jb-out" aria-live="polite"></div>
  </div>`;
  const $ = (s) => slot.querySelector(s);
  let results = null;
  $("#jb-sample").onclick = () => { $("#jb-posts").value = SAMPLE; $("#jb-check").focus(); };
  $("#jb-skills").addEventListener("change", (e) => setSetting("skills", e.target.value.trim()));

  $("#jb-check").onclick = async () => {
    const btn = $("#jb-check"), out = $("#jb-out");
    if (btn.disabled) return;
    const split = splitPosts($("#jb-posts").value), posts = split.posts;
    if (!posts.length) { out.innerHTML = `<p class="state-msg warn small" tabindex="-1">${icon("info")}<span>${th("Paste at least one job post.")}</span></p>`; out.firstElementChild.focus(); return; }
    btn.disabled = true; btn.innerHTML = `${icon("hourglass")}${th("Checking on this device…")}`; out.setAttribute("aria-busy", "true");
    try {
      let ai = null, aiNote = "";
      if (ctx.ai.deviceReady?.()) {
        const r = await ctx.ai.readOnDevice({ task: "job-screen", prompt: screenPrompt(posts, $("#jb-skills").value), validate: (d) => validateScreen(d, posts.length) });
        if (r.ok) ai = r.data; else aiNote = tr("Private AI could not give a checkable answer, so only Quiet Proof's own checks are shown.");
      } else aiNote = tr("Private AI is not ready on this device, so only Quiet Proof's own checks are shown (no fit score).");
      if (!slot.isConnected) return;
      results = mergeScreen(posts, ai);
      const notes = [aiNote];
      if (split.extra) notes.push(tr("Only the first {max} posts were checked ({n} more left out).", { max: MAX_POSTS, n: split.extra }));
      if (split.skipped) notes.push(split.skipped === 1 ? tr("1 very short piece was skipped.") : tr("{n} very short pieces were skipped.", { n: split.skipped }));
      paint(notes.filter(Boolean).join(" "), !!ai);
      out.querySelector("h3")?.focus();
    } finally { btn.disabled = false; btn.innerHTML = `${icon("search")}${th("Check the posts")}`; out.removeAttribute("aria-busy"); }
  };

  function paint(aiNote, usedAI) {
    const best = bestPost(results);
    const skills = $("#jb-skills").value;
    const skillsLine = (r) => { const m = matchedSkills(r.text, skills); return `<div class="how">${m.length ? th("Your skills named in the post: {skills}.", { skills: m.join(", ") }) : th("None of your listed skills is named in the post.")}</div>`; };
    const fits = FIT(), signs = SIGN();
    const fitText = (r) => (r.fit == null ? "" : `<span class="jb-fit">${esc(fits[fitWord(r.fit)] || `Fit: ${fitWord(r.fit)}`)} <span class="jb-guess">${th("(private AI's guess)")}</span></span>`);
    $("#jb-out").innerHTML = `
      <div class="row-head" style="margin-top:16px"><h3 class="sub" style="margin:0" tabindex="-1">${th("Results")}</h3>${usedAI ? badge("ON_DEVICE") : ""}</div>
      ${aiNote ? `<p class="small muted">${esc(aiNote)}</p>` : ""}
      <ul class="jb-list">${results.map((r) => `<li>
        <div class="jb-head">${th("**Post {n}**", { n: r.index + 1 })} ${fitText(r)} ${r.flags.length ? `<span class="jb-warn">${r.flags.length === 1 ? th("1 warning sign") : th("{n} warning signs", { n: r.flags.length })}</span>` : `<span class="jb-none">${th("No warning signs found")}</span>`}</div>
        <div class="how jb-excerpt">${esc(r.text.slice(0, 160))}${r.text.length > 160 ? "…" : ""}</div>
        ${skillsLine(r)}
        ${r.flags.length ? `<ul class="jb-flags">${r.flags.map((f) => `<li${f.why && f.by === "ai" ? " data-xl" : ""}>${icon(f.by === "code" ? "warning" : "info")}<span><b>${esc(signs[f.kind] || f.label)}:</b> “${esc(f.quote)}”${f.why ? ` · ${f.by === "ai" ? `${xlText(f.why)}${xlBar()}` : esc(f.why)}` : ""}</span></li>`).join("")}</ul>` : ""}
        ${r.dropped ? `<div class="how">${r.dropped === 1 ? th("1 other note was left out because it does not quote the post.") : th("{n} other notes were left out because they do not quote the post.", { n: r.dropped })}</div>` : ""}
      </li>`).join("")}</ul>
      <p class="small muted">${th("\"No warning signs found\" does not mean a post is safe: check the client before you share anything or start work.")} ${th("Never pay to get a job.")}</p>
      ${best ? `<div class="sg-co">
        <h3 class="sub">${th("Write a proposal for post {n}", { n: best.index + 1 })}</h3>
        <p class="small muted">${th("The best fit (private AI's guess) with no warning sign from either check.")} ${th("The proposal is written by AI from the post and your skills, after you approve the exact data: on this device when private AI is ready, otherwise in the cloud (unless cloud AI is off in Profile & settings).")} ${th("Quiet Proof tries to remove contact details first; check the data in the receipt.")}</p>
        <label class="jb-label">${th("Anything to add?")} <span class="small muted">${th("(optional)")}</span><input id="jb-note" maxlength="300" placeholder="${th("e.g. I have designed tea packaging before")}"></label>
        <div class="btn-row"><button class="btn tonal" id="jb-write">${icon("doc")}${th("Write a proposal…")}</button></div>
        <p class="small" id="jb-prop-status" role="status"></p>
        <div id="jb-prop"></div></div>` : !usedAI ? `<p class="small muted">${th("No post is suggested for a proposal: that needs private AI's fit guess, which is not available on this device right now.")}</p>` : `<p class="small muted">${th("No post is suggested for a proposal: none is a good fit (private AI's guess) without warning signs.")}</p>`}`;
    const w = $("#jb-write");
    if (w) w.onclick = async () => {
      const payload = proposalPayload({ post: best.text, skills: $("#jb-skills").value, note: $("#jb-note").value.trim() });
      const busy = (on) => {
        const b = $("#jb-write"); if (b) { b.disabled = on; b.innerHTML = on ? `${icon("hourglass")}${th("Writing…")}` : `${icon("doc")}${th("Write a proposal…")}`; }
        const c = $("#jb-check"); if (c) c.disabled = on; // no new check while the proposal is being written
      };
      const r = await cloudWrite(ctx.ai, { task: "proposal", title: "Write a proposal", purpose: "AI will write a short proposal for this job post.",
        instructions: PROPOSAL_INSTRUCTIONS, payload, busy,
        facts: ["The job post (Quiet Proof tried to remove emails, phone numbers, links and handles: check the data above), your skills and your note. Nothing from your documents."] });
      if (!slot.isConnected) return;
      const out = $("#jb-prop");
      if (r.cancelled) { snackbar(tr("Cancelled. Nothing was sent.")); return; }
      if (!r.ok) { out.innerHTML = `<p class="state-msg warn small">${icon("warning")}<span>${esc(r.error)}</span></p>`; return; }
      const text = r.text.replace(/(\n|^)\s*Best,[\s\S]*$/, "$1Best,"); // nothing after the sign-off
      const odd = unexpectedNumbers(text, payload);
      $("#jb-prop-status").textContent = tr("Proposal written.");
      out.innerHTML = `<div class="row-head" style="margin-top:12px"><span class="small">${th("**Your proposal**")}</span>${badge(r.source)}</div>
        ${odd.length ? `<p class="state-msg warn small">${icon("warning")}<span>${th("The proposal has numbers that are not in the post or your note: **{numbers}**.", { numbers: odd.join(", ") })} ${th("Check or remove them.")}</span></p>` : ""}
        <label class="sr-only" for="jb-text">${th("Proposal (you can edit it)")}</label><textarea id="jb-text" rows="7">${esc(text)}</textarea>
        <div class="btn-row"><button class="btn ghost small-btn" id="jb-copy">${icon("copy")}${th("Copy")}</button></div>`;
      $("#jb-copy").onclick = async () => { try { await navigator.clipboard.writeText($("#jb-text").value); snackbar(tr("Proposal copied")); } catch { $("#jb-text").select(); snackbar(tr("Copy did not work here: the text is selected, copy it yourself.")); } };
      $("#jb-text").focus();
    };
  }
}
