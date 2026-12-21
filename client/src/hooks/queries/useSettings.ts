import { useEffect, useState } from "react";
import { useIsFocused } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  accountSecuritySchema,
  hasPermission,
  successSchema,
  tenantSettingsSchema,
  updateProfileSchema,
  userSchema,
  type AccountSecurity,
  type User,
} from "@sales-app/shared";
import { apiClient, ApiError } from "../../lib/apiClient";
import { useAuthStore } from "../../stores/authStore";
import { useCommand } from "../useCommand";
import { useOnline } from "../useOnline";
import { usePrivateKey } from "../usePrivateKey";
import { useDiscardDeniedData } from "./useListQuery";

const me = "/api/users/me";
const tenantSettings = "/api/tenant/settings";

export function useSettings() {
  const online = useOnline();
  const focused = useIsFocused();
  const role = useAuthStore((state) => state.user?.role);
  const client = useQueryClient();
  const accountKey = usePrivateKey("account-security");
  const settingsKey = usePrivateKey("tenant-settings");
  const submitProfile = useCommand(accountKey);
  const submitRevoke = useCommand(accountKey);
  const submitTimeout = useCommand(settingsKey);
  const [blocked, setBlocked] = useState(false);
  const enabled = focused && online && !!accountKey[1] && !blocked;
  const ownProfile = (user: User) =>
    user.id === accountKey[1] &&
    user.tenantId === accountKey[0] &&
    user.role === role;

  const account = useQuery({
    queryKey: accountKey,
    enabled,
    staleTime: 0,
    gcTime: 0,
    queryFn: ({ signal }) =>
      apiClient(
        me + "/security",
        accountSecuritySchema.refine(({ user }) => ownProfile(user)),
        { signal },
      ),
  });
  const settings = useQuery({
    queryKey: settingsKey,
    enabled: enabled && !!role && hasPermission(role, "tenant:settings"),
    staleTime: 0,
    queryFn: ({ signal }) =>
      apiClient(tenantSettings, tenantSettingsSchema, { signal }),
  });

  // A refresh may pick up a profile edit made on another device.
  const user = account.data?.user;
  useEffect(() => {
    const current = useAuthStore.getState().user;
    if (
      user &&
      current?.id === user.id &&
      current.tenantId === user.tenantId &&
      current.role === user.role &&
      current.phone !== user.phone
    )
      useAuthStore.setState({ user });
  }, [user]);

  async function savePhone(text: string) {
    const parsed = updateProfileSchema.shape.phone.safeParse(text || null);
    if (!parsed.success) throw new Error(parsed.error.issues[0].message);
    const updated = await submitProfile(me, userSchema.refine(ownProfile), {
      method: "PATCH",
      body: { phone: parsed.data },
    });
    void client.cancelQueries({ queryKey: accountKey });
    client.setQueryData<AccountSecurity>(
      accountKey,
      (data) => data && { ...data, user: updated },
    );
    return updated.phone ?? "";
  }

  async function saveTimeout(text: string) {
    const parsed = tenantSettingsSchema.safeParse({
      visitSessionTimeoutMinutes: Number(text),
    });
    if (!/^[1-9]\d*$/.test(text) || !parsed.success)
      throw new Error("Enter a whole number from 5 to 30.");
    const current = await submitTimeout(tenantSettings, tenantSettingsSchema, {
      method: "PATCH",
      body: parsed.data,
    });
    void client.cancelQueries({ queryKey: settingsKey });
    client.setQueryData(settingsKey, current);
    return String(current.visitSessionTimeoutMinutes);
  }

  async function revokeOthers() {
    await submitRevoke(me + "/revoke-other-sessions", successSchema, {
      method: "POST",
      body: {},
    });
    await client.invalidateQueries({ queryKey: accountKey });
  }

  const denied = [account.error, settings.error].some(
    (error) => error instanceof ApiError && error.status === 403,
  );
  useDiscardDeniedData("account-security", denied);
  useDiscardDeniedData("tenant-settings", denied);
  // Removing denied queries also removes the error. Keep this screen blocked
  // until the user leaves instead of immediately issuing the same reads.
  useEffect(() => {
    if (!focused) setBlocked(false);
    else if (denied) setBlocked(true);
  }, [denied, focused]);
  return {
    account,
    settings,
    online,
    denied: denied || blocked,
    savePhone,
    saveTimeout,
    revokeOthers,
  };
}
