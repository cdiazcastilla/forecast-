// Ciudades de referencia en todo el planeta: etiquetas del globo, búsqueda instantánea
// y lugar inicial según la zona horaria del navegador. Cualquier otro lugar se busca con el geocodificador.
const C = (name, dep, lat, lng, tz, elev = 0) => ({ name, dep, lat, lng, tz, elev });

export const CITIES = [
  // América Latina
  C('Bogotá', 'Colombia', 4.711, -74.0721, 'America/Bogota', 2640),
  C('Medellín', 'Antioquia, Colombia', 6.2442, -75.5812, '', 1495),
  C('Cali', 'Valle del Cauca, Colombia', 3.4516, -76.532, '', 1018),
  C('Barranquilla', 'Atlántico, Colombia', 10.9685, -74.7813, '', 18),
  C('Ciudad de México', 'México', 19.4326, -99.1332, 'America/Mexico_City', 2240),
  C('Guadalajara', 'Jalisco, México', 20.6597, -103.3496, '', 1566),
  C('Monterrey', 'Nuevo León, México', 25.6866, -100.3161, 'America/Monterrey', 540),
  C('Guatemala', 'Guatemala', 14.6349, -90.5069, 'America/Guatemala', 1500),
  C('San Salvador', 'El Salvador', 13.6929, -89.2182, 'America/El_Salvador', 658),
  C('Tegucigalpa', 'Honduras', 14.0723, -87.1921, 'America/Tegucigalpa', 990),
  C('Managua', 'Nicaragua', 12.1364, -86.2514, 'America/Managua', 83),
  C('San José', 'Costa Rica', 9.9281, -84.0907, 'America/Costa_Rica', 1170),
  C('Panamá', 'Panamá', 8.9824, -79.5199, 'America/Panama', 10),
  C('La Habana', 'Cuba', 23.1136, -82.3666, 'America/Havana', 59),
  C('Santo Domingo', 'República Dominicana', 18.4861, -69.9312, 'America/Santo_Domingo', 14),
  C('San Juan', 'Puerto Rico', 18.4655, -66.1057, 'America/Puerto_Rico', 8),
  C('Caracas', 'Venezuela', 10.4806, -66.9036, 'America/Caracas', 900),
  C('Quito', 'Ecuador', -0.1807, -78.4678, 'America/Guayaquil', 2850),
  C('Guayaquil', 'Ecuador', -2.1709, -79.9224, '', 4),
  C('Lima', 'Perú', -12.0464, -77.0428, 'America/Lima', 154),
  C('La Paz', 'Bolivia', -16.4897, -68.1193, 'America/La_Paz', 3640),
  C('Santa Cruz de la Sierra', 'Bolivia', -17.7833, -63.1821, '', 416),
  C('Santiago', 'Chile', -33.4489, -70.6693, 'America/Santiago', 570),
  C('Buenos Aires', 'Argentina', -34.6037, -58.3816, 'America/Argentina/Buenos_Aires', 25),
  C('Córdoba', 'Argentina', -31.4201, -64.1888, 'America/Argentina/Cordoba', 390),
  C('Montevideo', 'Uruguay', -34.9011, -56.1645, 'America/Montevideo', 43),
  C('Asunción', 'Paraguay', -25.2637, -57.5759, 'America/Asuncion', 43),
  C('São Paulo', 'Brasil', -23.5505, -46.6333, 'America/Sao_Paulo', 760),
  C('Río de Janeiro', 'Brasil', -22.9068, -43.1729, '', 5),
  C('Brasilia', 'Brasil', -15.7939, -47.8828, '', 1172),
  C('Manaos', 'Brasil', -3.119, -60.0217, 'America/Manaus', 92),
  // Norteamérica
  C('Nueva York', 'Estados Unidos', 40.7128, -74.006, 'America/New_York', 10),
  C('Miami', 'Estados Unidos', 25.7617, -80.1918, '', 2),
  C('Chicago', 'Estados Unidos', 41.8781, -87.6298, 'America/Chicago', 180),
  C('Houston', 'Estados Unidos', 29.7604, -95.3698, '', 15),
  C('Denver', 'Estados Unidos', 39.7392, -104.9903, 'America/Denver', 1609),
  C('Los Ángeles', 'Estados Unidos', 34.0522, -118.2437, 'America/Los_Angeles', 89),
  C('Toronto', 'Canadá', 43.6532, -79.3832, 'America/Toronto', 76),
  C('Vancouver', 'Canadá', 49.2827, -123.1207, 'America/Vancouver', 70),
  // Europa
  C('Madrid', 'España', 40.4168, -3.7038, 'Europe/Madrid', 657),
  C('Barcelona', 'España', 41.3874, 2.1686, '', 12),
  C('Sevilla', 'España', 37.3891, -5.9845, '', 7),
  C('Lisboa', 'Portugal', 38.7223, -9.1393, 'Europe/Lisbon', 50),
  C('París', 'Francia', 48.8566, 2.3522, 'Europe/Paris', 35),
  C('Londres', 'Reino Unido', 51.5072, -0.1276, 'Europe/London', 11),
  C('Dublín', 'Irlanda', 53.3498, -6.2603, 'Europe/Dublin', 20),
  C('Ámsterdam', 'Países Bajos', 52.3676, 4.9041, 'Europe/Amsterdam', 0),
  C('Berlín', 'Alemania', 52.52, 13.405, 'Europe/Berlin', 34),
  C('Roma', 'Italia', 41.9028, 12.4964, 'Europe/Rome', 21),
  C('Zúrich', 'Suiza', 47.3769, 8.5417, 'Europe/Zurich', 408),
  C('Viena', 'Austria', 48.2082, 16.3738, 'Europe/Vienna', 190),
  C('Varsovia', 'Polonia', 52.2297, 21.0122, 'Europe/Warsaw', 100),
  C('Estocolmo', 'Suecia', 59.3293, 18.0686, 'Europe/Stockholm', 28),
  C('Atenas', 'Grecia', 37.9838, 23.7275, 'Europe/Athens', 70),
  C('Estambul', 'Turquía', 41.0082, 28.9784, 'Europe/Istanbul', 39),
  C('Kiev', 'Ucrania', 50.4501, 30.5234, 'Europe/Kyiv', 179),
  C('Moscú', 'Rusia', 55.7558, 37.6173, 'Europe/Moscow', 156),
  // África y Oriente Medio
  C('El Cairo', 'Egipto', 30.0444, 31.2357, 'Africa/Cairo', 23),
  C('Casablanca', 'Marruecos', 33.5731, -7.5898, 'Africa/Casablanca', 50),
  C('Lagos', 'Nigeria', 6.5244, 3.3792, 'Africa/Lagos', 41),
  C('Accra', 'Ghana', 5.6037, -0.187, 'Africa/Accra', 61),
  C('Nairobi', 'Kenia', -1.2921, 36.8219, 'Africa/Nairobi', 1795),
  C('Adís Abeba', 'Etiopía', 9.03, 38.74, 'Africa/Addis_Ababa', 2355),
  C('Johannesburgo', 'Sudáfrica', -26.2041, 28.0473, 'Africa/Johannesburg', 1753),
  C('Ciudad del Cabo', 'Sudáfrica', -33.9249, 18.4241, '', 25),
  C('Dubái', 'Emiratos Árabes Unidos', 25.2048, 55.2708, 'Asia/Dubai', 5),
  C('Riad', 'Arabia Saudita', 24.7136, 46.6753, 'Asia/Riyadh', 612),
  C('Tel Aviv', 'Israel', 32.0853, 34.7818, 'Asia/Jerusalem', 5),
  // Asia y Oceanía
  C('Bombay', 'India', 19.076, 72.8777, 'Asia/Kolkata', 14),
  C('Nueva Delhi', 'India', 28.6139, 77.209, '', 216),
  C('Daca', 'Bangladés', 23.8103, 90.4125, 'Asia/Dhaka', 4),
  C('Bangkok', 'Tailandia', 13.7563, 100.5018, 'Asia/Bangkok', 2),
  C('Hanói', 'Vietnam', 21.0278, 105.8342, 'Asia/Ho_Chi_Minh', 15),
  C('Singapur', 'Singapur', 1.3521, 103.8198, 'Asia/Singapore', 15),
  C('Yakarta', 'Indonesia', -6.2088, 106.8456, 'Asia/Jakarta', 8),
  C('Manila', 'Filipinas', 14.5995, 120.9842, 'Asia/Manila', 13),
  C('Pekín', 'China', 39.9042, 116.4074, 'Asia/Shanghai', 44),
  C('Shanghái', 'China', 31.2304, 121.4737, '', 4),
  C('Hong Kong', 'China', 22.3193, 114.1694, 'Asia/Hong_Kong', 10),
  C('Seúl', 'Corea del Sur', 37.5665, 126.978, 'Asia/Seoul', 38),
  C('Tokio', 'Japón', 35.6762, 139.6503, 'Asia/Tokyo', 40),
  C('Sídney', 'Australia', -33.8688, 151.2093, 'Australia/Sydney', 58),
  C('Melbourne', 'Australia', -37.8136, 144.9631, 'Australia/Melbourne', 31),
  C('Perth', 'Australia', -31.9505, 115.8605, 'Australia/Perth', 31),
  C('Auckland', 'Nueva Zelanda', -36.8485, 174.7633, 'Pacific/Auckland', 196),
];

// Etiquetas del globo: una por país/región para no saturar la vista
export const LABEL_CITIES = CITIES.filter((c) => c.tz || ['Medellín', 'Río de Janeiro', 'Nueva Delhi', 'Shanghái'].includes(c.name));

/** Lugar inicial: la ciudad de referencia de la zona horaria del navegador (o la más cercana por desfase). */
export function defaultCity() {
  let tz = '';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { /* navegador antiguo */ }
  const exact = CITIES.find((c) => c.tz === tz);
  if (exact) return exact;
  // otra zona del mismo continente: la ciudad más cercana en longitud aproximada por el desfase horario
  const lng = -new Date().getTimezoneOffset() / 4; // minutos → grados
  const region = tz.split('/')[0];
  const pool = CITIES.filter((c) => c.tz && c.tz.split('/')[0] === region);
  const list = pool.length ? pool : CITIES.filter((c) => c.tz);
  return list.reduce((a, c) => (Math.abs(c.lng - lng) < Math.abs(a.lng - lng) ? c : a), list[0]);
}
export const DEFAULT_CITY = CITIES[0];
