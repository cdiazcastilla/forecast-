-- Deepr Forecast · alertas por correo y perfil
-- Pegar en Supabase → SQL Editor → Run (después de 20261209000000_init.sql). Se puede correr más de una vez.

-- ============================================================
-- Alertas: una por lugar y por tipo
-- ============================================================
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'alerts_place_kind_key') then
    alter table public.alerts add constraint alerts_place_kind_key unique (place_id, kind);
  end if;
end $$;

-- last_sent_at sólo lo escribe el backend de envío (clave secreta = service_role)
create or replace function public.alerts_guard()
returns trigger language plpgsql as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and current_user not in ('service_role', 'postgres') then
    new.last_sent_at := case when tg_op = 'UPDATE' then old.last_sent_at else null end;
  end if;
  return new;
end $$;

-- Lista de alertas activas con el correo y el lugar, para el backend que envía los correos.
-- security definer: lee auth.users (el correo), que no está expuesto por la API.
-- Sólo la puede ejecutar service_role (la clave secreta del backend), nunca la web.
create or replace function public.alert_targets()
returns table (
  alert_id uuid, user_id uuid, email text, full_name text,
  place_id uuid, place_name text, department text, lat double precision, lng double precision,
  kind text, threshold numeric, last_sent_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select a.id, a.user_id, u.email::text, p.full_name,
         pl.id, pl.name, pl.department, pl.lat, pl.lng,
         a.kind, a.threshold, a.last_sent_at
  from public.alerts a
  join public.places pl on pl.id = a.place_id and pl.user_id = a.user_id
  join auth.users u on u.id = a.user_id
  left join public.profiles p on p.id = a.user_id
  where a.enabled
    and u.email is not null
    and u.email_confirmed_at is not null
    and u.deleted_at is null
    and coalesce((p.prefs ->> 'alerts_paused')::boolean, false) = false;
$$;
revoke all on function public.alert_targets() from public, anon, authenticated;
grant execute on function public.alert_targets() to service_role;

-- ============================================================
-- Perfil: borrar la propia cuenta
-- ============================================================
-- Borra al usuario que llama; ON DELETE CASCADE elimina su perfil, lugares y alertas.
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sin sesión' using errcode = '42501'; end if;
  delete from auth.users where id = uid;
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
