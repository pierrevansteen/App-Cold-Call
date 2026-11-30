-- Prospection : entreprises qui recrutent sur des profils que FLUGIA peut prendre en charge.
-- Listes suivies (filtres) → offres d'emploi collectées chaque jour → entreprises → contacts → actions.

-- Clés API des sources (France Travail, Adzuna, Lusha) stockées comme les autres intégrations
alter table public.integrations drop constraint if exists integrations_provider_check;
alter table public.integrations add constraint integrations_provider_check
  check (provider in ('hubspot','pipedrive','salesforce','odoo','france_travail','adzuna','lusha'));

-- ───────────── Listes suivies ─────────────
create table public.prospect_watchlists (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  roles text[] not null default '{}',          -- profils FLUGIA (clés de src/lib/prospects/roles.ts)
  keywords text[] not null default '{}',       -- intitulés de poste supplémentaires
  countries text[] not null default array['be','fr'],   -- be, fr, ch, lu
  languages text[] not null default '{}',      -- fr, nl, en, de (vide = toutes)
  industries text[] not null default '{}',     -- clés de src/lib/prospects/taxonomy.ts (vide = toutes)
  sizes text[] not null default '{}',          -- tranches d'effectif (vide = toutes)
  include_unknown boolean not null default true, -- garder les offres dont la taille / le secteur est inconnu
  exclude_agencies boolean not null default true, -- écarter cabinets de recrutement et agences d'intérim
  active boolean not null default true,
  last_run_at timestamptz,
  last_run_new int,
  last_error text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create index prospect_watchlists_ws on public.prospect_watchlists(workspace_id);

-- ───────────── Entreprises ─────────────
create table public.prospect_companies (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  name_key text not null,                       -- nom normalisé (dédoublonnage)
  domain text,
  website text,
  industry text,                                -- clé de taxonomie
  industry_label text,                          -- libellé d'origine (ex. secteur NAF)
  size text,                                    -- tranche d'effectif
  country text,
  city text,
  is_agency boolean not null default false,
  status text not null default 'new'
    check (status in ('new','todo','contacted','in_progress','meeting','won','lost','ignored')),
  owner_id uuid references auth.users(id) on delete set null,
  last_offer_at timestamptz,
  odoo_partner_id int,
  odoo_lead_id int,
  odoo_synced_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workspace_id, name_key)
);
create index prospect_companies_ws on public.prospect_companies(workspace_id, last_offer_at desc);

-- ───────────── Offres d'emploi ─────────────
create table public.job_offers (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  company_id uuid not null references public.prospect_companies(id) on delete cascade,
  watchlist_ids uuid[] not null default '{}',
  source text not null check (source in ('france_travail','adzuna')),
  external_id text not null,
  title text not null,
  description text,
  url text,
  location text,
  country text,
  language text,
  flugia_roles text[] not null default '{}',
  contract text,
  published_at timestamptz,
  contact_name text,
  contact_email text,
  contact_phone text,
  created_at timestamptz not null default now(),
  unique (workspace_id, source, external_id)
);
create index job_offers_ws_pub on public.job_offers(workspace_id, published_at desc);
create index job_offers_company on public.job_offers(company_id);

-- ───────────── Contacts ─────────────
create table public.prospect_contacts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  company_id uuid not null references public.prospect_companies(id) on delete cascade,
  full_name text not null,
  job_title text,
  email text,
  phone text,
  mobile text,
  linkedin_url text,
  source text not null default 'manuel' check (source in ('lusha','france_travail','manuel')),
  external_id text,                             -- identifiant Lusha
  revealed boolean not null default false,      -- coordonnées révélées (crédits consommés)
  odoo_partner_id int,
  created_at timestamptz not null default now()
);
create index prospect_contacts_company on public.prospect_contacts(company_id);
-- Contrainte simple (pas d'index partiel) : nécessaire pour les upserts « on conflict ». Les NULL restent distincts.
alter table public.prospect_contacts add constraint prospect_contacts_ext unique (company_id, source, external_id);

-- ───────────── Historique des actions ─────────────
create table public.prospect_activities (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  company_id uuid not null references public.prospect_companies(id) on delete cascade,
  contact_id uuid references public.prospect_contacts(id) on delete set null,
  user_id uuid references auth.users(id) on delete set null,
  kind text not null check (kind in ('call','email','whatsapp','linkedin','meeting','note')),
  body text,
  happened_at timestamptz not null default now(),
  odoo_synced_at timestamptz,
  created_at timestamptz not null default now()
);
create index prospect_activities_company on public.prospect_activities(company_id, happened_at desc);

-- ───────────── Sécurité (RLS) ─────────────
alter table public.prospect_watchlists enable row level security;
alter table public.prospect_companies enable row level security;
alter table public.job_offers enable row level security;
alter table public.prospect_contacts enable row level security;
alter table public.prospect_activities enable row level security;

create policy pw_rw on public.prospect_watchlists for all using (is_member(workspace_id)) with check (is_member(workspace_id));
create policy pc_rw on public.prospect_companies for all using (is_member(workspace_id)) with check (is_member(workspace_id));
create policy jo_rw on public.job_offers for all using (is_member(workspace_id)) with check (is_member(workspace_id));
create policy pct_rw on public.prospect_contacts for all using (is_member(workspace_id)) with check (is_member(workspace_id));
create policy pa_rw on public.prospect_activities for all using (is_member(workspace_id)) with check (is_member(workspace_id));
