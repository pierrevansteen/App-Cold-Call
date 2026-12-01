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
