"use client";
import Link from "next/link";
import { useActionState, useMemo, useState } from "react";
import { saveMapsList } from "@/app/maps-actions";
import { MAPS_COUNTRIES, ZONES, type MapsCountry } from "@/lib/prospects/maps/zones";
import { type DiscoveryProvider } from "@/lib/prospects/maps/connectors-meta";
import { SourceOrderEditor, fromSelection, toSelection, type SourceSelection } from "./MapsSourceCards";
import { categoriesByGroup } from "@/lib/prospects/maps/categories";

export type MapsListInput = {
  id?: string;
  name: string;
  country: MapsCountry;
  regions: string[];
  cities: string[];
  categories: string[];
  enrich_website: boolean;
  enrich_google: boolean;
  google_discovery: boolean;
  phone_only?: boolean;
  source_order?: string[] | null; // null = ordre du pays
};

/** Création / modification d'une liste Maps : pays → provinces ou régions → communes (option) → catégories. */
export function MapsListForm({
  initial,
  googleConnected,
  countryOrder = {},
  connected = [],
}: {
  initial?: MapsListInput;
  googleConnected: boolean;
  countryOrder?: Record<string, string[]>;
  connected?: DiscoveryProvider[];
}) {
  const [state, action, pending] = useActionState(saveMapsList, null);
  const [country, setCountry] = useState<MapsCountry>(initial?.country ?? "be");
  const [regions, setRegions] = useState<string[]>(initial?.regions ?? []);
  const [cats, setCats] = useState<string[]>(initial?.categories ?? []);
  const [catFilter, setCatFilter] = useState("");
  const [ownOrder, setOwnOrder] = useState(!!initial?.source_order);
  const [sel, setSel] = useState<SourceSelection | null>(initial?.source_order ? toSelection(initial.source_order) : null);
  const shown = sel ?? toSelection(countryOrder[country]);
  const groups = useMemo(() => categoriesByGroup(), []);
  const toggle = (set: React.Dispatch<React.SetStateAction<string[]>>, v: string) => set((s) => (s.includes(v) ? s.filter((x) => x !== v) : [...s, v]));
  const f = catFilter.trim().toLowerCase();

  return (
    <form action={action} className="card space-y-5 p-6">
      {initial?.id && <input type="hidden" name="id" value={initial.id} />}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-bold">{initial?.id ? "Modifier la liste Maps" : "Nouvelle liste Maps"}</h3>
        <span className="chip bg-soft text-ink-2">Établissements par catégorie et par région</span>
      </div>

      <label className="block space-y-1.5">
        <span className="label">Nom de la liste</span>
        <input name="name" required defaultValue={initial?.name ?? ""} placeholder="Ex. Restaurants & hôtels - province de Liège" className="input" />
      </label>

      <div className="space-y-1.5">
        <span className="label">Pays</span>
        <input type="hidden" name="country" value={country} />
        <div className="flex flex-wrap gap-2">
          {(Object.keys(MAPS_COUNTRIES) as MapsCountry[]).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => {
                setCountry(c);
                setRegions([]);
              }}
              className={`chip border px-3 py-1.5 text-sm ${country === c ? "border-cta bg-soft text-cta" : "border-line bg-white text-ink-2"}`}
            >
              {MAPS_COUNTRIES[c].label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1.5">
        <span className="label">{MAPS_COUNTRIES[country].zoneLabel} <span className="font-normal text-muted">({regions.length} choisie{regions.length > 1 ? "s" : ""})</span></span>
        <div className="max-h-72 space-y-1.5 overflow-y-auto rounded-xl border border-line p-3">
          {ZONES[country].map((zz) => (
            <div key={zz.code}>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="regions" value={zz.code} checked={regions.includes(zz.code)} onChange={() => toggle(setRegions, zz.code)} />
                <span className="font-medium">{zz.label}</span>
              </label>
              {zz.children && (
                <div className="ml-6 mt-1 flex flex-wrap gap-x-4 gap-y-1">
                  {zz.children.map((d) => (
                    <label key={d.code} className={`flex items-center gap-1 text-xs ${regions.includes(zz.code) ? "text-muted" : "text-ink-2"}`}>
                      <input type="checkbox" name="regions" value={d.code} checked={regions.includes(d.code)} disabled={regions.includes(zz.code)} onChange={() => toggle(setRegions, d.code)} />
                      {d.label} ({d.code.slice(3)})
                    </label>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      <label className="block space-y-1.5">
        <span className="label">Communes (facultatif)</span>
        <span className="block text-xs text-muted">Séparées par des virgules. Si vous en indiquez, la recherche se limite à ces communes (20 au maximum).</span>
        <input name="cities" defaultValue={initial?.cities.join(", ") ?? ""} placeholder="Ex. Liège, Seraing, Herstal" className="input" />
      </label>

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="label">Catégories <span className="font-normal text-muted">({cats.length} choisie{cats.length > 1 ? "s" : ""})</span></span>
          <input value={catFilter} onChange={(e) => setCatFilter(e.target.value)} placeholder="Rechercher une catégorie" className="input h-8 w-56 py-0 text-xs" />
        </div>
        {cats.map((k) => <input key={k} type="hidden" name="categories" value={k} />)}
        <div className="max-h-80 space-y-3 overflow-y-auto rounded-xl border border-line p-3">
          {Object.entries(groups).map(([group, list]) => {
            const shown = list.filter((c) => !f || c.label.toLowerCase().includes(f));
            if (!shown.length) return null;
            return (
              <div key={group}>
                <div className="text-xs font-semibold uppercase tracking-wide text-muted">{group}</div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {shown.map((c) => {
                    const on = cats.includes(c.key);
                    return (
                      <button key={c.key} type="button" onClick={() => toggle(setCats, c.key)} className={`chip border px-3 py-1 ${on ? "border-cta bg-soft text-cta" : "border-line bg-white text-ink-2 hover:border-cta"}`}>
                        {c.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <label className="flex items-start gap-2 rounded-xl bg-softer p-4 text-sm">
        <input type="checkbox" name="phone_only" defaultChecked={initial?.phone_only ?? false} className="mt-0.5" />
        <span>
          <span className="font-semibold">Uniquement les établissements avec un numéro de téléphone</span>
          <span className="block text-xs text-muted">
            Les établissements sans téléphone sur Google Maps ne sont pas ajoutés. Ceux trouvés sur OpenStreetMap sans téléphone sont d&apos;abord cherchés
            (site web, Google Maps), puis retirés de la liste si aucun numéro n&apos;est trouvé. Les fiches déjà travaillées ou ajoutées à la main restent.
          </span>
        </span>
      </label>

      <fieldset className="space-y-2 rounded-xl bg-softer p-4 text-sm">
        <legend className="sr-only">Coordonnées manquantes</legend>
        <div className="font-semibold">Cascade de recherche</div>
        <p className="text-xs text-muted">OpenStreetMap d&apos;abord (gratuit). Si le téléphone manque :</p>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="enrich_website" defaultChecked={initial?.enrich_website ?? true} />
          1. Lire le site web de l&apos;établissement (gratuit)
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="enrich_google" defaultChecked={initial?.enrich_google ?? true} />
          2. Puis Google Places{googleConnected ? " (dans le quota gratuit du mois)" : " (non connecté : ignoré tant que la clé n'est pas ajoutée)"}
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="google_discovery" defaultChecked={initial?.google_discovery ?? true} />
          3. Zone épuisée : chercher les établissements absents d&apos;OpenStreetMap avec les connecteurs Maps (dans leurs quotas gratuits)
        </label>
      </fieldset>

      <fieldset className="space-y-3 rounded-xl bg-softer p-4 text-sm">
        <legend className="sr-only">Sources de cette liste</legend>
        <div className="font-semibold">Sources de cette liste</div>
        <p className="text-xs text-muted">
          Les sources cochées travaillent dans l&apos;ordre : les connecteurs se relaient quand l&apos;un a atteint son quota ou ne répond pas ;
          OpenStreetMap (sans quota) cherche toute la zone quand vient son tour, et les sources placées après lui complètent.
        </p>
        <input type="hidden" name="source_order" value={ownOrder ? JSON.stringify(fromSelection(shown)) : ""} />
        <label className="flex items-center gap-2">
          <input type="radio" checked={!ownOrder} onChange={() => setOwnOrder(false)} />
          Ordre du pays ({MAPS_COUNTRIES[country].label}, réglé dans Réglages › Intégrations)
        </label>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            checked={ownOrder}
            onChange={() => {
              setOwnOrder(true);
              setSel(shown);
            }}
          />
          Choisir les sources et leur ordre pour cette liste
        </label>
        <SourceOrderEditor value={shown} onChange={(v) => setSel(v)} connected={connected} disabled={!ownOrder} />
      </fieldset>

      {state?.error && <p className="text-sm text-bad">{state.error}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending || !cats.length} className="btn btn-primary disabled:opacity-50">
          {pending ? "Enregistrement…" : initial?.id ? "Enregistrer et relancer la recherche" : "Créer la liste et lancer la recherche"}
        </button>
        <Link href="/reglages/listes" className="btn btn-ghost">Annuler</Link>
        <span className="text-xs text-muted">La recherche tourne en arrière-plan : une grande région peut prendre quelques minutes.</span>
      </div>
    </form>
  );
}
