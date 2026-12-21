import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { RailwayProvisioningClient } from "../railway-client.js";
import { createKarliCloudServer } from "../server.js";
import type {
  AuthenticatedSupabaseUser,
  CloudInstanceRecord,
  CloudInstanceStatus,
  CloudInstanceStore,
} from "../supabase-store.js";

class InMemoryCloudInstanceStore implements CloudInstanceStore {
  private readonly rows = new Map<string, CloudInstanceRecord>();
  private readonly tokens = new Map<string, AuthenticatedSupabaseUser>();

  registerToken(token: string, user: AuthenticatedSupabaseUser) {
    this.tokens.set(token, user);
  }

  async verifyUserToken(accessToken: string): Promise<AuthenticatedSupabaseUser | null> {
    return this.tokens.get(accessToken) ?? null;
  }

  async getByUserId(userId: string): Promise<CloudInstanceRecord | null> {
    return this.rows.get(userId) ?? null;
  }

  async upsertInstance(input: {
    user_id: string;
    railway_project_id: string;
    railway_environment_id: string;
    railway_service_id: string;
    railway_volume_id: string | null;
    daemon_url: string;
    daemon_token: string;
    status: CloudInstanceStatus;
    error_message?: string | null;
  }): Promise<CloudInstanceRecord> {
    const now = new Date().toISOString();
    const record: CloudInstanceRecord = {
      id: `inst-${input.user_id}`,
      user_id: input.user_id,
      provider: "railway",
      railway_project_id: input.railway_project_id,
      railway_environment_id: input.railway_environment_id,
      railway_service_id: input.railway_service_id,
      railway_volume_id: input.railway_volume_id,
      daemon_url: input.daemon_url,
      daemon_token: input.daemon_token,
      status: input.status,
      error_message: input.error_message ?? null,
      created_at: this.rows.get(input.user_id)?.created_at ?? now,
      updated_at: now,
    };
    this.rows.set(input.user_id, record);
    return record;
  }

  async updateStatus(
    userId: string,
    status: CloudInstanceStatus,
    errorMessage: string | null = null,
  ): Promise<CloudInstanceRecord | null> {
    const existing = this.rows.get(userId);
    if (!existing) return null;
    const updated: CloudInstanceRecord = {
      ...existing,
      status,
      error_message: errorMessage,
      updated_at: new Date().toISOString(),
    };
    this.rows.set(userId, updated);
    return updated;
  }

  async deleteByUserId(userId: string): Promise<void> {
    this.rows.delete(userId);
  }
}

describe("RailwayProvisioningClient", () => {
  it("provisions service, healthcheck, volume, JSON variable map, domain, and deploy in order", async () => {
    const calls: Array<{ query: string; variables: Record<string, unknown> }> = [];

    const fakeFetch: typeof fetch = async (_url, init) => {
      const payload = JSON.parse(String(init?.body ?? "{}")) as {
        query: string;
        variables: Record<string, unknown>;
      };
      calls.push(payload);

      if (payload.query.includes("serviceCreate")) {
        return new Response(
          JSON.stringify({
            data: { serviceCreate: { id: "svc_123", name: "karli-user-user123456" } },
          }),
          { status: 200 },
        );
      }
      if (payload.query.includes("serviceInstanceUpdate")) {
        return new Response(JSON.stringify({ data: { serviceInstanceUpdate: true } }), {
          status: 200,
        });
      }
      if (payload.query.includes("volumeCreate")) {
        return new Response(
          JSON.stringify({ data: { volumeCreate: { id: "vol_456" } } }),
          { status: 200 },
        );
      }
      if (payload.query.includes("variableCollectionUpsert")) {
        return new Response(
          JSON.stringify({ data: { variableCollectionUpsert: true } }),
          { status: 200 },
        );
      }
      if (payload.query.includes("serviceDomainCreate")) {
        return new Response(
          JSON.stringify({
            data: {
              serviceDomainCreate: {
                id: "dom_789",
                domain: "karli-user-user123456.up.railway.app",
              },
            },
          }),
          { status: 200 },
        );
      }
      if (payload.query.includes("serviceInstanceDeployV2")) {
        return new Response(
          JSON.stringify({ data: { serviceInstanceDeployV2: "dep_999" } }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected GraphQL query: ${payload.query}`);
    };

    const client = new RailwayProvisioningClient({
      apiToken: "rw_test_token",
      projectId: "proj_1",
      environmentId: "env_1",
      daemonRepo: "FroelingDev/Karli",
      daemonBranch: "main",
      fetchImpl: fakeFetch,
    });

    const result = await client.provisionUserDaemon({
      userId: "user-1234567890",
      daemonToken: "secret-daemon-token",
      extraEnv: { ANTHROPIC_API_KEY: "sk-ant-test" },
    });

    expect(result).toEqual({
      serviceId: "svc_123",
      serviceName: "karli-user-user123456",
      volumeId: "vol_456",
      domain: "karli-user-user123456.up.railway.app",
      daemonUrl: "https://karli-user-user123456.up.railway.app",
    });

    expect(calls).toHaveLength(6);
    expect(calls[0]?.query).toContain("serviceCreate");
    expect(calls[1]?.query).toContain("serviceInstanceUpdate");
    expect(calls[2]?.query).toContain("volumeCreate");
    expect(calls[3]?.query).toContain("variableCollectionUpsert");
    expect(calls[4]?.query).toContain("serviceDomainCreate");
    expect(calls[5]?.query).toContain("serviceInstanceDeployV2");

    // Verify variableCollectionUpsert sends a Record<string, string> JSON map
    const varInput = (calls[3]?.variables as { input: { variables: Record<string, string> } })
      .input;
    expect(varInput.variables).toMatchObject({
      KARLI_HOST: "0.0.0.0",
      KARLI_PORT: "4821",
      PORT: "4821",
      KARLI_DATA_DIR: "/data",
      KARLI_DAEMON_TOKEN: "secret-daemon-token",
      ANTHROPIC_API_KEY: "sk-ant-test",
    });
  });

  it("gracefully falls back when Railway volume creation fails", async () => {
    const fakeFetch: typeof fetch = async (_url, init) => {
      const payload = JSON.parse(String(init?.body ?? "{}")) as { query: string };
      if (payload.query.includes("serviceCreate")) {
        return new Response(
          JSON.stringify({ data: { serviceCreate: { id: "svc_novol", name: "karli-user-abc" } } }),
        );
      }
      if (payload.query.includes("serviceInstanceUpdate")) {
        return new Response(JSON.stringify({ data: { serviceInstanceUpdate: true } }));
      }
      if (payload.query.includes("volumeCreate")) {
        return new Response(
          JSON.stringify({ errors: [{ message: "Volume limit reached" }] }),
        );
      }
      if (payload.query.includes("variableCollectionUpsert")) {
        return new Response(JSON.stringify({ data: { variableCollectionUpsert: true } }));
      }
      if (payload.query.includes("serviceDomainCreate")) {
        return new Response(
          JSON.stringify({
            data: { serviceDomainCreate: { id: "dom_1", domain: "karli-novol.up.railway.app" } },
          }),
        );
      }
      return new Response(JSON.stringify({ data: { serviceInstanceDeployV2: "dep_1" } }));
    };

    const client = new RailwayProvisioningClient({
      apiToken: "rw_test_token",
      projectId: "proj_1",
      environmentId: "env_1",
      daemonImage: "ghcr.io/froelingdev/karli-daemon:latest",
      fetchImpl: fakeFetch,
    });

    const result = await client.provisionUserDaemon({
      userId: "abc",
      daemonToken: "tok",
    });

    expect(result.volumeId).toBeNull();
    expect(result.daemonUrl).toBe("https://karli-novol.up.railway.app");
  });
});

describe("createKarliCloudServer", () => {
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      await fn?.();
    }
  });

  async function startTestServer(options?: { healthy?: () => boolean; withStatic?: boolean }) {
    const store = new InMemoryCloudInstanceStore();
    store.registerToken("valid-jwt", { id: "user-abc-123", email: "user@karli.dev" });

    let provisionCalls = 0;
    const deletedServices: string[] = [];
    let isHealthy = options?.healthy ?? (() => false);

    let webDistDir: string | undefined;
    if (options?.withStatic) {
      webDistDir = mkdtempSync(path.join(tmpdir(), "karli-cloud-web-"));
      writeFileSync(
        path.join(webDistDir, "index.html"),
        "<!doctype html><html><head><title>Karli</title></head><body><div id='root'></div></body></html>",
      );
      cleanups.push(() => rmSync(webDistDir!, { recursive: true, force: true }));
    }

    const server = createKarliCloudServer({
      store,
      railway: {
        provisionUserDaemon: async ({ userId }) => {
          provisionCalls += 1;
          return {
            serviceId: `svc_${provisionCalls}`,
            serviceName: `karli-user-${userId.slice(0, 6)}`,
            volumeId: `vol_${provisionCalls}`,
            domain: `karli-${provisionCalls}.up.railway.app`,
            daemonUrl: `https://karli-${provisionCalls}.up.railway.app`,
          };
        },
        deleteService: async (serviceId) => {
          deletedServices.push(serviceId);
        },
      },
      railwayProjectId: "proj_cloud",
      railwayEnvironmentId: "env_prod",
      supabaseUrl: "https://example.supabase.co",
      supabaseAnonKey: "anon-key-123",
      webDistDir,
      healthProbe: async () => isHealthy(),
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    cleanups.push(
      () =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
        }),
    );

    return {
      baseUrl: `http://127.0.0.1:${port}`,
      getProvisionCalls: () => provisionCalls,
      deletedServices,
      setHealthy: (val: boolean) => {
        isHealthy = () => val;
      },
    };
  }

  it("exposes /health, /api/cloud/config, and injects runtime config into index.html", async () => {
    const ctx = await startTestServer({ withStatic: true });

    const healthResp = await fetch(`${ctx.baseUrl}/health`);
    expect(healthResp.status).toBe(200);
    expect(await healthResp.json()).toMatchObject({
      ok: true,
      service: "karli-cloud",
      provider: "railway",
      cloudProvisioningReady: true,
      servingWebApp: true,
    });

    const cfgResp = await fetch(`${ctx.baseUrl}/api/cloud/config`);
    expect(await cfgResp.json()).toEqual({
      cloudEnabled: true,
      supabaseUrl: "https://example.supabase.co",
      supabaseAnonKey: "anon-key-123",
    });

    const htmlResp = await fetch(`${ctx.baseUrl}/`);
    expect(htmlResp.status).toBe(200);
    const html = await htmlResp.text();
    expect(html).toContain("window.__KARLI_RUNTIME_CONFIG__=");
    expect(html).toContain("https://example.supabase.co");
  });

  it("rejects unauthenticated requests with 401", async () => {
    const ctx = await startTestServer();
    const resp = await fetch(`${ctx.baseUrl}/api/cloud/instance`);
    expect(resp.status).toBe(401);

    const badResp = await fetch(`${ctx.baseUrl}/api/cloud/provision`, {
      method: "POST",
      headers: { Authorization: "Bearer invalid" },
    });
    expect(badResp.status).toBe(401);
  });

  it("idempotently provisions, promotes provisioning -> ready on health, and deletes cleanly", async () => {
    const ctx = await startTestServer({ healthy: () => false });
    const authHeaders = { Authorization: "Bearer valid-jwt" };

    // Initially null
    const emptyResp = await fetch(`${ctx.baseUrl}/api/cloud/instance`, { headers: authHeaders });
    expect(await emptyResp.json()).toEqual({ instance: null });

    // First provision creates a Railway service in provisioning status
    const p1Resp = await fetch(`${ctx.baseUrl}/api/cloud/provision`, {
      method: "POST",
      headers: authHeaders,
    });
    expect(p1Resp.status).toBe(200);
    const p1 = (await p1Resp.json()) as {
      instance: { daemonUrl: string; daemonToken: string; status: string; railwayServiceId: string };
    };
    expect(p1.instance.status).toBe("provisioning");
    expect(p1.instance.daemonUrl).toBe("https://karli-1.up.railway.app");
    expect(p1.instance.daemonToken).toHaveLength(64);
    expect(ctx.getProvisionCalls()).toBe(1);

    // Second provision is idempotent (no duplicate Railway service)
    const p2Resp = await fetch(`${ctx.baseUrl}/api/cloud/provision`, {
      method: "POST",
      headers: authHeaders,
    });
    const p2 = (await p2Resp.json()) as { instance: { daemonToken: string } };
    expect(p2.instance.daemonToken).toBe(p1.instance.daemonToken);
    expect(ctx.getProvisionCalls()).toBe(1);

    // Once container passes /health, GET promotes status to ready
    ctx.setHealthy(true);
    const readyResp = await fetch(`${ctx.baseUrl}/api/cloud/instance`, { headers: authHeaders });
    const ready = (await readyResp.json()) as { instance: { status: string } };
    expect(ready.instance.status).toBe("ready");

    // DELETE tears down the Railway service & DB row
    const delResp = await fetch(`${ctx.baseUrl}/api/cloud/instance`, {
      method: "DELETE",
      headers: authHeaders,
    });
    expect(await delResp.json()).toEqual({ deleted: true });
    expect(ctx.deletedServices).toEqual(["svc_1"]);

    const afterDel = await fetch(`${ctx.baseUrl}/api/cloud/instance`, { headers: authHeaders });
    expect(await afterDel.json()).toEqual({ instance: null });
  });

  it("serves video assets with video/mp4 MIME type, Range support, and optional defaultDaemonUrl", async () => {
    const webDistDir = mkdtempSync(path.join(tmpdir(), "karli-cloud-media-"));
    writeFileSync(
      path.join(webDistDir, "index.html"),
      "<!doctype html><html><head></head><body>ok</body></html>",
    );
    writeFileSync(path.join(webDistDir, "clip.mp4"), Buffer.from("0123456789abcdef"));
    cleanups.push(() => rmSync(webDistDir, { recursive: true, force: true }));

    const server = createKarliCloudServer({
      store: null,
      railway: null,
      railwayProjectId: "",
      railwayEnvironmentId: "",
      defaultDaemonUrl: "https://karli-daemon.up.railway.app/",
      webDistDir,
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    cleanups.push(
      () =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
        }),
    );

    const baseUrl = `http://127.0.0.1:${port}`;
    const cfgResp = await fetch(`${baseUrl}/api/cloud/config`);
    expect(await cfgResp.json()).toEqual({
      cloudEnabled: false,
      supabaseUrl: null,
      supabaseAnonKey: null,
      defaultDaemonUrl: "https://karli-daemon.up.railway.app",
    });

    const rangeResp = await fetch(`${baseUrl}/clip.mp4`, {
      headers: { Range: "bytes=0-3" },
    });
    expect(rangeResp.status).toBe(206);
    expect(rangeResp.headers.get("content-type")).toBe("video/mp4");
    expect(rangeResp.headers.get("content-range")).toBe("bytes 0-3/16");
    expect(await rangeResp.text()).toBe("0123");
  });
});
