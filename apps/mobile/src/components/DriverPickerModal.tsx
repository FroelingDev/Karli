import * as React from "react";
import { Modal, Pressable, SafeAreaView, Text, View } from "react-native";
import type { AgentDriverId, DetectedAgent } from "@karli/protocol";
import { Check, X } from "lucide-react-native";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";

const ALL_DRIVERS: Array<{ id: AgentDriverId; label: string; subtitle: string }> = [
  { id: "claude-code", label: "Claude Code", subtitle: "Your local Claude subscription" },
  { id: "gemini-cli", label: "Gemini CLI", subtitle: "Your local Gemini subscription" },
  { id: "codex-cli", label: "Codex CLI", subtitle: "Your local OpenAI Codex subscription" },
  { id: "opencode", label: "OpenCode", subtitle: "Your local OpenCode server & providers" },
  { id: "direct-api", label: "Direct API / Preview", subtitle: "API key or local preview" },
];

export interface DriverPickerModalProps {
  visible: boolean;
  activeDriver: AgentDriverId;
  detectedAgents: DetectedAgent[];
  onSelect: (driver: AgentDriverId) => void;
  onClose: () => void;
}

export function DriverPickerModal({
  visible,
  activeDriver,
  detectedAgents,
  onSelect,
  onClose,
}: DriverPickerModalProps): React.ReactElement {
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView className="flex-1 bg-background">
        <View className="flex-row items-center justify-between border-b border-black/10 px-4 py-3">
          <Text className="text-base font-semibold text-foreground">
            Choose Agent Subscription
          </Text>
          <Button variant="ghost" size="icon" onPress={onClose} accessibilityLabel="Close">
            <X size={18} color="#1c1b18" />
          </Button>
        </View>

        <View className="gap-2.5 p-4">
          {ALL_DRIVERS.map((driver) => {
            const detected = detectedAgents.find((a) => a.driver === driver.id);
            const selected = activeDriver === driver.id;
            return (
              <Pressable
                key={driver.id}
                onPress={() => {
                  onSelect(driver.id);
                  onClose();
                }}
                className="flex-row items-center justify-between rounded-2xl border border-black/10 bg-surface p-4 active:opacity-80"
              >
                <View className="flex-1 gap-1 pr-3">
                  <View className="flex-row items-center gap-2">
                    <Text className="text-sm font-semibold text-foreground">
                      {driver.label}
                    </Text>
                    {detected?.authenticated ? (
                      <Badge variant="success" label="Ready" />
                    ) : null}
                  </View>
                  <Text className="text-xs text-muted">{driver.subtitle}</Text>
                </View>
                {selected ? <Check size={18} color="#2e8b57" /> : null}
              </Pressable>
            );
          })}
        </View>
      </SafeAreaView>
    </Modal>
  );
}
