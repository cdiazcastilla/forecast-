-- Deepr Forecast · esquema inicial multiusuario
-- Cada usuario sólo ve y modifica sus propias filas (Row Level Security).
-- Ejecutar una vez en Supabase: SQL Editor → pegar → Run.

-- ============================================================
-- Utilidades
-- ============================================================
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ============================================================
-- Perfiles: uno por usuario de auth.users
-- ============================================================
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text check (char_length(full_name) <= 120),
  -- preferencias de la app: lugar por defecto, capa del globo, etc.
  prefs       jsonb not null default '{}'::jsonb check (pg_column_size(prefs) <= 16384),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- Crea el perfil automáticamente al registrarse
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'), 120))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================
-- Lugares guardados (fincas, lotes, municipios favoritos)
-- ============================================================
create table if not exists public.places (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  department  text check (char_length(department) <= 80),
  lat         double precision not null check (lat between -90 and 90),
  lng         double precision not null check (lng between -180 and 180),
  crops       text[] not null default '{}' check (cardinality(crops) <= 20),
  notes       text check (char_length(notes) <= 2000),
  position    integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (id, user_id) -- permite claves foráneas compuestas que garantizan el mismo dueño
);

create index if not exists places_user_idx on public.places (user_id, position);

create trigger places_updated_at before update on public.places
  for each row execute function public.set_updated_at();

-- Límite de lugares por usuario (evita abuso)
create or replace function public.places_limit()
returns trigger language plpgsql as $$
begin
  if (select count(*) from public.places where user_id = new.user_id) >= 100 then
    raise exception 'Límite de 100 lugares por usuario';
  end if;
  return new;
end $$;

create trigger places_limit before insert on public.places
  for each row execute function public.places_limit();

-- ============================================================
-- Alertas de lluvia por lugar (la app las configura; el envío es la fase 2)
-- ============================================================
create table if not exists public.alerts (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  place_id      uuid not null,
  kind          text not null check (kind in ('rain_day_mm', 'rain_prob', 'dry_spell_days')),
  threshold     numeric not null check (threshold >= 0 and threshold <= 1000),
  enabled       boolean not null default true,
  last_sent_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  -- el lugar debe pertenecer al mismo usuario
  foreign key (place_id, user_id) references public.places (id, user_id) on delete cascade
);

create index if not exists alerts_user_idx on public.alerts (user_id);
create index if not exists alerts_place_idx on public.alerts (place_id);

create trigger alerts_updated_at before update on public.alerts
  for each row execute function public.set_updated_at();

-- last_sent_at sólo lo escribe el backend de envío (service_role)
create or replace function public.alerts_guard()
returns trigger language plpgsql as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    new.last_sent_at := case when tg_op = 'UPDATE' then old.last_sent_at else null end;
  end if;
  return new;
end $$;

create trigger alerts_guard before insert or update on public.alerts
  for each row execute function public.alerts_guard();

-- ============================================================
-- Row Level Security: cada quien en su universo
-- ============================================================
alter table public.profiles enable row level security;
alter table public.places   enable row level security;
alter table public.alerts   enable row level security;

create policy "perfil propio: leer"      on public.profiles for select to authenticated using ((select auth.uid()) = id);
create policy "perfil propio: actualizar" on public.profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

create policy "lugares propios: leer"     on public.places for select to authenticated using ((select auth.uid()) = user_id);
create policy "lugares propios: crear"    on public.places for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "lugares propios: editar"   on public.places for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "lugares propios: borrar"   on public.places for delete to authenticated using ((select auth.uid()) = user_id);

create policy "alertas propias: leer"     on public.alerts for select to authenticated using ((select auth.uid()) = user_id);
create policy "alertas propias: crear"    on public.alerts for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "alertas propias: editar"   on public.alerts for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "alertas propias: borrar"   on public.alerts for delete to authenticated using ((select auth.uid()) = user_id);

-- Permisos explícitos (funciona aunque "Grant API access to new tables" esté apagado);
-- RLS sigue limitando cada fila a su dueño.
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.places, public.alerts to authenticated;
grant all on public.profiles, public.places, public.alerts to service_role;

-- Los visitantes sin sesión (rol anon) no tienen acceso a nada
revoke all on public.profiles, public.places, public.alerts from anon;
