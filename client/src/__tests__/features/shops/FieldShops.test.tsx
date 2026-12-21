import {
  act,
  fireEvent,
  render,
  screen,
  userEvent,
} from "@testing-library/react-native";
import {
  QueryClient,
  QueryClientProvider,
  onlineManager,
} from "@tanstack/react-query";
import { router, useIsFocused } from "expo-router";
import FieldShops from "../../../../app/(salesman)/field/index";
import { useAuthStore } from "../../../stores/authStore";
import { bakery, mapItem, shopAdmin, store } from "../../../test/shop-fixtures";

jest.mock("../../../lib/constants", () => ({
  API_BASE_URL: "https://api.test",
}));
jest.mock("expo-router", () => ({
  router: { push: jest.fn() },
  useIsFocused: jest.fn(),
}));

const rep = { ...shopAdmin, id: bakery.id, role: "salesman" } as const;
const submitted = {
  ...bakery,
  registeredByUserId: rep.id,
  rejectionReason: null,
};
const rejected = {
  ...submitted,
  approvalStatus: "rejected",
  rejectionReason: "Check the address.",
};
const pagination = {
  currentPage: 1,
  totalPages: 1,
  limit: 10,
  totalCount: 1,
  nextCursor: null,
};
const response = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
const page = (...shops: unknown[]) =>
  response({
    shops,
    pagination: {
      ...pagination,
      totalCount: shops.length,
      totalPages: shops.length ? 1 : 0,
    },
  });
const requests = jest.fn();
const totals = jest.fn();
const activity = {
  totalRevenue: "251040.50",
  totalVisits: 12,
  pendingApprovals: 2,
  activeSalesmen: 1,
};
const originalFetch = globalThis.fetch;
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const contact = /^(Call |WhatsApp |Directions to )/;

beforeEach(() => {
  useAuthStore.setState({ status: "signedIn", user: rep });
  jest.mocked(useIsFocused).mockReturnValue(true);
  totals.mockImplementation(() => response(activity));
  globalThis.fetch = async (url, init) =>
    String(url).endsWith("/api/notifications/unread-count")
      ? response({ unreadCount: 2 })
      : String(url).endsWith("/api/dashboard/metrics")
        ? totals(init?.headers)
        : requests(String(url), init?.signal);
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  onlineManager.setOnline(true);
  requests.mockReset();
  totals.mockReset();
  jest.clearAllMocks();
});

async function directory() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  await render(<FieldShops />, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  return client;
}

it("links personal totals to the pending submissions of this user, independently of available shops", async () => {
  const user = userEvent.setup();
  requests.mockImplementation(() => page());
  await directory();
  expect(await screen.findByText("No available shops yet")).toBeVisible();
  expect(button("My order value, ₹2,51,040.50, all time")).toBeEnabled();
  expect(button("Accepted visits, 12, all time")).toBeEnabled();
  expect(
    screen.getByText("All time · Excludes cancelled orders"),
  ).toBeVisible();
  expect(
    screen.queryByText(/active salesmen|review shops|revenue|today/i),
  ).not.toBeOnTheScreen();
  expect(totals).toHaveBeenCalledWith(
    expect.objectContaining({ "X-Expected-User": rep.id }),
  );
  await user.press(button("2 shops awaiting approval"));
  expect(button("My Submissions")).toBeSelected();
  expect(requests.mock.calls[1][0]).toContain(
    "/api/shops/submissions?page=1&limit=10&sort=name_asc&approvalStatus=pending_approval",
  );
  expect(screen.queryByText("My order value")).not.toBeOnTheScreen();
  expect(totals).toHaveBeenCalledTimes(1);
});

it("keeps shop access during a failed activity read and drops saved metrics on denial", async () => {
  const user = userEvent.setup();
  requests.mockImplementation(() => page(store));
  totals.mockRejectedValueOnce(new TypeError("offline"));
  const client = await directory();
  await screen.findByText("Couldn’t load your activity.");
  expect(button(/^Shop Shree/)).toBeEnabled();
  expect(screen.queryByText("₹0.00")).not.toBeOnTheScreen();
  await user.press(button("Retry activity"));
  expect(await screen.findByText("₹2,51,040.50")).toBeVisible();
  await act(() => onlineManager.setOnline(false));
  expect(screen.getByText("Showing saved activity.")).toBeVisible();
  totals.mockRejectedValueOnce(new TypeError("offline"));
  await act(() => onlineManager.setOnline(true));
  expect(
    await screen.findByText("Couldn’t refresh. Showing saved activity."),
  ).toBeVisible();
  expect(screen.getByText("₹2,51,040.50")).toBeVisible();
  totals.mockResolvedValueOnce(response({ error: "Forbidden" }, 403));
  await user.press(button("Retry activity"));
  expect(
    await screen.findByText("You don’t have access to your activity."),
  ).toBeVisible();
  expect(screen.queryByText("₹2,51,040.50")).not.toBeOnTheScreen();
  expect(
    client.getQueriesData({ queryKey: [rep.tenantId, rep.id, "dashboard"] }),
  ).toEqual([]);
  expect(button(/^Shop Shree/)).toBeEnabled();
});

it("shows a colleague’s shop, then only the Salesman’s own submissions with their current status", async () => {
  const user = userEvent.setup();
  requests.mockResolvedValueOnce(page(store)).mockResolvedValueOnce(
    page(rejected, {
      ...store,
      registeredByUserId: rep.id,
      rejectionReason: null,
    }),
  );
  await directory();
  await screen.findByText(store.name);
  expect(button("Available Shops")).toBeSelected();
  expect(screen.getAllByRole("button", { name: contact })).toHaveLength(3);
  expect(requests).toHaveBeenCalledTimes(1);
  expect(requests.mock.calls[0][0]).toBe(
    "https://api.test/api/shops?page=1&limit=10&sort=name_asc",
  );
  await user.press(button(/^Shop Shree/));
  expect(router.push).toHaveBeenCalledWith({
    pathname: "/field/shops/[shopId]",
    params: { shopId: store.id },
  });

  await user.press(button("My Submissions"));
  expect(await screen.findByText(/Check the address/)).toBeVisible();
  expect(requests.mock.calls[1][0]).toBe(
    "https://api.test/api/shops/submissions?page=1&limit=10&sort=name_asc",
  );
  expect(screen.getByText("Approved")).toBeVisible();
  expect(button("Call " + store.name)).toBeEnabled();
  expect(screen.getAllByRole("button", { name: contact })).toHaveLength(3);
  expect(
    screen.queryByRole("button", {
      name: /Review|Resubmit|New order|Switch to Map/,
    }),
  ).not.toBeOnTheScreen();
  await user.press(button(/^Shop Corner/));
  expect(router.push).toHaveBeenLastCalledWith({
    pathname: "/field/shops/[shopId]",
    params: { shopId: bakery.id, source: "submissions" },
  });
  await user.press(button("Register shop"));
  expect(router.push).toHaveBeenLastCalledWith("/field/shops/new");
});

it("resets server cursors for search, submission approval filters and the Available view", async () => {
  const user = userEvent.setup();
  const cursor = "s".repeat(80);
  const results = { ...pagination, totalCount: 11, totalPages: 2 };
  requests
    .mockResolvedValueOnce(page())
    .mockResolvedValueOnce(
      response({
        shops: [submitted],
        pagination: { ...results, nextCursor: cursor },
      }),
    )
    .mockResolvedValueOnce(
      response({ shops: [], pagination: { ...results, currentPage: 2 } }),
    )
    .mockResolvedValueOnce(page(rejected))
    .mockResolvedValueOnce(
      page({ ...submitted, approvalStatus: "pending_approval" }),
    )
    .mockResolvedValueOnce(page(bakery));
  await directory();
  expect(await screen.findByText("No available shops yet")).toBeVisible();
  await user.press(button("My Submissions"));
  await user.press(await screen.findByRole("button", { name: "Next" }));
  await screen.findByText("Page 2 of 2");
  expect(requests.mock.calls[2][0]).toContain("submissions?cursor=" + cursor);
  await user.type(screen.getByLabelText("Search by name"), "Corner");
  await screen.findByText("Rejected");
  expect(requests.mock.calls[3][0]).toContain(
    "submissions?page=1&limit=10&search=Corner",
  );
  await user.press(button("Filter and sort options"));
  expect(screen.queryByText("Include archived")).not.toBeOnTheScreen();
  await user.press(button("Filter Pending Approval"));
  await user.press(button("Apply filters"));
  await screen.findByText("Pending Approval");
  expect(requests.mock.calls[4][0]).toContain(
    "submissions?page=1&limit=10&search=Corner&sort=name_asc&approvalStatus=pending_approval",
  );
  expect(screen.queryByRole("button", { name: contact })).not.toBeOnTheScreen();
  expect(screen.queryByText(/Check the address/)).not.toBeOnTheScreen();
  await user.press(button("Available Shops"));
  await screen.findByText(bakery.name);
  expect(requests.mock.calls[5][0]).toBe(
    "https://api.test/api/shops?page=1&limit=10&search=Corner&sort=name_asc",
  );
});

it("cancels a previous lookup and never replaces submissions with its late response", async () => {
  const user = userEvent.setup();
  let finish!: (result: Response) => void;
  requests
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    )
    .mockResolvedValueOnce(page());
  await directory();
  expect(screen.getByLabelText("Loading shops")).toBeVisible();
  expect(screen.queryByText("No available shops yet")).not.toBeOnTheScreen();
  await user.press(button("My Submissions"));
  expect(await screen.findByText("No submissions yet")).toBeVisible();
  expect(requests.mock.calls[0][1].aborted).toBe(true);
  await act(() => finish(page(store)));
  expect(screen.queryByText(store.name)).not.toBeOnTheScreen();
});

it("shows off-page matches on the map without fetching another list page and restores on Back", async () => {
  const user = userEvent.setup();
  requests.mockImplementation((url: string) =>
    url.endsWith("/api/shops/map")
      ? response({ shops: [mapItem(bakery), mapItem(store)], hasMore: false })
      : page(store),
  );
  await directory();
  await user.press(
    await screen.findByRole("button", { name: "Switch to Map view" }),
  );
  await fireEvent(screen.getByTestId("shop-map-view"), "layout", {
    nativeEvent: { layout: { width: 360, height: 680 } },
  });
  await fireEvent(screen.getByTestId("map-view"), "mapReady");
  await fireEvent(screen.getByTestId("map-view"), "layout", {
    nativeEvent: { layout: { width: 360, height: 440 } },
  });
  expect(
    await screen.findByTestId("shop-marker-" + bakery.id),
  ).toBeOnTheScreen();
  expect(screen.queryByRole("button", { name: contact })).not.toBeOnTheScreen();
  expect(
    screen.queryByRole("button", { name: "My Submissions" }),
  ).not.toBeOnTheScreen();
  await user.press(button("View details for " + bakery.name));
  expect(router.push).toHaveBeenCalledWith({
    pathname: "/field/shops/[shopId]",
    params: { shopId: bakery.id },
  });
  jest.mocked(useIsFocused).mockReturnValue(false);
  await screen.rerender(<FieldShops />);
  expect(screen.queryByTestId("shop-map-view")).not.toBeOnTheScreen();
  jest.mocked(useIsFocused).mockReturnValue(true);
  await screen.rerender(<FieldShops />);
  expect(
    await screen.findByTestId("shop-marker-" + bakery.id),
  ).toBeOnTheScreen();
  await user.press(button("Switch to List view"));
  expect(screen.queryByTestId("shop-map-view")).not.toBeOnTheScreen();
  expect(button("Call " + store.name)).toBeEnabled();
  await user.press(button("Switch to Map view"));
  expect(
    await screen.findByTestId("shop-marker-" + bakery.id),
  ).toBeOnTheScreen();
  expect(
    requests.mock.calls.filter(([url]) => url.includes("/api/shops?")),
  ).toHaveLength(2);
  expect(
    requests.mock.calls.filter(([url]) => url.endsWith("/api/shops/map")),
  ).toHaveLength(3);
});

it("keeps the same list rows across Back and disables contacts in place until the new page arrives", async () => {
  let finish!: (result: Response) => void;
  requests.mockResolvedValueOnce(page(bakery, store)).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const client = await directory();
  const row = await screen.findByRole("button", { name: /^Shop Shree/ });
  const actions = screen.getAllByRole("button", { name: contact });
  expect(actions).toHaveLength(6);
  await userEvent.setup().press(row);
  jest.mocked(useIsFocused).mockReturnValue(false);
  await screen.rerender(<FieldShops />);
  await act(() => client.invalidateQueries());
  expect(requests).toHaveBeenCalledTimes(1);
  expect(
    screen.queryByRole("button", { name: /^Shop Shree/ }),
  ).not.toBeOnTheScreen();

  jest.mocked(useIsFocused).mockReturnValue(true);
  await screen.rerender(<FieldShops />);
  await screen.findByText(/Refreshing/);
  // The original native row must survive, not a new list at scroll offset 0.
  expect(row).toBeVisible();
  for (const action of actions) {
    expect(action).toBeVisible();
    expect(action).toBeDisabled();
  }
  await act(() => finish(page(bakery, store)));
  await screen.findByRole("button", {
    name: "Call " + store.name,
    disabled: false,
  });
  for (const action of actions) expect(action).toBeEnabled();
});

it("distinguishes an empty directory from an unfetched page while offline", async () => {
  const user = userEvent.setup();
  requests
    .mockResolvedValueOnce(page())
    .mockResolvedValueOnce(response({ error: "Unavailable" }, 503));
  await directory();
  expect(await screen.findByText("No available shops yet")).toBeVisible();
  await user.press(button("Refresh shops"));
  expect(await screen.findByRole("button", { name: "Retry" })).toBeEnabled();
  expect(screen.queryByText("No available shops yet")).not.toBeOnTheScreen();
  expect(screen.queryByText("0 shops")).not.toBeOnTheScreen();
  await act(() => onlineManager.setOnline(false));
  expect(screen.getByRole("alert")).toHaveTextContent(
    "You’re offline. Reconnect to refresh shops.",
  );
  expect(screen.queryByText("No available shops yet")).not.toBeOnTheScreen();
  expect(screen.queryByLabelText("Loading shops")).not.toBeOnTheScreen();
  await user.press(button("My Submissions"));
  expect(screen.getByRole("alert")).toHaveTextContent(
    "You’re offline. Reconnect to load shops.",
  );
  expect(screen.queryByText("No submissions yet")).not.toBeOnTheScreen();
  expect(requests).toHaveBeenCalledTimes(2);
});

it("hides actions after network loss, retries and removes cached pages on denial", async () => {
  const user = userEvent.setup();
  requests
    .mockResolvedValueOnce(page(store))
    .mockRejectedValueOnce(new TypeError("offline"))
    .mockResolvedValueOnce(page(bakery))
    .mockResolvedValueOnce(response({ error: "Forbidden" }, 403));
  const client = await directory();
  await screen.findByText(store.name);
  await act(() => onlineManager.setOnline(false));
  expect(screen.getByRole("alert")).toHaveTextContent(/offline/);
  expect(button("Refresh shops")).toBeDisabled();
  expect(button("Register shop")).toBeDisabled();
  expect(screen.queryByRole("button", { name: contact })).not.toBeOnTheScreen();
  await act(() => onlineManager.setOnline(true));
  await screen.findByText(/Showing saved shops/);
  expect(screen.getByText(store.name)).toBeVisible();
  expect(screen.queryByRole("button", { name: contact })).not.toBeOnTheScreen();
  await user.press(button("Retry"));
  expect(await screen.findByText(bakery.name)).toBeVisible();
  await user.press(button("Refresh shops"));
  expect(await screen.findByText("Access denied")).toBeVisible();
  expect(screen.queryByText(bakery.name)).not.toBeOnTheScreen();
  expect(
    client.getQueriesData({ queryKey: [rep.tenantId, rep.id, "shops"] }),
  ).toEqual([]);
});

it("rejects an unavailable shop or someone else's submission instead of leaking it into the list", async () => {
  const user = userEvent.setup();
  requests
    .mockResolvedValueOnce(
      page({ ...store, approvalStatus: "pending_approval" }),
    )
    .mockResolvedValueOnce(page(store))
    .mockResolvedValueOnce(page({ ...store, rejectionReason: null }));
  await directory();
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /Couldn’t load shops/,
  );
  expect(screen.queryByText(store.name)).not.toBeOnTheScreen();
  await user.press(button("Retry"));
  await screen.findByText(store.name);
  await user.press(button("My Submissions"));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /Couldn’t load shops/,
  );
  expect(screen.queryByText(store.name)).not.toBeOnTheScreen();
});
