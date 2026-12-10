import * as React from "react";
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  Text,
  View,
} from "react-native";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import type { Artifact, KarliEvent } from "@karli/protocol";
import {
  ArrowUp,
  ChevronDown,
  Layers,
  Radio,
  Sparkles,
} from "lucide-react-native";
import { ArtifactSheet } from "../src/components/ArtifactSheet";
import { DriverPickerModal } from "../src/components/DriverPickerModal";
import { Badge } from "../src/components/ui/badge";
import { Button } from "../src/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../src/components/ui/card";
import { Input } from "../src/components/ui/input";
import { useKarliMobile } from "../src/lib/KarliMobileProvider";

/**
 * Calm, Muse-inspired native Karli Mobile chat screen built with Expo + shadcn/ui for mobile.
 */
export default function KarliChatScreen(): React.ReactElement {
  const router = useRouter();
  const {
    snapshot,
    mode,
    activeHostName,
    detectedAgents,
    activeThreadId,
    sendPrompt,
    switchDriver,
    approveTool,
    updateArtifactState,
  } = useKarliMobile();

  const [draft, setDraft] = React.useState("");
  const [driverModalOpen, setDriverModalOpen] = React.useState(false);
  const [openArtifactId, setOpenArtifactId] = React.useState<string | null>(null);

  const activeThread = activeThreadId ? snapshot.threads[activeThreadId] : undefined;
  const events = activeThreadId ? (snapshot.eventsByThread[activeThreadId] ?? []) : [];
  const streamingText = activeThreadId ? (snapshot.streamingByThread[activeThreadId] ?? "") : "";
  const isConnected = snapshot.connectionState === "connected";
  const openArtifact: Artifact | null = openArtifactId
    ? (snapshot.artifactsById[openArtifactId] ?? null)
    : null;

  const handleSend = async () => {
    const trimmed = draft.trim();
    if (!trimmed || !isConnected) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    setDraft("");
    await sendPrompt(trimmed).catch(() => undefined);
  };

  const renderEvent = ({ item }: { item: KarliEvent }) => {
    if (item.kind === "user_message") {
      return (
        <View className="my-1.5 self-end max-w-[82%] rounded-2xl bg-bubble px-4 py-2.5">
          <Text className="text-[15px] leading-6 text-foreground">
            {item.payload.text}
          </Text>
        </View>
      );
    }

    if (item.kind === "karli_message") {
      const linkedArtifact = item.payload.artifactId
        ? snapshot.artifactsById[item.payload.artifactId]
        : undefined;

      return (
        <View className="my-2 self-start max-w-[92%] gap-1.5">
          <Text className="text-[15px] leading-6 text-foreground">
            {item.payload.text}
          </Text>
          {linkedArtifact ? (
            <Pressable onPress={() => setOpenArtifactId(linkedArtifact.id)}>
              <Card className="mt-1 flex-row items-center gap-2.5 px-3.5 py-2.5">
                <Layers size={15} color="#1c1b18" />
                <View className="flex-1">
                  <Text className="text-sm font-medium text-foreground">
                    {linkedArtifact.title}
                  </Text>
                  <Text className="text-xs text-muted">
                    Tap to open · v{linkedArtifact.version}
                  </Text>
                </View>
              </Card>
            </Pressable>
          ) : null}
          <Text className="text-[11px] text-muted">
            Karli · {item.payload.driver}
            {item.payload.proactive ? " · scheduled" : ""}
          </Text>
        </View>
      );
    }

    if (item.kind === "tool_status") {
      return (
        <View className="my-1 self-start">
          <Badge
            variant={item.payload.state === "running" ? "warning" : "secondary"}
            label={item.payload.label}
          />
        </View>
      );
    }

    if (item.kind === "approval_request") {
      const stillPending = Boolean(snapshot.pendingApprovals[item.payload.requestId]);
      return (
        <Card className="my-2">
          <CardHeader>
            <CardTitle>{item.payload.title}</CardTitle>
            <CardDescription>{item.payload.command}</CardDescription>
          </CardHeader>
          {stillPending ? (
            <CardContent className="flex-row gap-2 pt-1">
              <Button
                size="sm"
                label="Approve"
                onPress={() => approveTool(item.payload.requestId, true)}
              />
              <Button
                size="sm"
                variant="outline"
                label="Deny"
                onPress={() => approveTool(item.payload.requestId, false)}
              />
            </CardContent>
          ) : null}
        </Card>
      );
    }

    if (item.kind === "schedule_fired") {
      return (
        <View className="my-1 self-center">
          <Badge
            variant="outline"
            label={`Scheduled · ${item.payload.scheduleName}${item.payload.silent ? " (quiet)" : ""}`}
          />
        </View>
      );
    }

    return null;
  };

  return (
    <SafeAreaView className="flex-1 bg-background">
      {/* Top Bar */}
      <View className="flex-row items-center justify-between border-b border-black/10 px-4 py-3">
        <View className="flex-row items-center gap-2">
          <Sparkles size={16} color="#1c1b18" />
          <Text className="text-base font-semibold text-foreground">Karli</Text>
        </View>

        <View className="flex-row items-center gap-2">
          {activeThread ? (
            <Pressable
              onPress={() => setDriverModalOpen(true)}
              className="flex-row items-center gap-1 rounded-full border border-black/10 bg-surface px-3 py-1.5"
            >
              <Text className="text-xs font-medium text-foreground">
                {activeThread.activeDriver}
              </Text>
              <ChevronDown size={13} color="#6c6860" />
            </Pressable>
          ) : null}

          <Pressable
            onPress={() => router.push("/connect")}
            className="flex-row items-center gap-1.5 rounded-full border border-black/10 bg-surface px-3 py-1.5"
          >
            <View
              className={`h-2 w-2 rounded-full ${isConnected ? "bg-online" : "bg-neutral-400"}`}
            />
            <Radio size={13} color="#1c1b18" />
          </Pressable>
        </View>
      </View>

      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        className="flex-1"
      >
        {!isConnected ? (
          <View className="flex-1 items-center justify-center px-6">
            <Card className="w-full max-w-sm">
              <CardHeader>
                <CardTitle>Connect to your Karli Host</CardTitle>
                <CardDescription>
                  Sign in via Supabase Channels to reach your desktop&apos;s Claude Code,
                  Gemini CLI, or Codex subscriptions through an encrypted tunnel — or connect
                  directly over local Wi-Fi.
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-2">
                <Button
                  label="Connect Channel"
                  onPress={() => router.push("/connect")}
                />
              </CardContent>
            </Card>
          </View>
        ) : (
          <FlatList
            data={events}
            keyExtractor={(e) => e.id}
            renderItem={renderEvent}
            contentContainerStyle={{ padding: 16, paddingBottom: 24, flexGrow: 1 }}
            ListHeaderComponent={
              <View className="mb-3 items-center">
                <Badge
                  variant="outline"
                  label={`${activeHostName} · ${mode === "supabase-channel" ? "E2EE Channel" : "Local Wi-Fi"}`}
                />
              </View>
            }
            ListEmptyComponent={
              <View className="my-20 items-center px-6">
                <Text className="text-xl font-medium text-foreground">
                  Hi, I&apos;m Karli.
                </Text>
                <Text className="mt-2 text-center text-sm leading-5 text-muted">
                  Connected to {activeHostName}. Write a message below to run your
                  desktop&apos;s AI agents from your phone.
                </Text>
              </View>
            }
            ListFooterComponent={
              streamingText ? (
                <View className="my-2 self-start max-w-[92%]">
                  <Text className="text-[15px] leading-6 text-foreground">
                    {streamingText}
                  </Text>
                </View>
              ) : undefined
            }
          />
        )}

        {/* Muse-style floating native composer */}
        <View className="border-t border-black/10 bg-background px-4 py-3">
          <View className="flex-row items-end gap-2">
            <Input
              value={draft}
              onChangeText={setDraft}
              placeholder="Write to Karli…"
              multiline
              className="max-h-32 flex-1 rounded-2xl"
              editable={isConnected}
            />
            <Button
              size="icon"
              disabled={!draft.trim() || !isConnected}
              onPress={handleSend}
              accessibilityLabel="Send message"
            >
              <ArrowUp size={18} color="#faf9f6" />
            </Button>
          </View>
        </View>
      </KeyboardAvoidingView>

      <DriverPickerModal
        visible={driverModalOpen}
        activeDriver={activeThread?.activeDriver ?? "direct-api"}
        detectedAgents={detectedAgents}
        onSelect={(driver) => {
          switchDriver(driver).catch(() => undefined);
        }}
        onClose={() => setDriverModalOpen(false)}
      />

      <ArtifactSheet
        artifact={openArtifact}
        onClose={() => setOpenArtifactId(null)}
        onStateChange={(artifactId, uiState) => {
          updateArtifactState(artifactId, uiState).catch(() => undefined);
        }}
        onSendToKarli={(text) => {
          sendPrompt(text).catch(() => undefined);
        }}
      />
    </SafeAreaView>
  );
}
