import type { Segment } from "./schema";

/**
 * Transcription diarisée via Deepgram (nova-3, multilingue).
 * Le commercial est identifié comme le locuteur du canal micro (canal 0) quand l'extension
 * envoie un audio stéréo (gauche = micro, droite = onglet) ; sinon le premier locuteur.
 */
export async function transcribe(audio: ArrayBuffer | Blob | { url: string }, mime: string, language = "fr"): Promise<Segment[]> {
  const key = process.env.DEEPGRAM_API_KEY;
  if (!key) throw new Error("DEEPGRAM_API_KEY manquante");

  const params = new URLSearchParams({
    model: "nova-3",
    language,
    smart_format: "true",
    punctuate: "true",
    diarize: "true",
    utterances: "true",
    multichannel: "true",
  });
  const res = await fetch(`https://api.deepgram.com/v1/listen?${params}`, {
    method: "POST",
    headers: { Authorization: `Token ${key}`, "Content-Type": "url" in audio ? "application/json" : mime },
    body: "url" in audio ? JSON.stringify({ url: audio.url }) : audio,
  });
  if (!res.ok) throw new Error(`Deepgram ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return toSegments(data);
}

type DGUtterance = { start: number; end: number; transcript: string; speaker?: number; channel?: number };

export function toSegments(data: { results?: { utterances?: DGUtterance[]; channels?: unknown[] } }): Segment[] {
  const utts = data.results?.utterances ?? [];
  const stereo = (data.results?.channels?.length ?? 1) > 1;
  const firstSpeaker = utts[0]?.speaker ?? 0;
  return utts
    .filter((u) => u.transcript.trim())
    .map((u) => ({
      speaker: (stereo ? u.channel === 0 : u.speaker === firstSpeaker) ? "rep" : "prospect",
      start: u.start,
      end: u.end,
      text: u.transcript.trim(),
    }));
}
