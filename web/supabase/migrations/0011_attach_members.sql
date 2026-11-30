-- Rattacher les utilisateurs ajoutés par le propriétaire (Réglages › Membres) à son espace.
-- Corrige 0008 : Supabase crée le compte puis enregistre app_metadata (workspace_id, role) dans un second
-- temps, donc handle_new_user ne les voyait pas et créait un espace séparé. Le rattachement se fait
-- désormais à la mise à jour de app_metadata, et l'espace vide créé à l'inscription est supprimé.
-- Appliquée sur « FLUGIA - Appels » le 30/11/2026 (réparation des deux comptes déjà ajoutés incluse).

-- 1. Fonction de rattachement (+ suppression de l'espace vide créé automatiquement)
create or replace function public.attach_user_to_workspace(p_user uuid, p_ws uuid, p_role public.member_role)
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  old_ws uuid;
begin
  if p_ws is null or not exists (select 1 from workspaces where id = p_ws) then
    return;
  end if;
  if not exists (select 1 from workspace_members where workspace_id = p_ws and user_id = p_user) then
    insert into workspace_members(workspace_id, user_id, role)
      values (p_ws, p_user, case when p_role = 'owner' then 'member'::public.member_role else p_role end);
  end if;

  -- Espaces vides dont l'utilisateur est le seul membre (aucun appel, intégration, liste ni prospect)
  for old_ws in
    select w.id from workspaces w
    where w.id <> p_ws
      and exists (select 1 from workspace_members m where m.workspace_id = w.id and m.user_id = p_user and m.role = 'owner')
      and not exists (select 1 from workspace_members m where m.workspace_id = w.id and m.user_id <> p_user)
      and not exists (select 1 from calls c where c.workspace_id = w.id)
      and not exists (select 1 from integrations i where i.workspace_id = w.id)
      and not exists (select 1 from prospect_watchlists pw where pw.workspace_id = w.id)
      and not exists (select 1 from prospect_companies pc where pc.workspace_id = w.id)
  loop
    update extension_tokens set workspace_id = p_ws where workspace_id = old_ws and user_id = p_user;
    delete from workspaces where id = old_ws;
  end loop;
end $$;

revoke all on function public.attach_user_to_workspace(uuid, uuid, public.member_role) from public, anon, authenticated;

-- 2. Déclencheur : les prochains utilisateurs ajoutés rejoignent directement le bon espace
create or replace function public.handle_user_app_meta_update()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
  ws uuid := nullif(new.raw_app_meta_data->>'workspace_id', '')::uuid;
  r public.member_role := case when new.raw_app_meta_data->>'role' = 'admin' then 'admin' else 'member' end;
begin
  if ws is not null and ws is distinct from nullif(old.raw_app_meta_data->>'workspace_id', '')::uuid then
    perform public.attach_user_to_workspace(new.id, ws, r);
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user_app_meta_updated on auth.users;
create trigger on_auth_user_app_meta_updated
  after update of raw_app_meta_data on auth.users
  for each row execute function public.handle_user_app_meta_update();

-- 3. Réparation des comptes déjà ajoutés (Badr et Shady)
do $$
declare u record;
begin
  for u in
    select id, nullif(raw_app_meta_data->>'workspace_id','')::uuid ws,
           case when raw_app_meta_data->>'role' = 'admin' then 'admin'::public.member_role else 'member'::public.member_role end r
    from auth.users
    where nullif(raw_app_meta_data->>'workspace_id','') is not null
  loop
    perform public.attach_user_to_workspace(u.id, u.ws, u.r);
  end loop;
end $$;

