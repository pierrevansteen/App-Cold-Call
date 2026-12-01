-- Signaux d'achat, objections et commentaires saisis à la main sur les prospects (Recrutement et Maps).
-- Un signal d'achat est obligatoire pour passer un prospect en « Démo », une objection pour « Perdu » (contrôlé par l'app).

-- Liste des signaux d'achat, réglable par espace (Réglages › IA), à côté des objections
alter table public.ai_settings add column if not exists signal_taxonomy text[] not null default
  array['Besoin confirmé','Budget disponible','Décideur impliqué','Date de démarrage fixée','Demande de prix / devis','Demande de démo','Intérêt pour une fonctionnalité','Insatisfait de la solution actuelle'];

create table if not exists public.prospect_notes (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  source       text not null check (source in ('recrutement','maps')),
  prospect_id  uuid not null,
  kind         text not null check (kind in ('signal','objection','comment')),
  label        text,              -- type de signal / d'objection
  comment      text,
  status       text,              -- statut du prospect au moment de la note
  created_by   uuid references auth.users(id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  constraint prospect_notes_content check (
    (kind in ('signal','objection') and coalesce(trim(label), '') <> '')
    or (kind = 'comment' and coalesce(trim(comment), '') <> '')
  )
);
create index if not exists prospect_notes_prospect on public.prospect_notes (workspace_id, prospect_id, created_at desc);
alter table public.prospect_notes enable row level security;
drop policy if exists pn_read on public.prospect_notes;
create policy pn_read on public.prospect_notes for select using (is_member(workspace_id));
drop policy if exists pn_insert on public.prospect_notes;
create policy pn_insert on public.prospect_notes for insert with check (is_member(workspace_id) and created_by = auth.uid());
drop policy if exists pn_delete on public.prospect_notes;
create policy pn_delete on public.prospect_notes for delete using (is_member(workspace_id) and created_by = auth.uid());
