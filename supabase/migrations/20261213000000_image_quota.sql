-- Deepr Forecast · simulador de mejoras con fotos: cupo diario de imágenes por usuario
-- Pegar en Supabase → SQL Editor → Run (después de 20261212000000_ai_assistant.sql). Se puede correr más de una vez.
-- Sólo se cuenta cuántas imágenes genera cada usuario al día: las fotos NO se guardan.

create table if not exists public.ai_image_usage (
  user_id  uuid not null references auth.users (id) on delete cascade,
  day      date not null default (now() at time zone 'utc')::date,
  images   integer not null default 0,
  primary key (user_id, day)
);
alter table public.ai_image_usage enable row level security;

drop policy if exists "ai_image_usage: leer el propio" on public.ai_image_usage;
create policy "ai_image_usage: leer el propio" on public.ai_image_usage for select to authenticated using (user_id = (select auth.uid()));

-- Toma una imagen del cupo del día. Devuelve cuántas quedan después de esta, o -1 si ya no queda ninguna.
create or replace function public.img_take_quota(p_user uuid, p_limit integer)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  insert into public.ai_image_usage as u (user_id, day, images) values (p_user, (now() at time zone 'utc')::date, 1)
  on conflict (user_id, day) do update set images = u.images + 1
    where u.images < p_limit
  returning images into n;
  if n is null then return -1; end if;
  return greatest(0, p_limit - n);
end $$;

-- Devuelve la imagen al cupo cuando la simulación falló.
create or replace function public.img_refund(p_user uuid)
returns void language sql security definer set search_path = public as $$
  update public.ai_image_usage set images = greatest(0, images - 1)
  where user_id = p_user and day = (now() at time zone 'utc')::date;
$$;

revoke all on function public.img_take_quota(uuid, integer) from public, anon, authenticated;
revoke all on function public.img_refund(uuid) from public, anon, authenticated;
grant execute on function public.img_take_quota(uuid, integer) to service_role;
grant execute on function public.img_refund(uuid) to service_role;
