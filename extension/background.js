// Service worker : orchestre l'enregistrement (document offscreen) et l'état affiché dans la popup.

import { platformOf } from "./platform.js";

async function ensureOffscreen() {
  const has = await chrome.offscreen.hasDocument?.();
  if (!has)
    await chrome.offscreen.createDocument({
      url: "offscreen.html",
      reasons: ["USER_MEDIA"],
      justification: "Enregistrer l'audio de la réunion et du micro.",
    });
}

async function setState(patch) {
  const { rec = {} } = await chrome.storage.session.get("rec");
  const next = { ...rec, ...patch };
  await chrome.storage.session.set({ rec: next });
  chrome.action.setBadgeText({ text: next.status === "recording" ? "REC" : next.status === "uploading" ? "…" : "" });
  chrome.action.setBadgeBackgroundColor({ color: next.status === "recording" ? "#C62F30" : "#4361EE" });
  return next;
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  (async () => {
    if (msg.type === "start") {
      const tab = await chrome.tabs.get(msg.tabId);
      const platform = platformOf(tab.url);
      const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });
      const { token, apiBase } = await chrome.storage.local.get(["token", "apiBase"]);
      await ensureOffscreen();
      const res = await chrome.runtime.sendMessage({
        target: "offscreen",
        type: "start",
        streamId,
        withMic: msg.withMic !== false,
      });
      if (!res?.ok) return reply({ ok: false, error: res?.error ?? "Impossible de démarrer" });
      await setState({ status: "recording", startedAt: new Date().toISOString(), tabId: tab.id, title: tab.title, platform, token, apiBase, error: null, lastUrl: null });
      reply({ ok: true });
    } else if (msg.type === "stop") {
      await setState({ status: "uploading" });
      await chrome.runtime.sendMessage({ target: "offscreen", type: "stop" });
      reply({ ok: true });
    } else if (msg.type === "uploaded") {
      await setState({ status: "idle", lastUrl: msg.url, error: null });
      chrome.offscreen.closeDocument().catch(() => {});
    } else if (msg.type === "failed") {
      await setState({ status: "idle", error: msg.error });
      chrome.offscreen.closeDocument().catch(() => {});
    } else if (msg.type === "getRec") {
      const { rec = {} } = await chrome.storage.session.get("rec");
      reply(rec);
    }
  })();
  return true;
});

// Arrêt automatique si l'onglet de la réunion est fermé.
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const { rec = {} } = await chrome.storage.session.get("rec");
  if (rec.status === "recording" && rec.tabId === tabId) {
    await setState({ status: "uploading" });
    chrome.runtime.sendMessage({ target: "offscreen", type: "stop" });
  }
});
