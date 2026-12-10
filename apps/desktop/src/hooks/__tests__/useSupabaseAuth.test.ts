import type { KarliSupabaseUser } from "@karli/client-runtime";
import { describe, expect, it } from "vitest";
import { deriveUserProfile } from "../useSupabaseAuth.js";

function makeUser(partial: Partial<KarliSupabaseUser>): KarliSupabaseUser {
  return {
    id: "user-1",
    app_metadata: {},
    user_metadata: {},
    aud: "authenticated",
    created_at: "2026-12-09T00:00:00Z",
    ...partial,
  };
}

describe("deriveUserProfile", () => {
  it("uses full_name metadata and derives two-letter initials", () => {
    const profile = deriveUserProfile(
      makeUser({
        email: "nico@example.com",
        user_metadata: { full_name: "Nicolas Alonso" },
      }),
    );
    expect(profile).toEqual({
      displayName: "Nicolas Alonso",
      initials: "NA",
      email: "nico@example.com",
    });
  });

  it("falls back to formatted email prefix when metadata name is missing", () => {
    const profile = deriveUserProfile(
      makeUser({
        email: "jane.doe@karli.app",
      }),
    );
    expect(profile).toEqual({
      displayName: "Jane Doe",
      initials: "JD",
      email: "jane.doe@karli.app",
    });
  });

  it("handles null user safely", () => {
    expect(deriveUserProfile(null)).toEqual({
      displayName: "Karli User",
      initials: "KU",
      email: "",
    });
  });
});
