-- Membres d'un espace avec leur email (auth.users n'est pas lisible depuis le client)
create or replace function public.workspace_members_with_email(ws uuid)
returns table(user_id uuid, full_name text, email text, role public.member_role)
language sql stable security definer set search_path = public as $$
  select m.user_id, p.full_name, u.email::text, m.role
  from workspace_members m
  join auth.users u on u.id = m.user_id
  left join profiles p on p.user_id = m.user_id
  where m.workspace_id = ws and is_member(ws)
  order by m.created_at
$$;

-- Acceptation d'une invitation par l'utilisateur connecté
create or replace function public.accept_invitation(invite_token text)
returns uuid language plpgsql security definer set search_path = public as $$
declare inv invitations;
begin
  select * into inv from invitations where token = invite_token and accepted_at is null and expires_at > now();
  if inv.id is null then raise exception 'Invitation invalide ou expirée'; end if;
  insert into workspace_members(workspace_id, user_id, role) values (inv.workspace_id, auth.uid(), inv.role)
    on conflict do nothing;
  update invitations set accepted_at = now() where id = inv.id;
  return inv.workspace_id;
end $$;
