-- Prospects - Maps : cascade OpenStreetMap → site web → Google Places, puis découverte Google
-- des établissements absents d'OpenStreetMap une fois la zone épuisée.

-- Date de la dernière découverte Google d'une liste (une par recherche OpenStreetMap, au plus une fois par mois)
alter table public.maps_lists add column if not exists last_discovery_at timestamptz;

-- La découverte Google fait désormais partie de la cascade : activée par défaut (toujours dans le quota gratuit)
alter table public.maps_lists alter column google_discovery set default true;
update public.maps_lists set google_discovery = true where google_discovery = false;

-- Établissements marqués « échec » sans téléphone ni passage Google : Google n'a jamais répondu pour eux
-- (erreurs non remontées avant cette version). On les remet dans la cascade.
update public.maps_prospects
   set enrich_status = 'pending', enriched_at = null
 where enrich_status = 'failed' and phone is null and google_place_id is null;

-- Sourcing automatique des listes Maps, par ordre de priorité :
-- la liste n°1 reçoit tout le temps et le quota disponibles jusqu'à être « Completed », puis la suivante.
alter table public.maps_lists add column if not exists priority integer not null default 0;
alter table public.maps_lists add column if not exists completed_at timestamptz;
-- Ordre initial : ordre de création
update public.maps_lists l set priority = r.n
  from (select id, row_number() over (partition by workspace_id order by created_at) as n from public.maps_lists) r
 where r.id = l.id and l.priority = 0;
create index if not exists maps_lists_ws_priority on public.maps_lists (workspace_id, priority);
