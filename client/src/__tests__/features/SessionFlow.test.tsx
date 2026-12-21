// Keep the app’s Reanimated mock when loading Expo Router’s test helpers.
import "react-native-reanimated";
import { act, screen, userEvent, waitFor } from "@testing-library/react-native";
import { Share } from "react-native";
import { onlineManager } from "@tanstack/react-query";
import { setStringAsync } from "expo-clipboard";
import { submissionIdSchema } from "@sales-app/shared";
import { renderRouter } from "expo-router/testing-library";
import { queryClient } from "../../lib/queryClient";
import { getMenuItems } from "../../components/layout/sideMenuItems";
import { useAuthStore } from "../../stores/authStore";
import { emptyFieldActivity } from "../../test/shop-fixtures";
import {
  clearProviderCookie,
  signInProvider,
  signOutProvider,
} from "../../lib/provider";
import {
  discardInvitation,
  useInvitation,
} from "../../features/auth/invitation";

jest.mock("expo-network", () => ({
  addNetworkStateListener: () => ({ remove: jest.fn() }),
}));
jest.unmock("expo-router");
jest.unmock("react-native-safe-area-context");
jest.mock("../../../global.css", () => ({}));
jest.mock("../../lib/constants", () => ({ API_BASE_URL: "https://api.test" }));
const owner = {
  id: "dc232bf4-8e41-4dfa-b7bb-da797419ce6f",
  tenantId: "c9328c60-e88e-42f7-9a83-54ccc80ee94e",
  username: "Mallory",
  email: "owner@example.com",
  phone: null,
  createdAt: "2026-11-02T08:00:00.000Z",
  role: "admin",
  status: "active",
} as const;
const invitationToken = "t".repeat(43);
const signedOut = () =>
  response({ error: "A verified sign-in is required" }, 401);
const unregistered = () =>
  response(
    {
      error: "Membership required",
      code: "MEMBERSHIP_REQUIRED",
      identityId: owner.id,
    },
    403,
  );
const fetchMock = jest.fn();
const originalFetch = globalThis.fetch;

const account = { ...owner, tenantName: "Business" };
const emptyTeam = {
  admin: owner,
  salesmen: [],
  invitations: [],
  expiredInvitations: [],
  counts: { active: 0, inactive: 0, pending: 0 },
  maxSalesmen: 2,
  remainingSeats: 2,
  pagination: {
    nextCursor: null,
    currentPage: 1,
    totalPages: 0,
    totalCount: 0,
    limit: 10,
  },
};
const emptyShops = { shops: [], pagination: emptyTeam.pagination };
const response = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

beforeEach(() => {
  // The Admin and field headers request the badge independently.
  globalThis.fetch = (url, init) => {
    if (String(url).endsWith("/api/dashboard/metrics"))
      return Promise.resolve(response(emptyFieldActivity));
    if (String(url).includes("/api/visits/sessions?"))
      return Promise.resolve(
        response({
          sessions: [],
          visitor: null,
          serverTime: owner.createdAt,
          pagination: emptyTeam.pagination,
        }),
      );
    return String(url).endsWith("/api/notifications/unread-count")
      ? Promise.resolve(response({ unreadCount: 0 }))
      : fetchMock(url, init);
  };
  discardInvitation();
});

afterEach(() => {
  queryClient.clear();
  fetchMock.mockReset();
  jest.clearAllMocks();
  jest.restoreAllMocks();
  onlineManager.setOnline(true);
  globalThis.fetch = originalFetch;
  jest.useRealTimers();
});

it("keeps the signup draft offline without queuing sign-in or registration", async () => {
  const user = userEvent.setup();
  fetchMock
    .mockResolvedValueOnce(signedOut())
    .mockResolvedValueOnce(unregistered());
  await renderRouter("./app", { initialUrl: "/login" });
  const login = await screen.findByRole("button", {
    name: "Continue with Google",
  });
  await act(() => onlineManager.setOnline(false));
  expect(login).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent("Reconnect to sign in.");
  await act(() => onlineManager.setOnline(true));
  await user.press(login);
  await user.type(await screen.findByLabelText("Business name"), "Soap Co");
  await user.type(screen.getByLabelText("Username"), "Admin");
  await act(() => onlineManager.setOnline(false));
  expect(
    screen.getByRole("button", { name: "Create business" }),
  ).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Reconnect to finish signing up.",
  );
  await act(() => onlineManager.setOnline(true));
  expect(screen.getByLabelText("Business name")).toHaveDisplayValue("Soap Co");
  expect(screen.getByRole("button", { name: "Create business" })).toBeEnabled();
  expect(signInProvider).toHaveBeenCalledTimes(1);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("offers a retry when fonts fail instead of leaving the session spinner indefinitely", async () => {
  jest
    .spyOn(require("expo-font"), "loadAsync")
    .mockRejectedValueOnce(new Error("private path"));
  fetchMock.mockImplementation(() => Promise.resolve(signedOut()));
  await renderRouter("./app", { initialUrl: "/login" });
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Couldn’t load the app fonts.",
  );
  expect(screen.queryByText("Checking your session")).not.toBeOnTheScreen();
  await userEvent.setup().press(screen.getByRole("button", { name: "Retry" }));
  expect(
    await screen.findByRole("button", { name: "Continue with Google" }),
  ).toBeEnabled();
});

it("reports an unexpected Admin render failure without displaying diagnostics and retries the route", async () => {
  const privateError = new Error("private render detail");
  const filters = jest
    .spyOn(require("../../features/team/salesman"), "SalesmanFilters")
    .mockImplementation(() => {
      throw privateError;
    });
  const report = jest.spyOn(require("../../lib/telemetry"), "reportError");
  const originalError = console.error;
  const log = jest.spyOn(console, "error").mockImplementation((...args) => {
    if (!args.includes(privateError)) originalError(...args);
  });
  fetchMock.mockImplementation(async (url) =>
    response(url.endsWith("/api/users/me") ? account : emptyTeam),
  );
  await renderRouter("./app", { initialUrl: "/team" });
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Couldn’t display this screen.",
  );
  expect(screen.queryByText(/private render detail/)).not.toBeOnTheScreen();
  expect(report).toHaveBeenCalledWith("RenderError", privateError);
  filters.mockRestore();
  log.mockRestore();
  await userEvent
    .setup()
    .press(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("No Salesmen have joined yet.")).toBeVisible();
});

it("hides the private routes while disconnected and opens the authenticated route after retry", async () => {
  const user = userEvent.setup();
  fetchMock
    .mockRejectedValueOnce(new Error("No connection"))
    .mockResolvedValueOnce(response(account))
    .mockResolvedValueOnce(response(emptyTeam));
  await renderRouter("./app", { initialUrl: "/team" });
  const retry = await screen.findByRole("button", { name: "Try again" });
  expect(
    screen.queryByRole("button", { name: "Open side menu" }),
  ).not.toBeOnTheScreen();
  expect(
    screen.queryByRole("button", { name: "Continue with Google" }),
  ).not.toBeOnTheScreen();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await user.press(retry);
  expect(await screen.findByText("Administrator")).toBeOnTheScreen();
  expect(clearProviderCookie).not.toHaveBeenCalled();
});

it("allows cancellation, inactive accounts and a successful retry with either provider", async () => {
  const user = userEvent.setup();
  fetchMock
    .mockResolvedValueOnce(signedOut())
    .mockResolvedValueOnce(
      response({ error: "Session is no longer active" }, 401),
    )
    .mockResolvedValueOnce(unregistered());
  jest
    .mocked(signInProvider)
    .mockRejectedValueOnce(new Error("Sign-in cancelled."));
  await renderRouter("./app", { initialUrl: "/login" });
  const apple = await screen.findByRole("button", {
    name: "Continue with Apple",
  });
  await user.press(apple);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Sign-in cancelled.",
  );
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await user.press(apple);
  expect(await screen.findByText(/check your access/i)).toBeOnTheScreen();
  await user.press(
    screen.getByRole("button", { name: "Continue with Google" }),
  );
  expect(await screen.findByLabelText("Business name")).toBeOnTheScreen();
  expect(signInProvider).toHaveBeenNthCalledWith(1, "apple");
  expect(signInProvider).toHaveBeenLastCalledWith("google");
});

it("retains business and username fields on rejection without requesting identity, role or password", async () => {
  const user = userEvent.setup();
  fetchMock.mockResolvedValueOnce(unregistered()).mockResolvedValueOnce(
    response(
      {
        error: "Validation failed",
        fields: { username: ["Choose a different name"] },
      },
      400,
    ),
  );
  await renderRouter("./app", { initialUrl: "/auth/callback" });
  await user.type(await screen.findByLabelText("Business name"), "Soap Co");
  const name = screen.getByLabelText("Username");
  await user.type(name, "alex");
  await user.press(screen.getByRole("button", { name: "Create business" }));
  expect(await screen.findByText("Choose a different name")).toBeOnTheScreen();
  expect(name).toHaveDisplayValue("alex");
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
    username: "alex",
    businessName: "Soap Co",
  });
});

it("keeps a private invitation through provider sign-in, rejects the wrong recipient, then accepts once", async () => {
  const user = userEvent.setup();
  const invited = {
    ...account,
    role: "salesman",
    username: "newname",
    tenantName: "Soap Co",
  };
  fetchMock
    .mockResolvedValueOnce(signedOut())
    .mockResolvedValueOnce(unregistered())
    .mockResolvedValueOnce(
      response(
        { error: "Sign in with the email that received the invitation" },
        403,
      ),
    )
    .mockResolvedValueOnce(unregistered())
    .mockResolvedValueOnce(
      response({
        tenantId: owner.tenantId,
        tenantName: "Soap Co",
        role: "salesman",
      }),
    )
    .mockResolvedValueOnce(response(invited, 201))
    .mockResolvedValueOnce(response(emptyShops))
    .mockResolvedValueOnce(
      response({
        user: invited,
        provider: "apple",
        signedInAt: invited.createdAt,
        expiresAt: "2026-11-09T08:00:00.000Z",
        otherSessionCount: 0,
      }),
    );
  await renderRouter("./app", { initialUrl: "/invite#" + invitationToken });
  expect(await screen.findByText("Join your team")).toBeOnTheScreen();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await user.press(
    screen.getByRole("button", { name: "Continue with Google" }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /email that received/,
  );
  expect(screen.queryByLabelText("Username")).not.toBeOnTheScreen();
  await user.press(
    screen.getByRole("button", { name: "Use a different account" }),
  );
  await user.press(
    await screen.findByRole("button", { name: "Continue with Apple" }),
  );
  expect(await screen.findByText("Join Soap Co")).toBeOnTheScreen();
  await user.type(screen.getByLabelText("Username"), "newname");
  await user.press(screen.getByRole("button", { name: "Accept invitation" }));
  expect(await screen.findByText("No available shops yet")).toBeVisible();
  expect(screen.getByRole("heading", { name: "Shops" })).toBeVisible();
  expect(screen.getByText("Soap Co")).toBeVisible();
  expect(screen.getByLabelText("Shops, tab, 1 of 4")).toBeSelected();
  expect(screen.getByLabelText("Visits, tab, 2 of 4")).toBeVisible();
  expect(screen.getByLabelText("Orders, tab, 3 of 4")).toBeVisible();
  expect(screen.getByLabelText("Me, tab, 4 of 4")).toBeVisible();
  expect(screen.queryByLabelText("Open side menu")).not.toBeOnTheScreen();
  expect(fetchMock).toHaveBeenCalledTimes(7);
  expect(
    fetchMock.mock.calls.every(([url]) => !url.includes(invitationToken)),
  ).toBe(true);
  expect(fetchMock.mock.calls[4][1].headers["X-Expected-User"]).toBe(owner.id);
  expect(fetchMock.mock.calls[5][1].headers["X-Expected-User"]).toBe(owner.id);
  expect(JSON.parse(fetchMock.mock.calls[5][1].body)).toEqual({
    username: "newname",
    token: invitationToken,
  });
  expect(useInvitation.getState().token).toBeNull();
  // Switching away from the wrong recipient already signed out once.
  expect(signOutProvider).toHaveBeenCalledTimes(1);
  await user.press(screen.getByRole("button", { name: "Open my account" }));
  expect(await screen.findByText("Salesman · Active")).toBeVisible();
  expect(screen.getByText(owner.email)).toBeVisible();
  await user.press(
    screen.getByRole("button", { name: "Sign out on this device" }),
  );
  await user.press(
    await screen.findByRole("button", { name: "Confirm sign-out" }),
  );
  expect(
    await screen.findByRole("button", { name: "Continue with Google" }),
  ).toBeOnTheScreen();
  expect(signOutProvider).toHaveBeenCalledTimes(2);
  expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  expect(screen.queryByText(owner.email)).not.toBeOnTheScreen();
});

it("shows a safe retry for a failed provider callback without displaying the provider payload", async () => {
  fetchMock.mockResolvedValueOnce(signedOut());
  await renderRouter("./app", {
    initialUrl: "/auth/callback?error=private-detail",
  });
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /sign-in didn’t finish/i,
  );
  expect(screen.queryByText(/private-detail/)).not.toBeOnTheScreen();
  expect(
    screen.getByRole("button", { name: "Continue with Apple" }),
  ).toBeEnabled();
});

it("remounts private screens when changing accounts with the same role", async () => {
  const user = userEvent.setup();
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(account)));
  await renderRouter("./app", { initialUrl: "/products/new" });
  const draft = await screen.findByLabelText("Product name");
  await user.type(draft, "old");
  expect(draft).toHaveDisplayValue("old");
  const submit = async () => {
    await user.type(screen.getByLabelText("Selling price (INR)"), "32");
    fetchMock.mockRejectedValueOnce(new Error("lost response"));
    await user.press(screen.getByRole("button", { name: "Add Product" }));
    expect(
      await screen.findByText(/Couldn’t confirm the result/),
    ).toBeOnTheScreen();
    return JSON.parse(fetchMock.mock.calls.at(-1)![1].body).submissionId;
  };
  const first = await submit();
  const next = {
    ...account,
    id: "00040eba-4b15-46f9-a616-349361fe37c1",
    tenantId: "63fef43a-6ad7-477b-aa71-b61e5c74f1d2",
  };
  fetchMock.mockResolvedValueOnce(response(next));
  await act(async () => {
    await useAuthStore.getState().login("google");
  });
  expect(screen.getByLabelText("Product name")).toHaveDisplayValue("");
  await user.type(screen.getByLabelText("Product name"), "old");
  expect(await submit()).not.toBe(first);
});

it("blocks an Admin deep link through hydration and denies a Salesman without querying Team", async () => {
  let resolveSession!: (value: Response) => void;
  fetchMock.mockReturnValueOnce(
    new Promise((resolve) => {
      resolveSession = resolve;
    }),
  );
  await renderRouter("./app", { initialUrl: "/team" });
  expect(
    screen.getByRole("status", { name: "Checking your session" }),
  ).toBeOnTheScreen();
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  await act(() => resolveSession(response({ ...account, role: "salesman" })));
  expect(
    await screen.findByRole("heading", { name: "Access denied" }),
  ).toBeOnTheScreen();
  expect(
    screen.queryByRole("button", { name: "Open side menu" }),
  ).not.toBeOnTheScreen();
  expect(getMenuItems("salesman")).toEqual([]);
  expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  fetchMock.mockResolvedValueOnce(response(emptyShops));
  await userEvent
    .setup()
    .press(screen.getByRole("button", { name: "Go to home" }));
  expect(await screen.findByText("No available shops yet")).toBeVisible();
});

it("allows only the signed-in Admin menu, then sign out removes Team state and routes to login", async () => {
  const user = userEvent.setup();
  fetchMock
    .mockResolvedValueOnce(response(account))
    .mockResolvedValueOnce(response(emptyTeam));
  await renderRouter("./app", { initialUrl: "/team" });
  expect(await screen.findByText("Administrator")).toBeOnTheScreen();
  expect(await screen.findByText(owner.username)).toBeOnTheScreen();
  expect(
    await screen.findByText("No Salesmen have joined yet."),
  ).toBeOnTheScreen();
  expect(
    queryClient.getQueryData([
      owner.tenantId,
      owner.id,
      "employees",
      { page: 1 },
    ]),
  ).toBeDefined();
  await user.press(screen.getByRole("button", { name: "Open side menu" }));
  expect(
    screen.getByRole("link", { name: "Navigate to Team Management" }),
  ).toBeSelected();
  expect(
    screen.getByRole("link", { name: "Navigate to Visit history" }),
  ).toBeVisible();
  expect(
    screen.getByRole("link", { name: "Navigate to Profile & settings" }),
  ).toBeVisible();
  expect(
    screen.getByRole("link", { name: "Open profile for Mallory" }),
  ).toBeVisible();
  expect(screen.getAllByRole("link")).toHaveLength(8);
  await user.press(screen.getByRole("button", { name: "Sign out" }));
  expect(
    await screen.findByText(/clears cached business data/),
  ).toBeOnTheScreen();
  expect(signOutProvider).not.toHaveBeenCalled();
  await user.press(screen.getByRole("button", { name: "Confirm sign-out" }));
  expect(
    await screen.findByRole("button", { name: "Continue with Google" }),
  ).toBeOnTheScreen();
  expect(screen.queryByText("Administrator")).not.toBeOnTheScreen();
  expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  expect(signOutProvider).toHaveBeenCalledTimes(1);
});

it("removes the Admin navigator when a service request rejects the session", async () => {
  const expired = () => response({ error: "Expired" }, 401);
  fetchMock
    .mockResolvedValueOnce(response(account))
    .mockResolvedValueOnce(expired());
  await renderRouter("./app", { initialUrl: "/team" });
  expect(
    await screen.findByRole("button", { name: "Continue with Google" }),
  ).toBeOnTheScreen();
  expect(
    screen.queryByRole("button", { name: "Open side menu" }),
  ).not.toBeOnTheScreen();
  expect(clearProviderCookie).toHaveBeenCalledTimes(1);
});

it("rejects an Admin in the Salesman group and offers a working route home", async () => {
  const user = userEvent.setup();
  fetchMock.mockResolvedValueOnce(response(account));
  await renderRouter("./app", { initialUrl: "/field" });
  expect(
    await screen.findByRole("heading", { name: "Access denied" }),
  ).toBeOnTheScreen();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await user.press(screen.getByRole("button", { name: "Go to home" }));
  expect(await screen.findByText("Overview")).toBeOnTheScreen();
});

it("doesn’t treat an invalid or unavailable invitation as a registration", async () => {
  const user = userEvent.setup();
  fetchMock
    .mockResolvedValueOnce(unregistered())
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(
      response({ error: "Invitation is no longer available" }, 410),
    );
  await renderRouter("./app", { initialUrl: "/invite#" + invitationToken });
  await user.press(await screen.findByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Invitation is no longer available",
  );
  expect(
    screen.queryByRole("button", { name: "Accept invitation" }),
  ).not.toBeOnTheScreen();
  expect(screen.queryByLabelText("Business name")).not.toBeOnTheScreen();
  await user.press(screen.getByRole("button", { name: "Leave invitation" }));
  expect(useInvitation.getState().token).toBeNull();
});

it("lets a signed-in Salesman dismiss an invitation without opening Admin screens", async () => {
  const user = userEvent.setup();
  fetchMock
    .mockResolvedValueOnce(response({ ...account, role: "salesman" }))
    .mockResolvedValueOnce(response(emptyShops));
  await renderRouter("./app", { initialUrl: "/invite#" + invitationToken });
  expect(await screen.findByText("Already on a team")).toBeOnTheScreen();
  await user.press(screen.getByRole("button", { name: "Dismiss invitation" }));
  expect(await screen.findByText("No available shops yet")).toBeVisible();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(screen.queryByLabelText("Open side menu")).not.toBeOnTheScreen();
  expect(useInvitation.getState().token).toBeNull();
});

const invitation = {
  id: "5f6acbf6-7323-411f-9ca4-2847fbfce43d",
  email: "rep@example.test",
  expiresAt: "2027-01-01T00:00:00.000Z",
};

it("issues a private email-bound link, handles denied clipboard access, replaces the link and revokes it", async () => {
  const user = userEvent.setup();
  const team = { ...emptyTeam, remainingSeats: 1, invitations: [invitation] };
  const firstLink = "https://app.test/invite#" + invitationToken;
  const replacement = "https://app.test/invite#" + "r".repeat(43);
  fetchMock
    .mockResolvedValueOnce(response(account))
    .mockResolvedValueOnce(response(emptyTeam))
    .mockResolvedValueOnce(response({ ...invitation, inviteUrl: firstLink }))
    .mockResolvedValueOnce(response(team))
    .mockRejectedValueOnce(new Error("lost response"))
    .mockResolvedValueOnce(response({ error: "Try again later" }, 429))
    .mockResolvedValueOnce(response({ ...invitation, inviteUrl: replacement }))
    .mockResolvedValueOnce(response(team))
    .mockResolvedValueOnce(response({ success: true }))
    .mockResolvedValueOnce(response(emptyTeam));
  await renderRouter("./app", { initialUrl: "/team" });
  const press = async (name: string) =>
    user.press(await screen.findByRole("button", { name, disabled: false }));
  const share = jest
    .spyOn(Share, "share")
    .mockResolvedValue({ action: Share.dismissedAction });
  await press("Add Salesman");
  await user.type(
    await screen.findByLabelText("Google or Apple account email"),
    "Rep@Example.test",
  );
  await press("Create invitation link");
  expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({
    submissionId: expect.any(String),
    email: invitation.email,
  });
  expect(screen.queryByText(firstLink)).not.toBeOnTheScreen();
  expect(share).not.toHaveBeenCalled();
  await press("Share invitation link");
  expect(share).toHaveBeenCalledWith({ message: firstLink });
  expect(await screen.findByText("Sharing cancelled.")).toBeVisible();
  jest.mocked(setStringAsync).mockResolvedValueOnce(false);
  await press("Copy invitation link");
  expect(await screen.findByRole("alert")).toHaveTextContent(/couldn’t copy/i);
  await press("Copy invitation link");
  expect(setStringAsync).toHaveBeenLastCalledWith(firstLink);
  expect(await screen.findByText("Invitation link copied.")).toBeOnTheScreen();
  await press("Done");
  await press("Replace link for " + invitation.email);
  await press("Create replacement link");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /Couldn’t confirm/,
  );
  await press("Create replacement link");
  expect(await screen.findByRole("alert")).toHaveTextContent("Try again later");
  await press("Create replacement link");
  await press("Copy invitation link");
  expect(setStringAsync).toHaveBeenLastCalledWith(replacement);
  await press("Done");
  await press("Revoke invite for " + invitation.email);
  await press("Revoke invitation");
  expect(fetchMock.mock.calls[4][0]).toBe(
    "https://api.test/api/users/invites/" + invitation.id + "/resend",
  );
  expect(fetchMock.mock.calls[8][0]).toBe(
    "https://api.test/api/users/invites/" + invitation.id + "/revoke",
  );
  const submissionId = (index: number) =>
    submissionIdSchema.parse(
      JSON.parse(fetchMock.mock.calls[index][1].body).submissionId,
    );
  expect(submissionId(5)).toEqual(submissionId(4));
  expect(submissionId(6)).toEqual(submissionId(4));
  expect(new Set([2, 4, 8].map(submissionId)).size).toBe(3);
  expect(screen.queryByText(invitation.email)).not.toBeOnTheScreen();
  expect(
    queryClient.getQueryData([
      owner.tenantId,
      owner.id,
      "employees",
      { page: 1 },
    ]),
  ).toEqual(emptyTeam);
});

it("keeps failed direct creation editable and distinguishes pending activation from active membership", async () => {
  const user = userEvent.setup();
  const pending = {
    ...owner,
    id: invitation.id,
    role: "salesman",
    email: invitation.email,
    username: "rep",
    pendingActivation: true,
    joinedBy: "direct",
  };
  fetchMock
    .mockResolvedValueOnce(response(account))
    .mockResolvedValueOnce(response(emptyTeam))
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(response(pending, 201))
    .mockResolvedValueOnce(
      response({
        ...emptyTeam,
        salesmen: [pending],
        counts: { ...emptyTeam.counts, pending: 1 },
        remainingSeats: 1,
        pagination: { ...emptyTeam.pagination, totalCount: 1, totalPages: 1 },
      }),
    );
  await renderRouter("./app", { initialUrl: "/team" });
  await user.press(
    await screen.findByRole("button", {
      name: "Add Salesman",
      disabled: false,
    }),
  );
  await user.type(
    await screen.findByLabelText("Google or Apple account email"),
    invitation.email,
  );
  await user.press(
    screen.getByRole("button", { name: "Add directly instead" }),
  );
  await user.type(screen.getByLabelText("Username"), pending.username);
  const submit = screen.getByRole("button", { name: "Create profile" });
  await user.press(submit);
  expect(await screen.findByRole("alert")).toHaveTextContent(/connection/i);
  expect(screen.getByLabelText("Username")).toHaveDisplayValue(
    pending.username,
  );
  await user.press(submit);
  await user.press(await screen.findByRole("button", { name: "Done" }));
  expect(await screen.findByText("Awaiting first sign-in")).toBeOnTheScreen();
  expect(JSON.parse(fetchMock.mock.calls[3][1].body)).toEqual({
    submissionId: expect.any(String),
    username: pending.username,
    email: pending.email,
  });
  expect(fetchMock.mock.calls[3][1].body).toEqual(
    fetchMock.mock.calls[2][1].body,
  );
});
