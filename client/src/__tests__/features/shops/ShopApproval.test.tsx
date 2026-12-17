import "react-native-reanimated";
import { act, screen, userEvent, waitFor } from "@testing-library/react-native";
import { onlineManager } from "@tanstack/react-query";
import { renderRouter } from "expo-router/testing-library";
import { shopTransitionSchemas, type ShopReview } from "@sales-app/shared";
import { queryClient } from "../../../lib/queryClient";
import { pendingReview, shopAdmin, store } from "../../../test/shop-fixtures";

jest.mock("expo-network", () => ({
  addNetworkStateListener: () => ({ remove: jest.fn() }),
}));
jest.unmock("expo-router");
jest.unmock("react-native-safe-area-context");
jest.mock("../../../../global.css", () => ({}));
jest.mock("../../../lib/constants", () => ({
  API_BASE_URL: "https://api.test",
}));

const reviewUrl = `/shop-approvals/${store.id}`;
const endpoint = `/api/shops/${store.id}`;
const scope = [shopAdmin.tenantId, shopAdmin.id];
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
const originalFetch = globalThis.fetch;
const list = jest.fn();
const read = jest.fn();
const decide = jest.fn();
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const { pagination } = pendingReview;
let current: ShopReview;
let role: "admin" | "salesman";

function record(result: "approved" | "rejected", reason = "Incorrect address") {
  const version = current.shop.version + 1;
  current = {
    ...current,
    shop: { ...current.shop, approvalStatus: result, version },
    lastRejectionReason: result === "rejected" ? reason : null,
    history: [
      {
        id: "27ce45cc-e202-4004-b7a6-ee09fd115412",
        version,
        actorName: shopAdmin.username,
        actorUserId: shopAdmin.id,
        createdAt: store.createdAt,
        ...(result === "rejected"
          ? { eventType: "rejected", reason, cancelledOrderCount: 2 }
          : { eventType: "approved", reason: null }),
      },
      ...current.history,
    ],
    pagination: { ...pagination, totalCount: 2 },
  };
}

beforeEach(() => {
  role = "admin";
  current = pendingReview;
  read.mockImplementation(() => reply(current));
  list.mockImplementation(() => {
    const waiting = current.shop.approvalStatus === "pending_approval";
    return reply({
      shops: waiting ? [current.shop] : [],
      pagination: waiting
        ? pagination
        : { ...pagination, totalCount: 0, totalPages: 0 },
    });
  });
  globalThis.fetch = jest.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const { pathname, searchParams } = new URL(String(input));
      if (pathname === "/api/users/me") return reply({ ...shopAdmin, role });
      if (pathname === "/api/shops") return list(searchParams);
      if (pathname === endpoint + "/review") return read(searchParams);
      if (init?.method === "POST")
        return decide(pathname, JSON.parse(String(init.body)));
      if (pathname === "/api/notifications/unread-count")
        return reply({ unreadCount: 0 });
      if (pathname === "/api/dashboard/metrics")
        return reply({
          totalRevenue: "0.00",
          totalVisits: 0,
          activeSalesmen: 1,
          pendingApprovals:
            current.shop.approvalStatus === "pending_approval" ? 1 : 0,
        });
      if (pathname === "/api/orders")
        return reply({
          orders: [],
          pagination: { ...pagination, totalCount: 0, totalPages: 0 },
        });
      if (pathname === "/api/visits")
        return reply({
          visits: [],
          pagination: { ...pagination, totalCount: 0, totalPages: 0 },
        });
      throw new Error("Unexpected request " + pathname);
    },
  );
});

afterEach(() => {
  queryClient.clear();
  onlineManager.setOnline(true);
  globalThis.fetch = originalFetch;
  [list, read, decide].forEach((mock) => mock.mockReset());
});

it("opens the dashboard count, filters pending shops, waits for approval and updates the queue and dashboard", async () => {
  const user = userEvent.setup();
  let finish!: (response: Response) => void;
  decide.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  await renderRouter("./app", { initialUrl: "/dashboard" });
  await user.press(await button("Shops awaiting approval, 1"));
  expect(await screen.findByText("1 shop awaiting review")).toBeVisible();
  expect(Object.fromEntries(list.mock.calls[0][0])).toEqual({
    page: "1",
    limit: "10",
    approvalStatus: "pending_approval",
  });
  await user.press(await button("Review " + store.name));
  await user.press(await button("Approve"));
  expect(screen.getByText(/Location trust stays unchanged/)).toBeVisible();
  expect(decide).not.toHaveBeenCalled();
  await user.press(await button("Cancel"));
  await user.press(await button("Approve"));
  await user.press(await button("Confirm approval"));
  expect(await button("Confirm approval")).toBeDisabled();
  expect(screen.queryByText("Shop approved.")).not.toBeOnTheScreen();
  expect(decide).toHaveBeenCalledTimes(1);
  const [path, command] = decide.mock.calls[0];
  expect(path).toBe(endpoint + "/approve");
  expect(shopTransitionSchemas.approve.parse(command)).toEqual({
    expectedVersion: 1,
    submissionId: expect.any(String),
  });
  record("approved");
  await act(() => finish(reply(current.shop)));
  expect(await screen.findByText("Shop approved.")).toBeVisible();
  expect(await screen.findByText("Approved · Owner")).toBeVisible();
  expect(screen.getByText("Awaiting confirmation · Untrusted")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Approve" }),
  ).not.toBeOnTheScreen();
  await user.press(await button("Back"));
  expect(await screen.findByText("No pending approvals")).toBeVisible();
  await user.press(await button("Back"));
  expect(await button("Shops awaiting approval, 0")).toBeVisible();
}, 15_000);

it("hides a stale empty approval queue until a successful retry", async () => {
  const user = userEvent.setup();
  record("approved");
  await renderRouter("./app", { initialUrl: "/shop-approvals" });
  expect(await screen.findByText("No pending approvals")).toBeVisible();
  list.mockResolvedValueOnce(reply({ error: "Unavailable" }, 503));
  await user.press(await button("Refresh"));
  expect(await button("Retry")).toBeEnabled();
  expect(screen.queryByText("No pending approvals")).not.toBeOnTheScreen();
  expect(screen.queryByLabelText("Loading approvals")).not.toBeOnTheScreen();
  await user.press(await button("Retry"));
  expect(await screen.findByText("No pending approvals")).toBeVisible();
});

it("opens the Shop list review, requires a rejection reason and preserves the same request after a lost response", async () => {
  const user = userEvent.setup();
  decide
    .mockRejectedValueOnce(new Error("lost response"))
    .mockImplementationOnce(() => {
      record("rejected");
      return reply(current.shop);
    });
  const orders = [...scope, "orders", { page: 1 }];
  await renderRouter("./app", { initialUrl: "/shops" });
  expect(await button("Pending approvals (1)")).toBeVisible();
  queryClient.setQueryData(orders, []);
  await user.press(await button("Review " + store.name));
  await user.press(await button("Reject"));
  const input = screen.getByLabelText("Rejection reason");
  await user.type(input, "  ");
  expect(await button("Confirm rejection")).toBeDisabled();
  await user.type(input, "Incorrect address ");
  read.mockRejectedValueOnce(new TypeError("offline"));
  await user.press(await button("Confirm rejection"));
  expect(await screen.findByRole("alert")).toHaveTextContent(/shop status/);
  expect(await button("Confirm rejection")).toBeDisabled();
  expect(input).toHaveDisplayValue("  Incorrect address ");
  await user.press(await button("Retry"));
  expect(decide).toHaveBeenCalledTimes(1);
  expect(await screen.findByText(/Couldn’t confirm the result/)).toBeVisible();
  expect(input).toHaveDisplayValue("  Incorrect address ");
  await user.press(await button("Confirm rejection"));
  expect(await screen.findByText("Shop rejected.")).toBeVisible();
  expect(await screen.findByText("2 orders cancelled")).toBeVisible();
  expect(screen.getByText("Rejection reason")).toBeVisible();
  expect(decide).toHaveBeenCalledTimes(2);
  const [path, command] = decide.mock.calls[0];
  expect(path).toBe(endpoint + "/reject");
  expect(shopTransitionSchemas.reject.parse(command)).toEqual({
    expectedVersion: 1,
    reason: "Incorrect address",
    submissionId: expect.any(String),
  });
  expect(decide.mock.calls[1]).toEqual(decide.mock.calls[0]);
  expect(queryClient.getQueryState(orders)?.isInvalidated).toBe(true);
  await user.press(await button("Back"));
  await user.press(await button("Pending approvals (0)"));
  expect(await screen.findByText("No pending approvals")).toBeVisible();
});

it("refreshes a stale review after a competing decision and never acknowledges the losing action", async () => {
  const user = userEvent.setup();
  decide.mockImplementationOnce(() => {
    record("rejected");
    return reply({ error: "Shop has changed", current: current.shop }, 409);
  });
  await renderRouter("./app", { initialUrl: reviewUrl });
  await user.press(await button("Approve"));
  await user.press(await button("Confirm approval"));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /This shop changed/,
  );
  expect(await screen.findByText("Rejected · Owner")).toBeVisible();
  expect(screen.queryByText("Shop approved.")).not.toBeOnTheScreen();
  expect(
    screen.queryByRole("button", { name: "Approve" }),
  ).not.toBeOnTheScreen();
  expect(decide).toHaveBeenCalledTimes(1);
});

it("shows device evidence and earlier history for a resubmission, then withdraws stale controls on refresh", async () => {
  const user = userEvent.setup();
  const cursor = "a".repeat(64);
  const location = current.shop.referenceLocation;
  current = {
    shop: {
      ...current.shop,
      version: 11,
      addressLine: null,
      referenceLocation: {
        ...location,
        source: "device_current",
        reportedHorizontalAccuracyM: 12.4,
        requestedAccuracy: "highest",
        permissionPrecision: "precise",
        fixTime: store.createdAt,
        mockedSignal: "not_mocked",
      },
    },
    registeredByName: pendingReview.registeredByName,
    lastRejectionReason: "Wrong number",
    history: [
      {
        ...pendingReview.history[0],
        eventType: "resubmitted",
        version: 11,
        reason: null,
      },
    ],
    pagination: {
      ...pagination,
      totalCount: 11,
      totalPages: 2,
      nextCursor: cursor,
    },
  };
  await renderRouter("./app", { initialUrl: reviewUrl });
  expect(await screen.findByText("Registered by Ravi Patil")).toBeVisible();
  expect(screen.getByText("Reported accuracy 12.4 m")).toBeVisible();
  expect(screen.getByText("Precise permission")).toBeVisible();
  expect(screen.getByText("No mock location detected")).toBeVisible();
  expect(screen.getByText("No address provided")).toBeVisible();
  expect(screen.getByText("Previous rejection reason")).toBeVisible();
  expect(screen.getByText("Wrong number")).toBeVisible();
  read.mockResolvedValueOnce(
    reply({
      ...current,
      history: pendingReview.history,
      pagination: { ...current.pagination, currentPage: 2, nextCursor: null },
    }),
  );
  await user.press(await button("Next"));
  expect(
    await screen.findByText("Submitted for approval · Ravi Patil"),
  ).toBeVisible();
  expect(read.mock.calls[1][0].get("cursor")).toBe(cursor);
  await user.press(await button("Approve"));
  await act(() => onlineManager.setOnline(false));
  expect(await button("Confirm approval")).toBeDisabled();
  current = {
    ...current,
    shop: { ...current.shop, version: 12, name: "Updated Shop" },
  };
  await act(() => onlineManager.setOnline(true));
  expect(await screen.findByText("Updated Shop")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Confirm approval" }),
  ).not.toBeOnTheScreen();
  expect(decide).not.toHaveBeenCalled();
});

it("hides cached review details and actions when the refreshed request is denied", async () => {
  const user = userEvent.setup();
  await renderRouter("./app", { initialUrl: reviewUrl });
  await user.press(await button("Reject"));
  await user.paste(screen.getByLabelText("Rejection reason"), "Private draft");
  await act(() => onlineManager.setOnline(false));
  read.mockResolvedValueOnce(reply({ error: "Forbidden" }, 403));
  await act(() => onlineManager.setOnline(true));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "This shop is unavailable.",
  );
  expect(screen.queryByText(store.name)).not.toBeOnTheScreen();
  expect(screen.queryByLabelText("Rejection reason")).not.toBeOnTheScreen();
  expect(decide).not.toHaveBeenCalled();
  await waitFor(() =>
    expect(
      queryClient.getQueriesData({ queryKey: [...scope, "shops", store.id] }),
    ).toEqual([]),
  );
});

it.each(["/shop-approvals", reviewUrl])(
  "blocks Salesman deep links before any approval reads at %s",
  async (initialUrl) => {
    role = "salesman";
    await renderRouter("./app", { initialUrl });
    expect(
      await screen.findByRole("heading", { name: "Access denied" }),
    ).toBeVisible();
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  },
);

it("keeps pending status and cursor on a failed continuation, then refreshes from the first page", async () => {
  const user = userEvent.setup();
  const cursor = "c".repeat(64);
  const page = { ...pagination, totalCount: 11, totalPages: 2 };
  list
    .mockResolvedValueOnce(
      reply({
        shops: [current.shop],
        pagination: { ...page, nextCursor: cursor },
      }),
    )
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(
      reply({ shops: [current.shop], pagination: { ...page, currentPage: 2 } }),
    );
  await renderRouter("./app", { initialUrl: "/shop-approvals" });
  await user.press(await button("Next"));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /load pending approvals/,
  );
  await user.press(await button("Retry"));
  expect(await screen.findByText("Page 2 of 2")).toBeVisible();
  expect(Object.fromEntries(list.mock.calls[2][0])).toEqual({
    cursor,
    approvalStatus: "pending_approval",
    limit: "10",
  });
  await user.press(await button("Refresh"));
  expect(await screen.findByText("1 shop awaiting review")).toBeVisible();
  expect(list.mock.calls[3][0].get("page")).toBe("1");
});

it("can leave an uncached approval page offline and reopen a shop after reconnecting", async () => {
  const user = userEvent.setup();
  list.mockResolvedValueOnce(
    reply({
      shops: [current.shop],
      pagination: {
        ...pagination,
        totalCount: 11,
        totalPages: 2,
        nextCursor: "c".repeat(64),
      },
    }),
  );
  await renderRouter("./app", { initialUrl: "/shop-approvals" });
  await button("Next");
  await act(() => onlineManager.setOnline(false));
  expect(screen.getByRole("alert")).toHaveTextContent(
    /Showing saved approvals/,
  );
  await user.press(await button("Next"));
  expect(
    await screen.findByText("Reconnect to load pending approvals."),
  ).toBeVisible();
  expect(screen.queryByLabelText("Loading approvals")).not.toBeOnTheScreen();
  expect(list).toHaveBeenCalledTimes(1);
  await user.press(await button("Back to results"));
  await user.press(await button("Review " + store.name));
  expect(
    await screen.findByText("Reconnect to load the latest shop details."),
  ).toBeVisible();
  expect(screen.queryByLabelText("Loading shop review")).not.toBeOnTheScreen();
  expect(read).not.toHaveBeenCalled();
  await act(() => onlineManager.setOnline(true));
  expect(await button("Approve")).toBeEnabled();
  expect(read).toHaveBeenCalledTimes(1);
});

it("keeps the acknowledged decision visible and stale pending controls hidden when refreshing history fails", async () => {
  const user = userEvent.setup();
  decide.mockImplementationOnce(() => {
    record("approved");
    read.mockRejectedValueOnce(new Error("offline"));
    return reply(current.shop);
  });
  await renderRouter("./app", { initialUrl: reviewUrl });
  await user.press(await button("Approve"));
  await user.press(await button("Confirm approval"));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /latest shop details/,
  );
  expect(screen.getByText("Shop approved.")).toBeVisible();
  expect(screen.queryByText("Pending Approval")).not.toBeOnTheScreen();
  expect(
    screen.queryByRole("button", { name: "Reject" }),
  ).not.toBeOnTheScreen();
  await user.press(await button("Retry"));
  expect(await screen.findByText("Approved · Owner")).toBeVisible();
  expect(decide).toHaveBeenCalledTimes(1);
});
