// Service worker : orchestre l'enregistrement.
// - Au démarrage : crée l'appel dans FLUGIA (il apparaît tout de suite dans « Appels »), puis lance la capture.
// - À l'arrêt (bouton, onglet fermé, réunion quittée, capture coupée) : envoie l'audio et lance l'analyse.
// Le document offscreen n'a accès qu'à chrome.runtime : toutes les infos lui sont passées par message.

import { platformOf } from "./platform.js";

const DEFAULT_BASE = "https://app-cold-call.vercel.app";

async function ensureOffscreen() {
  const has = await chrome.offscreen.hasDocument?.();
  if (!has)
    await chrome.offscreen.createDocument({
      url: "offscreen.html",
      reasons: ["USER_MEDIA"],
      justification: "Enregistrer l'audio de la réunion et du micro.",
    });
}

async function getRec() {
  const { rec = {} } = await chrome.storage.session.get("rec");
  return rec;
}

// Promesse avec délai maximum : évite qu'une étape bloquée laisse l'extension sur « Envoi… » indéfiniment.
function withTimeout(promise, ms, message) {
  let t;
  return Promise.race([promise, new Promise((_, rej) => (t = setTimeout(() => rej(new Error(message)), ms)))]).finally(() => clearTimeout(t));
}

// Garde le service worker éveillé pendant l'envoi (Chrome l'arrête après 30 s d'inactivité).
function keepAlive() {
  const id = setInterval(() => chrome.runtime.getPlatformInfo(() => {}), 20_000);
  return () => clearInterval(id);
}

// Si le service worker a redémarré pendant un envoi, l'état « uploading » est orphelin : on le libère.
async function recoverStuckUpload() {
  const rec = await getRec();
  if (rec.status !== "uploading" || stopping) return rec;
  return setState({ status: "idle", lastUrl: null, error: "L'envoi a été interrompu. Si l'appel n'apparaît pas dans FLUGIA, relancez un enregistrement." });
}

async function setState(patch) {
  const next = { ...(await getRec()), ...patch };
  await chrome.storage.session.set({ rec: next });
  chrome.action.setBadgeText({ text: next.status === "recording" ? "REC" : next.status === "uploading" ? "…" : "" });
  chrome.action.setBadgeBackgroundColor({ color: next.status === "recording" ? "#C62F30" : "#4361EE" });
  return next;
}

async function api(path, body) {
  const { token, apiBase = DEFAULT_BASE } = await chrome.storage.local.get(["token", "apiBase"]);
  if (!token) throw new Error("Extension non connectée. Cliquez sur « Connecter mon compte ».");
  const res = await fetch(`${apiBase}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (res.status === 401) {
    await chrome.storage.local.remove("token");
    throw new Error("Connexion expirée. Reconnectez l'extension à votre compte.");
  }
  if (!res.ok) throw new Error(json.error ?? `Erreur ${res.status}`);
  return json;
}

function notify(title, message, url) {
  chrome.notifications?.create(url ?? "", { type: "basic", iconUrl: "icon128.png", title, message });
}
chrome.notifications?.onClicked.addListener((id) => id.startsWith("http") && chrome.tabs.create({ url: id }));

async function start(tabId, withMic) {
  const tab = await chrome.tabs.get(tabId);
  const platform = platformOf(tab.url);
  const title = (tab.title ?? "Appel").replace(/ - (Google Meet|Zoom|Microsoft Teams).*$/, "").replace(/^Meet - /, "");
  // 1. Autorisation de capture (à obtenir tout de suite après le clic dans la popup)
  const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });
  // 2. L'appel est créé tout de suite dans FLUGIA : il apparaît dans « Appels »
  const call = await api("/api/extension/upload", { platform, title, started_at: new Date().toISOString() });
  // 3. Capture
  await ensureOffscreen();
  const res = await chrome.runtime.sendMessage({ target: "offscreen", type: "start", streamId, withMic });
  if (!res?.ok) throw new Error(res?.error ?? "Impossible de démarrer la capture");
  await setState({ status: "recording", startedAt: new Date().toISOString(), tabId: tab.id, title, platform, callId: call.id, error: null, lastUrl: null });
}

let stopping = false;
async function stop(reason) {
  const rec = await getRec();
  if (rec.status !== "recording" || stopping) return;
  stopping = true;
  const release = keepAlive();
  try {
    await setState({ status: "uploading", stopReason: reason, uploadStartedAt: new Date().toISOString() });
    // URL d'envoi fraîche (les URL signées expirent après 2 h)
    const { uploadUrl } = await withTimeout(api("/api/extension/upload", { id: rec.callId }), 60_000, "FLUGIA ne répond pas. Réessayez.");
    const res = await withTimeout(
      chrome.runtime.sendMessage({ target: "offscreen", type: "stop", uploadUrl }),
      15 * 60_000,
      "L'envoi de l'audio a pris trop de temps. Vérifiez votre connexion."
    );
    if (!res?.ok) throw new Error(res?.error ?? "Envoi de l'audio impossible");
    const done = await withTimeout(api("/api/extension/upload/complete", { id: rec.callId }), 120_000, "FLUGIA n'a pas confirmé la réception. Vérifiez l'appel dans FLUGIA.");
    await setState({ status: "idle", lastUrl: done.url, error: null });
    notify("Appel enregistré dans FLUGIA", "L'analyse arrive dans quelques minutes.", done.url);
  } catch (e) {
    await setState({ status: "idle", error: e.message });
    notify("Enregistrement non envoyé", e.message);
  } finally {
    release();
    stopping = false;
    chrome.offscreen.closeDocument().catch(() => {});
  }
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.target === "offscreen") return; // messages destinés au document offscreen
  (async () => {
    try {
      if (msg.type === "start") {
        await start(msg.tabId, msg.withMic !== false);
        reply({ ok: true });
      } else if (msg.type === "stop") {
        reply({ ok: true });
        await stop("bouton");
      } else if (msg.type === "meetingEnded") {
        const rec = await getRec();
        if (rec.status === "recording" && sender.tab?.id === rec.tabId) await stop("fin de réunion");
      } else if (msg.type === "trackEnded") {
        await stop("capture interrompue");
      } else if (msg.type === "getRec") {
        reply(await recoverStuckUpload());
      } else if (msg.type === "reset") {
        stopping = false;
        chrome.offscreen.closeDocument().catch(() => {});
        reply(await setState({ status: "idle", error: null }));
      }
    } catch (e) {
      await setState({ status: "idle", error: e.message });
      chrome.offscreen.closeDocument().catch(() => {});
      reply({ ok: false, error: e.message });
    }
  })();
  return true;
});

// Arrêt automatique : onglet fermé, ou navigation hors de la réunion.
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const rec = await getRec();
  if (rec.status === "recording" && rec.tabId === tabId) stop("onglet fermé");
});
chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (!info.url) return;
  const rec = await getRec();
  if (rec.status === "recording" && rec.tabId === tabId && platformOf(info.url) !== rec.platform) stop("réunion quittée");
});
