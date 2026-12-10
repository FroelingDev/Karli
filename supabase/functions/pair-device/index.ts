// Supabase Edge Function: pair-device
// Registers or updates a paired desktop/mobile device and its E2EE X25519 public key.

import { createClient } from "jsr:@supabase/supabase-js@2";

interface PairDeviceRequest {
  deviceId?: string;
  name: string;
  platform: "ios" | "android" | "macos" | "windows" | "linux" | "web";
  publicKey: string;
  pushToken?: string;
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

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_ANON_KEY") ?? "",
    { global: { headers: { Authorization: authHeader } } },
  );

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  const body = (await req.json()) as PairDeviceRequest;
  if (!body.name || !body.platform || !body.publicKey) {
    return jsonResponse({ error: "name, platform, and publicKey are required" }, 400);
  }

  const row = {
    ...(body.deviceId ? { id: body.deviceId } : {}),
    user_id: user.id,
    name: body.name,
    platform: body.platform,
    public_key: body.publicKey,
    push_token: body.pushToken ?? null,
    revoked_at: null,
    last_seen_at: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from("devices")
    .upsert(row)
    .select("*")
    .single();

  if (error) {
    return jsonResponse({ error: error.message }, 500);
  }

  return jsonResponse({ device: data }, 200);
});
