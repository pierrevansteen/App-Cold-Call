import Link from "next/link";
import { listWatchlists } from "@/lib/prospects/data";
import { FLUGIA_ROLES, ROLE_BY_KEY } from "@/lib/prospects/roles";
import { COUNTRIES, COUNTRY_LABEL, INDUSTRIES, INDUSTRY_LABEL, LANGUAGES, LANGUAGE_LABEL, SIZES, SIZE_LABEL } from "@/lib/prospects/taxonomy";
import { saveWatchlist } from "@/app/prospects-actions";
import { relativeDay } from "@/lib/format";
import type { Watchlist } from "@/lib/prospects/filter";
import { WatchlistActions } from "./WatchlistActions";
import { MapsLists } from "./MapsLists";
import { listMapsLists } from "@/lib/prospects/maps/data";

const summary = (items: string[], labels: Record<string, string>, all: string) => (items.length ? items.map((x) => labels[x] ?? x).join(", ") : all);

export async function Watchlists({ wsId, sp }: { wsId: string; sp: { edit?: string; nouvelle?: string; ok?: string; erreur?: string; edit_maps?: string; maps?: string } }) {
  const [lists, mapsLists] = await Promise.all([listWatchlists(wsId), listMapsLists(wsId)]);
  const editing = sp.edit ? lists.find((l) => l.id === sp.edit) : undefined;
  const mapsMode = sp.nouvelle === "maps" || !!sp.edit_maps;
  // Formulaire Recrutement : demandé, en modification, ou rien n'existe encore (et pas de liste Maps en cours de création)
  const showForm = !!editing || (!!sp.nouvelle && !mapsMode) || (!lists.length && !mapsLists.length && !mapsMode);

  return (
    <>
      <section className="card p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">Listes de prospection</h2>
            <p className="mt-1 text-sm text-muted">
              <b className="font-semibold text-ink-2">Recrutement</b> : offres d&apos;emploi à suivre (postes, pays, secteurs, taille, langue), nouvelles offres chaque matin dans Prospects - Recrutement.{" "}
              <b className="font-semibold text-ink-2">Maps</b> : établissements par catégorie et par région, dans Prospects - Maps.
            </p>
          </div>
          {!sp.nouvelle && !editing && !mapsMode && <NewListChooser />}
        </div>
      </section>
      {sp.ok && <p className="rounded-xl bg-good-bg p-3 text-sm text-good">Liste enregistrée. Les offres arrivent à la prochaine mise à jour (chaque matin, ou via « Mettre à jour maintenant » dans Prospects).</p>}

      {showForm && <WatchlistForm w={editing} error={sp.erreur} />}

      {lists.length > 0 && mapsLists.length > 0 && <h2 className="px-1 pt-2 text-sm font-semibold uppercase tracking-wide text-muted">Listes Recrutement</h2>}
      {lists.map((l) => (
        <section key={l.id} className={`card p-5 ${l.active ? "" : "opacity-70"}`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold">{l.name}</h3>
                {!l.active && <span className="chip bg-soft text-muted">En pause</span>}
              </div>
              <div className="mt-1 text-xs text-muted">
                {l.last_run_at ? `Dernière recherche ${relativeDay(l.last_run_at).toLowerCase()} · ${l.last_run_new ?? 0} nouvelle${(l.last_run_new ?? 0) > 1 ? "s" : ""} offre${(l.last_run_new ?? 0) > 1 ? "s" : ""}` : "Pas encore lancée"}
              </div>
            </div>
            <div className="flex items-center gap-3">
              <Link href={`/prospects?liste=${l.id}`} className="btn btn-ghost">Voir les prospects</Link>
              <Link href={`/reglages/listes?edit=${l.id}`} className="btn btn-ghost">Modifier</Link>
            </div>
          </div>
          <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
            <Row k="Postes">{[...l.roles.map((r) => ROLE_BY_KEY[r]?.label ?? r), ...l.keywords].join(", ") || "—"}</Row>
            <Row k="Pays">{summary(l.countries, COUNTRY_LABEL, "Tous")}</Row>
            <Row k="Secteurs">{summary(l.industries, INDUSTRY_LABEL, "Tous")}</Row>
            <Row k="Taille">{summary(l.sizes, SIZE_LABEL, "Toutes")}</Row>
            <Row k="Langue">{summary(l.languages, LANGUAGE_LABEL, "Toutes")}</Row>
            <Row k="Options">{[l.exclude_agencies && "sans cabinets ni intérim", l.include_unknown && "garde les entreprises sans taille / secteur connu"].filter(Boolean).join(" · ") || "—"}</Row>
          </dl>
          {l.last_error && <p className="mt-3 rounded-xl bg-warn-bg p-2 text-xs text-warn">{l.last_error}</p>}
          <div className="mt-3 border-t border-line pt-3"><WatchlistActions id={l.id} active={l.active} /></div>
        </section>
      ))}
      <MapsLists wsId={wsId} lists={mapsLists} sp={sp} />
    </>
  );
}

/** « Nouvelle liste » : choix entre une liste Recrutement (offres d'emploi) et une liste Maps (établissements). */
function NewListChooser() {
  return (
    <details className="relative">
      <summary className="btn btn-primary cursor-pointer list-none [&::-webkit-details-marker]:hidden">Nouvelle liste ▾</summary>
      <div className="card absolute left-0 z-20 mt-2 w-80 max-w-[80vw] p-1.5 shadow-lg">
        <Link href="/reglages/listes?nouvelle=1" className="block rounded-xl px-3 py-2 hover:bg-softer">
          <div className="text-sm font-semibold">Recrutement</div>
          <div className="text-xs text-muted">Entreprises qui recrutent sur des postes que FLUGIA prend en charge</div>
        </Link>
        <Link href="/reglages/listes?nouvelle=maps" className="block rounded-xl px-3 py-2 hover:bg-softer">
          <div className="text-sm font-semibold">Maps</div>
          <div className="text-xs text-muted">Établissements par catégorie et par province ou région</div>
        </Link>
      </div>
    </details>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <dt className="w-20 shrink-0 text-muted">{k}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

function Checks({ name, options, selected, cols = "sm:grid-cols-2" }: { name: string; options: { key: string; label: string; hint?: string }[]; selected: string[]; cols?: string }) {
  return (
    <div className={`grid gap-2 ${cols}`}>
      {options.map((o) => (
        <label key={o.key} className="flex items-start gap-2 rounded-xl border border-line px-3 py-2 text-sm hover:border-cta has-[:checked]:border-cta has-[:checked]:bg-soft">
          <input type="checkbox" name={name} value={o.key} defaultChecked={selected.includes(o.key)} className="mt-0.5 accent-[var(--color-cta)]" />
          <span>
            {o.label}
            {o.hint && <span className="block text-xs text-muted">{o.hint}</span>}
          </span>
        </label>
      ))}
    </div>
  );
}

function WatchlistForm({ w, error }: { w?: Watchlist; error?: string }) {
  return (
    <section className="card p-6">
      <h3 className="text-lg font-bold">{w ? `Modifier « ${w.name} »` : "Nouvelle liste"}</h3>
      <p className="mt-1 text-sm text-muted">Une liste = un type d&apos;entreprise à suivre. Créez-en plusieurs pour séparer, par exemple, les PME belges néerlandophones et les ETI françaises.</p>
      <form action={saveWatchlist} className="mt-5 space-y-6">
        {w && <input type="hidden" name="id" value={w.id} />}
        {w && <input type="hidden" name="active" value={w.active ? "on" : "off"} />}
        <label className="block space-y-1">
          <span className="label">Nom de la liste</span>
          <input name="name" required defaultValue={w?.name ?? ""} placeholder="PME belges qui recrutent à l'accueil" className="input" />
        </label>

        <fieldset className="space-y-2">
          <legend className="label">Postes recherchés · profils que FLUGIA prend en charge</legend>
          {error === "roles" && <p className="text-sm text-bad">Choisissez au moins un profil ou ajoutez un intitulé de poste.</p>}
          <Checks name="roles" selected={w?.roles ?? ["service_client", "assistant"]} options={FLUGIA_ROLES.map((r) => ({ key: r.key, label: r.label, hint: `${r.manager} · ${[...new Set(r.keywords.fr.map((k) => k.replace(/ée\b/g, "é").replace(/ante\b/g, "ant")))].slice(0, 3).join(", ")}…` }))} />
          <label className="block space-y-1 pt-2">
            <span className="text-xs text-muted">Autres intitulés de poste à suivre (un par ligne)</span>
            <textarea name="keywords" rows={2} defaultValue={w?.keywords.join("\n") ?? ""} placeholder={"gestionnaire de planning\nchargé de facturation"} className="input" />
          </label>
        </fieldset>

        <div className="grid gap-6 lg:grid-cols-2">
          <fieldset className="space-y-2">
            <legend className="label">Pays</legend>
            <Checks name="countries" selected={w?.countries ?? ["be", "fr"]} options={COUNTRIES.map((c) => ({ key: c.key, label: c.label, hint: c.sources }))} />
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="label">Langue de l&apos;offre <span className="font-normal text-muted">· aucune case = toutes</span></legend>
            <Checks name="languages" selected={w?.languages ?? []} options={LANGUAGES.map((l) => ({ key: l.key, label: l.label }))} />
          </fieldset>
        </div>

        <fieldset className="space-y-2">
          <legend className="label">Taille d&apos;entreprise <span className="font-normal text-muted">· aucune case = toutes</span></legend>
          <Checks name="sizes" selected={w?.sizes ?? []} options={SIZES.map((s) => ({ key: s.key, label: s.label }))} cols="sm:grid-cols-3 lg:grid-cols-5" />
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="label">Secteurs <span className="font-normal text-muted">· aucune case = tous</span></legend>
          <Checks name="industries" selected={w?.industries ?? []} options={INDUSTRIES.map((i) => ({ key: i.key, label: i.label }))} cols="sm:grid-cols-2 lg:grid-cols-3" />
        </fieldset>

        <fieldset className="space-y-2 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" name="exclude_agencies" defaultChecked={w?.exclude_agencies ?? true} className="accent-[var(--color-cta)]" />
            Écarter les cabinets de recrutement et agences d&apos;intérim (ils recrutent pour d&apos;autres)
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="include_unknown" defaultChecked={w?.include_unknown ?? true} className="accent-[var(--color-cta)]" />
            Garder les entreprises dont la taille ou le secteur est inconnu
          </label>
          <p className="text-xs text-muted">La taille et le secteur viennent des données officielles (France Travail) ou sont estimés par l&apos;IA. Vous pouvez les corriger sur la fiche de l&apos;entreprise.</p>
        </fieldset>

        <div className="flex items-center gap-3">
          <button className="btn btn-primary">{w ? "Enregistrer" : "Créer la liste"}</button>
          <Link href="/reglages/listes" className="text-sm text-muted hover:text-cta">Annuler</Link>
        </div>
      </form>
    </section>
  );
}
