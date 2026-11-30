import Link from "next/link";
import { relativeDay } from "@/lib/format";
import { MAPS_CATEGORIES } from "@/lib/prospects/maps/categories";
import { MAPS_COUNTRIES, zoneLabel } from "@/lib/prospects/maps/zones";
import { getMapsSourceStatus, type MapsListRow } from "@/lib/prospects/maps/data";
import { MapsRefreshButton } from "../../prospects-maps/MapsClient";
import { MapsListForm } from "./MapsListForm";
import { MapsListActions } from "./MapsListActions";

/** Listes « Maps » (Réglages › Listes de prospection), sous les listes Recrutement. */
export async function MapsLists({ wsId, lists, sp }: { wsId: string; lists: MapsListRow[]; sp: { edit_maps?: string; nouvelle?: string; maps?: string } }) {
  const editing = sp.edit_maps ? lists.find((l) => l.id === sp.edit_maps) : undefined;
  const showForm = !!editing || sp.nouvelle === "maps";
  const sources = showForm ? await getMapsSourceStatus(wsId) : null;
  if (!lists.length && !showForm) return null;

  return (
    <>
      <section className="card p-6">
        <h2 className="text-lg font-bold">Listes Maps</h2>
        <p className="mt-1 text-sm text-muted">
          Établissements choisis par catégorie et par province ou région (OpenStreetMap, complété par leur site web puis Google Places). Recherche à la création, puis chaque semaine. Résultats dans l&apos;onglet Prospects - Maps.
        </p>
      </section>
      {sp.maps === "ok" && <p className="rounded-xl bg-good-bg p-3 text-sm text-good">Liste Maps enregistrée. La recherche tourne en arrière-plan : les établissements arrivent dans Prospects - Maps d&apos;ici quelques minutes.</p>}
      {showForm && <MapsListForm key={editing?.id ?? "new"} initial={editing} googleConnected={!!sources?.google} osmConnected={!!sources?.osm} />}

      {lists.map((l) => (
        <section key={l.id} className={`card p-5 ${l.active ? "" : "opacity-70"}`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold">{l.name}</h3>
                <span className="chip bg-soft text-ink-2">Maps</span>
                {!l.active && <span className="chip bg-soft text-muted">En pause</span>}
              </div>
              <div className="mt-1 text-xs text-muted">
                {l.last_run_at
                  ? `Dernière recherche ${relativeDay(l.last_run_at).toLowerCase()} · ${l.last_run_new ?? 0} nouvel${(l.last_run_new ?? 0) > 1 ? "s" : ""} établissement${(l.last_run_new ?? 0) > 1 ? "s" : ""} sur ${(l.last_run_total ?? 0).toLocaleString("fr-FR")} · mise à jour chaque semaine`
                  : "Recherche en cours ou pas encore lancée"}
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
      ))}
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
