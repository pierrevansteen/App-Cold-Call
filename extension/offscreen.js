// Document offscreen : capture l'onglet + le micro, mixe en stéréo (gauche = micro/vous, droite = réunion),
// enregistre en WebM/Opus. À l'arrêt, envoie le fichier vers l'URL fournie par le service worker.
// (Un document offscreen n'a accès qu'à chrome.runtime.)

let recorder, chunks = [], ctx, streams = [], stopped = null;

chrome.runtime.onMessage.addListener((msg, _s, reply) => {
  if (msg.target !== "offscreen") return;
  if (msg.type === "start") start(msg).then(() => reply({ ok: true }), (e) => reply({ ok: false, error: e.message }));
  if (msg.type === "stop") stopAndUpload(msg.uploadUrl).then(() => reply({ ok: true }), (e) => reply({ ok: false, error: e.message }));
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
  // Si la capture de l'onglet s'arrête (onglet fermé, partage coupé), on termine l'enregistrement.
  tab.getAudioTracks().forEach((t) => (t.onended = () => chrome.runtime.sendMessage({ type: "trackEnded" })));

  if (withMic) {
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      streams.push(mic);
      ctx.createMediaStreamSource(mic).connect(merger, 0, 0);
    } catch {
      // Micro refusé : on enregistre uniquement la réunion.
    }
  }
  const dest = ctx.createMediaStreamDestination();
  dest.channelCount = 2;
  merger.connect(dest);

  chunks = [];
  recorder = new MediaRecorder(dest.stream, { mimeType: "audio/webm;codecs=opus", audioBitsPerSecond: 64000 });
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  stopped = new Promise((r) => (recorder.onstop = r));
  recorder.start(10_000);
}

async function stopAndUpload(uploadUrl) {
  if (recorder?.state === "recording") recorder.stop();
  await stopped;
  streams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
  ctx?.close();
  const blob = new Blob(chunks, { type: "audio/webm" });
  if (!blob.size) throw new Error("Aucun son enregistré.");
  let lastError = "";
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 4 * 60_000);
      const res = await fetch(uploadUrl, { method: "PUT", headers: { "Content-Type": "audio/webm", "x-upsert": "true" }, body: blob, signal: ctrl.signal }).finally(() => clearTimeout(t));
      if (res.ok) return;
      lastError = `Erreur ${res.status} : ${(await res.text().catch(() => "")).slice(0, 120)}`;
    } catch (e) {
      lastError = e.name === "AbortError" ? "délai dépassé" : e.message;
    }
    await new Promise((r) => setTimeout(r, attempt * 3000));
  }
  throw new Error(`Envoi impossible (${lastError || "connexion"}). Vérifiez votre connexion.`);
}
