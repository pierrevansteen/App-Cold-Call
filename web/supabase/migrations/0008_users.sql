-- Plusieurs utilisateurs par espace : le propriétaire crée les comptes (email + mot de passe).
-- 1. Un compte créé par le propriétaire rejoint son espace au lieu d'en créer un nouveau.
-- 2. Personne ne peut retirer ni rétrograder le propriétaire d'un espace.
-- 3. Un mot de passe ne peut être changé que via l'app, par le propriétaire (jamais par l'utilisateur lui-même).

-- 1. Rattachement à l'espace. raw_app_meta_data n'est modifiable qu'avec la clé service :
--    un utilisateur ne peut pas s'inviter lui-même dans un espace.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  ws uuid := nullif(new.raw_app_meta_data->>'workspace_id', '')::uuid;
  r public.member_role := case when new.raw_app_meta_data->>'role' = 'admin' then 'admin' else 'member' end;
begin
  insert into profiles(user_id, full_name, avatar_url)
    values (new.id, new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'avatar_url');
  if ws is not null then
    insert into workspace_members(workspace_id, user_id, role) values (ws, new.id, r);
    return new;
  end if;
  insert into workspaces(name) values (coalesce(new.raw_user_meta_data->>'full_name','Mon espace'))
    returning id into ws;
  insert into workspace_members(workspace_id, user_id, role) values (ws, new.id, 'owner');
  insert into ai_settings(workspace_id) values (ws);
  return new;
end $$;

-- 2. Protection du propriétaire. auth.uid() est null pour la clé service et pour le service d'auth.
create or replace function public.protect_owner() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    return coalesce(new, old);
  end if;
  if tg_op = 'INSERT' and new.role = 'owner' then
    raise exception 'Le rôle propriétaire ne peut pas être attribué';
  elsif tg_op = 'UPDATE' then
    if old.role = 'owner' and (new.role <> 'owner' or new.user_id <> old.user_id or new.workspace_id <> old.workspace_id) then
      raise exception 'Le propriétaire de l''espace ne peut pas être modifié';
    elsif new.role = 'owner' and old.role <> 'owner' then
      raise exception 'Le rôle propriétaire ne peut pas être attribué';
    end if;
  elsif tg_op = 'DELETE' and old.role = 'owner'
        and exists(select 1 from workspaces where id = old.workspace_id) then
    raise exception 'Le propriétaire de l''espace ne peut pas être retiré';
  end if;
  return coalesce(new, old);
end $$;

drop trigger if exists protect_owner on public.workspace_members;
create trigger protect_owner before insert or update or delete on public.workspace_members
  for each row execute function public.protect_owner();

-- 3. Verrou des mots de passe : un changement n'est accepté que s'il a été autorisé juste avant
--    par l'app (clé service, action réservée au propriétaire). Bloque updateUser() côté client
--    et la récupération « mot de passe oublié ».
create table if not exists public.password_change_grants (
  user_id uuid primary key references auth.users(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '2 minutes'
);
alter table public.password_change_grants enable row level security;
-- aucune policy : accès clé service uniquement

create or replace function public.guard_password_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.encrypted_password is distinct from old.encrypted_password then
    delete from password_change_grants where user_id = new.id and expires_at > now();
    if not found then
      raise exception 'Le mot de passe ne peut être modifié que par le propriétaire de l''espace';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists guard_password_change on auth.users;
create trigger guard_password_change before update of encrypted_password on auth.users
  for each row execute function public.guard_password_change();
