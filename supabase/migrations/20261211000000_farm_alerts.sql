-- Deepr Forecast · alertas para el campo: desbordamiento de ríos y estrés por calor del ganado
-- Pegar en Supabase → SQL Editor → Run (después de 20261210000000_alerts_profile.sql). Se puede correr más de una vez.

-- El nombre automático del check de la columna kind es alerts_kind_check: se reemplaza por uno con los tipos nuevos.
--   flood_risk   umbral = nivel del río (2 desbordamiento posible · 3 probable · 4 creciente extrema)
--   heat_stress  umbral = índice temperatura-humedad (THI) máximo de mañana
alter table public.alerts drop constraint if exists alerts_kind_check;
alter table public.alerts add constraint alerts_kind_check
  check (kind in ('rain_day_mm', 'rain_prob', 'dry_spell_days', 'flood_risk', 'heat_stress'));
