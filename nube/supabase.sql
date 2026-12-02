-- Pega todo esto en Supabase > SQL Editor > New query > Run.
-- Crea una tabla donde cada usuario guarda SU colección, y nadie más puede verla.

create table if not exists public.user_data (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  data       jsonb not null,
  version    integer not null default 1,
  updated_at timestamptz not null default now()
);

alter table public.user_data enable row level security;

create policy "solo veo lo mio"      on public.user_data for select using (auth.uid() = user_id);
create policy "solo guardo lo mio"   on public.user_data for insert with check (auth.uid() = user_id);
create policy "solo cambio lo mio"   on public.user_data for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "solo borro lo mio"    on public.user_data for delete using (auth.uid() = user_id);

-- Permiso básico para usuarios con sesión (sin esto da "permission denied for table user_data").
-- Las políticas de arriba siguen limitando a cada usuario a sus propias filas.
grant usage on schema public to authenticated;
grant select, insert, update, delete on table public.user_data to authenticated;
