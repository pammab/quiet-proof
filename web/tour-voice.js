// Narration for the guided demo's autoplay (?tour=1&autoplay=1): the start overlay (voice choice, Test voice, ▶ Play) and the
// voices it can use. Loaded by tour.js only in autoplay. Presenter-only, so its text stays English.
//   ElevenLabs   text-to-speech over HTTPS with the presenter's own API key. The key is kept only in this browser's
//                localStorage ("quietproof.tour.elevenKey"); only the narration text is sent. Clips are cached in IndexedDB
//                ("quietproof-tour-voice"), keyed by a hash of text + voice + model, so a second run sends nothing.
//   MP3 files    the presenter's own recordings, mapped in name order to the lines.
//   Browser      speechSynthesis (en-US), for rehearsal.
//   Silent       (?mock=1 only) a silent WAV made here, about 60 ms per character; used by the automated checks.
// A clip is { duration (ms), play(): Promise (resolves when it ended), stop() }.
import { estimate } from "./tour-lines.js";

const KEY = "quietproof.tour.elevenKey";
const PREFS = "quietproof.tour.voice";
const DEFAULT_VOICE = "21m00Tcm4TlvDq8ikWAM";
const MODELS = ["eleven_multilingual_v2", "eleven_turbo_v2_5"];
const DB = "quietproof-tour-voice";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private window */ } },
};
const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// ---------- clips ----------
function blobClip(blob, fallback) {
  const url = URL.createObjectURL(blob);
  const a = new Audio();
  a.preload = "auto";
  a.src = url;
  let stopNow = () => {};
  const ready = new Promise((r) => {
    const t = setTimeout(() => r(fallback), 5000);
    a.onloadedmetadata = () => { clearTimeout(t); r(Number.isFinite(a.duration) && a.duration > 0 ? a.duration * 1000 : fallback); };
    a.onerror = () => { clearTimeout(t); r(fallback); };
  });
  const clip = {
    duration: fallback,
    play: () => new Promise((res) => {
      let done = false;
      const end = () => { if (done) return; done = true; clearTimeout(timer); res(); };
      const timer = setTimeout(end, clip.duration + 2000); // never wait forever (a clip that does not end)
      a.onended = end;
      stopNow = () => { a.pause(); end(); };
      a.currentTime = 0;
      // A blocked play (autoplay policy, headless) keeps the timing: the line still lasts the clip's length.
      a.play().catch((e) => { console.warn("tour voice: could not play the clip", e?.name || e); clearTimeout(timer); setTimeout(end, clip.duration); });
    }),
    stop: () => stopNow(),
  };
  return ready.then((ms) => { clip.duration = ms; return clip; });
}

function speechClip(text) {
  let stopNow = () => {};
  return {
    duration: estimate(text),
    play() {
      return new Promise((res) => {
        let done = false;
        const end = () => { if (done) return; done = true; clearTimeout(timer); res(); };
        const timer = setTimeout(end, estimate(text) * 1.6 + 2000);
        stopNow = () => { try { speechSynthesis.cancel(); } catch { /* none */ } end(); };
        try {
          const u = new SpeechSynthesisUtterance(text);
          u.lang = "en-US";
          const v = speechSynthesis.getVoices().find((x) => x.lang === "en-US") || speechSynthesis.getVoices().find((x) => /^en/.test(x.lang));
          if (v) u.voice = v;
          u.onend = u.onerror = end;
          speechSynthesis.cancel();
          speechSynthesis.speak(u);
        } catch { clearTimeout(timer); setTimeout(end, estimate(text)); }
      });
    },
    stop: () => stopNow(),
  };
}

/** A silent WAV (8 kHz, 8-bit mono) of `ms` milliseconds. */
export function silentWav(ms) {
  const rate = 8000, n = Math.max(1, Math.round((rate * ms) / 1000));
  const buf = new ArrayBuffer(44 + n), v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); v.setUint32(4, 36 + n, true); str(8, "WAVE"); str(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); str(36, "data"); v.setUint32(40, n, true);
  new Uint8Array(buf, 44).fill(128);
  return new Blob([buf], { type: "audio/wav" });
}
const silentClip = (text) => { const ms = text.length * 60; return blobClip(silentWav(ms), ms); };

// ---------- ElevenLabs, with a cache ----------
function db() {
  return new Promise((res, rej) => {
    const q = indexedDB.open(DB, 1);
    q.onupgradeneeded = () => q.result.createObjectStore("clips");
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
}
async function cacheGet(k) {
  try { const d = await db(); return await new Promise((r) => { const q = d.transaction("clips").objectStore("clips").get(k); q.onsuccess = () => r(q.result || null); q.onerror = () => r(null); }); }
  catch { return null; }
}
async function cachePut(k, blob) {
  try { const d = await db(); await new Promise((r) => { const tx = d.transaction("clips", "readwrite"); tx.objectStore("clips").put(blob, k); tx.oncomplete = tx.onerror = () => r(); }); }
  catch { /* no cache: fetched again next time */ }
}
function cacheClear() {
  return new Promise((r) => { try { const q = indexedDB.deleteDatabase(DB); q.onsuccess = q.onerror = q.onblocked = () => r(); } catch { r(); } });
}
async function hash(s) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

class VoiceError extends Error {}
class NeedKey extends VoiceError {}
const WHY = { 400: "the request was not accepted", 401: "the API key was not accepted", 402: "the plan's limit was reached",
  403: "this key may not use that voice or model", 404: "the voice ID was not found", 422: "the voice ID or model was not accepted",
  429: "too many requests, or the character quota is used up" };

async function elevenBlob(text, { key, voice, model }) {
  const k = await hash(`${voice}\n${model}\n${text}`);
  const hit = await cacheGet(k);
  if (hit) return hit;
  let res;
  try {
    res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`, {
      method: "POST",
      headers: { "xi-api-key": key, "Content-Type": "application/json", Accept: "audio/mpeg" },
      body: JSON.stringify({ text, model_id: model, voice_settings: { stability: 0.5, similarity_boost: 0.75 } }),
    });
  } catch {
    throw new VoiceError("Could not reach ElevenLabs (no connection, or the request was blocked by the network or by CORS).");
  }
  if (!res.ok) {
    let detail = "";
    try { const j = await res.json(); detail = j?.detail?.message || j?.detail?.status || (typeof j?.detail === "string" ? j.detail : ""); } catch { /* not JSON */ }
    throw new VoiceError(`ElevenLabs answered ${res.status}${WHY[res.status] ? ` (${WHY[res.status]})` : ""}${detail ? `: ${String(detail).slice(0, 160).replace(/[.!?]?$/, ".")}` : "."}`);
  }
  const blob = await res.blob();
  if (!blob.size) throw new VoiceError("ElevenLabs sent an empty clip.");
  await cachePut(k, blob);
  return blob;
}

// ---------- the start overlay ----------
const CSS = `
dialog.tv-start { width: min(560px, calc(100% - 32px)); max-height: calc(100% - 32px); padding: 24px; border: 0; border-radius: var(--r-l, 16px);
  background: var(--surface); color: var(--on-surface); box-shadow: var(--shadow-2); font: 400 14px/20px var(--font, system-ui); }
dialog.tv-start::backdrop { background: var(--scrim, rgba(0,0,0,.4)); }
.tv-start h2 { margin: 0 0 4px; font: 600 22px/28px var(--font, system-ui); }
.tv-start .tv-sub, .tv-start .tv-note, .tv-start .tv-hint, .tv-start .tv-foot { color: var(--on-surface-variant); font-size: 13px; line-height: 18px; }
.tv-start .tv-sub { margin: 0 0 16px; }
.tv-start fieldset { border: 0; padding: 0; margin: 0 0 12px; display: grid; gap: 6px; }
.tv-start legend { font-weight: 600; margin-bottom: 6px; }
.tv-start .tv-opt { display: flex; gap: 8px; align-items: center; cursor: pointer; }
.tv-start .tv-pane { display: grid; gap: 8px; padding: 12px; margin-bottom: 12px; border-radius: var(--r-m, 12px); background: var(--surface-container, #eef); }
.tv-start .tv-pane[hidden] { display: none; }
.tv-start label.tv-field { display: grid; gap: 4px; font-weight: 500; }
.tv-start input[type=password], .tv-start input[type=text], .tv-start select { font: inherit; padding: 8px 10px; border-radius: 8px;
  border: 1px solid var(--outline, #888); background: var(--surface); color: var(--on-surface); min-width: 0; }
.tv-start .tv-row { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
.tv-start .tv-link { border: 0; background: none; padding: 0; color: var(--primary); font: inherit; font-size: 13px; text-decoration: underline; cursor: pointer; }
.tv-start .tv-drop { padding: 14px; border: 2px dashed var(--outline-variant, #aaa); border-radius: 10px; text-align: center; cursor: pointer; }
.tv-start .tv-drop.over { border-color: var(--primary); }
.tv-start ol.tv-map { margin: 0; padding-left: 22px; max-height: 160px; overflow: auto; font-size: 13px; }
.tv-start ol.tv-map .miss { color: var(--on-surface-variant); font-style: italic; }
.tv-start #tv-status { min-height: 20px; margin: 4px 0 12px; }
.tv-start #tv-status.err { color: var(--error, #b3261e); }
.tv-start .tv-actions { display: flex; justify-content: flex-end; gap: 8px; }
.tv-start .tv-foot { margin: 14px 0 0; }`;

/**
 * Shows the start overlay. Resolves with { clips, kind } when ▶ Play was pressed and every clip is ready; the overlay is
 * already gone then. Resolves null if the presenter chose the manual tour instead. `onGesture` runs on the Play click.
 */
export function startOverlay({ lines, mock = false, preferSilent = false, onGesture = () => {} }) {
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);
  const prefs = (() => { try { return JSON.parse(store.get(PREFS) || "{}"); } catch { return {}; } })();
  const d = document.createElement("dialog");
  d.className = "tv-start";
  d.setAttribute("aria-labelledby", "tv-h");
  const opt = (v, label) => `<label class="tv-opt"><input type="radio" name="tv-kind" value="${v}">${label}</label>`;
  d.innerHTML = `
    <h2 id="tv-h">Quiet Proof — demo</h2>
    <p class="tv-sub">Narrated autoplay. Press Play, then start recording during the 3-2-1 countdown (Win+Alt+R).</p>
    <fieldset><legend>Voice</legend>
      ${opt("eleven", "ElevenLabs")}${opt("files", "Use my MP3 files")}${opt("browser", "Browser voice (rehearsal)")}${mock ? opt("silent", "Silent test voice") : ""}
    </fieldset>
    <div class="tv-pane" data-for="eleven">
      <label class="tv-field">API key <input type="password" id="tv-key" autocomplete="off" spellcheck="false"></label>
      <div class="tv-row"><button type="button" class="tv-link" id="tv-forget">Forget key</button><button type="button" class="tv-link" id="tv-clear">Clear cached voice</button></div>
      <p class="tv-note" style="margin:0">Your key stays in this browser. Only the narration text is sent to ElevenLabs.</p>
      <label class="tv-field">Voice ID <input type="text" id="tv-voice" autocomplete="off" spellcheck="false"><span class="tv-hint">from your ElevenLabs Voices page</span></label>
      <label class="tv-field">Model <select id="tv-model">${MODELS.map((m) => `<option>${m}</option>`).join("")}</select></label>
    </div>
    <div class="tv-pane" data-for="files">
      <div class="tv-drop" id="tv-drop" tabindex="0" role="button">Drop MP3 files here, or choose them (one per line, in name order)</div>
      <input type="file" id="tv-files" accept=".mp3,audio/mpeg" multiple hidden>
      <ol class="tv-map" id="tv-map"></ol>
    </div>
    <div class="tv-pane" data-for="browser"><p class="tv-note" style="margin:0">Chrome's built-in English (US) voice. For rehearsal only.</p></div>
    <div class="tv-pane" data-for="silent"><p class="tv-note" style="margin:0">Silent clips (about 60 ms per character), made in this browser. For automated checks.</p></div>
    <p id="tv-status" role="status"></p>
    <div class="tv-actions"><button type="button" class="btn ghost" id="tv-test">Test voice</button><button type="button" class="btn" id="tv-play">▶ Play</button></div>
    <p class="tv-foot">Esc stops the demo. H shows the presenter panel, C captions. <button type="button" class="tv-link" id="tv-manual">Use the → key instead</button></p>`;
  document.body.append(d);
  const $ = (s) => d.querySelector(s);
  const status = (text, err = false) => { $("#tv-status").textContent = text; $("#tv-status").classList.toggle("err", err); };
  const kind = () => d.querySelector('input[name="tv-kind"]:checked')?.value || "eleven";
  const paintPanes = () => d.querySelectorAll(".tv-pane").forEach((p) => (p.hidden = p.dataset.for !== kind()));
  const startKind = preferSilent && mock ? "silent" : (["eleven", "files", "browser"].includes(prefs.kind) ? prefs.kind : "eleven");
  d.querySelector(`input[value="${startKind}"]`).checked = true;
  $("#tv-key").value = store.get(KEY) || "";
  $("#tv-voice").value = prefs.voice || DEFAULT_VOICE;
  $("#tv-model").value = MODELS.includes(prefs.model) ? prefs.model : MODELS[0];
  paintPanes();
  d.addEventListener("change", (e) => { if (e.target.name === "tv-kind") { paintPanes(); status(""); } });
  d.addEventListener("cancel", (e) => e.preventDefault()); // Esc does not drop the overlay by accident
  $("#tv-forget").onclick = () => { store.set(KEY, null); $("#tv-key").value = ""; status("The key was removed from this browser."); };
  $("#tv-clear").onclick = async () => { await cacheClear(); status("Cached voice clips were removed."); };

  // MP3 files, in name order (01-opening.mp3, 02-work.mp3, …).
  let files = [];
  const paintMap = () => {
    $("#tv-map").innerHTML = lines.map((l, i) => `<li>${escHtml(l.id)} · ${escHtml(l.name)} — ${files[i] ? escHtml(files[i].name) : '<span class="miss">no file (timed silence)</span>'}</li>`).join("");
  };
  const takeFiles = (list) => {
    files = [...list].filter((f) => /\.mp3$/i.test(f.name) || f.type === "audio/mpeg")
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    paintMap();
    status(files.length ? `${files.length} file${files.length === 1 ? "" : "s"} for ${lines.length} lines.` : "No MP3 files were found.", !files.length);
  };
  paintMap();
  $("#tv-drop").onclick = () => $("#tv-files").click();
  $("#tv-drop").onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("#tv-files").click(); } };
  $("#tv-files").onchange = () => takeFiles($("#tv-files").files);
  ["dragenter", "dragover"].forEach((t) => $("#tv-drop").addEventListener(t, (e) => { e.preventDefault(); $("#tv-drop").classList.add("over"); }));
  ["dragleave", "drop"].forEach((t) => $("#tv-drop").addEventListener(t, (e) => { e.preventDefault(); $("#tv-drop").classList.remove("over"); }));
  $("#tv-drop").addEventListener("drop", (e) => takeFiles(e.dataTransfer.files));

  const eleven = () => {
    const key = $("#tv-key").value.trim(), voice = $("#tv-voice").value.trim() || DEFAULT_VOICE, model = $("#tv-model").value;
    if (!key) throw new NeedKey("Paste your ElevenLabs API key first (or choose another voice).");
    store.set(KEY, key);
    return { key, voice, model };
  };
  const savePrefs = () => store.set(PREFS, JSON.stringify({ kind: kind() === "silent" ? prefs.kind : kind(), voice: $("#tv-voice").value.trim(), model: $("#tv-model").value }));
  /** The clip for line i with the chosen voice. */
  const clipFor = async (i, cfg) => {
    const text = lines[i].text;
    switch (kind()) {
      case "eleven": return blobClip(await elevenBlob(text, cfg), estimate(text));
      case "files": return files[i] ? blobClip(files[i], estimate(text)) : { duration: estimate(text), play: () => sleep(estimate(text)), stop() {} };
      case "browser": return speechClip(text);
      default: return silentClip(text);
    }
  };
  const busy = (on) => d.querySelectorAll("button, input, select").forEach((b) => (b.disabled = on));
  const failed = (e) => {
    const m = e instanceof VoiceError ? e.message : `The voice could not be prepared (${e?.message || e}).`;
    status(kind() === "eleven" && !(e instanceof NeedKey) ? `${m} You can choose "Use my MP3 files" or "Browser voice" and press Play again.` : m, true);
    if (!(e instanceof VoiceError)) console.warn("tour voice:", e);
  };

  let testing = null;
  $("#tv-test").onclick = async () => {
    testing?.stop();
    busy(true); status("Preparing line 1…");
    try {
      const c = await clipFor(0, kind() === "eleven" ? eleven() : null);
      status("Playing line 1…"); busy(false); savePrefs();
      testing = c; await c.play(); testing = null; status("");
    } catch (e) { failed(e); }
    finally { busy(false); }
  };

  return new Promise((resolve) => {
    $("#tv-manual").onclick = () => { testing?.stop(); d.close(); d.remove(); style.remove(); resolve(null); };
    $("#tv-play").onclick = async () => {
      testing?.stop();
      onGesture(); // a click: Chrome lets private AI start getting ready now
      busy(true);
      try {
        const cfg = kind() === "eleven" ? eleven() : null;
        const clips = [];
        for (let i = 0; i < lines.length; i++) {
          status(`Preparing voice ${i + 1}/${lines.length}`);
          clips.push(await clipFor(i, cfg));
        }
        savePrefs();
        status("");
        d.close(); d.remove(); style.remove();
        resolve({ clips, kind: kind() });
      } catch (e) { failed(e); busy(false); }
    };
    d.showModal();
    window.__smokeViewportShot = true;
  });
}
