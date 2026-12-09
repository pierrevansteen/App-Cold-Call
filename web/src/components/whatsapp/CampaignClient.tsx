"use client";
import { useActionState, useMemo, useRef, useState, useTransition } from "react";
import { createWaCampaign, deleteWaCampaign, launchWaCampaign, previewWaAudience, setWaCampaignState } from "@/app/whatsapp-campaign-actions";
import { fillTemplate, VAR_FIELDS } from "@/lib/whatsapp/util";

type Opt = { key: string; label: string };
type Num = { id: string; label: string; waba_id: string; country: string | null };
type Tpl = { id: string; name: string; language: string; body: string; var_count: number; waba_id: string };

const SAMPLE: Record<string, string> = { prenom: "Léa", nom: "Chez Léa", ville: "Namur", categorie: "Restaurant", expediteur: "Pierre" };

export function CampaignForm({ numbers, templates, lists, statuses, countries }: { numbers: Num[]; templates: Tpl[]; lists: Opt[]; statuses: Opt[]; countries: Opt[] }) {
  const [state, action, pending] = useActionState(createWaCampaign, null);
  const formRef = useRef<HTMLFormElement>(null);
  const [numberId, setNumberId] = useState(numbers[0]?.id ?? "");
  const number = numbers.find((n) => n.id === numberId);
  const usable = useMemo(() => templates.filter((t) => t.waba_id === number?.waba_id), [templates, number?.waba_id]);
  const [templateId, setTemplateId] = useState(usable[0]?.id ?? "");
  const tpl = usable.find((t) => t.id === templateId) ?? usable[0];
  const [vars, setVars] = useState<{ field: string; text: string }[]>([]);
  const [source, setSource] = useState<"maps" | "recrutement">("maps");
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof previewWaAudience>> | null>(null);
  const [previewing, startPreview] = useTransition();

  const fields = Array.from({ length: tpl?.var_count ?? 0 }, (_, i) => vars[i] ?? { field: ["prenom", "nom", "expediteur"][i] ?? "nom", text: "" });
  const sampleValues = fields.map((f) => (f.field === "texte" ? f.text || "…" : SAMPLE[f.field] ?? ""));
  const setVar = (i: number, patch: Partial<{ field: string; text: string }>) => setVars(fields.map((f, k) => (k === i ? { ...f, ...patch } : f)));

  return (
    <form ref={formRef} action={action} className="space-y-6">
      <section className="card space-y-4 p-5">
        <h2 className="font-bold">1. Message</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1 sm:col-span-2">
            <span className="label">Nom de la campagne</span>
            <input name="name" required maxLength={120} placeholder="Restaurants Namur · janvier" className="input" />
          </label>
          <label className="block space-y-1">
            <span className="label">Numéro d&apos;envoi</span>
            <select name="number_id" value={numberId} onChange={(e) => { setNumberId(e.target.value); setTemplateId(""); setPreview(null); }} className="input text-sm">
              {numbers.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="label">Modèle approuvé</span>
            <select name="template_id" value={tpl?.id ?? ""} onChange={(e) => setTemplateId(e.target.value)} className="input text-sm" required>
              {!usable.length && <option value="">Aucun modèle approuvé pour ce numéro</option>}
              {usable.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.language})</option>)}
            </select>
          </label>
        </div>
        {fields.length > 0 && (
          <div className="space-y-2">
            <span className="label">Variables du modèle</span>
            {fields.map((f, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <span className="w-12 font-mono text-sm text-muted">{`{{${i + 1}}}`}</span>
                <select name={`var_${i + 1}`} value={f.field} onChange={(e) => setVar(i, { field: e.target.value })} className="input w-auto text-sm">
                  {VAR_FIELDS.map((v) => <option key={v.key} value={v.key}>{v.label}</option>)}
                </select>
                {f.field === "texte" && <input name={`var_${i + 1}_text`} value={f.text} onChange={(e) => setVar(i, { text: e.target.value })} maxLength={200} placeholder="Texte identique pour tous" className="input min-w-0 flex-1 text-sm" />}
              </div>
            ))}
            <p className="text-xs text-muted">Si une valeur manque (prénom inconnu d&apos;un établissement…), une formule neutre la remplace : « Madame, Monsieur », « votre entreprise ».</p>
          </div>
        )}
        {tpl && <p className="whitespace-pre-wrap rounded-xl bg-[#dcf8e6] p-3 text-sm">{fillTemplate(tpl.body, sampleValues)}</p>}
      </section>

      <section className="card space-y-4 p-5">
        <h2 className="font-bold">2. Destinataires</h2>
        <div className="flex gap-1 rounded-full border border-line bg-white p-1" role="group" aria-label="Source des prospects">
          {(["maps", "recrutement"] as const).map((s) => (
            <label key={s} className={`flex-1 cursor-pointer rounded-full px-3 py-1.5 text-center text-sm font-medium ${source === s ? "bg-cta text-white" : "text-ink-2 hover:text-cta"}`}>
              <input type="radio" name="source" value={s} checked={source === s} onChange={() => { setSource(s); setPreview(null); }} className="sr-only" />
              {s === "maps" ? "Prospects - Maps" : "Prospects - Recrutement"}
            </label>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {source === "maps" && (
            <label className="block space-y-1">
              <span className="label">Liste</span>
              <select name="list_id" className="input text-sm" onChange={() => setPreview(null)}>
                <option value="">Toutes les listes</option>
                {lists.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}
              </select>
            </label>
          )}
          <label className="block space-y-1">
            <span className="label">Pays</span>
            <select name="country" className="input text-sm" defaultValue="" onChange={() => setPreview(null)}>
              <option value="">Tous</option>
              {countries.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="label">Exclure les contacts avec un échange WhatsApp depuis</span>
            <select name="exclude_days" defaultValue="30" className="input text-sm" onChange={() => setPreview(null)}>
              <option value="0">Ne pas exclure</option>
              <option value="7">7 jours</option>
              <option value="30">30 jours</option>
              <option value="90">90 jours</option>
              <option value="365">1 an</option>
            </select>
          </label>
          <label className="block space-y-1">
            <span className="label">Envois maximum par 24 h</span>
            <input name="daily_limit" type="number" min={1} max={10000} defaultValue={200} className="input text-sm" />
            <span className="block text-xs text-muted">Restez sous la limite de votre numéro chez Meta (250 au départ, puis 1 000, 10 000…).</span>
          </label>
        </div>
        <fieldset className="space-y-1.5">
          <legend className="label">Statuts des prospects</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5">
            {statuses.map((s) => (
              <label key={s.key} className="flex items-center gap-1.5 text-sm">
                <input type="checkbox" name="statuses" value={s.key} defaultChecked={s.key === "new" || s.key === "todo"} onChange={() => setPreview(null)} className="accent-[var(--color-cta)]" /> {s.label}
              </label>
            ))}
          </div>
        </fieldset>
        <p className="text-xs text-muted">Seuls les numéros de mobile sont retenus. Les contacts désinscrits (STOP) sont toujours exclus.</p>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={previewing} onClick={() => startPreview(async () => setPreview(await previewWaAudience(new FormData(formRef.current!))))} className="btn btn-ghost">
            {previewing ? "Calcul…" : "Compter les destinataires"}
          </button>
          {preview?.error && <span className="text-sm text-bad">{preview.error}</span>}
          {preview?.count !== undefined && (
            <span className="text-sm">
              <b>{preview.count.toLocaleString("fr-FR")}</b> destinataire{preview.count > 1 ? "s" : ""}
              {preview.excluded && (preview.excluded.optout + preview.excluded.recent + preview.excluded.duplicates > 0) && (
                <span className="text-muted"> · exclus : {preview.excluded.recent} récents, {preview.excluded.optout} désinscrits, {preview.excluded.duplicates} doublons</span>
              )}
              {preview.sample?.length ? <span className="block text-xs text-muted">Ex. : {preview.sample.join(", ")}</span> : null}
            </span>
          )}
        </div>
      </section>

      {state?.error && <p className="text-sm text-bad">{state.error}</p>}
      <button disabled={pending || !tpl} className="btn btn-primary">{pending ? "Création…" : "Créer la campagne (brouillon)"}</button>
      <p className="text-xs text-muted">Rien n&apos;est envoyé à cette étape : vous lancez la campagne depuis sa page, après vérification.</p>
    </form>
  );
}

export function CampaignActions({ id, status }: { id: string; status: string }) {
  const [pending, start] = useTransition();
  const [info, setInfo] = useState<string | null>(null);
  const run = (fn: () => Promise<{ error?: string; message?: string } | null | void>) =>
    start(async () => {
      const r = await fn();
      setInfo((r && (r.error ?? r.message)) || null);
    });
  return (
    <div className="flex flex-wrap items-center gap-2">
      {status === "draft" && (
        <>
          <button type="button" disabled={pending} onClick={() => confirm("Lancer la campagne ? Les messages partent tout de suite, dans la limite par 24 h.") && run(() => launchWaCampaign(id))} className="btn text-white" style={{ background: "#1faa59" }}>
            {pending ? "Lancement…" : "Lancer la campagne"}
          </button>
          <button type="button" disabled={pending} onClick={() => confirm("Supprimer ce brouillon ?") && run(() => deleteWaCampaign(id))} className="btn btn-ghost">Supprimer</button>
        </>
      )}
      {status === "sending" && <button type="button" disabled={pending} onClick={() => run(() => setWaCampaignState(id, "pause"))} className="btn btn-ghost">Mettre en pause</button>}
      {status === "paused" && <button type="button" disabled={pending} onClick={() => run(() => setWaCampaignState(id, "resume"))} className="btn btn-primary">Reprendre</button>}
      {(status === "sending" || status === "paused") && (
        <button type="button" disabled={pending} onClick={() => confirm("Arrêter définitivement la campagne ? Les messages non envoyés ne partiront pas.") && run(() => setWaCampaignState(id, "cancel"))} className="btn btn-ghost text-bad">Arrêter</button>
      )}
      {info && <span className="text-sm text-muted">{info}</span>}
    </div>
  );
}
