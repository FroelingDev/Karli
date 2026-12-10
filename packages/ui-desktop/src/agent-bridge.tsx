import * as React from "react";
import { createAgent } from "@ui-sdk/react/agent";

export type KarliAgentBridge = ReturnType<typeof createAgent>;
export type KarliAgentOptions = Parameters<typeof createAgent>[0];

const KarliAgentContext = React.createContext<KarliAgentBridge | null>(null);

export interface KarliAgentBridgeProviderProps {
  options?: KarliAgentOptions;
  children: React.ReactNode;
}

/**
 * Initializes the ui-sdk Agent Bridge once for Karli Desktop / Artifact sandboxes,
 * enabling Karli to inspect component snapshots and call actions directly.
 */
export function KarliAgentBridgeProvider({
  options,
  children,
}: KarliAgentBridgeProviderProps): React.ReactElement {
  const [agent] = React.useState<KarliAgentBridge>(() => createAgent(options));

  return (
    <KarliAgentContext value={agent}>
      {children}
    </KarliAgentContext>
  );
}

export function useKarliAgent(): KarliAgentBridge {
  const agent = React.useContext(KarliAgentContext);
  if (!agent) {
    throw new Error("useKarliAgent must be used inside <KarliAgentBridgeProvider>");
  }
  return agent;
}
