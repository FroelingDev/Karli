import * as React from "react";
import {
  KarliArtifactFrame,
  type KarliArtifactFrameHandle,
} from "@karli/artifacts";
import type { Artifact } from "@karli/protocol";
import { Button } from "@ui-sdk/react/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import {
  ArtifactGlassIcon,
  CloseGlassIcon,
  CodeGlassIcon,
  DropdownGlassIcon,
  PreviewGlassIcon,
} from "./GlassIcons.js";

export interface ArtifactPaneProps {
  artifact: Artifact;
  fetchVersions: (artifactId: string) => Promise<Artifact[]>;
  onStateChange: (artifactId: string, uiState: Record<string, unknown>) => void;
  onSendToKarli: (artifactId: string, text: string) => void;
  onClose: () => void;
}

/**
 * Interactive Artifact split pane built with @ui-sdk/react Tabs & Select,
 * Liquid Glass buttons, and RuneIcons glass icons.
 */
export function ArtifactPane({
  artifact,
  fetchVersions,
  onStateChange,
  onSendToKarli,
  onClose,
}: ArtifactPaneProps): React.ReactElement {
  const frameRef = React.useRef<KarliArtifactFrameHandle>(null);
  const [versions, setVersions] = React.useState<Artifact[]>([artifact]);
  const [selectedVersion, setSelectedVersion] = React.useState<number>(artifact.version);

  React.useEffect(() => {
    setSelectedVersion(artifact.version);
    let cancelled = false;
    fetchVersions(artifact.id)
      .then((list) => {
        if (!cancelled && list.length > 0) {
          setVersions(list);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [artifact.id, artifact.version, fetchVersions]);

  const activeArtifact =
    versions.find((v) => v.version === selectedVersion) ?? artifact;

  const versionItems = React.useMemo(
    () =>
      versions.map((v) => ({
        value: String(v.version),
        label: `v${v.version}`,
      })),
    [versions],
  );

  return (
    <section className="karli-artifact-pane" aria-label={`Artifact: ${artifact.title}`}>
      <header className="karli-artifact-header">
        <div className="karli-artifact-title-group">
          <ArtifactGlassIcon size={17} />
          <span className="karli-artifact-title">{activeArtifact.title}</span>
          <span className="karli-artifact-kind">{activeArtifact.kind}</span>
        </div>

        <div className="karli-artifact-controls">
          {versions.length > 1 ? (
            <Select
              items={versionItems}
              value={String(selectedVersion)}
              onValueChange={(val) => {
                if (typeof val === "string") {
                  setSelectedVersion(Number(val));
                }
              }}
            >
              <SelectTrigger
                aria-label="Artifact version"
                className="karli-glass-btn karli-glass-pill karli-select-trigger"
              >
                <SelectValue />
                <DropdownGlassIcon size={12} />
              </SelectTrigger>
              <SelectContent className="karli-select-content">
                {versionItems.map((item) => (
                  <SelectItem
                    key={item.value}
                    value={item.value}
                    className="karli-select-item"
                  >
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <span className="karli-artifact-version-badge">v{activeArtifact.version}</span>
          )}

          <Button
            aria-label="Close artifact pane"
            className="karli-glass-icon-btn"
            onClick={onClose}
          >
            <CloseGlassIcon size={16} />
          </Button>
        </div>
      </header>

      <Tabs defaultValue="preview" className="karli-artifact-tabs">
        <TabsList aria-label="Artifact view mode" className="karli-artifact-tablist">
          <TabsTab value="preview" className="karli-artifact-tab">
            <PreviewGlassIcon size={15} />
            <span>Preview</span>
          </TabsTab>
          <TabsTab value="code" className="karli-artifact-tab">
            <CodeGlassIcon size={15} />
            <span>Source</span>
          </TabsTab>
        </TabsList>

        <TabsPanel value="preview" className="karli-artifact-panel">
          <KarliArtifactFrame
            ref={frameRef}
            artifact={activeArtifact}
            onStateChange={onStateChange}
            onSendToKarli={onSendToKarli}
          />
        </TabsPanel>

        <TabsPanel value="code" className="karli-artifact-panel karli-artifact-code-panel">
          <pre className="karli-artifact-source">
            <code>{activeArtifact.sourceCode}</code>
          </pre>
        </TabsPanel>
      </Tabs>
    </section>
  );
}
