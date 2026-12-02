-- Permite que cada usuario elimine SU PROPIA cuenta y todos sus datos desde la app (botón "Eliminar mi cuenta").
-- Pégalo en Supabase > SQL Editor > New query > Run.
-- Borra la fila de auth.users del usuario que llama; user_data se borra sola (ON DELETE CASCADE).

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
