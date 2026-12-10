import * as React from "react";
import type { Artifact } from "@karli/protocol";
import { Swatches } from "@phosphor-icons/react";
import { KarliMark } from "../KarliMark";
import { PillMenuItem, StudioTitlePill } from "./StudioTitlePill";

export interface DesignSystemStudioProps {
  artifact: Artifact;
  onStateChange: (artifactId: string, uiState: Record<string, unknown>) => void;
  onSendToKarli: (text: string) => void;
}

interface DesignTokens {
  name: string;
  accent: string;
  bg: string;
  surface: string;
  text: string;
  radius: number;
  mode: "dark" | "light";
  font: string;
}

const DEFAULT_TOKENS: DesignTokens = {
  name: "Workspace Design System",
  accent: "#0e9f84",
  bg: "#111215",
  surface: "#1b1d22",
  text: "#f3f4f6",
  radius: 12,
  mode: "dark",
  font: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif',
};

/**
 * Native React Design System Token Studio saved as a reusable Karli Artifact.
 * Any Design or Data artifact referencing this design system inherits these live tokens.
 */
export function DesignSystemStudio({
  artifact,
  onStateChange,
  onSendToKarli,
}: DesignSystemStudioProps): React.ReactElement {
  const savedTokens =
    typeof artifact.uiState?.tokens === "object" &&
    artifact.uiState.tokens !== null
      ? (artifact.uiState.tokens as Partial<DesignTokens>)
      : {};
  const tokens: DesignTokens = {
    ...DEFAULT_TOKENS,
    name: artifact.title || DEFAULT_TOKENS.name,
    ...savedTokens,
  };

  const updateTokens = (patch: Partial<DesignTokens>) => {
    onStateChange(artifact.id, {
      ...artifact.uiState,
      tokens: { ...tokens, ...patch },
    });
  };

  return (
    <div className="karli-native-studio karli-ds-studio">
      <StudioTitlePill
        icon={<Swatches size={16} weight="duotone" color="#c2410c" />}
        title={tokens.name || artifact.title || "Design system"}
        menu={(close) => (
          <PillMenuItem
            icon={<KarliMark size={15} />}
            onSelect={() => {
              close();
              onSendToKarli(
                `Expand design system "${tokens.name}" (accent ${tokens.accent}, radius ${tokens.radius}px, ${tokens.mode} mode) with typography & component rules.`,
              );
            }}
          >
            Ask Karli to expand it
          </PillMenuItem>
        )}
      />
      <div className="karli-data-studio-scroll">
        <div className="karli-data-studio-inner">
          <div className="karli-data-studio-head">
            <div>
              <span className="karli-ds-badge">REUSABLE DESIGN SYSTEM</span>
              <h2>{tokens.name}</h2>
            </div>
          </div>

          <div className="karli-ds-grid">
            <div className="karli-ds-card">
              <h3>Color Palette</h3>
              <label className="karli-ds-row">
                <span>Primary Accent</span>
                <input
                  type="color"
                  value={tokens.accent}
                  onChange={(e) => updateTokens({ accent: e.target.value })}
                />
              </label>
              <label className="karli-ds-row">
                <span>Canvas Background</span>
                <input
                  type="color"
                  value={tokens.bg}
                  onChange={(e) => updateTokens({ bg: e.target.value })}
                />
              </label>
              <label className="karli-ds-row">
                <span>Elevated Surface</span>
                <input
                  type="color"
                  value={tokens.surface}
                  onChange={(e) => updateTokens({ surface: e.target.value })}
                />
              </label>
              <label className="karli-ds-row">
                <span>Primary Ink</span>
                <input
                  type="color"
                  value={tokens.text}
                  onChange={(e) => updateTokens({ text: e.target.value })}
                />
              </label>
            </div>

            <div className="karli-ds-card">
              <h3>Shape &amp; Typography</h3>
              <label className="karli-ds-row">
                <span>Corner Radius ({tokens.radius}px)</span>
                <input
                  type="range"
                  min={2}
                  max={24}
                  value={tokens.radius}
                  onChange={(e) =>
                    updateTokens({ radius: Number(e.target.value) })
                  }
                />
              </label>
              <label className="karli-ds-row">
                <span>Surface Mode</span>
                <select
                  value={tokens.mode}
                  onChange={(e) => {
                    const isLight = e.target.value === "light";
                    updateTokens({
                      mode: isLight ? "light" : "dark",
                      bg: isLight ? "#f7f8fa" : "#111215",
                      surface: isLight ? "#ffffff" : "#1b1d22",
                      text: isLight ? "#14161a" : "#f3f4f6",
                    });
                  }}
                >
                  <option value="dark">Obsidian Dark</option>
                  <option value="light">Porcelain Light</option>
                </select>
              </label>
              <label className="karli-ds-row">
                <span>Font Stack</span>
                <select
                  value={tokens.font}
                  onChange={(e) => updateTokens({ font: e.target.value })}
                >
                  <option value='-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif'>
                    SF Pro / Inter
                  </option>
                  <option value='Georgia, "New York", serif'>
                    Editorial Serif
                  </option>
                  <option value='"SF Mono", "JetBrains Mono", ui-monospace, monospace'>
                    Technical Mono
                  </option>
                </select>
              </label>
            </div>
          </div>

          <div
            className="karli-ds-specimen"
            style={{
              background: tokens.bg,
              color: tokens.text,
              borderRadius: tokens.radius,
              fontFamily: tokens.font,
            }}
          >
            <span
              style={{
                color: tokens.accent,
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: "0.08em",
              }}
            >
              LIVE COMPONENT SPECIMENS
            </span>
            <h3 style={{ margin: "6px 0", fontSize: 22 }}>
              Consistent UI tokens across your team
            </h3>
            <p style={{ margin: "0 0 14px", opacity: 0.72, fontSize: 14 }}>
              Pick this Design System in any Design or Data chat to style new
              screens &amp; charts automatically.
            </p>
            <div
              style={{
                display: "flex",
                gap: 10,
                flexWrap: "wrap",
                alignItems: "center",
              }}
            >
              <button
                type="button"
                style={{
                  padding: "8px 14px",
                  borderRadius: tokens.radius * 0.75,
                  border: "none",
                  background: tokens.accent,
                  color: "#fff",
                  fontWeight: 600,
                  fontSize: 13,
                }}
              >
                Primary Button
              </button>
              <button
                type="button"
                style={{
                  padding: "8px 14px",
                  borderRadius: tokens.radius * 0.75,
                  border: "1px solid rgba(148,163,184,0.3)",
                  background: tokens.surface,
                  color: tokens.text,
                  fontWeight: 550,
                  fontSize: 13,
                }}
              >
                Secondary
              </button>
              <span
                style={{
                  padding: "4px 10px",
                  borderRadius: 999,
                  background: `${tokens.accent}24`,
                  color: tokens.accent,
                  fontSize: 12,
                  fontWeight: 600,
                }}
              >
                Active Token
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
