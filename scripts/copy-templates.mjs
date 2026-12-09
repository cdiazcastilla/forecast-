// Copia las plantillas de correo a public/plantillas para la página de ayuda (plantillas/).
import { mkdirSync, readdirSync, copyFileSync } from 'node:fs';
const src = 'supabase/templates', dst = 'public/plantillas/t';
mkdirSync(dst, { recursive: true });
for (const f of readdirSync(src)) if (f.endsWith('.html')) copyFileSync(`${src}/${f}`, `${dst}/${f.replace('.html', '.txt')}`);
