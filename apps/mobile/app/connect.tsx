import * as React from "react";
import { SafeAreaView, ScrollView, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { Laptop, ShieldCheck, Wifi, X } from "lucide-react-native";
import { Badge } from "../src/components/ui/badge";
import { Button } from "../src/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../src/components/ui/card";
import { Input } from "../src/components/ui/input";
import { useKarliMobile } from "../src/lib/KarliMobileProvider";

/**
 * Channels & Host Pairing screen for Karli Mobile.
 * Supports Supabase Auth + E2EE Realtime Tunnel (like T3 Code channels) and Direct LAN mode.
 */
export default function ConnectChannelScreen(): React.ReactElement {
  const router = useRouter();
  const {
    availableHosts,
    connectLan,
    signInSupabase,
    connectToHostChannel,
  } = useKarliMobile();

  const [supabaseUrl, setSupabaseUrl] = React.useState(
    () => process.env.EXPO_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321",
  );
  const [supabaseAnonKey, setSupabaseAnonKey] = React.useState(
    () => process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || "",
  );
  const [authMode, setAuthMode] = React.useState<"signin" | "signup">("signin");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [lanUrl, setLanUrl] = React.useState("http://127.0.0.1:4821");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const handleSupabaseSignIn = async () => {
    setError(null);
    setBusy(true);
    try {
      const hosts = await signInSupabase({
        supabaseUrl,
        supabaseAnonKey,
        email,
        password,
        mode: authMode,
      });
      if (hosts.length === 1 && hosts[0]) {
        await connectToHostChannel(hosts[0]);
        router.back();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleLanConnect = async () => {
    setError(null);
    setBusy(true);
    try {
      await connectLan(lanUrl);
      router.back();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-background">
      <View className="flex-row items-center justify-between border-b border-black/10 px-4 py-3">
        <Text className="text-base font-semibold text-foreground">
          Karli Channels
        </Text>
        <Button
          variant="ghost"
          size="icon"
          onPress={() => router.back()}
          accessibilityLabel="Close"
        >
          <X size={18} color="#1c1b18" />
        </Button>
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
        {error ? (
          <Card className="border-red-300 bg-red-50">
            <Text className="text-xs text-red-700">{error}</Text>
          </Card>
        ) : null}

        {/* Option 1: Supabase Encrypted Channel Tunnel */}
        <Card>
          <CardHeader>
            <View className="flex-row items-center gap-2">
              <ShieldCheck size={16} color="#2e8b57" />
              <CardTitle>Encrypted Supabase Channel</CardTitle>
            </View>
            <CardDescription>
              Sign in to connect to your desktop&apos;s Claude Code, Gemini CLI, and Codex
              subscriptions from anywhere.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Input
              value={supabaseUrl}
              onChangeText={setSupabaseUrl}
              placeholder="https://your-project.supabase.co"
              autoCapitalize="none"
            />
            <Input
              value={supabaseAnonKey}
              onChangeText={setSupabaseAnonKey}
              placeholder="Supabase anon public key"
              autoCapitalize="none"
            />
            <Input
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              keyboardType="email-address"
              autoCapitalize="none"
            />
            <Input
              value={password}
              onChangeText={setPassword}
              placeholder="Password"
              secureTextEntry
            />
            <Button
              label={
                busy
                  ? authMode === "signup"
                    ? "Creating account…"
                    : "Signing in…"
                  : authMode === "signup"
                    ? "Create account & Find Hosts"
                    : "Sign in & Find My Hosts"
              }
              disabled={busy || !supabaseUrl || !supabaseAnonKey || !email || !password}
              onPress={handleSupabaseSignIn}
            />
            <Button
              variant="ghost"
              size="sm"
              label={authMode === "signin" ? "Need an account? Sign up" : "Already have an account? Sign in"}
              onPress={() => {
                setAuthMode((m) => (m === "signin" ? "signup" : "signin"));
                setError(null);
              }}
            />
          </CardContent>
        </Card>

        {availableHosts.length > 0 ? (
          <View className="gap-2">
            <Text className="px-1 text-xs font-semibold uppercase tracking-wide text-muted">
              Your Computers
            </Text>
            {availableHosts.map((host) => (
              <Card key={host.id}>
                <View className="flex-row items-center justify-between">
                  <View className="flex-row items-center gap-2">
                    <Laptop size={15} color="#1c1b18" />
                    <Text className="text-sm font-semibold text-foreground">
                      {host.name}
                    </Text>
                  </View>
                  <Badge variant="success" label={host.os} />
                </View>
                <View className="mt-2 flex-row flex-wrap gap-1.5">
                  {host.detectedAgents.map((a) => (
                    <Badge key={a.driver} label={a.label} />
                  ))}
                </View>
                <Button
                  className="mt-3"
                  size="sm"
                  label="Connect via E2EE Tunnel"
                  onPress={async () => {
                    setBusy(true);
                    try {
                      await connectToHostChannel(host);
                      router.back();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : String(err));
                    } finally {
                      setBusy(false);
                    }
                  }}
                />
              </Card>
            ))}
          </View>
        ) : null}

        {/* Option 2: Direct LAN Mode */}
        <Card>
          <CardHeader>
            <View className="flex-row items-center gap-2">
              <Wifi size={16} color="#1c1b18" />
              <CardTitle>Direct Local Wi-Fi</CardTitle>
            </View>
            <CardDescription>
              Connect straight to your Karli Desktop daemon on the same Wi-Fi network.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Input
              value={lanUrl}
              onChangeText={setLanUrl}
              placeholder="http://192.168.1.42:4821"
              autoCapitalize="none"
            />
            <Button
              variant="secondary"
              label={busy ? "Connecting…" : "Connect via Wi-Fi"}
              disabled={busy || !lanUrl}
              onPress={handleLanConnect}
            />
          </CardContent>
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}
