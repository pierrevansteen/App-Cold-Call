-- FLUGIA Appels : schéma initial (Supabase / Postgres)
-- Multi-espaces, membres et rôles, appels, analyses IA, contexte IA, intégrations, facturation.

create extension if not exists "pgcrypto";

-- ───────────── Espaces & membres ─────────────
create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  logo_url text,
  created_at timestamptz not null default now(),
  -- Facturation
  plan text not null default 'trial' check (plan in ('trial','pro','team')),
  trial_calls_limit int not null default 10,
  stripe_customer_id text,
  stripe_subscription_id text,
  subscription_status text
);

create type public.member_role as enum ('owner','admin','member');

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.member_role not null default 'member',
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  role public.member_role not null default 'member',
  token text not null unique default encode(gen_random_bytes(24),'hex'),
  created_by uuid references auth.users(id),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz
);

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  avatar_url text,
  ui_language text not null default 'auto',
  analytics_consent boolean not null default false,
  onboarding_done text[] not null default '{}'
);

-- ───────────── Contexte IA (par espace) ─────────────
create table public.ai_settings (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  analysis_language text not null default 'fr' check (analysis_language in ('fr','en','es','nl')),
  industry text,
  offers text,                 -- ce que vous vendez, à qui, à quel prix
  target_companies text[] not null default '{}',
  target_roles text[] not null default '{}',
  company_context text,
  glossary text,
  objection_taxonomy text[] not null default
    array['Prix / Budget','Timing','Besoin pas clair','Concurrence','Validation interne','Confiance'],
  persona text,
  updated_at timestamptz not null default now()
);

-- ───────────── Appels ─────────────
create type public.call_status as enum ('recording','uploaded','transcribing','analyzing','ready','failed');
create type public.call_outcome as enum ('won','lost','uncertain');

create table public.calls (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  owner_id uuid references auth.users(id) on delete set null,
  title text not null default 'Appel',
  prospect_name text,
  prospect_company text,
  platform text check (platform in ('meet','teams','zoom','upload','other')),
  started_at timestamptz not null default now(),
  duration_sec int,
  audio_path text,             -- chemin dans le bucket "recordings"
  status public.call_status not null default 'uploaded',
  error text,
  is_example boolean not null default false,
  -- Résultat de l'analyse
  outcome public.call_outcome,
  verdict text check (verdict in ('not_ready','avoidable','uncertain','close','clear')),
  verdict_reason text,
  talk_ratio_rep numeric,      -- 0..1
  transcript jsonb,            -- [{speaker:'rep'|'prospect', start, end, text}]
  analysis jsonb,              -- AnalysisResult (voir src/lib/analysis/schema.ts)
  follow_up jsonb,             -- kit de suivi généré à la demande
  hubspot_synced_at timestamptz,
  created_at timestamptz not null default now()
);
create index calls_ws_started on public.calls(workspace_id, started_at desc);

-- Moments clés dénormalisés pour les analytics
create table public.call_moments (
  id uuid primary key default gen_random_uuid(),
  call_id uuid not null references public.calls(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  kind text not null check (kind in ('objection','signal','coaching')),
  category text not null,
  at_sec int not null,
  handled boolean,             -- bien traité / saisi
  prospect_quote text,
  rep_quote text,
  suggestion text
);
create index moments_ws_kind on public.call_moments(workspace_id, kind, category);

-- Étapes suivantes cochables
create table public.next_steps (
  id uuid primary key default gen_random_uuid(),
  call_id uuid not null references public.calls(id) on delete cascade,
  side text not null check (side in ('rep','prospect')),
  text text not null,
  done boolean not null default false,
  position int not null default 0
);

-- ───────────── Intégrations & notifications ─────────────
create table public.integrations (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  provider text not null check (provider in ('hubspot','pipedrive','salesforce')),
  access_token text,
  refresh_token text,
  expires_at timestamptz,
  account_label text,
  connected_by uuid references auth.users(id),
  primary key (workspace_id, provider)
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  call_id uuid references public.calls(id) on delete cascade,
  message text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

-- Jetons de l'extension Chrome
create table public.extension_tokens (
  token_hash text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

-- ───────────── Sécurité (RLS) ─────────────
create or replace function public.is_member(ws uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from workspace_members where workspace_id = ws and user_id = auth.uid())
$$;

create or replace function public.is_admin(ws uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from workspace_members
                where workspace_id = ws and user_id = auth.uid() and role in ('owner','admin'))
$$;

alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.invitations enable row level security;
alter table public.profiles enable row level security;
alter table public.ai_settings enable row level security;
alter table public.calls enable row level security;
alter table public.call_moments enable row level security;
alter table public.next_steps enable row level security;
alter table public.integrations enable row level security;
alter table public.notifications enable row level security;
alter table public.extension_tokens enable row level security;

create policy ws_read on public.workspaces for select using (is_member(id));
create policy ws_write on public.workspaces for update using (is_admin(id));
create policy wm_read on public.workspace_members for select using (is_member(workspace_id));
create policy wm_admin on public.workspace_members for all using (is_admin(workspace_id));
create policy inv_admin on public.invitations for all using (is_admin(workspace_id));
create policy prof_self on public.profiles for all using (user_id = auth.uid());
create policy ai_read on public.ai_settings for select using (is_member(workspace_id));
create policy ai_write on public.ai_settings for all using (is_admin(workspace_id));
create policy calls_rw on public.calls for all using (is_member(workspace_id));
create policy moments_r on public.call_moments for select using (is_member(workspace_id));
create policy steps_rw on public.next_steps for all
  using (exists(select 1 from calls c where c.id = call_id and is_member(c.workspace_id)));
create policy integ_admin on public.integrations for all using (is_admin(workspace_id));
create policy notif_self on public.notifications for all using (user_id = auth.uid());
-- extension_tokens : accès service uniquement (aucune policy)

-- Création automatique d'un espace à l'inscription
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare ws uuid;
begin
  insert into profiles(user_id, full_name, avatar_url)
    values (new.id, new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'avatar_url');
  insert into workspaces(name) values (coalesce(new.raw_user_meta_data->>'full_name','Mon espace'))
    returning id into ws;
  insert into workspace_members(workspace_id, user_id, role) values (ws, new.id, 'owner');
  insert into ai_settings(workspace_id) values (ws);
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Stockage des enregistrements (privé)
insert into storage.buckets (id, name, public) values ('recordings','recordings', false)
  on conflict do nothing;
create policy rec_member on storage.objects for all
  using (bucket_id = 'recordings' and is_member((storage.foldername(name))[1]::uuid));
