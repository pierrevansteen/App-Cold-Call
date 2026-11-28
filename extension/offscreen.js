// Document offscreen : capture l'onglet + le micro, mixe en stéréo (gauche = micro/vous, droite = réunion),
// enregistre en WebM/Opus puis envoie le fichier à l'API FLUGIA.

let recorder, chunks = [], ctx, streams = [], meta = {};

chrome.runtime.onMessage.addListener((msg, _s, reply) => {
  if (msg.target !== "offscreen") return;
  if (msg.type === "start") start(msg).then(() => reply({ ok: true }), (e) => reply({ ok: false, error: e.message }));
  if (msg.type === "stop") { stop(); reply({ ok: true }); }
  return true;
});

async function start({ streamId, withMic }) {
  const tab = await navigator.mediaDevices.getUserMedia({
    audio: { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: streamId } },
    video: false,
  });
  streams = [tab];
  ctx = new AudioContext();
  const merger = ctx.createChannelMerger(2);
  const tabSrc = ctx.createMediaStreamSource(tab);
  tabSrc.connect(merger, 0, 1);
  tabSrc.connect(ctx.destination); // l'utilisateur continue d'entendre la réunion

  if (withMic) {
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      streams.push(mic);
      ctx.createMediaStreamSource(mic).connect(merger, 0, 0);
    } catch {
      // Micro refusé : on enregistre uniquement la réunion (le flux de l'onglet contient aussi parfois votre voix).
    }
  }
  const dest = ctx.createMediaStreamDestination();
  dest.channelCount = 2;
  merger.connect(dest);

  chunks = [];
  recorder = new MediaRecorder(dest.stream, { mimeType: "audio/webm;codecs=opus", audioBitsPerSecond: 64000 });
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  recorder.onstop = upload;
  recorder.start(10_000);
}

function stop() {
  if (recorder?.state === "recording") recorder.stop();
  streams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
  ctx?.close();
}

async function upload() {
  const { rec = {} } = await chrome.storage.session.get("rec");
  const blob = new Blob(chunks, { type: "audio/webm" });
  const form = new FormData();
  form.append("audio", blob, "appel.webm");
  form.append("platform", rec.platform ?? "other");
  form.append("title", (rec.title ?? "Appel").replace(/ - (Google Meet|Zoom|Microsoft Teams).*$/, ""));
  form.append("started_at", rec.startedAt ?? new Date().toISOString());

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(`${rec.apiBase}/api/extension/upload`, {
        method: "POST",
        headers: { Authorization: `Bearer ${rec.token}` },
        body: form,
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) return chrome.runtime.sendMessage({ type: "uploaded", url: json.url });
      if (res.status < 500) return chrome.runtime.sendMessage({ type: "failed", error: json.error ?? `Erreur ${res.status}` });
    } catch {}
    await new Promise((r) => setTimeout(r, attempt * 3000));
  }
  chrome.runtime.sendMessage({ type: "failed", error: "Envoi impossible. Vérifiez votre connexion." });
}
