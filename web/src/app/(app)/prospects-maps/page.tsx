import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { getViewer } from "@/lib/data";
import { isDemo } from "@/lib/supabase/server";
import { STATUSES } from "@/lib/prospects/taxonomy";
import { MAPS_CATEGORIES } from "@/lib/prospects/maps/categories";
import { zoneLabel } from "@/lib/prospects/maps/zones";
import { MAPS_PAGE_SIZE, listMapsLists, listMapsProspects, type MapsProspect } from "@/lib/prospects/maps/data";
import { relativeDay } from "@/lib/format";
import { MapsRefreshButton, MapsStatusSelect } from "./MapsClient";

export const dynamic = "force-dynamic";
// « Mettre à jour maintenant » poursuit la recherche en arrière-plan après la réponse.
export const maxDuration = 300;

type Search = { liste?: string; statut?: string; ordre?: string; q?: string; page?: string };

// Origine affichée sous une coordonnée (rien pour OpenStreetMap, la source par défaut)
const VIA: Record<string, string> = { website: "via site web", google: "via Google" };

export default async function ProspectsMaps({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const v = (await getViewer())!;
  const lists = await listMapsLists(v.workspace.id);
  const listName = Object.fromEntries(lists.map((l) => [l.id, l.name]));
  const list = lists.find((l) => l.id === sp.liste);
  const status = STATUSES.some((s) => s.key === sp.statut) ? sp.statut : undefined;
  const order = sp.ordre === "asc" ? "asc" : "desc";
  const page = Math.max(1, Number(sp.page) || 1);
  const { rows, count } = lists.length ? await listMapsProspects(v.workspace.id, { listId: list?.id, status, q: sp.q, order, page }) : { rows: [], count: 0 };
  const lastRun = lists.map((l) => l.last_run_at).filter(Boolean).sort().at(-1) ?? null;
  const lastError = lists.find((l) => l.active && l.last_error)?.last_error;
  const filtered = !!(list || status || sp.q);
  const pages = Math.max(1, Math.ceil(count / MAPS_PAGE_SIZE));
  const href = (p: number) => {
    const q = new URLSearchParams();
    if (status) q.set("statut", status);
    if (list) q.set("liste", list.id);
    if (order === "asc") q.set("ordre", "asc");
    if (sp.q) q.set("q", sp.q);
    if (p > 1) q.set("page", String(p));
    return `/prospects-maps${q.size ? `?${q}` : ""}`;
  };

  return (
    <>
      <PageHeader
        title="Prospects - Maps"
        subtitle={`Établissements par catégorie et par région, sourcés automatiquement chaque nuit par ordre de priorité${lastRun ? ` · mis à jour ${relativeDay(lastRun).toLowerCase()}` : ""}`}
      >
        {lists.length > 0 && (
          <form role="search" className="w-full sm:w-auto">
            {status && <input type="hidden" name="statut" value={status} />}
            {list && <input type="hidden" name="liste" value={list.id} />}
            {order === "asc" && <input type="hidden" name="ordre" value="asc" />}
            <input name="q" type="search" defaultValue={sp.q ?? ""} placeholder="Nom, commune, téléphone…" aria-label="Rechercher" className="input h-9 w-full rounded-full py-0 sm:w-64" />
          </form>
        )}
        {lists.length > 0 && !isDemo && <MapsRefreshButton />}
      </PageHeader>

      {isDemo && <p className="mb-4 rounded-xl bg-warn-bg p-3 text-sm text-warn">La prospection Maps a besoin de la base de données : indisponible en mode démo.</p>}
      {lastError && (
        <p className="mb-4 rounded-xl bg-warn-bg p-3 text-sm text-warn">
          Dernière recherche incomplète : {lastError}{" "}
          {/OpenStreetMap|Intégrations/.test(lastError) ? <Link href="/reglages/integrations" className="underline">Réglages › Intégrations</Link> : <Link href="/reglages/listes" className="underline">Réglages › Listes</Link>}
        </p>
      )}

      {!lists.length ? (
        <section className="card p-8 text-center">
          <h2 className="text-lg font-bold">Aucune liste Maps</h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-muted">
            Créez une liste dans les réglages : un pays, des provinces ou régions, et des catégories d&apos;établissements (restaurants, hôtels, garages, cabinets…).
            Les établissements et leurs coordonnées apparaissent ici, puis sont mis à jour chaque semaine.
          </p>
          <Link href="/reglages/listes?nouvelle=maps" className="btn btn-primary mt-5">Créer une liste Maps dans Réglages</Link>
        </section>
      ) : (
        <>
          <form className="mb-4 flex items-center gap-2 overflow-x-auto whitespace-nowrap pb-1">
            {sp.q && <input type="hidden" name="q" value={sp.q} />}
            <select name="statut" defaultValue={status ?? ""} className="input h-9 w-auto shrink-0 py-0" aria-label="Statut">
              <option value="">Tous les statuts</option>
              {STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
            <select name="liste" defaultValue={list?.id ?? ""} className="input h-9 w-auto shrink-0 py-0" aria-label="Liste">
              <option value="">Toutes les listes</option>
              {lists.map((l) => <option key={l.id} value={l.id}>{l.name}{!l.active ? " (en pause)" : l.completed_at ? " (Completed)" : ""}</option>)}
            </select>
            <select name="ordre" defaultValue={order} className="input h-9 w-auto shrink-0 py-0" aria-label="Tri">
              <option value="desc">Plus récents d&apos;abord</option>
              <option value="asc">Plus anciens d&apos;abord</option>
            </select>
            <button className="btn btn-ghost h-9 shrink-0 py-0">Filtrer</button>
            {filtered && <Link href="/prospects-maps" className="shrink-0 text-sm text-muted hover:text-cta">Réinitialiser</Link>}
            <span className="ml-auto shrink-0 pl-2 text-sm text-muted">{count.toLocaleString("fr-FR")} établissement{count > 1 ? "s" : ""}{sp.q ? ` pour « ${sp.q} »` : ""}</span>
          </form>

          <div className="card overflow-x-auto">
            <table className="w-full min-w-[960px] text-sm">
              <thead className="border-b border-line bg-softer text-left text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-5 py-2.5 font-semibold">Nom société</th>
                  <th className="px-3 py-2.5 font-semibold">Liste</th>
                  <th className="px-3 py-2.5 font-semibold">N° téléphone</th>
                  <th className="px-3 py-2.5 font-semibold">E-mail</th>
                  <th className="px-3 py-2.5 font-semibold">Localisation</th>
                  <th className="px-5 py-2.5 font-semibold">Statut</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-muted">
                      {filtered ? "Aucun établissement ne correspond à ces filtres." : "La recherche est en cours ou n'a encore rien trouvé : revenez dans quelques minutes."}
                    </td>
                  </tr>
                )}
                {rows.map((p) => <Row key={p.id} p={p} lists={p.list_ids.map((id) => listName[id]).filter(Boolean)} />)}
              </tbody>
            </table>
          </div>

          {pages > 1 && (
            <nav className="mt-4 flex items-center justify-center gap-3 text-sm">
              {page > 1 ? <Link href={href(page - 1)} className="btn btn-ghost h-9 py-0">← Précédents</Link> : null}
              <span className="text-muted">Page {page} sur {pages}</span>
              {page < pages ? <Link href={href(page + 1)} className="btn btn-ghost h-9 py-0">Suivants →</Link> : null}
            </nav>
          )}
          <p className="mt-4 text-center text-xs text-muted">
            Données d&apos;établissements : © les contributeurs d&apos;
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="underline">OpenStreetMap</a>
            {" "}(licence ODbL), complétées par les sites web des établissements et Google Places.
          </p>
        </>
      )}
    </>
  );
}

function Row({ p, lists }: { p: MapsProspect; lists: string[] }) {
  const searching = p.enrich_status === "pending";
  const location = [p.address, [p.postcode, p.city].filter(Boolean).join(" ")].filter(Boolean).join(", ") || (p.region ? zoneLabel(p.region) : "—");
  return (
    <tr className="border-b border-line align-top last:border-0 hover:bg-softer">
      <td className="px-5 py-3">
        <div className="font-semibold">{p.name}</div>
        <div className="text-xs text-muted">
          {p.category ? MAPS_CATEGORIES[p.category]?.label ?? p.category : "Établissement"}
          {p.website && (
            <>
              {" · "}
              <a href={p.website.startsWith("http") ? p.website : `https://${p.website}`} target="_blank" rel="noopener noreferrer nofollow" className="text-cta hover:underline">site web</a>
            </>
          )}
        </div>
      </td>
      <td className="px-3 py-3">
        <div className="flex max-w-48 flex-wrap gap-1">{lists.length ? lists.map((n) => <span key={n} className="chip truncate bg-soft text-ink-2">{n}</span>) : <span className="text-muted">—</span>}</div>
      </td>
      <td className="whitespace-nowrap px-3 py-3">
        <Contact value={p.phone} href={p.phone ? `tel:${p.phone.replace(/[^\d+]/g, "")}` : null} via={p.phone_source} searching={searching} />
      </td>
      <td className="px-3 py-3">
        <Contact value={p.email} href={p.email ? `mailto:${p.email}` : null} via={p.email_source} searching={searching} />
      </td>
      <td className="px-3 py-3 text-ink-2">{location}</td>
      <td className="px-5 py-3">{isDemo ? p.status : <MapsStatusSelect id={p.id} status={p.status} />}</td>
    </tr>
  );
}

function Contact({ value, href, via, searching }: { value: string | null; href: string | null; via: string | null; searching: boolean }) {
  if (!value) return <span className="text-xs text-muted">{searching ? "Recherche en cours…" : "Non trouvé"}</span>;
  return (
    <div>
      <a href={href ?? undefined} className="break-all hover:text-cta">{value}</a>
      {via && VIA[via] && <div className="text-xs text-muted">{VIA[via]}</div>}
    </div>
  );
}
