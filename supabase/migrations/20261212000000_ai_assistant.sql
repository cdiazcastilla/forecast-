-- Deepr Forecast · asistente con IA: cupo diario de preguntas por usuario
-- Pegar en Supabase → SQL Editor → Run (después de 20261211000000_farm_alerts.sql). Se puede correr más de una vez.

create table if not exists public.ai_usage (
  user_id       uuid not null references auth.users (id) on delete cascade,
  day           date not null default (now() at time zone 'utc')::date,
  requests      integer not null default 0,
  input_tokens  bigint  not null default 0,
  output_tokens bigint  not null default 0,
  primary key (user_id, day)
);
alter table public.ai_usage enable row level security;

-- cada usuario puede ver su propio consumo; sólo el backend (service_role) escribe
drop policy if exists "ai_usage: leer el propio" on public.ai_usage;
create policy "ai_usage: leer el propio" on public.ai_usage for select to authenticated using (user_id = (select auth.uid()));

-- Toma una pregunta del cupo del día. Devuelve cuántas quedan después de esta, o -1 si ya no queda ninguna.
create or replace function public.ai_take_quota(p_user uuid, p_limit integer)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  insert into public.ai_usage as u (user_id, day, requests) values (p_user, (now() at time zone 'utc')::date, 1)
  on conflict (user_id, day) do update set requests = u.requests + 1
    where u.requests < p_limit
  returning requests into n;
  if n is null then return -1; end if;
  return greatest(0, p_limit - n);
end $$;

-- Suma los tokens consumidos por una respuesta (para vigilar el costo).
create or replace function public.ai_add_tokens(p_user uuid, p_in bigint, p_out bigint)
returns void language sql security definer set search_path = public as $$
  update public.ai_usage set input_tokens = input_tokens + p_in, output_tokens = output_tokens + p_out
  where user_id = p_user and day = (now() at time zone 'utc')::date;
$$;

revoke all on function public.ai_take_quota(uuid, integer) from public, anon, authenticated;
revoke all on function public.ai_add_tokens(uuid, bigint, bigint) from public, anon, authenticated;
grant execute on function public.ai_take_quota(uuid, integer) to service_role;
grant execute on function public.ai_add_tokens(uuid, bigint, bigint) to service_role;
