export type CloudInstanceStatus = "provisioning" | "ready" | "error" | "stopped";

export interface CloudInstanceRecord {
  id: string;
  user_id: string;
  provider: "railway";
  railway_project_id: string;
  railway_environment_id: string;
  railway_service_id: string;
  railway_volume_id: string | null;
  daemon_url: string;
  daemon_token: string;
  status: CloudInstanceStatus;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuthenticatedSupabaseUser {
  id: string;
  email?: string;
}

export interface CloudInstanceStore {
  verifyUserToken(accessToken: string): Promise<AuthenticatedSupabaseUser | null>;
  getByUserId(userId: string): Promise<CloudInstanceRecord | null>;
  upsertInstance(input: {
    user_id: string;
    railway_project_id: string;
    railway_environment_id: string;
    railway_service_id: string;
    railway_volume_id: string | null;
    daemon_url: string;
    daemon_token: string;
    status: CloudInstanceStatus;
    error_message?: string | null;
  }): Promise<CloudInstanceRecord>;
  updateStatus(
    userId: string,
    status: CloudInstanceStatus,
    errorMessage?: string | null,
  ): Promise<CloudInstanceRecord | null>;
  deleteByUserId(userId: string): Promise<void>;
}

/**
 * Supabase REST-backed store for `public.cloud_instances` (zero extra runtime deps).
 * Uses the Supabase service-role key exclusively on the control-plane server.
 */
export class SupabaseCloudInstanceStore implements CloudInstanceStore {
  private readonly supabaseUrl: string;
  private readonly anonKey: string;
  private readonly serviceRoleKey: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: {
    supabaseUrl: string;
    anonKey: string;
    serviceRoleKey: string;
    fetchImpl?: typeof fetch;
  }) {
    this.supabaseUrl = options.supabaseUrl.replace(/\/+$/, "");
    this.anonKey = options.anonKey;
    this.serviceRoleKey = options.serviceRoleKey;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private serviceHeaders(): Record<string, string> {
    return {
      apikey: this.serviceRoleKey,
      Authorization: `Bearer ${this.serviceRoleKey}`,
      "Content-Type": "application/json",
    };
  }

  async verifyUserToken(accessToken: string): Promise<AuthenticatedSupabaseUser | null> {
    if (!accessToken.trim()) return null;
    const resp = await this.fetchImpl(`${this.supabaseUrl}/auth/v1/user`, {
      headers: {
        apikey: this.anonKey,
        Authorization: `Bearer ${accessToken}`,
      },
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { id?: string; email?: string };
    if (!data.id) return null;
    return { id: data.id, email: data.email };
  }

  async getByUserId(userId: string): Promise<CloudInstanceRecord | null> {
    const resp = await this.fetchImpl(
      `${this.supabaseUrl}/rest/v1/cloud_instances?user_id=eq.${encodeURIComponent(userId)}&limit=1`,
      { headers: this.serviceHeaders() },
    );
    if (!resp.ok) {
      throw new Error(`Supabase read cloud_instances failed (${resp.status})`);
    }
    const rows = (await resp.json()) as CloudInstanceRecord[];
    return rows[0] ?? null;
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
    const resp = await this.fetchImpl(
      `${this.supabaseUrl}/rest/v1/cloud_instances?on_conflict=user_id`,
      {
        method: "POST",
        headers: {
          ...this.serviceHeaders(),
          Prefer: "resolution=merge-duplicates,return=representation",
        },
        body: JSON.stringify({
          provider: "railway",
          ...input,
          error_message: input.error_message ?? null,
        }),
      },
    );
    if (!resp.ok) {
      const text = await resp.text().catch(() => "");
      throw new Error(`Supabase upsert cloud_instances failed (${resp.status}): ${text}`);
    }
    const rows = (await resp.json()) as CloudInstanceRecord[];
    if (!rows[0]) throw new Error("Supabase upsert returned empty row");
    return rows[0];
  }

  async updateStatus(
    userId: string,
    status: CloudInstanceStatus,
    errorMessage: string | null = null,
  ): Promise<CloudInstanceRecord | null> {
    const resp = await this.fetchImpl(
      `${this.supabaseUrl}/rest/v1/cloud_instances?user_id=eq.${encodeURIComponent(userId)}`,
      {
        method: "PATCH",
        headers: {
          ...this.serviceHeaders(),
          Prefer: "return=representation",
        },
        body: JSON.stringify({ status, error_message: errorMessage }),
      },
    );
    if (!resp.ok) return null;
    const rows = (await resp.json()) as CloudInstanceRecord[];
    return rows[0] ?? null;
  }

  async deleteByUserId(userId: string): Promise<void> {
    const resp = await this.fetchImpl(
      `${this.supabaseUrl}/rest/v1/cloud_instances?user_id=eq.${encodeURIComponent(userId)}`,
      {
        method: "DELETE",
        headers: this.serviceHeaders(),
      },
    );
    if (!resp.ok) {
      throw new Error(`Supabase delete cloud_instances failed (${resp.status})`);
    }
  }
}
