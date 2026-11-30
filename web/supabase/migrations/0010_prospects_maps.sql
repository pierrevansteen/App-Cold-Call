-- Renommée depuis 20261130130000_prospects_maps.sql pour suivre la numérotation du dépôt.
-- FLUGIA Appels : « Prospects - Maps »
-- Listes d'établissements par catégorie (type Google Maps) et par province/région,
-- recherche OpenStreetMap par défaut, complétée par le site web puis Google Places.

-- 1. Nouveaux fournisseurs dans Réglages › Intégrations
alter table public.integrations drop constraint if exists integrations_provider_check;
alter table public.integrations add constraint integrations_provider_check
  check (provider = any (array[
    'hubspot','pipedrive','salesforce','odoo',
    'france_travail','adzuna','lusha','jooble','osm','google_places'
  ]));

-- 2. Listes « Maps »
create table if not exists public.maps_lists (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references public.workspaces(id) on delete cascade,
  name             text not null,
  country          text not null check (country in ('be','fr','ch','lu')),
  regions          text[] not null default '{}',   -- codes ISO 3166-2 : BE-WLG, FR-IDF, FR-69, CH-GE, LU-LU…
  cities           text[] not null default '{}',   -- communes facultatives : affinent la recherche
  categories       text[] not null default '{}',   -- clés de lib/prospection/maps-categories.ts
  enrich_website   boolean not null default true,  -- secours 1 : page contact du site
  enrich_google    boolean not null default true,  -- secours 2 : Google Places (si connecté)
  google_discovery boolean not null default false, -- chercher aussi des établissements absents d'OSM via Google
  active           boolean not null default true,
  last_run_at      timestamptz,
  last_run_new     integer,
  last_run_total   integer,
  last_error       text,
  created_by       uuid references auth.users(id) on delete set null,
  created_at       timestamptz not null default now()
);
create index if not exists maps_lists_ws on public.maps_lists (workspace_id);
alter table public.maps_lists enable row level security;
drop policy if exists ml_rw on public.maps_lists;
create policy ml_rw on public.maps_lists for all
  using (is_member(workspace_id)) with check (is_member(workspace_id));

-- 3. Prospects « Maps » (établissements)
create table if not exists public.maps_prospects (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references public.workspaces(id) on delete cascade,
  list_ids         uuid[] not null default '{}',
  name             text not null,
  category         text,                -- clé de catégorie FLUGIA (restaurant, hotel…)
  phone            text,
  email            text,
  website          text,
  address          text,
  postcode         text,
  city             text,
  region           text,                -- code ISO 3166-2 de la liste qui l'a trouvé
  country          text,
  lat              double precision,
  lon              double precision,
  osm_id           text,                -- 'node/123'
  google_place_id  text,
  phone_source     text check (phone_source in ('osm','website','google')),
  email_source     text check (email_source in ('osm','website')),
  enrich_status    text not null default 'pending'
                     check (enrich_status in ('pending','done','failed','skipped')),
  enriched_at      timestamptz,
  details          jsonb not null default '{}'::jsonb,  -- cuisine, étoiles, horaires…
  status           text not null default 'new' check (status = any (array[
                     'new','todo','contacted','follow_up','in_progress','meeting','won','lost','ignored'])),
  owner_id         uuid references auth.users(id) on delete set null,
  notes            text,
  first_seen_at    timestamptz not null default now(),
  last_seen_at     timestamptz not null default now()
);
create unique index if not exists maps_prospects_ws_osm on public.maps_prospects (workspace_id, osm_id) where osm_id is not null;
create unique index if not exists maps_prospects_ws_gpid on public.maps_prospects (workspace_id, google_place_id) where google_place_id is not null;
create index if not exists maps_prospects_ws_status on public.maps_prospects (workspace_id, status, first_seen_at desc);
create index if not exists maps_prospects_lists on public.maps_prospects using gin (list_ids);
create index if not exists maps_prospects_enrich on public.maps_prospects (workspace_id, enrich_status);
alter table public.maps_prospects enable row level security;
drop policy if exists mp_rw on public.maps_prospects;
create policy mp_rw on public.maps_prospects for all
  using (is_member(workspace_id)) with check (is_member(workspace_id));

-- 4. Ajout d'une liste à un prospect existant, sans doublon (appelé par le moteur)
create or replace function public.maps_add_list(p_ids uuid[], p_list uuid)
returns void language sql security invoker set search_path = public as $$
  update public.maps_prospects
     set list_ids = (select array(select distinct unnest(list_ids || p_list))),
         last_seen_at = now()
   where id = any(p_ids);
$$;
-- Réservée au serveur (clé service) : les navigateurs n'en ont pas besoin.
revoke execute on function public.maps_add_list(uuid[], uuid) from public, anon, authenticated;
