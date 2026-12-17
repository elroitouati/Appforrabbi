// Writes a YouTube title + description and Instagram / TikTok captions in Hebrew.
import Anthropic from "npm:@anthropic-ai/sdk@1.21.0";
import { betaZodOutputFormat } from "npm:@anthropic-ai/sdk@1.21.0/helpers/beta/zod";
import { z } from "npm:zod@4";
import { cors, env, fail, json, requireMember } from "../_shared/auth.ts";

const Copy = z.object({
  yt: z.object({ title: z.string(), description: z.string() }),
  ig: z.object({ caption: z.string() }),
  tt: z.object({ caption: z.string() }),
});

const SYSTEM = `אתה כותב תוכן לרשתות חברתיות עבור רב שמפרסם שיעורי תורה קצרים בווידאו.
כתוב בעברית טבעית, חמה ומכבדת, בלי קלישאות שיווקיות ובלי להמציא עובדות שלא נמסרו לך.
- יוטיוב: כותרת עד 90 תווים שמעוררת סקרנות ומסתיימת ב-" | {שם הרב}". תיאור של 2–4 משפטים על מה שנלמד בסרטון, ובסוף 3–5 האשטגים רלוונטיים.
- אינסטגרם: כיתוב של 1–3 שורות קצרות עם פתיחה שתופסת, ובסוף 3–6 האשטגים.
- טיקטוק: משפט אחד קצר וחד, ובסוף 2–4 האשטגים.
מותר אימוג'י אחד לכל היותר בכל כיתוב, ורק אם הוא באמת מתאים.
אם הנושא לא ברור, כתוב ניסוח כללי וזהיר על סמך מה שידוע, בלי לנחש פרטים.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const m = await requireMember(req);
  if (m instanceof Response) return m;

  const key = env("ANTHROPIC_API_KEY");
  if (!key) return fail("not_configured", "כתיבה ב-AI עוד לא הופעלה. אפשר לכתוב ידנית.", 503);

  let body: { topic?: string; fileName?: string; rabbiName?: string };
  try { body = await req.json(); } catch { return fail("bad_request", "בקשה לא תקינה"); }
  const topic = (body.topic ?? "").slice(0, 4000).trim();
  const fileName = (body.fileName ?? "").slice(0, 200);
  const rabbi = (body.rabbiName ?? "הרב יהושע").slice(0, 60);
  if (!topic && !fileName) return fail("bad_request", "צריך לכתוב מה נאמר בסרטון");

  const client = new Anthropic({ apiKey: key });
  try {
    const res = await client.beta.messages.parse({
      model: "claude-opus-5-5",
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: betaZodOutputFormat(Copy) },
      system: SYSTEM.replace("{שם הרב}", rabbi),
      messages: [{
        role: "user",
        content: `שם הרב: ${rabbi}\nמה נאמר בסרטון (כפי שכתב או הקריא הרב): ${topic || "לא נמסר"}\nשם הקובץ: ${fileName}`,
      }],
    });
    if (res.stop_reason === "refusal" || !res.parsed_output) {
      return fail("ai_refused", "ה-AI לא הצליח לכתוב לסרטון הזה. אפשר לכתוב ידנית.", 422);
    }
    return json(res.parsed_output);
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return fail("rate_limited", "יותר מדי בקשות. נסה שוב בעוד דקה.", 429);
    if (e instanceof Anthropic.AuthenticationError) return fail("not_configured", "מפתח ה-AI לא תקין", 503);
    if (e instanceof Anthropic.APIError) return fail("ai_error", "ה-AI לא זמין כרגע. אפשר לכתוב ידנית.", 502);
    return fail("ai_error", "ה-AI לא זמין כרגע. אפשר לכתוב ידנית.", 502);
  }
});
