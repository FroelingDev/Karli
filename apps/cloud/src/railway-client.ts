const RAILWAY_GRAPHQL_URL = "https://backboard.railway.com/graphql/v2";

export interface RailwayClientConfig {
  apiToken: string;
  projectId: string;
  environmentId: string;
  /** Prebuilt Docker image for per-user daemons (e.g. ghcr.io/froelingdev/karli-daemon:latest). */
  daemonImage?: string;
  /** GitHub repo slug fallback (e.g. FroelingDev/Karli) when deploying from source via Dockerfile. */
  daemonRepo?: string;
  /** Branch name when deploying from GitHub repo (defaults to main). */
  daemonBranch?: string;
  /** Dockerfile path inside repo (defaults to infra/daemon/Dockerfile). */
  daemonDockerfilePath?: string;
  /** Optional custom GraphQL endpoint (useful for tests). */
  endpoint?: string;
  /** Optional custom fetch implementation. */
  fetchImpl?: typeof fetch;
}

export interface ProvisionedRailwayService {
  serviceId: string;
  serviceName: string;
  volumeId: string | null;
  domain: string;
  daemonUrl: string;
}

interface GraphQLResponse<T> {
  data?: T;
  errors?: Array<{ message?: string }>;
}

/**
 * Minimal, strictly typed client for Railway's Public GraphQL API (v2).
 * Provisions one isolated `@karli/daemon` service + persistent `/data` volume
 * + automatic HTTPS/WSS `*.up.railway.app` domain per Karli Cloud user.
 */
export class RailwayProvisioningClient {
  private readonly cfg: RailwayClientConfig;
  private readonly endpoint: string;
  private readonly fetchImpl: typeof fetch;

  constructor(cfg: RailwayClientConfig) {
    this.cfg = cfg;
    this.endpoint = cfg.endpoint ?? RAILWAY_GRAPHQL_URL;
    this.fetchImpl = cfg.fetchImpl ?? fetch;
  }

  private async gql<T>(
    query: string,
    variables: Record<string, unknown>,
  ): Promise<T> {
    const resp = await this.fetchImpl(this.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.cfg.apiToken}`,
      },
      body: JSON.stringify({ query, variables }),
    });

    if (!resp.ok) {
      const body = await resp.text().catch(() => "");
      throw new Error(`Railway GraphQL HTTP ${resp.status}: ${body.slice(0, 300)}`);
    }

    const parsed = (await resp.json()) as GraphQLResponse<T>;
    if (parsed.errors && parsed.errors.length > 0) {
      const msg = parsed.errors.map((e) => e.message || "Unknown GraphQL error").join("; ");
      throw new Error(`Railway GraphQL error: ${msg}`);
    }
    if (!parsed.data) {
      throw new Error("Railway GraphQL returned empty data");
    }
    return parsed.data;
  }

  async createService(name: string): Promise<{ id: string; name: string }> {
    const source = this.cfg.daemonImage
      ? { image: this.cfg.daemonImage }
      : this.cfg.daemonRepo
        ? { repo: this.cfg.daemonRepo }
        : undefined;

    if (!source) {
      throw new Error(
        "Set either KARLI_RAILWAY_DAEMON_IMAGE or KARLI_RAILWAY_DAEMON_REPO to provision daemons on Railway.",
      );
    }

    const data = await this.gql<{
      serviceCreate: { id: string; name: string };
    }>(
      `mutation serviceCreate($input: ServiceCreateInput!) {
        serviceCreate(input: $input) {
          id
          name
        }
      }`,
      {
        input: {
          projectId: this.cfg.projectId,
          environmentId: this.cfg.environmentId,
          name,
          source,
          ...(this.cfg.daemonRepo && !this.cfg.daemonImage && this.cfg.daemonBranch
            ? { branch: this.cfg.daemonBranch }
            : {}),
        },
      },
    );

    return data.serviceCreate;
  }

  async configureServiceInstance(serviceId: string): Promise<void> {
    const dockerfilePath =
      this.cfg.daemonDockerfilePath ?? "infra/daemon/Dockerfile";
    await this.gql<{ serviceInstanceUpdate: boolean }>(
      `mutation serviceInstanceUpdate($serviceId: String!, $environmentId: String!, $input: ServiceInstanceUpdateInput!) {
        serviceInstanceUpdate(serviceId: $serviceId, environmentId: $environmentId, input: $input)
      }`,
      {
        serviceId,
        environmentId: this.cfg.environmentId,
        input: {
          healthcheckPath: "/health",
          healthcheckTimeout: 60,
          restartPolicyType: "ON_FAILURE",
          restartPolicyMaxRetries: 10,
          ...(this.cfg.daemonRepo && !this.cfg.daemonImage
            ? { dockerfilePath }
            : {}),
        },
      },
    );
  }

  async createVolume(serviceId: string, mountPath = "/data"): Promise<string> {
    const data = await this.gql<{
      volumeCreate: { id: string };
    }>(
      `mutation volumeCreate($input: VolumeCreateInput!) {
        volumeCreate(input: $input) {
          id
        }
      }`,
      {
        input: {
          projectId: this.cfg.projectId,
          environmentId: this.cfg.environmentId,
          serviceId,
          mountPath,
        },
      },
    );
    return data.volumeCreate.id;
  }

  async upsertVariables(
    serviceId: string,
    variables: Record<string, string>,
    skipDeploys = false,
  ): Promise<void> {
    await this.gql<{ variableCollectionUpsert: boolean }>(
      `mutation variableCollectionUpsert($input: VariableCollectionUpsertInput!) {
        variableCollectionUpsert(input: $input)
      }`,
      {
        input: {
          projectId: this.cfg.projectId,
          environmentId: this.cfg.environmentId,
          serviceId,
          variables,
          skipDeploys,
        },
      },
    );
  }

  async createServiceDomain(serviceId: string): Promise<string> {
    const data = await this.gql<{
      serviceDomainCreate: { id: string; domain: string };
    }>(
      `mutation serviceDomainCreate($input: ServiceDomainCreateInput!) {
        serviceDomainCreate(input: $input) {
          id
          domain
        }
      }`,
      {
        input: {
          environmentId: this.cfg.environmentId,
          serviceId,
        },
      },
    );
    return data.serviceDomainCreate.domain;
  }

  async triggerDeploy(serviceId: string): Promise<void> {
    await this.gql<{ serviceInstanceDeployV2: string }>(
      `mutation serviceInstanceDeployV2($serviceId: String!, $environmentId: String!) {
        serviceInstanceDeployV2(serviceId: $serviceId, environmentId: $environmentId)
      }`,
      {
        serviceId,
        environmentId: this.cfg.environmentId,
      },
    );
  }

  async deleteService(serviceId: string): Promise<void> {
    await this.gql<{ serviceDelete: boolean }>(
      `mutation serviceDelete($id: String!) {
        serviceDelete(id: $id)
      }`,
      { id: serviceId },
    );
  }

  /**
   * Provisions a complete per-user Karli Daemon service on Railway:
   * 1. Creates the service
   * 2. Configures `/health` healthcheck & Dockerfile path
   * 3. Attaches persistent `/data` volume
   * 4. Sets per-user env vars (`KARLI_DAEMON_TOKEN`, `KARLI_DATA_DIR`, managed AI keys)
   * 5. Generates public HTTPS/WSS domain
   * 6. Triggers initial deployment
   */
  async provisionUserDaemon(input: {
    userId: string;
    daemonToken: string;
    extraEnv?: Record<string, string>;
  }): Promise<ProvisionedRailwayService> {
    const shortId = input.userId.replace(/[^a-z0-9]/gi, "").slice(0, 10).toLowerCase();
    const serviceName = `karli-user-${shortId || "agent"}`;

    const service = await this.createService(serviceName);
    await this.configureServiceInstance(service.id);

    let volumeId: string | null = null;
    try {
      volumeId = await this.createVolume(service.id, "/data");
    } catch {
      // Non-fatal if Railway plan already reached volume limit; container still boots
      volumeId = null;
    }

    const envMap: Record<string, string> = {
      NODE_ENV: "production",
      KARLI_HOST: "0.0.0.0",
      KARLI_PORT: "4821",
      PORT: "4821",
      KARLI_DATA_DIR: "/data",
      KARLI_DAEMON_TOKEN: input.daemonToken,
      ...(input.extraEnv ?? {}),
    };

    await this.upsertVariables(service.id, envMap, true);
    const domain = await this.createServiceDomain(service.id);
    await this.triggerDeploy(service.id);

    const daemonUrl = domain.startsWith("http") ? domain : `https://${domain}`;
    return {
      serviceId: service.id,
      serviceName: service.name,
      volumeId,
      domain,
      daemonUrl,
    };
  }
}

export async function probeDaemonHealth(
  daemonUrl: string,
  timeoutMs = 3_500,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetchImpl(`${daemonUrl.replace(/\/+$/, "")}/health`, {
      signal: controller.signal,
    });
    return resp.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
