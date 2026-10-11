import type { ReactElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { AdminRole } from "@/lib/constants";
import type { EffectivePermissions } from "@/lib/permissions";
import { adminKeys } from "@/lib/query-keys";
import { useAuthStore } from "@/stores/auth.store";
import type { MyPermissions } from "@/types/admin";

export const TEST_USER_ID = "0190a000-0000-7000-8000-000000000001";

export function createTestQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
}

/** Seeds the cache entry `GET /admin/me/permissions` would fill for an ADMIN. */
export function seedMyPermissions(client: QueryClient, codes: Iterable<string>, version = "v1") {
  const data: MyPermissions = {
    userId: TEST_USER_ID,
    role: "ADMIN",
    fullAccess: false,
    version,
    permissions: [...codes],
  };
  client.setQueryData(adminKeys.me.permissions(TEST_USER_ID), data);
}

/**
 * Renders `ui` as a signed-in admin.
 * - `{ fullAccess: true }` → SUPER_ADMIN
 * - `{ fullAccess: false, codes }` → ADMIN with those backend codes
 * - `null` → ADMIN whose permissions are still loading
 */
export function renderWithPermissions(
  ui: ReactElement,
  permissions: EffectivePermissions | null,
  options: { role?: AdminRole; client?: QueryClient } = {}
) {
  const client = options.client ?? createTestQueryClient();
  const role: AdminRole = options.role ?? (permissions?.fullAccess ? "SUPER_ADMIN" : "ADMIN");

  useAuthStore.setState({
    status: "authenticated",
    accessToken: "test-token",
    user: {
      id: TEST_USER_ID,
      fullName: "Test Admin",
      email: "admin@orecare.test",
      phoneE164: "+201000000000",
      role,
      status: "ACTIVE",
      avatarUrl: null,
    },
  });

  if (permissions && role === "ADMIN") seedMyPermissions(client, permissions.codes);

  return { client, ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>) };
}
