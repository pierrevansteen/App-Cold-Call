import { platformOf } from "./platform.js";

const app = document.getElementById("app");
const DEFAULT_BASE = "https://app-cold-call.vercel.app";
const PLATFORM_NAME = { meet: "Google Meet", teams: "Microsoft Teams", zoom: "Zoom" };

const fmt = (ms) => {
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

async function render() {
  const { token, apiBase = DEFAULT_BASE, workspace } = await chrome.storage.local.get(["token", "apiBase", "workspace"]);
  const rec = await chrome.runtime.sendMessage({ type: "getRec" });
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const platform = platformOf(tab?.url);

  if (!token) {
    app.innerHTML = `
      <p><b>Connectez votre compte</b></p>
      <p class="muted">Pour envoyer vos enregistrements dans votre espace FLUGIA.</p>
      <button class="btn" id="connect">Connecter mon compte</button>`;
    document.getElementById("connect").onclick = () => chrome.tabs.create({ url: `${apiBase}/extension/connect` });
    return;
  }

  if (rec?.status === "recording") {
    const started = new Date(rec.startedAt).getTime();
    app.innerHTML = `
      <p><span class="dot"></span><b>Enregistrement en cours</b> · <span id="t">${fmt(Date.now() - started)}</span></p>
      <p class="muted">${rec.title ?? ""}</p>
      <button class="btn stop" id="stop">Terminer et analyser</button>
      <p class="muted" style="margin-top:10px">L'appel apparaît déjà dans FLUGIA. Il sera envoyé automatiquement si vous quittez la réunion ou fermez l'onglet.</p>`;
    const timer = setInterval(() => { const el = document.getElementById("t"); el ? (el.textContent = fmt(Date.now() - started)) : clearInterval(timer); }, 1000);
    document.getElementById("stop").onclick = async () => { await chrome.runtime.sendMessage({ type: "stop" }); render(); };
    return;
  }

  if (rec?.status === "uploading") {
    const since = rec.uploadStartedAt ? Date.now() - new Date(rec.uploadStartedAt).getTime() : Infinity;
    app.innerHTML = `<p><b>Envoi de l'enregistrement…</b></p><p class="muted">Vous pouvez fermer cette fenêtre.</p>
      ${since > 2 * 60_000 ? `<button class="btn" id="reset" style="margin-top:10px">Débloquer l'extension</button>` : ""}`;
    const reset = document.getElementById("reset");
    if (reset) reset.onclick = async () => { await chrome.runtime.sendMessage({ type: "reset" }); render(); };
    setTimeout(render, 1500);
    return;
  }

  const last = rec?.lastUrl ? `<div class="box">✓ Appel envoyé. L'analyse arrive dans quelques minutes. <a href="${rec.lastUrl}" target="_blank">Voir l'appel</a></div>` : "";
  const err = rec?.error ? `<div class="box" style="color:var(--bad)">${rec.error}</div>` : "";

  if (!platform) {
    app.innerHTML = `${last}${err}
      <p><b>Aucune réunion détectée</b></p>
      <p class="muted">Ouvrez votre Google Meet, Teams ou Zoom dans cet onglet, puis cliquez à nouveau sur FLUGIA.</p>
      <p class="muted">Espace : ${workspace || "—"} · <a href="${apiBase}" target="_blank">Ouvrir FLUGIA</a></p>`;
    return;
  }

  app.innerHTML = `${last}${err}
    <p><b>${PLATFORM_NAME[platform]}</b> détecté</p>
    <label><input type="checkbox" id="mic" checked> Enregistrer aussi mon micro</label>
    <div class="box">Prévenez votre interlocuteur que l'appel est enregistré.</div>
    <button class="btn" id="start">Démarrer l'enregistrement</button>
    <p class="muted" style="margin-top:10px">Espace : ${workspace || "—"}</p>`;
  document.getElementById("start").onclick = async () => {
    const withMic = document.getElementById("mic").checked;
    if (withMic) {
      const perm = await navigator.permissions.query({ name: "microphone" }).catch(() => null);
      if (perm?.state !== "granted") return chrome.tabs.create({ url: chrome.runtime.getURL("mic.html") });
    }
    const res = await chrome.runtime.sendMessage({ type: "start", tabId: tab.id, withMic });
    if (!res?.ok) {
      render();
      return;
    }
    render();
  };
}

render();
