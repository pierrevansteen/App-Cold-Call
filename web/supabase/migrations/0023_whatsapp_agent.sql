-- WhatsApp Business — phase 2 : agent IA (Claude) qui répond à la place du commercial.
-- Réglages par numéro, reprise de main par conversation, base de connaissances, suivi de la consommation.

alter table public.wa_numbers
  add column if not exists ai_enabled      boolean not null default false,
  add column if not exists ai_instructions text,                       -- consignes propres au numéro (ton, langue, offre…)
  add column if not exists ai_schedule     text not null default 'always' check (ai_schedule in ('always','outside_hours')),
  add column if not exists ai_hours_start  smallint not null default 9 check (ai_hours_start between 0 and 23),
  add column if not exists ai_hours_end    smallint not null default 18 check (ai_hours_end between 1 and 24),
  add column if not exists ai_days         smallint[] not null default '{1,2,3,4,5}',  -- jours ouvrés (1 = lundi … 7 = dimanche)
  add column if not exists ai_max_replies  smallint not null default 6 check (ai_max_replies between 1 and 50),
  add column if not exists ai_handoff_to   uuid references auth.users(id) on delete set null;

alter table public.wa_conversations
  add column if not exists ai_paused         boolean not null default false,   -- un humain a repris la main
  add column if not exists ai_reply_count    int not null default 0,
  add column if not exists ai_handoff_reason text,
  add column if not exists ai_handoff_at     timestamptz;

-- Base de connaissances : textes que l'agent peut citer (tarifs, FAQ, process…). number_id null = tous les numéros.
create table if not exists public.wa_knowledge (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  number_id    uuid references public.wa_numbers(id) on delete cascade,
  title        text not null,
  content      text not null check (length(content) <= 30000),
  updated_by   uuid references auth.users(id) on delete set null,
  updated_at   timestamptz not null default now(),
  created_at   timestamptz not null default now()
);
create index if not exists wa_knowledge_ws on public.wa_knowledge (workspace_id);

-- Consommation de l'IA (une ligne par réponse générée)
create table if not exists public.wa_ai_usage (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  number_id       uuid references public.wa_numbers(id) on delete set null,
  conversation_id uuid references public.wa_conversations(id) on delete set null,
  mode            text not null check (mode in ('auto','draft')),
  outcome         text not null check (outcome in ('replied','handoff','drafted','error')),
  model           text,
  input_tokens    int not null default 0,
  output_tokens   int not null default 0,
  created_at      timestamptz not null default now()
);
create index if not exists wa_ai_usage_ws on public.wa_ai_usage (workspace_id, created_at desc);

-- Réserve une réponse de l'agent sur la conversation (atomique : deux messages simultanés ne dépassent pas le plafond)
create or replace function public.wa_claim_ai_slot(conv uuid, max_replies int) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update wa_conversations set ai_reply_count = ai_reply_count + 1
   where id = conv and not ai_paused and ai_reply_count < max_replies;
  return found;
end $$;
revoke execute on function public.wa_claim_ai_slot(uuid, int) from public, anon, authenticated;

alter table public.wa_knowledge enable row level security;
alter table public.wa_ai_usage enable row level security;
drop policy if exists wk_read on public.wa_knowledge;
create policy wk_read on public.wa_knowledge for select using (is_member(workspace_id));
drop policy if exists wk_admin on public.wa_knowledge;
create policy wk_admin on public.wa_knowledge for all using (is_admin(workspace_id)) with check (is_admin(workspace_id));
drop policy if exists wau_read on public.wa_ai_usage;
create policy wau_read on public.wa_ai_usage for select using (is_member(workspace_id));
