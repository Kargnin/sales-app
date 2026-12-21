import "react-native-reanimated";
import { act, screen, userEvent } from "@testing-library/react-native";
import { onlineManager } from "@tanstack/react-query";
import { renderRouter } from "expo-router/testing-library";
import { setStringAsync } from "expo-clipboard";
import type { Salesman, Team } from "@sales-app/shared";
import { queryClient } from "../../lib/queryClient";
import { shopAdmin } from "../../test/shop-fixtures";

jest.unmock("expo-router");
jest.unmock("react-native-safe-area-context");
jest.mock("../../../global.css", () => ({}));
jest.mock("../../lib/constants", () => ({ API_BASE_URL: "https://api.test" }));
jest.mock("expo-network", () => ({
  addNetworkStateListener: () => ({ remove: jest.fn() }),
}));

const { tenantName, ...owner } = shopAdmin;
const member: Salesman = {
  ...owner,
  id: "ea152635-15b6-4b13-b14b-3d9a7081bfcc",
  role: "salesman",
  username: "Ravi",
  email: "ravi@example.test",
  joinedBy: "invitation",
  pendingActivation: false,
};
const team: Team = {
  admin: { ...owner, role: "admin" },
  salesmen: [member],
  counts: { active: 1, inactive: 0, pending: 0 },
  maxSalesmen: 2,
  remainingSeats: 1,
  invitations: [],
  expiredInvitations: [],
  pagination: {
    limit: 10,
    currentPage: 1,
    nextCursor: null,
    totalCount: 1,
    totalPages: 1,
  },
};
const endpoint = "/api/users/" + member.id;
const originalFetch = globalThis.fetch;
const api = jest.fn();
const response = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status });
const user = userEvent.setup();
const press = async (name: string | RegExp) =>
  user.press(await screen.findByRole("button", { name, disabled: false }));

beforeEach(() => {
  globalThis.fetch = async (url, init) => {
    const { pathname, searchParams } = new URL(String(url));
    if (pathname === "/api/users/me") return response(shopAdmin);
    if (pathname === "/api/notifications/unread-count")
      return response({ unreadCount: 0 });
    return api(
      pathname,
      init?.method,
      init?.body
        ? JSON.parse(String(init.body))
        : Object.fromEntries(searchParams),
    );
  };
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  queryClient.clear();
  api.mockReset();
  jest.clearAllMocks();
  onlineManager.setOnline(true);
});

it("keeps the saved team during a transient failure, locks a slow retry and discards denied pages", async () => {
  let finish!: (response: Response) => void;
  api
    .mockResolvedValueOnce(response(team))
    .mockRejectedValueOnce(new Error("private transport diagnostics"))
    .mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        finish = resolve;
      }),
    );
  await renderRouter("./app", { initialUrl: "/team" });
  expect(await screen.findByText(member.username)).toBeVisible();
  await press("Refresh team");
  expect(await screen.findByRole("alert")).toHaveTextContent(/Showing saved/);
  expect(screen.getByText(member.username)).toBeVisible();
  await press("Retry");
  expect(
    await screen.findByRole("button", { name: "Retry", busy: true }),
  ).toBeDisabled();
  expect(screen.getByRole("button", { name: "Refresh team" })).toBeBusy();
  expect(screen.getByRole("button", { name: "Add Salesman" })).toBeDisabled();
  await act(() => finish(response({ error: "Denied" }, 403)));
  expect(
    await screen.findByRole("heading", { name: "Access denied" }),
  ).toBeVisible();
  expect(screen.queryByText(member.username)).not.toBeOnTheScreen();
  expect(
    queryClient.getQueriesData({
      queryKey: [owner.tenantId, owner.id, "employees"],
    }),
  ).toEqual([]);
  await act(() => onlineManager.setOnline(false));
  expect(screen.queryByText(member.username)).not.toBeOnTheScreen();
  expect(api).toHaveBeenCalledTimes(3);
});

it("hides the cached empty team during a failed refresh and restores it after retry", async () => {
  const empty = {
    ...team,
    salesmen: [],
    counts: { ...team.counts, active: 0 },
    remainingSeats: 2,
    pagination: { ...team.pagination, totalCount: 0, totalPages: 0 },
  };
  api
    .mockResolvedValueOnce(response(empty))
    .mockResolvedValueOnce(response({ error: "Unavailable" }, 503))
    .mockResolvedValueOnce(response(empty));
  await renderRouter("./app", { initialUrl: "/team" });
  const message = "No Salesmen have joined yet.";
  expect(await screen.findByText(message)).toBeVisible();
  await press("Refresh team");
  expect(await screen.findByRole("button", { name: "Retry" })).toBeEnabled();
  expect(screen.queryByText(message)).not.toBeOnTheScreen();
  expect(screen.queryByLabelText("Loading team")).not.toBeOnTheScreen();
  await press("Retry");
  expect(await screen.findByText(message)).toBeVisible();
});

it("waits for connectivity before fetching the team instead of reporting an empty list", async () => {
  onlineManager.setOnline(false);
  api.mockResolvedValueOnce(response(team));
  await renderRouter("./app", { initialUrl: "/team" });
  expect(await screen.findByText("Reconnect to load the team.")).toBeVisible();
  expect(screen.queryByLabelText("Loading team")).not.toBeOnTheScreen();
  expect(
    screen.queryByText("No Salesmen have joined yet."),
  ).not.toBeOnTheScreen();
  expect(api).not.toHaveBeenCalled();
  await act(() => onlineManager.setOnline(true));
  expect(await screen.findByText(member.username)).toBeVisible();
});

it.each([403, 404])(
  "drops cached Team rows after the profile returns %i, even when going back offline",
  async (status) => {
    api
      .mockResolvedValueOnce(response(team))
      .mockResolvedValueOnce(response(member))
      .mockResolvedValueOnce(response({ error: "Unavailable" }, status));
    await renderRouter("./app", { initialUrl: "/team" });
    await press(/^View profile for Ravi/);
    await press("Refresh");
    expect(await screen.findByText(/profile is unavailable/)).toBeVisible();
    await act(() => onlineManager.setOnline(false));
    await press("Back to Team");
    expect(
      await screen.findByText("Reconnect to load the team."),
    ).toBeVisible();
    expect(screen.queryByText(member.username)).not.toBeOnTheScreen();
    expect(screen.queryByText(member.email)).not.toBeOnTheScreen();
    expect(api).toHaveBeenCalledTimes(3);
  },
);

it("keeps the Admin read-only and resets the Salesman cursor on search and status changes", async () => {
  const cursor = "p".repeat(40);
  const pending = { ...member, pendingActivation: true, joinedBy: "direct" };
  const page = {
    ...team,
    counts: { active: 1, pending: 1, inactive: 9 },
    remainingSeats: 0,
  };
  api
    .mockResolvedValueOnce(
      response({
        ...page,
        pagination: {
          ...team.pagination,
          totalPages: 2,
          totalCount: 11,
          nextCursor: cursor,
        },
      }),
    )
    .mockResolvedValueOnce(
      response({
        ...page,
        salesmen: [pending],
        pagination: {
          ...team.pagination,
          totalPages: 2,
          totalCount: 11,
          currentPage: 2,
        },
      }),
    )
    .mockResolvedValueOnce(response({ ...page, salesmen: [pending] }))
    .mockResolvedValueOnce(
      response({
        ...page,
        salesmen: [],
        pagination: { ...team.pagination, totalPages: 0, totalCount: 0 },
      }),
    );
  await renderRouter("./app", { initialUrl: "/team" });
  expect(await screen.findByText("Read only")).toBeVisible();
  expect(screen.queryByRole("button", { name: /Owner/ })).not.toBeOnTheScreen();
  await press("Next");
  expect(await screen.findByText("Page 2 of 2")).toBeVisible();
  expect(api).toHaveBeenLastCalledWith("/api/users", "GET", {
    cursor,
    limit: "10",
  });
  expect(screen.getByRole("button", { name: "Add Salesman" })).toBeDisabled();
  await press("Pending 1");
  expect(await screen.findByText("Awaiting first sign-in")).toBeVisible();
  expect(api).toHaveBeenLastCalledWith("/api/users", "GET", {
    page: "1",
    limit: "10",
    status: "pending",
  });
  await user.type(screen.getByLabelText("Search by username"), "Other");
  expect(await screen.findByText(/No matching Salesmen/)).toBeVisible();
  expect(api).toHaveBeenLastCalledWith("/api/users", "GET", {
    page: "1",
    limit: "10",
    status: "pending",
    search: "Other",
  });
  expect(screen.getByText("0 matching profiles")).toBeVisible();
  api.mockResolvedValueOnce(response({ error: "Unavailable" }, 503));
  await press("Refresh team");
  expect(await screen.findByRole("button", { name: "Retry" })).toBeEnabled();
  expect(screen.queryByText("0 matching profiles")).not.toBeOnTheScreen();
  expect(screen.queryByText(/No matching Salesmen/)).not.toBeOnTheScreen();
});

it("edits only the phone, revokes and restores access, then permanently offboards with separate confirmation", async () => {
  const phone = "9988123456";
  const updated = { ...member, phone };
  api
    .mockResolvedValueOnce(response(team))
    .mockResolvedValueOnce(response(member))
    .mockRejectedValueOnce(new Error("lost acknowledgement"))
    .mockResolvedValueOnce(response(updated))
    .mockResolvedValueOnce(response({ ...updated, status: "inactive" }))
    .mockResolvedValueOnce(
      response(
        { error: "Your plan is full.", current: { remainingSeats: 0 } },
        409,
      ),
    )
    .mockResolvedValueOnce(response(updated))
    .mockResolvedValueOnce(response({ success: true }));
  await renderRouter("./app", { initialUrl: "/team" });
  await press(/^View profile for Ravi/);
  expect(await screen.findByText(/Invitation accepted/)).toBeVisible();
  await press("Edit phone number");
  const field = screen.getByLabelText("Phone number (optional)");
  await user.type(field, "123");
  await press("Save phone number");
  expect(await screen.findByRole("alert")).toHaveTextContent(/10 digits/);
  await user.clear(field);
  await user.type(field, phone);
  await press("Save phone number");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /Couldn’t confirm/,
  );
  expect(field).toHaveDisplayValue(phone);
  await press("Save phone number");
  expect(await screen.findByText(phone)).toBeVisible();
  expect(api.mock.calls[2]).toEqual([
    endpoint,
    "PATCH",
    { phone, submissionId: expect.any(String) },
  ]);
  expect(api.mock.calls[3]).toEqual(api.mock.calls[2]);
  await press("Deactivate Salesman");
  await press("Confirm deactivation");
  expect(await screen.findByText("Inactive")).toBeVisible();
  expect(api).toHaveBeenLastCalledWith(endpoint, "PATCH", {
    status: "inactive",
    submissionId: expect.any(String),
  });
  await press("Activate Salesman");
  await press("Confirm activation");
  expect(await screen.findByRole("alert")).toHaveTextContent(/plan is full/);
  await press("Confirm activation");
  expect(await screen.findByText("Active")).toBeVisible();
  expect(api).toHaveBeenLastCalledWith(endpoint, "PATCH", {
    status: "active",
    submissionId: expect.any(String),
  });
  await press("Permanently offboard");
  await press("Cancel");
  expect(api).toHaveBeenCalledTimes(7);
  await press("Permanently offboard");
  await press("Confirm permanent offboarding");
  expect(await screen.findByText(/permanently offboarded/)).toBeVisible();
  expect(api).toHaveBeenLastCalledWith(endpoint + "/offboard", "POST", {
    confirm: true,
    submissionId: expect.any(String),
  });
  expect(screen.queryByText(member.email)).not.toBeOnTheScreen();
  expect(
    JSON.stringify(
      queryClient
        .getQueryCache()
        .getAll()
        .map((q) => q.state.data),
    ),
  ).not.toContain(member.email);
});

it("reports current access on deactivation replay and clears the notice when access changes", async () => {
  api
    .mockResolvedValueOnce(response(member))
    .mockRejectedValueOnce(new Error("lost acknowledgement"))
    // A different session reactivated the profile before the explicit retry.
    .mockResolvedValueOnce(response(member))
    .mockResolvedValueOnce(response({ ...member, status: "inactive" }));
  await renderRouter("./app", { initialUrl: "/team/" + member.id });
  await press("Deactivate Salesman");
  await press("Confirm deactivation");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /Couldn’t confirm/,
  );
  await press("Confirm deactivation");
  expect(api.mock.calls[2]).toEqual(api.mock.calls[1]);
  expect(await screen.findByRole("status")).toHaveTextContent(
    /currently enabled/,
  );
  expect(screen.queryByText(/Access has ended/)).not.toBeOnTheScreen();
  await press("Refresh");
  expect(await screen.findByText("Inactive")).toBeVisible();
  expect(screen.queryByText(/currently enabled/)).not.toBeOnTheScreen();
});

it("never shows Salesman actions or sends a profile request for the Admin's own ID", async () => {
  await renderRouter("./app", { initialUrl: "/team/" + owner.id });
  expect(await screen.findByText(/profile is unavailable/)).toBeVisible();
  expect(api).not.toHaveBeenCalled();
  expect(
    screen.queryByRole("button", { name: /offboard/i }),
  ).not.toBeOnTheScreen();
});

it("keeps a replacement link when its expired row moves and drops sharing after acceptance", async () => {
  const expired = {
    id: "dd622076-dc58-44b6-bbd1-0330c35c23a0",
    email: "rep@example.test",
    expiresAt: "2021-01-01T00:00:00Z",
  };
  const live = { ...expired, expiresAt: "2099-01-01T00:00:00Z" };
  const inviteUrl = "https://app.test/invite#" + "q".repeat(43);
  api
    .mockResolvedValueOnce(response({ ...team, expiredInvitations: [expired] }))
    .mockResolvedValueOnce(response({ ...live, inviteUrl }))
    .mockResolvedValueOnce(
      response({ ...team, invitations: [live], remainingSeats: 0 }),
    )
    .mockResolvedValueOnce(response(team));
  await renderRouter("./app", { initialUrl: "/team" });
  await press("Invitations (0)");
  expect(await screen.findByText("Recently expired")).toBeVisible();
  await press("Replace link for " + expired.email);
  await press("Create replacement link");
  await press("Copy invitation link");
  expect(setStringAsync).toHaveBeenCalledWith(inviteUrl);
  expect(
    JSON.stringify(
      queryClient
        .getQueryCache()
        .getAll()
        .map((q) => q.state.data),
    ),
  ).not.toContain(inviteUrl);
  await press("Refresh team");
  expect(await screen.findByRole("alert")).toHaveTextContent(/accepted/);
  expect(
    screen.queryByRole("button", { name: "Copy invitation link" }),
  ).not.toBeOnTheScreen();
});
