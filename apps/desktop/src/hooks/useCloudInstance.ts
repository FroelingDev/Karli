import * as React from "react";

export interface KarliRuntimeConfig {
  cloudEnabled?: boolean;
  supabaseUrl?: string | null;
  supabaseAnonKey?: string | null;
  cloudUrl?: string | null;
  defaultDaemonUrl?: string | null;
}

declare global {
  interface Window {
    __KARLI_RUNTIME_CONFIG__?: KarliRuntimeConfig;
  }
}

export interface CloudInstanceInfo {
  id: string;
  provider: "railway";
  daemonUrl: string;
  daemonToken: string;
  status: "provisioning" | "ready" | "error" | "stopped";
  errorMessage: string | null;
  railwayServiceId: string;
  hasPersistentVolume: boolean;
  createdAt: string;
  updatedAt: string;
}

export type CloudProvisionState = "idle" | "checking" | "provisioning" | "ready" | "error";

export function resolveKarliCloudUrl(): string | null {
  const envUrl = import.meta.env.VITE_KARLI_CLOUD_URL?.trim();
  if (envUrl) return envUrl.replace(/\/+$/, "");

  if (typeof window !== "undefined") {
    const runtime = window.__KARLI_RUNTIME_CONFIG__;
    if (runtime?.cloudUrl?.trim()) {
      return runtime.cloudUrl.trim().replace(/\/+$/, "");
    }
    if (runtime?.cloudEnabled) {
      return window.location.origin.replace(/\/+$/, "");
    }
  }
  return null;
}

export interface UseCloudInstanceOptions {
  enabled: boolean;
  accessToken: string | null;
  onInstanceReady?: (instance: CloudInstanceInfo) => void;
}

export interface UseCloudInstanceResult {
  cloudBaseUrl: string | null;
  status: CloudProvisionState;
  instance: CloudInstanceInfo | null;
  error: string | null;
  retry: () => void;
}

/**
 * Automatically fetches or provisions the signed-in user's dedicated Railway
 * `@karli/daemon` container from the Karli Cloud control plane (`apps/cloud`),
 * polling until `/health` passes and then invoking `onInstanceReady`.
 */
export function useCloudInstance({
  enabled,
  accessToken,
  onInstanceReady,
}: UseCloudInstanceOptions): UseCloudInstanceResult {
  const cloudBaseUrl = React.useMemo(() => resolveKarliCloudUrl(), []);
  const [status, setStatus] = React.useState<CloudProvisionState>("idle");
  const [instance, setInstance] = React.useState<CloudInstanceInfo | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [attempt, setAttempt] = React.useState(0);

  const onReadyRef = React.useRef(onInstanceReady);
  onReadyRef.current = onInstanceReady;

  const lastNotifiedKeyRef = React.useRef<string | null>(null);

  const retry = React.useCallback(() => {
    setError(null);
    setAttempt((n) => n + 1);
  }, []);

  React.useEffect(() => {
    if (!enabled || !accessToken || !cloudBaseUrl) {
      setStatus("idle");
      setError(null);
      return;
    }

    let cancelled = false;
    let pollTimer: number | null = null;
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    };

    const notifyIfReady = (inst: CloudInstanceInfo) => {
      const key = `${inst.daemonUrl}::${inst.daemonToken}`;
      if (lastNotifiedKeyRef.current !== key) {
        lastNotifiedKeyRef.current = key;
        onReadyRef.current?.(inst);
      }
    };

    const pollUntilReady = async (pollsLeft: number) => {
      if (cancelled) return;
      try {
        const resp = await fetch(`${cloudBaseUrl}/api/cloud/instance`, { headers });
        if (!resp.ok) {
          const data = (await resp.json().catch(() => ({}))) as { error?: string };
          throw new Error(data.error || `Cloud status check failed (${resp.status})`);
        }
        const data = (await resp.json()) as { instance: CloudInstanceInfo | null };
        if (cancelled) return;

        const inst = data.instance;
        if (!inst) {
          setStatus("error");
          setError("Cloud server record was not found. Click Retry to provision again.");
          return;
        }
        setInstance(inst);

        if (inst.status === "ready") {
          setStatus("ready");
          setError(null);
          notifyIfReady(inst);
          return;
        }

        if (inst.status === "error") {
          setStatus("error");
          setError(inst.errorMessage || "Failed to start your Railway server.");
          return;
        }

        if (pollsLeft <= 0) {
          // Even if health probe timed out, allow user to connect or retry
          setStatus("error");
          setError(
            "Your Railway container is taking longer than expected to finish building. Click Retry to check again.",
          );
          return;
        }

        setStatus("provisioning");
        pollTimer = window.setTimeout(() => {
          void pollUntilReady(pollsLeft - 1);
        }, 4_000);
      } catch (err) {
        if (cancelled) return;
        setStatus("error");
        setError(err instanceof Error ? err.message : String(err));
      }
    };

    const bootstrap = async () => {
      setStatus("checking");
      setError(null);
      try {
        const getResp = await fetch(`${cloudBaseUrl}/api/cloud/instance`, { headers });
        if (getResp.status === 503) {
          // Server is running in web-only mode without Railway provisioning configured
          if (!cancelled) setStatus("idle");
          return;
        }
        if (!getResp.ok) {
          const data = (await getResp.json().catch(() => ({}))) as { error?: string };
          throw new Error(data.error || `Unable to reach Karli Cloud (${getResp.status})`);
        }
        const getData = (await getResp.json()) as { instance: CloudInstanceInfo | null };
        if (cancelled) return;

        let current = getData.instance;
        if (!current || current.status === "error" || current.status === "stopped") {
          setStatus("provisioning");
          const provResp = await fetch(`${cloudBaseUrl}/api/cloud/provision`, {
            method: "POST",
            headers,
          });
          if (!provResp.ok) {
            const data = (await provResp.json().catch(() => ({}))) as { error?: string };
            throw new Error(data.error || `Failed to provision server (${provResp.status})`);
          }
          const provData = (await provResp.json()) as { instance: CloudInstanceInfo };
          if (cancelled) return;
          current = provData.instance;
        }

        setInstance(current);
        if (current.status === "ready") {
          setStatus("ready");
          notifyIfReady(current);
          return;
        }

        setStatus("provisioning");
        pollTimer = window.setTimeout(() => {
          void pollUntilReady(45);
        }, 4_000);
      } catch (err) {
        if (cancelled) return;
        setStatus("error");
        setError(err instanceof Error ? err.message : String(err));
      }
    };

    void bootstrap();

    return () => {
      cancelled = true;
      if (pollTimer !== null) {
        window.clearTimeout(pollTimer);
      }
    };
  }, [enabled, accessToken, cloudBaseUrl, attempt]);

  return {
    cloudBaseUrl,
    status,
    instance,
    error,
    retry,
  };
}
