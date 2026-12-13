// Deepr Forecast · Simulador de mejoras con fotos (Supabase Edge Function, Deno).
//
// El agricultor o ganadero sube una foto de un lote, un potrero, un animal o una instalación de su finca.
//   action "analizar": Claude mira la foto (y los datos del lugar) y propone trabajos concretos.
//   action "simular":  OpenAI edita la foto para mostrar cómo se vería después de ese trabajo.
// Las fotos sólo pasan por la memoria de esta función: no se guardan en ninguna base de datos ni
// almacenamiento, ni se escriben en los registros. La imagen resultante va directo al navegador.
//
// Secretos (Supabase → Edge Functions → Secrets). Nunca en el repo ni en la web:
//   ANTHROPIC_API_KEY   obligatorio (el mismo del asistente)
//   OPENAI_API_KEY      obligatorio
// Ajustes opcionales:
//   SIM_DAILY_LIMIT     imágenes simuladas por usuario y día (por defecto 3)
//   IMAGE_MODEL         modelo de imagen de OpenAI (por defecto gpt-image-1)
//   IMAGE_QUALITY       low | medium | high (por defecto medium)
//   SIM_MODEL           modelo que analiza la foto (por defecto claude-opus-5-5)
//   SIM_EFFORT          low | medium | high (por defecto medium)
//   ASSISTANT_DAILY_LIMIT  el análisis de la foto cuenta como una pregunta del asistente (por defecto 25)
import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient } from "npm:@supabase/supabase-js@2";

const SIM_LIMIT = Number(Deno.env.get("SIM_DAILY_LIMIT") || 3);
const ASK_LIMIT = Number(Deno.env.get("ASSISTANT_DAILY_LIMIT") || 25);
const IMAGE_MODEL = Deno.env.get("IMAGE_MODEL") || "gpt-image-1";
const IMAGE_QUALITY = Deno.env.get("IMAGE_QUALITY") || "medium";
const MODEL = Deno.env.get("SIM_MODEL") || "claude-opus-5-5";
const EFFORT = (Deno.env.get("SIM_EFFORT") || "medium") as "low" | "medium" | "high";
const ORIGINS = [/^https:\/\/forecast\.deeprvoice\.com$/, /^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/];
const MAX_B64 = 4_000_000; // ~3 MB de JPEG (la web la reduce a 1536 px antes de enviarla)

const anthropic = new Anthropic({ apiKey: Deno.env.get("ANTHROPIC_API_KEY") });
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

const SYSTEM = `Eres el asesor de campo de Deepr Forecast. Un agricultor o ganadero te muestra una foto de su finca (un lote, un potrero, un cultivo, un animal, una instalación, una fuente de agua…) y quiere ver qué trabajos podría hacer y cómo quedaría.

Tu tarea:
1. Di en una frase qué se ve en la foto (tipo y descripción corta).
2. Haz un diagnóstico breve y concreto de lo que se observa: estado del pasto o del cultivo, malezas, erosión, encharcamiento, cercas, sombra, condición corporal del animal, etc. Usa los DATOS DEL LUGAR (clima, suelo, relieve) cuando ayuden. Si algo no se puede saber por una foto, dilo.
3. Propón de 3 a 4 trabajos realistas para esa finca, de los más útiles a los menos, que cambien de forma VISIBLE lo que hay en la foto (por ejemplo: renovar el potrero con un pasto adecuado, sembrar un cultivo apto, poner cercas vivas o árboles de sombra, hacer drenajes o camellones, un reservorio, controlar malezas, rotar potreros, mejorar la nutrición del animal, un establo o bebedero…). Para cada uno:
   - titulo: corto, en español (máx. 6 palabras).
   - descripcion: por qué conviene aquí, en 1–2 frases sencillas.
   - pasos: 3 a 5 pasos prácticos y breves, en orden.
   - prompt: instrucción EN INGLÉS para un editor de imágenes que modifica ESTA misma foto para mostrar el resultado unos meses después de hacer el trabajo. Describe sólo los cambios visibles, de forma concreta y realista (especies, altura, color, dónde van las cercas o el agua). No pidas cambiar la cámara, el cielo ni lo que no tenga que ver con el trabajo.
Si la foto no muestra nada del campo (por ejemplo, una persona, un documento o algo inapropiado), usa tipo "no_agro", explícalo con amabilidad en el diagnóstico y no propongas trabajos.
Habla en español sencillo del campo. No nombres proveedores de datos ni de IA. No inventes cifras que no estén en los datos.`;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["tipo", "que_se_ve", "diagnostico", "trabajos"],
  properties: {
    tipo: { type: "string", enum: ["lote", "potrero", "cultivo", "animal", "instalacion", "agua", "bosque", "otro", "no_agro"] },
    que_se_ve: { type: "string" },
    diagnostico: { type: "string" },
    trabajos: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["titulo", "descripcion", "pasos", "prompt"],
        properties: {
          titulo: { type: "string" },
          descripcion: { type: "string" },
          pasos: { type: "array", items: { type: "string" } },
          prompt: { type: "string" },
        },
      },
    },
  },
};

// envoltura fija para la edición de imagen: mismo encuadre, resultado realista
const wrap = (change: string) =>
  `Edit this real farm photo to show a realistic result some months after the following farm work. ${change}\n\n` +
  `Keep the exact same camera position, angle, framing, perspective, lighting, time of day and weather. Keep everything not related to this work unchanged (terrain shape, horizon, mountains, buildings, sky). ` +
  `Photorealistic, natural colors, like an ordinary phone photo taken from the same spot. No text, labels, logos, watermarks, arrows or people added.`;

function cors(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") || "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.some((r) => r.test(origin)) ? origin : "https://forecast.deeprvoice.com",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
const json = (req: Request, status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json", "Cache-Control": "no-store" } });

const isJpegB64 = (s: unknown): s is string =>
  typeof s === "string" && s.length > 1000 && s.length <= MAX_B64 && s.startsWith("/9j/") && /^[A-Za-z0-9+/=]+$/.test(s);

function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function analizar(req: Request, userId: string, image: string, context: string) {
  const { data: left, error } = await admin.rpc("ai_take_quota", { p_user: userId, p_limit: ASK_LIMIT });
  if (error) { console.error("cupo", error.message); return json(req, 500, { error: "No se pudo verificar tu cupo. Intenta más tarde." }); }
  if (left < 0) return json(req, 429, { error: `Llegaste al límite de ${ASK_LIMIT} consultas con IA de hoy. Vuelve mañana.` });
  try {
    const msg = await anthropic.beta.messages.create({
      model: MODEL,
      max_tokens: 8000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: EFFORT, format: { type: "json_schema", schema: SCHEMA } },
      system: [
        { type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } },
        { type: "text", text: `DATOS DEL LUGAR:\n${context || "(no se enviaron)"}` },
      ],
      messages: [{
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: image } },
          { type: "text", text: "Esta es la foto de mi finca. ¿Qué trabajos me recomiendas y cómo quedaría?" },
        ],
      }],
    });
    const u = msg.usage;
    await admin.rpc("ai_add_tokens", {
      p_user: userId,
      p_in: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
      p_out: u.output_tokens ?? 0,
    });
    if (msg.stop_reason === "refusal") return json(req, 422, { error: "No pude analizar esta foto. Prueba con otra foto de tu lote, potrero o animal." });
    const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    let out;
    try { out = JSON.parse(text); } catch { return json(req, 502, { error: "La IA no devolvió un análisis válido. Intenta de nuevo." }); }
    out.trabajos = (Array.isArray(out.trabajos) ? out.trabajos : []).slice(0, 4);
    return json(req, 200, { ...out, left });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return json(req, 503, { error: "Hay muchas consultas a la vez. Espera un minuto y vuelve a intentar." });
    if (e instanceof Anthropic.AuthenticationError) console.error("ANTHROPIC_API_KEY inválida o ausente");
    else if (e instanceof Anthropic.APIError) console.error("Anthropic", e.status, e.message);
    else console.error("analizar", (e as Error)?.message);
    return json(req, 502, { error: "El análisis no está disponible en este momento. Intenta de nuevo en unos minutos." });
  }
}

/** Llama a OpenAI; si rechaza un parámetro opcional (400), reintenta sin los opcionales. */
async function openaiEdit(bytes: Uint8Array<ArrayBuffer>, prompt: string, size: string): Promise<Response> {
  const send = (extra: boolean) => {
    const f = new FormData();
    f.append("model", IMAGE_MODEL);
    f.append("image", new Blob([bytes], { type: "image/jpeg" }), "finca.jpg");
    f.append("prompt", prompt);
    f.append("n", "1");
    f.append("size", size);
    f.append("quality", IMAGE_QUALITY);
    if (extra) { f.append("input_fidelity", "high"); f.append("output_format", "jpeg"); f.append("output_compression", "88"); }
    return fetch("https://api.openai.com/v1/images/edits", {
      method: "POST",
      headers: { Authorization: `Bearer ${Deno.env.get("OPENAI_API_KEY") ?? ""}` },
      body: f,
    });
  };
  let r = await send(true);
  if (r.status === 400) {
    const b = await r.clone().json().catch(() => null);
    const p = b?.error?.param || "";
    if (/input_fidelity|output_format|output_compression/.test(p) || /input_fidelity|output_format|output_compression/.test(b?.error?.message || "")) r = await send(false);
  }
  return r;
}

async function simular(req: Request, userId: string, image: string, change: string, wide: boolean | null) {
  const { data: left, error } = await admin.rpc("img_take_quota", { p_user: userId, p_limit: SIM_LIMIT });
  if (error) { console.error("cupo img", error.message); return json(req, 500, { error: "No se pudo verificar tu cupo. Intenta más tarde." }); }
  if (left < 0) return json(req, 429, { error: `Llegaste al límite de ${SIM_LIMIT} simulaciones de hoy. Vuelve mañana.` });
  const refund = () => admin.rpc("img_refund", { p_user: userId }).then(() => {}, () => {});
  try {
    const size = wide == null ? "1024x1024" : wide ? "1536x1024" : "1024x1536";
    const r = await openaiEdit(b64ToBytes(image), wrap(change), size);
    if (!r.ok) {
      await refund();
      const b = await r.json().catch(() => null);
      const code = b?.error?.code || "";
      console.error("OpenAI", r.status, code, (b?.error?.message || "").slice(0, 200));
      if (code === "moderation_blocked" || /safety|moderation/i.test(b?.error?.message || ""))
        return json(req, 422, { error: "Esa imagen o esa idea no se pudo simular por las reglas de contenido. Prueba con otra foto u otra idea." });
      if (r.status === 429) return json(req, 503, { error: "Hay muchas simulaciones a la vez. Espera un minuto y vuelve a intentar." });
      return json(req, 502, { error: "El simulador no está disponible en este momento. Intenta de nuevo en unos minutos." });
    }
    const b = await r.json();
    const img = b?.data?.[0]?.b64_json;
    if (!img) { await refund(); return json(req, 502, { error: "El simulador no devolvió una imagen. Intenta de nuevo." }); }
    const mime = img.startsWith("/9j/") ? "image/jpeg" : img.startsWith("iVBOR") ? "image/png" : "image/webp";
    return json(req, 200, { image: img, mime, left });
  } catch (e) {
    await refund();
    console.error("simular", (e as Error)?.message);
    return json(req, 502, { error: "El simulador no está disponible en este momento. Intenta de nuevo en unos minutos." });
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json(req, 405, { error: "Método no permitido" });

  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: auth, error: authErr } = jwt ? await admin.auth.getUser(jwt) : { data: null, error: true };
  const user = auth?.user;
  if (authErr || !user) return json(req, 401, { error: "Inicia sesión para usar el simulador." });

  const b = await req.json().catch(() => null);
  if (!b || typeof b !== "object") return json(req, 400, { error: "Solicitud no válida." });
  if (!isJpegB64(b.image)) return json(req, 400, { error: "La foto no es válida o es muy pesada. Prueba con otra." });

  if (b.action === "analizar") {
    return analizar(req, user.id, b.image, typeof b.context === "string" ? b.context.slice(0, 12000) : "");
  }
  if (b.action === "simular") {
    const change = typeof b.change === "string" ? b.change.trim().slice(0, 700) : "";
    if (change.length < 4) return json(req, 400, { error: "Elige un trabajo o escribe tu idea." });
    return simular(req, user.id, b.image, change, typeof b.wide === "boolean" ? b.wide : null);
  }
  return json(req, 400, { error: "Acción no válida." });
});
