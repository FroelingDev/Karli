export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: "17.1";
  };
  public: {
    Tables: {
      artifacts: {
        Row: {
          created_at: string;
          encrypted: boolean;
          id: string;
          kind: string;
          source_code: string;
          thread_id: string;
          title: string;
          ui_state: NonNullable<Json>;
          updated_at: string;
          user_id: string;
          version: number;
        };
        Insert: {
          created_at?: string;
          encrypted?: boolean;
          id?: string;
          kind: string;
          source_code: string;
          thread_id: string;
          title: string;
          ui_state?: NonNullable<Json>;
          updated_at?: string;
          user_id: string;
          version?: number;
        };
        Update: {
          created_at?: string;
          encrypted?: boolean;
          id?: string;
          kind?: string;
          source_code?: string;
          thread_id?: string;
          title?: string;
          ui_state?: NonNullable<Json>;
          updated_at?: string;
          user_id?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "artifacts_thread_id_fkey";
            columns: ["thread_id"];
            isOneToOne: false;
            referencedRelation: "threads";
            referencedColumns: ["id"];
          },
        ];
      };
      devices: {
        Row: {
          created_at: string;
          id: string;
          last_seen_at: string;
          name: string;
          platform: string;
          public_key: string;
          push_token: string | null;
          revoked_at: string | null;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          last_seen_at?: string;
          name: string;
          platform: string;
          public_key: string;
          push_token?: string | null;
          revoked_at?: string | null;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          last_seen_at?: string;
          name?: string;
          platform?: string;
          public_key?: string;
          push_token?: string | null;
          revoked_at?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      events: {
        Row: {
          created_at: string;
          encrypted: boolean;
          id: string;
          kind: string;
          payload: NonNullable<Json>;
          seq: number;
          thread_id: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          encrypted?: boolean;
          id?: string;
          kind: string;
          payload: NonNullable<Json>;
          seq: number;
          thread_id: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          encrypted?: boolean;
          id?: string;
          kind?: string;
          payload?: NonNullable<Json>;
          seq?: number;
          thread_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "events_thread_id_fkey";
            columns: ["thread_id"];
            isOneToOne: false;
            referencedRelation: "threads";
            referencedColumns: ["id"];
          },
        ];
      };
      hosts: {
        Row: {
          arch: string;
          capabilities: NonNullable<Json>;
          created_at: string;
          detected_agents: NonNullable<Json>;
          id: string;
          last_seen_at: string;
          name: string;
          os: string;
          public_key: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          arch?: string;
          capabilities?: NonNullable<Json>;
          created_at?: string;
          detected_agents?: NonNullable<Json>;
          id?: string;
          last_seen_at?: string;
          name: string;
          os: string;
          public_key: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          arch?: string;
          capabilities?: NonNullable<Json>;
          created_at?: string;
          detected_agents?: NonNullable<Json>;
          id?: string;
          last_seen_at?: string;
          name?: string;
          os?: string;
          public_key?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      schedules: {
        Row: {
          created_at: string;
          cron_expression: string | null;
          enabled: boolean;
          goal: string;
          host_id: string;
          id: string;
          last_run_at: string | null;
          misfire_policy: string;
          name: string;
          next_run_at: string | null;
          run_at: string | null;
          thread_id: string | null;
          timezone: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          cron_expression?: string | null;
          enabled?: boolean;
          goal: string;
          host_id: string;
          id?: string;
          last_run_at?: string | null;
          misfire_policy?: string;
          name: string;
          next_run_at?: string | null;
          run_at?: string | null;
          thread_id?: string | null;
          timezone?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          cron_expression?: string | null;
          enabled?: boolean;
          goal?: string;
          host_id?: string;
          id?: string;
          last_run_at?: string | null;
          misfire_policy?: string;
          name?: string;
          next_run_at?: string | null;
          run_at?: string | null;
          thread_id?: string | null;
          timezone?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "schedules_host_id_fkey";
            columns: ["host_id"];
            isOneToOne: false;
            referencedRelation: "hosts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "schedules_thread_id_fkey";
            columns: ["thread_id"];
            isOneToOne: false;
            referencedRelation: "threads";
            referencedColumns: ["id"];
          },
        ];
      };
      threads: {
        Row: {
          active_driver: string;
          archived_at: string | null;
          created_at: string;
          host_id: string | null;
          id: string;
          last_seq: number;
          summary: string | null;
          title: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          active_driver?: string;
          archived_at?: string | null;
          created_at?: string;
          host_id?: string | null;
          id?: string;
          last_seq?: number;
          summary?: string | null;
          title?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          active_driver?: string;
          archived_at?: string | null;
          created_at?: string;
          host_id?: string | null;
          id?: string;
          last_seq?: number;
          summary?: string | null;
          title?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "threads_host_id_fkey";
            columns: ["host_id"];
            isOneToOne: false;
            referencedRelation: "hosts";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      [_ in never]: never;
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};
