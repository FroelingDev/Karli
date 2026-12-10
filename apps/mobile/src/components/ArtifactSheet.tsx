import * as React from "react";
import { Modal, SafeAreaView, Text, View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import {
  buildArtifactSrcDoc,
  isArtifactToHostMessage,
} from "@karli/artifacts";
import type { Artifact } from "@karli/protocol";
import { X } from "lucide-react-native";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";

export interface ArtifactSheetProps {
  artifact: Artifact | null;
  onClose: () => void;
  onStateChange: (artifactId: string, uiState: Record<string, unknown>) => void;
  onSendToKarli: (text: string) => void;
}

/**
 * Full-screen native sheet hosting Karli's interactive @karli/artifacts runtime
 * inside react-native-webview with bidirectional state & prompt messaging.
 */
export function ArtifactSheet({
  artifact,
  onClose,
  onStateChange,
  onSendToKarli,
}: ArtifactSheetProps): React.ReactElement {
  const html = React.useMemo(
    () => (artifact && artifact.kind !== "preview-url" ? buildArtifactSrcDoc(artifact) : null),
    [artifact],
  );

  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const parsed = JSON.parse(event.nativeEvent.data);
      if (!isArtifactToHostMessage(parsed) || !artifact) return;
      if (parsed.type === "karli:artifact:state-change") {
        onStateChange(artifact.id, parsed.uiState);
      } else if (parsed.type === "karli:artifact:prompt") {
        onClose();
        onSendToKarli(parsed.text);
      }
    } catch {
      // Ignore non-bridge WebView messages
    }
  };

  return (
    <Modal
      visible={Boolean(artifact)}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView className="flex-1 bg-background">
        <View className="flex-row items-center justify-between border-b border-black/10 px-4 py-3">
          <View className="flex-1 flex-row items-center gap-2">
            <Text className="text-base font-semibold text-foreground" numberOfLines={1}>
              {artifact?.title ?? "Artifact"}
            </Text>
            {artifact ? <Badge label={`v${artifact.version}`} /> : null}
          </View>
          <Button variant="ghost" size="icon" onPress={onClose} accessibilityLabel="Close artifact">
            <X size={18} color="#1c1b18" />
          </Button>
        </View>

        {artifact ? (
          <WebView
            originWhitelist={["*"]}
            source={
              artifact.kind === "preview-url"
                ? { uri: artifact.sourceCode.trim() }
                : { html: html ?? "" }
            }
            javaScriptEnabled
            onMessage={handleMessage}
            style={{ flex: 1, backgroundColor: "#faf9f6" }}
          />
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}
