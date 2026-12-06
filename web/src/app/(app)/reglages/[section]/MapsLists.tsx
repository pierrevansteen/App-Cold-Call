import Link from "next/link";
import { relativeDay } from "@/lib/format";
import { MAPS_CATEGORIES } from "@/lib/prospects/maps/categories";
import { MAPS_COUNTRIES, zoneLabel } from "@/lib/prospects/maps/zones";
import { getMapsSourceStatus, mapsListProgress, type MapsListRow } from "@/lib/prospects/maps/data";
import { MapsRefreshButton } from "../../prospects-maps/MapsClient";
import { MapsListForm } from "./MapsListForm";
import { CONNECTORS, SOURCE_LABEL, isSourceKey, type ConnectorId, type DiscoveryProvider } from "@/lib/prospects/maps/connectors-meta";
import { MapsListActions, MapsPriorityButtons } from "./MapsListActions";

/** Listes « Maps » (Réglages › Listes de prospection), sous les listes Recrutement. */
export async function MapsLists({ wsId, lists, sp }: { wsId: string; lists: MapsListRow[]; sp: { edit_maps?: string; nouvelle?: string; maps?: string } }) {
  const editing = sp.edit_maps ? lists.find((l) => l.id === sp.edit_maps) : undefined;
  const showForm = !!editing || sp.nouvelle === "maps";
  const [sources, progress] = await Promise.all([showForm ? getMapsSourceStatus(wsId) : null, mapsListProgress(wsId, lists.map((l) => l.id))]);
  if (!lists.length && !showForm) return null;
  const current = lists.find((l) => l.active && !l.completed_at);

  return (
    <>
      <section className="card p-6">
        <h2 className="text-lg font-bold">Listes Maps</h2>
        <p className="mt-1 text-sm text-muted">
          Établissements choisis par catégorie et par province ou région. Sourcing automatique chaque nuit, <b className="font-semibold text-ink-2">par ordre de priorité</b> :
          la liste n°1 est entièrement sourcée (recherche, coordonnées via les sites web puis Google Places dans le quota gratuit, établissements manquants), passe en « Completed », puis la suivante démarre.
          Les listes « Completed » sont re-cherchées chaque mois pour trouver les nouveaux établissements. Résultats dans l&apos;onglet Prospects - Maps.
        </p>
      </section>
      {sp.maps === "ok" && <p className="rounded-xl bg-good-bg p-3 text-sm text-good">Liste Maps enregistrée. La recherche tourne en arrière-plan : les établissements arrivent dans Prospects - Maps d&apos;ici quelques minutes.</p>}
      {showForm && (
        <MapsListForm
          key={editing?.id ?? "new"}
          initial={editing}
          googleConnected={!!sources?.google}
          countryOrder={sources?.order ?? {}}
          connected={[
            ...(sources?.google ? (["google_places"] as DiscoveryProvider[]) : []),
            ...(sources ? (Object.keys(sources.connectors) as ConnectorId[]).filter((id) => sources.connectors[id] && CONNECTORS[id].discovery).map((id) => id as DiscoveryProvider) : []),
          ]}
        />
      )}

      {lists.map((l, i) => {
        const pr = progress[l.id];
        return (
        <section key={l.id} className={`card p-5 ${l.active ? "" : "opacity-70"}`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex flex-col items-center">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-soft text-sm font-bold text-cta" title="Ordre de priorité du sourcing automatique">{i + 1}</span>
                <MapsPriorityButtons id={l.id} first={i === 0} last={i === lists.length - 1} />
              </div>
              <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-bold">{l.name}</h3>
                <span className="chip bg-soft text-ink-2">Maps</span>
                {l.completed_at ? (
                  <span className="chip bg-good-bg text-good" title={`Completed le ${new Date(l.completed_at).toLocaleDateString("fr-BE")}`}>Completed</span>
                ) : l.active && current?.id === l.id ? (
                  <span className="chip bg-warn-bg text-warn">Sourcing en cours</span>
                ) : l.active ? (
                  <span className="chip bg-soft text-muted">En file d&apos;attente</span>
                ) : null}
                {!l.active && <span className="chip bg-soft text-muted">En pause</span>}
              </div>
              <div className="mt-1 text-xs text-muted">
                {[
                  pr?.total && `${pr.total.toLocaleString("fr-FR")} établissement${pr.total > 1 ? "s" : ""}`,
                  pr?.total && `${pr.withPhone.toLocaleString("fr-FR")} avec téléphone`,
                  pr?.pending && `${pr.pending.toLocaleString("fr-FR")} en cours d'enrichissement`,
                  l.last_run_at ? `dernière recherche ${relativeDay(l.last_run_at).toLowerCase()}` : "recherche pas encore lancée",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
              <div className="mt-0.5 text-xs text-muted">
                {l.phone_only && <span className="font-medium text-ink-2">Avec téléphone uniquement · </span>}
                Sources :{" "}
                {l.source_order
                  ? l.source_order.filter(isSourceKey).map((p) => SOURCE_LABEL[p]).join(" → ") || "aucune"
                  : `ordre du pays (${MAPS_COUNTRIES[l.country]?.label ?? l.country})`}
              </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link href={`/prospects-maps?liste=${l.id}`} className="btn btn-ghost">Voir les prospects</Link>
              <Link href={`/reglages/listes?edit_maps=${l.id}`} className="btn btn-ghost">Modifier</Link>
              {l.active && <MapsRefreshButton listId={l.id} label="Actualiser" className="btn btn-ghost" />}
            </div>
          </div>
          <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
            <Row k="Catégories">{l.categories.map((k) => MAPS_CATEGORIES[k]?.label ?? k).join(", ")}</Row>
            <Row k="Pays">{MAPS_COUNTRIES[l.country]?.label ?? l.country}</Row>
            <Row k="Zones">{l.regions.map(zoneLabel).join(", ") || "—"}</Row>
            <Row k="Communes">{l.cities.join(", ") || "Toutes"}</Row>
            <Row k="Si coordonnée manquante">{[l.enrich_website && "site web", l.enrich_google && "Google Places"].filter(Boolean).join(" puis ") || "rien"}{l.google_discovery ? " · découverte Google" : ""}</Row>
          </dl>
          {l.last_error && <p className="mt-3 rounded-xl bg-warn-bg p-2 text-xs text-warn">{l.last_error}</p>}
          <div className="mt-3 border-t border-line pt-3"><MapsListActions id={l.id} active={l.active} /></div>
        </section>
        );
      })}
    </>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <dt className="w-44 shrink-0 text-muted">{k}</dt>
      <dd>{children}</dd>
    </div>
  );
}
