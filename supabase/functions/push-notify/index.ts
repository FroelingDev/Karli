// Supabase Edge Function: push-notify
// Dispatches mobile push notifications (Expo Push API) when Karli sends
// a proactive/scheduled message or needs tool approval while mobile is backgrounded.

import { createClient } from "jsr:@supabase/supabase-js@2";

interface PushNotifyRequest {
  threadId: string;
  title?: string;
  body: string;
  kind?: "karli_message" | "approval_request" | "schedule_fired";
  excludeDeviceId?: string;
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) {
    return jsonResponse({ error: "Missing Authorization header" }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
  });

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  const payload = (await req.json()) as PushNotifyRequest;
  if (!payload.threadId || !payload.body) {
    return jsonResponse({ error: "threadId and body are required" }, 400);
  }

  const { data: devices, error: devicesError } = await supabase
    .from("devices")
    .select("id, push_token, platform")
    .eq("user_id", user.id)
    .is("revoked_at", null)
    .not("push_token", "is", null);

  if (devicesError) {
    return jsonResponse({ error: devicesError.message }, 500);
  }

  const targets = (devices ?? []).filter(
    (d) => d.push_token && d.id !== payload.excludeDeviceId,
  );

  if (targets.length === 0) {
    return jsonResponse({ sent: 0 }, 200);
  }

  const expoAccessToken = Deno.env.get("EXPO_ACCESS_TOKEN");
  const messages = targets.map((d) => ({
    to: d.push_token,
    sound: "default",
    title: payload.title ?? "Karli",
    body: payload.body,
    data: {
      threadId: payload.threadId,
      kind: payload.kind ?? "karli_message",
    },
  }));

  const expoResp = await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(expoAccessToken ? { Authorization: `Bearer ${expoAccessToken}` } : {}),
    },
    body: JSON.stringify(messages),
  });

  const result = await expoResp.json();
  return jsonResponse({ sent: targets.length, result }, expoResp.ok ? 200 : 502);
});
