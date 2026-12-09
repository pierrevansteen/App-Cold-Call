import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { getViewer } from "@/lib/data";
import { isDemo } from "@/lib/supabase/server";
import { STATUSES } from "@/lib/prospects/taxonomy";
import { MAPS_CATEGORIES } from "@/lib/prospects/maps/categories";
import { zoneLabel } from "@/lib/prospects/maps/zones";
import { MAPS_PAGE_SIZE, listMapsKanban, listMapsLists, listMapsProspects, type MapsProspect } from "@/lib/prospects/maps/data";
import { parsePresence, parsePhoneFilter } from "@/lib/prospects/data";
import { Kanban } from "@/components/Kanban";
import { ContactActions, PhoneKindChip } from "@/components/ContactActions";
import { MessageComposer } from "@/components/MessageComposer";
import { NotesButton } from "@/components/ProspectStatus";
import { ContactFilters, ViewToggle } from "@/components/ProspectFilters";
import { relativeDay } from "@/lib/format";
import { MAPS_ORIGINS, MAPS_ORIGIN_LABEL, isMapsOrigin } from "@/lib/prospects/maps/origins";
import { AddMapsProspectButton, MapsRefreshButton, MapsStatusSelect } from "./MapsClient";

export const dynamic = "force-dynamic";
// « Mettre à jour maintenant » poursuit la recherche en arrière-plan après la réponse.
export const maxDuration = 300;

type Search = { liste?: string; statut?: string; ordre?: string; q?: string; page?: string; email?: string; tel?: string; vue?: string; source?: string };

const KANBAN_PER_COLUMN = 50;

// Origine affichée sous une coordonnée (rien pour OpenStreetMap, la source par défaut)
const VIA: Record<string, string> = { website: "via site web", google: "via Google", serpapi: "via SerpApi", brightdata: "via Bright Data", gmapsextractor: "via GMaps Extractor", octoparse: "via Octoparse" };

export default async function ProspectsMaps({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const v = (await getViewer())!;
  const lists = await listMapsLists(v.workspace.id);
  const listName = Object.fromEntries(lists.map((l) => [l.id, l.name]));
  const list = lists.find((l) => l.id === sp.liste);
  const status = STATUSES.some((s) => s.key === sp.statut) ? sp.statut : undefined;
  const order = sp.ordre === "asc" ? "asc" : "desc";
  const page = Math.max(1, Number(sp.page) || 1);
  const email = parsePresence(sp.email);
  const tel = parsePhoneFilter(sp.tel);
  const origin = sp.source && isMapsOrigin(sp.source) ? sp.source : undefined;
  const view = sp.vue === "kanban" ? "kanban" : "liste";
  const filters = { listId: list?.id, q: sp.q, order, email, tel, origin } as const;
  const kanban = lists.length && view === "kanban" ? await listMapsKanban(v.workspace.id, filters, STATUSES.map((s) => s.key), KANBAN_PER_COLUMN) : null;
  const listed = lists.length && view === "liste" ? await listMapsProspects(v.workspace.id, { ...filters, status, page }) : { rows: [] as MapsProspect[], count: 0 };
  const rows = kanban?.rows ?? listed.rows;
  const count = kanban ? Object.values(kanban.counts).reduce((a, b) => a + b, 0) : listed.count;
  const lastRun = lists.map((l) => l.last_run_at).filter(Boolean).sort().at(-1) ?? null;
  const lastError = lists.find((l) => l.active && l.last_error)?.last_error;
  const filtered = !!(list || status || sp.q || email || tel || origin);
  const pages = Math.max(1, Math.ceil(count / MAPS_PAGE_SIZE));
  const href = (p: number) => {
    const q = new URLSearchParams();
    if (status) q.set("statut", status);
    if (list) q.set("liste", list.id);
    if (order === "asc") q.set("ordre", "asc");
    if (sp.q) q.set("q", sp.q);
    if (email) q.set("email", email);
    if (tel) q.set("tel", tel);
    if (origin) q.set("source", origin);
    if (p > 1) q.set("page", String(p));
    return `/prospects-maps${q.size ? `?${q}` : ""}`;
  };

  return (
    <>
      <PageHeader
        title="Prospects - Maps"
        subtitle={`Établissements par catégorie et par région, sourcés automatiquement chaque nuit par ordre de priorité${lastRun ? ` · mis à jour ${relativeDay(lastRun).toLowerCase()}` : ""}`}
      >
        {lists.length > 0 && <ViewToggle base="/prospects-maps" params={sp} view={view} />}
        {lists.length > 0 && (
          <form role="search" className="min-w-0 flex-1 sm:w-auto sm:flex-none">
            {status && <input type="hidden" name="statut" value={status} />}
            {list && <input type="hidden" name="liste" value={list.id} />}
            {order === "asc" && <input type="hidden" name="ordre" value="asc" />}
            {origin && <input type="hidden" name="source" value={origin} />}
            <input name="q" type="search" defaultValue={sp.q ?? ""} placeholder="Nom, commune, téléphone…" aria-label="Rechercher" className="input h-9 w-full rounded-full py-0 sm:w-64" />
          </form>
        )}
        {lists.length > 0 && !isDemo && <MapsRefreshButton />}
        {lists.length > 0 && !isDemo && <AddMapsProspectButton lists={lists.map((l) => ({ id: l.id, name: l.name, country: l.country }))} defaultListId={list?.id} />}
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
          {/* Résultats et réinitialisation au-dessus des filtres, alignés à droite sur « Filtrer » */}
          <div className="mb-4 w-fit max-w-full">
            <div className="mb-1.5 flex items-center justify-end gap-3 text-sm text-muted">
              {filtered && <Link href={view === "kanban" ? "/prospects-maps?vue=kanban" : "/prospects-maps"} className="hover:text-cta">Réinitialiser</Link>}
              <span>{count.toLocaleString("fr-FR")} établissement{count > 1 ? "s" : ""}{sp.q ? ` pour « ${sp.q} »` : ""}</span>
            </div>
            <form className="flex flex-wrap items-center gap-2">
              {sp.q && <input type="hidden" name="q" value={sp.q} />}
              {view === "kanban" && <input type="hidden" name="vue" value="kanban" />}
              {view === "liste" && (
                <select name="statut" defaultValue={status ?? ""} className="input h-9 w-auto shrink-0 py-0 pl-3 pr-8 text-sm" aria-label="Statut">
                  <option value="">Tous les statuts</option>
                  {STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                </select>
              )}
              <select name="liste" defaultValue={list?.id ?? ""} className="input h-9 w-auto max-w-60 shrink-0 py-0 pl-3 pr-8 text-sm" aria-label="Liste">
                <option value="">Toutes les listes</option>
                {lists.map((l) => <option key={l.id} value={l.id}>{l.name}{!l.active ? " (en pause)" : l.completed_at ? " (Completed)" : ""}</option>)}
              </select>
              <select name="source" defaultValue={origin ?? ""} className="input h-9 w-auto shrink-0 py-0 pl-3 pr-8 text-sm" aria-label="Source">
                <option value="">Toutes les sources</option>
                {MAPS_ORIGINS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
              </select>
              <select name="ordre" defaultValue={order} className="input h-9 w-auto shrink-0 py-0 pl-3 pr-8 text-sm" aria-label="Tri">
                <option value="desc">Récents d&apos;abord</option>
                <option value="asc">Anciens d&apos;abord</option>
              </select>
              <ContactFilters email={email} tel={tel} />
              <button className="btn btn-ghost h-9 shrink-0 py-0">Filtrer</button>
            </form>
          </div>

          {view === "kanban" ? (
            <Kanban
              kind="maps"
              perColumn={KANBAN_PER_COLUMN}
              counts={kanban?.counts ?? {}}
              cards={rows.map((p) => ({ id: p.id, name: p.name, status: p.status, node: <MapsCard p={p} lists={p.list_ids.map((id) => listName[id]).filter(Boolean)} whatsapp={v.whatsapp} waApi={v.wa.enabled} /> }))}
            />
          ) : (
          <>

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
                {rows.map((p) => <Row key={p.id} p={p} lists={p.list_ids.map((id) => listName[id]).filter(Boolean)} whatsapp={v.whatsapp} waApi={v.wa.enabled} />)}
              </tbody>
            </table>
          </div>

          {pages > 1 && view === "liste" && (
            <nav className="mt-4 flex items-center justify-center gap-3 text-sm">
              {page > 1 ? <Link href={href(page - 1)} className="btn btn-ghost h-9 py-0">← Précédents</Link> : null}
              <span className="text-muted">Page {page} sur {pages}</span>
              {page < pages ? <Link href={href(page + 1)} className="btn btn-ghost h-9 py-0">Suivants →</Link> : null}
            </nav>
          )}
          </>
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

function Row({ p, lists, whatsapp, waApi }: { p: MapsProspect; lists: string[]; whatsapp: string | null; waApi: boolean }) {
  const searching = p.enrich_status === "pending";
  const location = [p.address, [p.postcode, p.city].filter(Boolean).join(" ")].filter(Boolean).join(", ") || (p.region ? zoneLabel(p.region) : "—");
  return (
    <tr className="border-b border-line align-top last:border-0 hover:bg-softer">
      <td className="px-5 py-3">
        <div className="font-semibold">{p.name}</div>
        <div className="text-xs text-muted">
          {p.category ? MAPS_CATEGORIES[p.category]?.label ?? p.category : "Établissement"}
          {" · "}
          {MAPS_ORIGIN_LABEL[p.origin] ?? "Scraping"}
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
        <Contact value={p.phone} href={p.phone ? `tel:${p.phone.replace(/[^\d+]/g, "")}` : null} via={p.phone_source} searching={searching} kind={<PhoneKindChip phone={p.phone} country={p.country} />} />
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          <ContactActions phone={p.phone} email={p.email} country={p.country} whatsapp={whatsapp} inbox={waApi ? { source: "maps", id: p.id } : null} />
          <MessageComposer source="maps" prospectId={p.id} prospectName={p.name} phone={p.phone} email={p.email} country={p.country} whatsapp={whatsapp} waApi={waApi} />
        </div>
      </td>
      <td className="px-3 py-3">
        <Contact value={p.email} href={p.email ? `mailto:${p.email}` : null} via={p.email_source} searching={searching} />
      </td>
      <td className="px-3 py-3 text-ink-2">{location}</td>
      <td className="px-5 py-3">
        {isDemo ? p.status : (
          <div className="flex flex-col items-start gap-1">
            <MapsStatusSelect id={p.id} status={p.status} />
            <NotesButton source="maps" id={p.id} name={p.name} />
          </div>
        )}
      </td>
    </tr>
  );
}

function Contact({ value, href, via, searching, kind }: { value: string | null; href: string | null; via: string | null; searching: boolean; kind?: React.ReactNode }) {
  if (!value) return <span className="text-xs text-muted">{searching ? "Recherche en cours…" : "Non trouvé"}</span>;
  return (
    <div>
      <a href={href ?? undefined} className="break-all hover:text-cta">{value}</a>
      {kind}
      {via && VIA[via] && <div className="text-xs text-muted">{VIA[via]}</div>}
    </div>
  );
}

/** Carte Kanban d'un établissement. */
function MapsCard({ p, lists, whatsapp, waApi }: { p: MapsProspect; lists: string[]; whatsapp: string | null; waApi: boolean }) {
  const where = [p.postcode, p.city].filter(Boolean).join(" ") || (p.region ? zoneLabel(p.region) : "");
  return (
    <>
      <div className="font-semibold">{p.name}</div>
      <div className="text-xs text-muted">{[p.category ? MAPS_CATEGORIES[p.category]?.label ?? p.category : null, where, p.origin === "autre" ? MAPS_ORIGIN_LABEL.autre : null].filter(Boolean).join(" · ")}</div>
      <div className="mt-1.5 space-y-0.5 text-xs">
        {p.phone ? (
          <div>
            <a href={`tel:${p.phone.replace(/[^\d+]/g, "")}`} className="hover:text-cta" draggable={false}>{p.phone}</a>
            <PhoneKindChip phone={p.phone} country={p.country} />
          </div>
        ) : (
          <span className="block text-muted">Pas de téléphone</span>
        )}
        {p.email ? <a href={`mailto:${p.email}`} className="block break-all hover:text-cta" draggable={false}>{p.email}</a> : <span className="block text-muted">Pas d&apos;e-mail</span>}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        <ContactActions phone={p.phone} email={p.email} country={p.country} whatsapp={whatsapp} inbox={waApi ? { source: "maps", id: p.id } : null} compact />
        <MessageComposer source="maps" prospectId={p.id} prospectName={p.name} phone={p.phone} email={p.email} country={p.country} whatsapp={whatsapp} waApi={waApi} compact />
      </div>
      {lists.length > 0 && <div className="mt-1.5 flex flex-wrap gap-1">{lists.map((n) => <span key={n} className="chip bg-soft text-ink-2">{n}</span>)}</div>}
    </>
  );
}
