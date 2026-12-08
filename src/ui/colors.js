// Rampa secuencial de un solo tono (azul) que va de "recede en el fondo oscuro" a "brilla".
export const RAIN_STOPS = [
  [0, [120, 150, 190, 0.12]],
  [0.2, [45, 95, 170, 0.55]],
  [1, [37, 125, 224, 0.75]],
  [3, [51, 140, 237, 0.85]],
  [8, [106, 171, 241, 0.92]],
  [20, [157, 200, 247, 0.96]],
  [40, [204, 227, 253, 1]],
];
export function rainColorRGBA(mm) {
  let a = RAIN_STOPS[0], b = RAIN_STOPS[RAIN_STOPS.length - 1];
  for (let i = 0; i < RAIN_STOPS.length - 1; i++) if (mm >= RAIN_STOPS[i][0] && mm <= RAIN_STOPS[i + 1][0]) { a = RAIN_STOPS[i]; b = RAIN_STOPS[i + 1]; break; }
  if (mm > b[0]) a = b;
  const t = a === b ? 0 : (mm - a[0]) / (b[0] - a[0]);
  const c = a[1].map((v, k) => v + (b[1][k] - v) * t);
  return c;
}

export function rainColor(mm, alphaMul = 1) {
  const c = rainColorRGBA(mm);
  return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${(c[3] * alphaMul).toFixed(3)})`;
}

