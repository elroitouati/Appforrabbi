import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

/** Error the app shows as-is: `code` is machine-readable, `message` is Hebrew for the user. */
export function fail(code: string, message: string, status = 400): Response {
  return json({ error: code, message }, status);
}

export type Member = { userId: string; role: "admin" | "uploader"; admin: SupabaseClient };

/** Verifies the caller's JWT and that they are a member of the uploader app. */
export async function requireMember(req: Request): Promise<Member | Response> {
  const auth = req.headers.get("Authorization") ?? "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!token) return fail("unauthorized", "צריך להתחבר מחדש", 401);

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );
  const { data: u, error } = await admin.auth.getUser(token);
  if (error || !u.user) return fail("unauthorized", "צריך להתחבר מחדש", 401);

  const { data: m } = await admin
    .from("vu_members").select("role").eq("user_id", u.user.id).maybeSingle();
  if (!m) return fail("forbidden", "אין לחשבון הזה גישה לאפליקציה", 403);

  return { userId: u.user.id, role: m.role, admin };
}

export function env(name: string): string | undefined {
  const v = Deno.env.get(name);
  return v && v.trim() ? v.trim() : undefined;
}
