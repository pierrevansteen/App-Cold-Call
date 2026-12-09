-- WhatsApp Business — phase 3 : modèles de messages validés par Meta et campagnes (envois groupés).
-- Un premier message à un prospect qui n'a pas écrit dans les 24 h doit être un modèle approuvé.

create table if not exists public.wa_templates (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  waba_id         text not null,
  meta_id         text,
  name            text not null,
  language        text not null,                 -- fr, fr_FR, nl, en, ar…
  category        text,                          -- MARKETING / UTILITY / AUTHENTICATION
  status          text not null default 'PENDING',  -- APPROVED / PENDING / REJECTED / PAUSED / DISABLED
  header          text,
  body            text,
  footer          text,
  buttons         jsonb not null default '[]'::jsonb,
  components      jsonb not null default '[]'::jsonb,  -- composants tels que renvoyés par Meta
  var_count       smallint not null default 0,          -- variables {{1}}, {{2}}… du corps
  rejected_reason text,
  synced_at       timestamptz,
  created_at      timestamptz not null default now(),
  unique (workspace_id, waba_id, name, language)
);

create table if not exists public.wa_campaigns (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  number_id    uuid not null references public.wa_numbers(id) on delete cascade,
  template_id  uuid references public.wa_templates(id) on delete set null,
  name         text not null,
  audience     jsonb not null default '{}'::jsonb,   -- { source, list_id, statuses[], country, exclude_days }
  variables    jsonb not null default '[]'::jsonb,   -- [{ field: 'nom'|'prenom'|'ville'|'categorie'|'texte', text? }]
  status       text not null default 'draft' check (status in ('draft','sending','paused','done','cancelled')),
  daily_limit  int not null default 200 check (daily_limit between 1 and 10000),
  total        int not null default 0,
  sent         int not null default 0,
  delivered    int not null default 0,
  read         int not null default 0,
  replied      int not null default 0,
  failed       int not null default 0,
  skipped      int not null default 0,
  started_at   timestamptz,
  finished_at  timestamptz,
  last_error   text,
  created_by   uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists wa_campaigns_ws on public.wa_campaigns (workspace_id, created_at desc);

create table if not exists public.wa_campaign_recipients (
  id              uuid primary key default gen_random_uuid(),
  campaign_id     uuid not null references public.wa_campaigns(id) on delete cascade,
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  prospect_source text check (prospect_source in ('recrutement','maps')),
  prospect_id     uuid,
  contact_id      uuid,
  wa_id           text not null,
  name            text,
  vars            jsonb not null default '[]'::jsonb,
  status          text not null default 'pending' check (status in ('pending','sent','delivered','read','replied','failed','skipped')),
  wamid           text,
  error           text,
  sent_at         timestamptz,
  updated_at      timestamptz not null default now(),
  unique (campaign_id, wa_id)
);
create index if not exists wa_cr_pending on public.wa_campaign_recipients (campaign_id, status);
create index if not exists wa_cr_wamid on public.wa_campaign_recipients (wamid);
create index if not exists wa_cr_wa on public.wa_campaign_recipients (workspace_id, wa_id);

alter table public.wa_messages add column if not exists campaign_id uuid references public.wa_campaigns(id) on delete set null;

-- Compteurs d'une campagne recalculés depuis ses destinataires (appelé par le serveur après chaque lot ou statut)
create or replace function public.wa_campaign_refresh(camp uuid) returns void
language sql security definer set search_path = public as $$
  update wa_campaigns c set
    total     = s.total,
    sent      = s.sent,
    delivered = s.delivered,
    read      = s.read,
    replied   = s.replied,
    failed    = s.failed,
    skipped   = s.skipped
  from (
    select count(*)::int as total,
           count(*) filter (where status in ('sent','delivered','read','replied'))::int as sent,
           count(*) filter (where status in ('delivered','read','replied'))::int as delivered,
           count(*) filter (where status in ('read','replied'))::int as read,
           count(*) filter (where status = 'replied')::int as replied,
           count(*) filter (where status = 'failed')::int as failed,
           count(*) filter (where status = 'skipped')::int as skipped
      from wa_campaign_recipients where campaign_id = camp
  ) s
  where c.id = camp;
$$;
revoke execute on function public.wa_campaign_refresh(uuid) from public, anon, authenticated;

alter table public.wa_templates enable row level security;
alter table public.wa_campaigns enable row level security;
alter table public.wa_campaign_recipients enable row level security;

drop policy if exists wt_read on public.wa_templates;
create policy wt_read on public.wa_templates for select using (is_member(workspace_id));
drop policy if exists wt_admin on public.wa_templates;
create policy wt_admin on public.wa_templates for all using (is_admin(workspace_id)) with check (is_admin(workspace_id));

drop policy if exists wcp_rw on public.wa_campaigns;
create policy wcp_rw on public.wa_campaigns for all using (wa_can_access(number_id)) with check (wa_can_access(number_id));

drop policy if exists wcr_read on public.wa_campaign_recipients;
create policy wcr_read on public.wa_campaign_recipients for select
  using (exists(select 1 from wa_campaigns c where c.id = campaign_id and wa_can_access(c.number_id)));
