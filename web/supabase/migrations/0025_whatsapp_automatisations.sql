-- WhatsApp Business — phase 4 : automatisations (un déclencheur, une à trois actions).
-- Déclencheurs : message reçu, premier message d'un contact, mot-clé, pas de réponse après X heures.
-- Actions : répondre (texte), envoyer un modèle, changer le statut du prospect, attribuer, prévenir, mettre l'IA en pause, ajouter une note.

create table if not exists public.wa_automations (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  number_id    uuid references public.wa_numbers(id) on delete cascade,   -- null = tous les numéros
  name         text not null,
  active       boolean not null default true,
  trigger      text not null check (trigger in ('message_received','first_message','keyword','no_reply')),
  keywords     text[] not null default '{}',
  delay_hours  int not null default 72 check (delay_hours between 1 and 2160),
  actions      jsonb not null default '[]'::jsonb,   -- [{ type, text?, template_id?, variables?, status?, user_id? }]
  run_count    int not null default 0,
  last_run_at  timestamptz,
  created_by   uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists wa_auto_ws on public.wa_automations (workspace_id, active);

-- Une exécution par (règle, conversation, événement) : jamais deux fois la même relance.
create table if not exists public.wa_automation_runs (
  id              uuid primary key default gen_random_uuid(),
  automation_id   uuid not null references public.wa_automations(id) on delete cascade,
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  conversation_id uuid not null references public.wa_conversations(id) on delete cascade,
  trigger_key     text not null,
  status          text not null check (status in ('ok','error','skipped')),
  detail          text,
  created_at      timestamptz not null default now(),
  unique (automation_id, conversation_id, trigger_key)
);
create index if not exists wa_auto_runs_ws on public.wa_automation_runs (workspace_id, created_at desc);

alter table public.wa_messages add column if not exists automation_id uuid references public.wa_automations(id) on delete set null;

alter table public.wa_automations enable row level security;
alter table public.wa_automation_runs enable row level security;
drop policy if exists wa_auto_read on public.wa_automations;
create policy wa_auto_read on public.wa_automations for select using (is_member(workspace_id));
drop policy if exists wa_auto_admin on public.wa_automations;
create policy wa_auto_admin on public.wa_automations for all using (is_admin(workspace_id)) with check (is_admin(workspace_id));
drop policy if exists wa_runs_read on public.wa_automation_runs;
create policy wa_runs_read on public.wa_automation_runs for select using (is_member(workspace_id));
