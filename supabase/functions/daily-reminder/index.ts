// Apapachos daily reminder. Runs every hour (via pg_cron). For each subscribed phone,
// if it's 10 pm where she is and she hasn't finished today's practice, it sends a push.
// The admin dashboard can also call it with {"test": true} to send a test right away.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const REMIND_HOUR = 22;
const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);
webpush.setVapidDetails(
  Deno.env.get("VAPID_SUBJECT") ?? "mailto:admin@example.com",
  Deno.env.get("VAPID_PUBLIC_KEY")!,
  Deno.env.get("VAPID_PRIVATE_KEY")!,
);

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function localParts(tz: string) {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
  });
  const p = Object.fromEntries(f.formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

const lines = [
  "¡Hola! ¿Unos minutitos de español? 💗",
  "Tus tarjetas te extrañan 🌮",
  "20 minutitos y listo. ¡Ándale! ✨",
  "¿Ya practicaste hoy? Tu racha te espera 🔥",
];

async function isAdmin(req: Request) {
  const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
  if (!token) return false;
  const { data } = await supabase.auth.getUser(token);
  const email = data.user?.email;
  if (!email) return false;
  const { data: a } = await supabase.from("admins").select("email").ilike("email", email).maybeSingle();
  return !!a;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  let body: { test?: boolean } = {};
  try { body = await req.json(); } catch { /* empty body from cron */ }
  const test = body.test === true;
  if (test && !(await isAdmin(req))) {
    return new Response(JSON.stringify({ error: "not admin" }), { status: 403, headers: cors });
  }

  const { data: subs, error } = await supabase.from("push_subscriptions").select("*");
  if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: cors });

  const results: unknown[] = [];
  for (const s of subs ?? []) {
    const { day, hour } = localParts(s.tz || "America/Toronto");
    if (!test) {
      if (hour !== REMIND_HOUR || s.last_sent === day) continue;
      const { data: log } = await supabase.from("daily_log").select("completed")
        .eq("user_id", s.user_id).eq("day", day).maybeSingle();
      if (log?.completed) { results.push({ skipped: "already practiced" }); continue; }
    }
    const { data: st } = await supabase.from("learner_state").select("state").eq("user_id", s.user_id).maybeSingle();
    const streak = st?.state?.streak ?? 0;
    const text = streak >= 2
      ? `Llevas ${streak} días seguidos 🔥 ¡No rompas tu racha!`
      : lines[Math.floor(Math.random() * lines.length)];
    try {
      await webpush.sendNotification(s.sub, JSON.stringify({
        title: test ? "Apapachos (prueba) 💗" : "Apapachos 💗",
        body: text,
        url: "./",
      }));
      if (!test) await supabase.from("push_subscriptions").update({ last_sent: day }).eq("endpoint", s.endpoint);
      results.push({ sent: true });
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) {
        await supabase.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
      }
      results.push({ sent: false, code });
    }
  }
  return new Response(JSON.stringify({ ok: true, results }), {
    headers: { ...cors, "Content-Type": "application/json" },
  });
});
