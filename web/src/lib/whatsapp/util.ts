/**
 * Outils WhatsApp sans dépendance serveur (testés dans tests/whatsapp-*.test.ts).
 */

/** Fenêtre de service client de WhatsApp : 24 h après le dernier message du contact, les messages libres sont permis. */
export const WINDOW_MS = 24 * 3600 * 1000;

export function isWindowOpen(lastInboundAt: string | null | undefined, now = Date.now()): boolean {
  if (!lastInboundAt) return false;
  const t = new Date(lastInboundAt).getTime();
  return Number.isFinite(t) && now - t < WINDOW_MS;
}

/** Temps restant dans la fenêtre de 24 h, en minutes (0 si fermée). */
export function windowMinutesLeft(lastInboundAt: string | null | undefined, now = Date.now()): number {
  if (!isWindowOpen(lastInboundAt, now)) return 0;
  return Math.max(0, Math.floor((new Date(lastInboundAt!).getTime() + WINDOW_MS - now) / 60000));
}

/** Chiffres seulement (« +32 470 12 34 56 » → « 32470123456 »). */
export const onlyDigits = (s: string | null | undefined) => String(s ?? "").replace(/\D/g, "");

/** Affichage lisible d'un numéro international : « +32 470 12 34 56 », « +33 6 12 34 56 78 ». */
export function formatWaId(waId: string): string {
  const d = onlyDigits(waId);
  const groups = (cc: string, rest: string, sizes: number[]) => {
    const out: string[] = [];
    let i = 0;
    for (const s of sizes) {
      if (i >= rest.length) break;
      out.push(rest.slice(i, i + s));
      i += s;
    }
    if (i < rest.length) out.push(rest.slice(i));
    return `+${cc} ${out.join(" ")}`;
  };
  if (d.startsWith("33") && d.length === 11) return groups("33", d.slice(2), [1, 2, 2, 2, 2]);
  if (d.startsWith("32") && d.length === 11) return groups("32", d.slice(2), [3, 2, 2, 2]);
  if (d.startsWith("212") && d.length === 12) return groups("212", d.slice(3), [3, 2, 2, 2]);
  if (d.startsWith("41") && d.length === 11) return groups("41", d.slice(2), [2, 3, 2, 2]);
  if (d.startsWith("352")) return groups("352", d.slice(3), [3, 3, 3]);
  return `+${d}`;
}

/** Message de désinscription (« STOP », « Arrêt », « Désabonner »…), comparé sans accents ni ponctuation. */
export function isStopMessage(text: string | null | undefined): boolean {
  const t = fold(text ?? "").replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
  if (!t || t.length > 40) return false;
  return /^(stop|arret|arreter|stop pub|stop svp|stop merci|desabonner|desinscrire|desinscription|unsubscribe|uitschrijven|stoppen)( .*)?$/.test(t);
}

/** Minuscules sans accents. */
export function fold(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Variables {{1}}, {{2}}… d'un texte de modèle : nombre de variables distinctes (la plus haute). */
export function templateVarCount(text: string | null | undefined): number {
  let max = 0;
  for (const m of String(text ?? "").matchAll(/\{\{\s*(\d+)\s*\}\}/g)) max = Math.max(max, Number(m[1]));
  return max;
}

/** Aperçu d'un modèle avec ses valeurs (« Bonjour {{1}} » + ["Léa"] → « Bonjour Léa »). */
export function fillTemplate(text: string | null | undefined, values: string[]): string {
  return String(text ?? "").replace(/\{\{\s*(\d+)\s*\}\}/g, (_, n) => values[Number(n) - 1] || `{{${n}}}`);
}

/** Nom de modèle accepté par Meta : minuscules, chiffres et « _ ». */
export function toTemplateName(label: string): string {
  return fold(label)
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 512);
}

/** Libellé court du contenu d'un message, pour la liste des conversations. */
export function previewOf(kind: string, body: string | null | undefined): string {
  const b = (body ?? "").replace(/\s+/g, " ").trim();
  const label: Record<string, string> = {
    image: "📷 Photo",
    video: "🎬 Vidéo",
    audio: "🎤 Message vocal",
    document: "📄 Document",
    sticker: "Autocollant",
    location: "📍 Position",
    contacts: "👤 Contact",
    reaction: "Réaction",
    unsupported: "Message non pris en charge",
  };
  if (b) return (label[kind] && kind !== "reaction" ? `${label[kind]} · ` : "") + b.slice(0, 140);
  return label[kind] ?? "Message";
}

/** Champs utilisables dans les variables d'un modèle ou d'une réponse automatique. */
export const VAR_FIELDS = [
  { key: "prenom", label: "Prénom du contact" },
  { key: "nom", label: "Nom de l'entreprise / établissement" },
  { key: "ville", label: "Ville" },
  { key: "categorie", label: "Catégorie / secteur" },
  { key: "expediteur", label: "Votre prénom" },
  { key: "texte", label: "Texte fixe" },
] as const;
export type VarField = (typeof VAR_FIELDS)[number]["key"];
export type VarSpec = { field: VarField; text?: string };
export type VarContext = { prenom?: string | null; nom?: string | null; ville?: string | null; categorie?: string | null; expediteur?: string | null };

/** Valeur d'une variable pour un destinataire (jamais vide : Meta refuse les paramètres vides). */
export function resolveVar(spec: VarSpec, ctx: VarContext): string {
  const v = spec.field === "texte" ? spec.text : ctx[spec.field];
  const fallback: Record<VarField, string> = { prenom: "Madame, Monsieur", nom: "votre entreprise", ville: "votre ville", categorie: "votre activité", expediteur: "l'équipe", texte: "-" };
  const out = String(v ?? "").replace(/\s+/g, " ").trim();
  return (out || fallback[spec.field]).slice(0, 200);
}

/** Remplace {prenom}, {nom}, {ville}… dans un texte libre (réponses automatiques). */
export function fillPlaceholders(text: string, ctx: VarContext): string {
  return text.replace(/\{(prenom|nom|ville|categorie|expediteur)\}/g, (_, k: VarField) => resolveVar({ field: k }, ctx));
}

/** Premier prénom plausible d'un nom complet ou d'un nom de profil WhatsApp. */
export function firstName(full: string | null | undefined): string | null {
  const w = String(full ?? "").trim().split(/\s+/)[0];
  return w && /^[\p{L}][\p{L}'-]{1,30}$/u.test(w) ? w[0].toUpperCase() + w.slice(1) : null;
}
