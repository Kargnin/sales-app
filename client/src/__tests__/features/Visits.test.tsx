import "react-native-reanimated";
import { Linking } from "react-native";
import {
  act,
  fireEvent,
  screen,
  userEvent,
  waitFor,
} from "@testing-library/react-native";
import { onlineManager } from "@tanstack/react-query";
import { renderRouter } from "expo-router/testing-library";
import type { AdminVisitDetail, Notification } from "@sales-app/shared";
import { useAuthStore } from "../../stores/authStore";
import { queryClient } from "../../lib/queryClient";
import { shopAdmin, store } from "../../test/shop-fixtures";
import { orderDetail } from "../../test/order-detail";
import {
  visitDetail,
  visitRow,
  visitOrder,
  visitTeam,
} from "../../test/visit-detail";

jest.mock("expo-network", () => ({
  addNetworkStateListener: () => ({ remove: jest.fn() }),
}));
jest.unmock("expo-router");
jest.unmock("react-native-safe-area-context");
jest.mock("../../../global.css", () => ({}));
jest.mock("../../lib/constants", () => ({ API_BASE_URL: "https://api.test" }));

const { id, salesmanId } = visitDetail;
const path = "/visits/" + id;
const endpoint = "/api" + path;
const originalFetch = globalThis.fetch;
const session = jest.fn(),
  team = jest.fn(),
  list = jest.fn(),
  detail = jest.fn(),
  photo = jest.fn(),
  command = jest.fn();
const reply = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status });
const user = userEvent.setup();
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = async (name: string | RegExp) =>
  user.press(await screen.findByRole("button", { name, disabled: false }));
const { pagination } = visitTeam;
const resolvedAt = "2026-12-16T06:10:00.000Z";
const notices: Notification[] = [
  {
    id: store.id,
    type: "visit_status",
    destination: "visit_review",
    relatedEntityId: id,
    title: "Visit ready",
    message: "Review now.",
    isRead: false,
    createdAt: visitOrder.createdAt,
  },
  {
    id: visitOrder.id,
    type: "visit_status",
    destination: "visit_detail",
    relatedEntityId: id,
    title: "Closed",
    message: "Session closed.",
    isRead: true,
    createdAt: visitOrder.createdAt,
  },
];

let visit: AdminVisitDetail;
beforeEach(() => {
  visit = visitDetail;
  session.mockReturnValue(shopAdmin);
  team.mockImplementation(() => reply(visitTeam));
  list.mockImplementation(() => reply({ visits: [visitRow], pagination }));
  detail.mockImplementation(() => reply(visit));
  globalThis.fetch = jest.fn(
    async (input: RequestInfo | URL, config?: RequestInit) => {
      const { pathname, searchParams } = new URL(String(input));
      if (pathname === "/api/users/me") return reply(session());
      if (pathname === "/api/users") return team();
      if (pathname === "/api/shops")
        return reply({ shops: [store], pagination });
      if (pathname === "/api/shops/" + store.id) return reply(store);
      if (pathname === "/api/notifications")
        return reply({
          notifications: notices,
          pagination,
          readThrough: "x".repeat(64),
          unreadCount: 1,
        });
      if (pathname === "/api/notifications/unread-count")
        return reply({ unreadCount: 1 });
      if (pathname === "/api/visits")
        return list(Object.fromEntries(searchParams));
      if (pathname === endpoint) return detail();
      if (pathname === endpoint + "/photo") return photo(config);
      if (config?.method === "POST")
        return command(pathname, JSON.parse(String(config.body)));
      if (pathname === "/api/orders/" + visitOrder.id) {
        const {
          startedAt,
          reviewStatus,
          hadLivePhoto,
          missingPhotoReason,
          failureReasons,
        } = visit;
        return reply({
          ...orderDetail,
          ...visitOrder,
          creatorName: visit.salesmanName,
          creatorRole: "salesman",
          allowedActions: ["cancel"],
          visit: {
            startedAt,
            reviewStatus,
            hadLivePhoto,
            missingPhotoReason,
            failureReasons,
          },
        });
      }
      throw new Error("Unknown request");
    },
  );
});
afterEach(() => {
  queryClient.clear();
  onlineManager.setOnline(true);
  globalThis.fetch = originalFetch;
  jest.restoreAllMocks();
  [session, team, list, detail, photo, command].forEach((mock) =>
    mock.mockReset(),
  );
});
const open = (initialUrl = path) => renderRouter("./app", { initialUrl });

it.each(["/visits", path])(
  "denies Salesman navigation to %s before loading data",
  async (route) => {
    session.mockReturnValue({ ...shopAdmin, role: "salesman" });
    await open(route);
    expect(
      await screen.findByRole("heading", { name: "Access denied" }),
    ).toBeVisible();
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  },
);

it("filters the server queue by local day, Shop prefix and Salesman, then resets the cursor on verification change", async () => {
  const cursor = "c".repeat(64);
  list.mockImplementation(({ cursor: next }) =>
    reply({
      visits: [visitRow],
      pagination: {
        ...pagination,
        totalPages: 2,
        totalCount: 11,
        currentPage: next ? 2 : 1,
        nextCursor: next ? null : cursor,
      },
    }),
  );
  await open("/visits");
  await press("Review queue");
  await press("Today");
  await press("Filter visits");
  await press(/Ravi · ravi/);
  await press("Apply filters");
  await user.paste(screen.getByLabelText("Search by shop name"), " Shree ");
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  const filters = {
    limit: "10",
    search: "Shree",
    salesmanId,
    from: start.toISOString(),
    until: end.toISOString(),
  };
  await waitFor(() =>
    expect(list).toHaveBeenLastCalledWith({
      ...filters,
      page: "1",
      queue: "review",
    }),
  );
  await press("Next");
  expect(await screen.findByText("Page 2 of 2")).toBeVisible();
  expect(list).toHaveBeenLastCalledWith({
    ...filters,
    cursor,
    queue: "review",
  });
  await press(/View visit at Shree/);
  await screen.findByText("Spoke to the manager.");
  await press("Back");
  expect(await screen.findByText("Page 2 of 2")).toBeVisible();
  await press("Filter visits");
  await press("Accepted by Admin");
  await press("Apply filters");
  expect(list).toHaveBeenLastCalledWith({
    ...filters,
    page: "1",
    reviewStatus: "admin_accepted",
  });
});

it("keeps stale rows visible on refresh error, then shows an empty queue after retry", async () => {
  await open("/visits");
  await press("Review queue");
  list.mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce(
    reply({
      visits: [],
      pagination: { ...pagination, totalPages: 0, totalCount: 0 },
    }),
  );
  await press("Refresh");
  expect(await screen.findByRole("alert")).toHaveTextContent(/saved visits/);
  expect(button(/View visit at/)).toBeVisible();
  await press("Retry");
  expect(await screen.findByText("No visits awaiting review")).toBeVisible();
  list.mockResolvedValueOnce(reply({ error: "Unavailable" }, 503));
  await press("Refresh");
  expect(await screen.findByRole("button", { name: "Retry" })).toBeEnabled();
  expect(screen.queryByText("No visits awaiting review")).not.toBeOnTheScreen();
  expect(screen.queryByText(/0 visits ready for review/)).not.toBeOnTheScreen();
  expect(screen.queryByLabelText("Loading visits")).not.toBeOnTheScreen();
  await press("Retry");
  expect(
    await screen.findByRole("button", { name: /View visit at/ }),
  ).toBeVisible();
});

it("only labels the Salesman filter empty after a successful load", async () => {
  let finish!: (response: Response) => void;
  team
    .mockResolvedValueOnce(
      reply({
        ...visitTeam,
        salesmen: [],
        counts: { ...visitTeam.counts, active: 0 },
        remainingSeats: 2,
        pagination: { ...pagination, totalCount: 0, totalPages: 0 },
      }),
    )
    .mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        finish = resolve;
      }),
    );
  await open("/visits");
  await press("Filter visits");
  const message = "No Salesmen on this page.";
  expect(await screen.findByText(message)).toBeVisible();
  await act(() => onlineManager.setOnline(false));
  expect(
    await screen.findByText(/Reconnect to refresh the team/),
  ).toBeVisible();
  expect(screen.queryByText(message)).not.toBeOnTheScreen();
  await act(() => onlineManager.setOnline(true));
  expect(await screen.findByText("Refreshing team…")).toBeVisible();
  expect(screen.queryByText(message)).not.toBeOnTheScreen();
  await act(() => finish(reply({ error: "Unavailable" }, 503)));
  expect(await screen.findByText("Couldn’t load the team.")).toBeVisible();
  expect(screen.queryByText(message)).not.toBeOnTheScreen();
  await press("Retry");
  expect(
    await screen.findByRole("button", { name: /Ravi · ravi/ }),
  ).toBeEnabled();
});

it("shows offline states for uncached team filters and visit details, then checks access on reconnect", async () => {
  await open("/visits");
  await screen.findByRole("button", { name: /View visit at/ });
  await act(() => onlineManager.setOnline(false));
  await press("Filter visits");
  expect(await screen.findByText("Reconnect to load the team.")).toBeVisible();
  expect(screen.queryByText("Loading team…")).not.toBeOnTheScreen();
  await press("Apply filters");
  expect(screen.getByRole("alert")).toHaveTextContent(/Showing saved visits/);
  await press(/View visit at/);
  expect(
    await screen.findByText("Reconnect to load the latest visit details."),
  ).toBeVisible();
  expect(
    screen.queryByLabelText("Loading visit details"),
  ).not.toBeOnTheScreen();
  expect(detail).not.toHaveBeenCalled();
  await act(() => onlineManager.setOnline(true));
  expect(await screen.findByText("Spoke to the manager.")).toBeVisible();
  expect(detail).toHaveBeenCalledTimes(1);
});

it("opens only the Admin notification intent and links the exact reference, both readings and the Order", async () => {
  const maps = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
  await open("/notifications");
  await press("View visit");
  expect(await screen.findByText("Manual pin · Revision 2")).toBeVisible();
  for (const value of [
    "Readings 11.12 m apart · 3.5 s between fixes",
    "Distance to shop · 1.56 m",
    "Distance to shop · 12.68 m",
    "Age at capture · 5 s",
    "Age at capture · 1.5 s",
    "Approximate permission",
    "Precise permission",
    "Visit review hold",
    "Cancellation request hold",
  ])
    expect(screen.getByText(value)).toBeVisible();
  await press("Open reading 2 in Maps");
  expect(maps).toHaveBeenCalledWith(
    "https://www.google.com/maps/search/?api=1&query=19.119811,72.84642",
  );
  expect(screen.queryByLabelText("Live camera evidence")).not.toBeOnTheScreen();
  expect(photo).not.toHaveBeenCalled();
  await press("View order");
  expect(await screen.findByText("Created by Ravi (Salesman)")).toBeVisible();
  await press("View visit");
  expect(await screen.findByText("Spoke to the manager.")).toBeVisible();
});

it("returns directly to the same visit from the first and repeated Shop links", async () => {
  await open();
  for (let i = 0; i < 2; i++) {
    await press("View shop");
    expect(await screen.findByText("Business information")).toBeVisible();
    await press("Back");
    expect(await screen.findByText("Spoke to the manager.")).toBeVisible();
  }
});

it("opens the list when reselecting the Shops tab from a Visit link", async () => {
  await open();
  await press("View shop");
  await screen.findByText("Business information");
  await user.press(await screen.findByLabelText(/^Shops, tab/));
  expect(
    await screen.findByRole("button", { name: "Register New Shop" }),
  ).toBeVisible();
});

const evidence = "Live camera evidence";
const loadPhoto = async () =>
  fireEvent(await screen.findByLabelText(evidence), "load", {
    nativeEvent: { cacheType: "none" },
  });
const failPhoto = async () =>
  fireEvent(await screen.findByLabelText(evidence), "error", {
    nativeEvent: { error: "Image failed" },
  });

it("fetches uncached evidence natively on demand and unmounts the image on cancel, hide and navigation", async () => {
  await open();
  await press("View photo");
  const image = await screen.findByLabelText(evidence);
  expect(image).toHaveProp("cachePolicy", "none");
  expect(image).toHaveProp("source", [
    {
      uri: "https://api.test" + endpoint + "/photo",
      cacheKey: expect.any(String),
      headers: {
        "X-Expected-User": shopAdmin.id,
        Cookie: "better-auth.session_token=test",
      },
    },
  ]);
  const firstKey = image.props.source[0].cacheKey;
  expect(firstKey).not.toContain(id);
  await press("Cancel photo download");
  expect(screen.queryByLabelText(evidence)).not.toBeOnTheScreen();
  await press("View photo");
  await loadPhoto();
  expect(screen.getByLabelText(evidence).props.source[0].cacheKey).not.toBe(
    firstKey,
  );
  expect(JSON.stringify(queryClient.getQueriesData({}))).not.toMatch(
    /data:image|session_token|\/photo/,
  );
  await press("Hide photo");
  expect(screen.queryByLabelText(evidence)).not.toBeOnTheScreen();
  await press("View photo");
  await loadPhoto();
  await press("View shop");
  await screen.findByText("Business information");
  await press("Back");
  expect(
    await screen.findByRole("button", { name: "View photo" }),
  ).toBeVisible();
  expect(screen.queryByLabelText(evidence)).not.toBeOnTheScreen();
  expect(photo).not.toHaveBeenCalled();
});

it("checks Visit access after a native photo error and drops evidence on denial", async () => {
  await open();
  await press("View photo");
  await failPhoto();
  expect(await screen.findByRole("alert")).toHaveTextContent(/load the photo/);
  expect(screen.queryByLabelText(evidence)).not.toBeOnTheScreen();
  expect(detail).toHaveBeenCalledTimes(2);
  await press("Retry photo");
  await loadPhoto();
  expect(button("Hide photo")).toBeEnabled();
  detail.mockResolvedValueOnce(reply({ error: "Forbidden" }, 403));
  await press("Refresh");
  expect(await screen.findByText("This visit is unavailable.")).toBeVisible();
  expect(screen.queryByLabelText(evidence)).not.toBeOnTheScreen();
  expect(screen.queryByText("Spoke to the manager.")).not.toBeOnTheScreen();
  expect(
    queryClient.getQueryData([shopAdmin.tenantId, shopAdmin.id, "visits", id]),
  ).toBeUndefined();
});

it("expires a revoked session when a failed native photo rechecks the Visit", async () => {
  await open();
  await press("View photo");
  detail.mockResolvedValueOnce(reply({ error: "Session expired" }, 401));
  await failPhoto();
  await waitFor(() => expect(useAuthStore.getState().status).toBe("signedOut"));
  expect(screen.queryByLabelText(evidence)).not.toBeOnTheScreen();
  expect(screen.queryByText("Spoke to the manager.")).not.toBeOnTheScreen();
  expect(queryClient.getQueriesData({})).toEqual([]);
});

it.each(["accept", "reject"] as const)(
  "requires an acknowledged %s decision, keeps the other hold, and never calls manual review GPS verification",
  async (decision) => {
    const accept = decision === "accept";
    const reviewStatus = accept ? "admin_accepted" : "admin_rejected";
    const confirm = accept ? "Confirm acceptance" : "Confirm rejection";
    const reason = "Checked against records";
    let finish!: (r: Response) => void;
    command.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await open();
    await press(accept ? "Accept visit" : "Reject visit");
    expect(button(confirm)).toBeDisabled();
    await user.paste(screen.getByLabelText("Reason"), "  " + reason + " ");
    await act(() => onlineManager.setOnline(false));
    expect(button(confirm)).toBeDisabled();
    await act(() => onlineManager.setOnline(true));
    expect(command).not.toHaveBeenCalled();
    await press(confirm);
    expect(command).toHaveBeenCalledWith(endpoint + "/review", {
      decision,
      reason,
      submissionId: expect.any(String),
    });
    expect(button(confirm)).toBeDisabled();
    expect(screen.queryByRole("status")).not.toBeOnTheScreen();
    const order: typeof visitOrder = {
      ...visitOrder,
      activeHolds: accept ? ["cancellation"] : ["order_review", "cancellation"],
    };
    visit = {
      ...visit,
      order,
      reviewStatus,
      canReview: false,
      resolvedAt,
      reviewReason: reason,
      reviewedByUserId: shopAdmin.id,
    };
    await act(() =>
      finish(reply({ visitId: id, reviewStatus, resolvedAt, orders: [order] })),
    );
    expect(
      await screen.findByText("Decision reason · " + reason),
    ).toBeVisible();
    expect(screen.getByText("Cancellation request hold")).toBeVisible();
    expect(screen.queryByText("Visit review hold")).not.toBeOnTheScreen();
    if (!accept) expect(screen.getByText("Order review hold")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Accept visit" }),
    ).not.toBeOnTheScreen();
    expect(screen.queryByText(/GPS verified/)).not.toBeOnTheScreen();
  },
);

it("preserves an unacknowledged force-close reason on retry and shows a late submission separately", async () => {
  visit = {
    ...visit,
    order: null,
    sessionStatus: "active",
    endedAt: null,
    canForceClose: true,
    canReview: false,
  };
  const reason = "Salesman called";
  command
    .mockRejectedValueOnce(new Error("Connection lost"))
    .mockImplementationOnce(() => {
      visit = {
        ...visit,
        sessionStatus: "force_closed",
        canForceClose: false,
        endedAt: visitOrder.createdAt,
        forceCloseReason: reason,
        forceClosedByUserId: shopAdmin.id,
      };
      return reply({ visitId: id, endedAt: visit.endedAt });
    });
  await open();
  await press("Force-close session");
  expect(button("Confirm force-close")).toBeDisabled();
  await user.paste(screen.getByLabelText("Reason"), reason);
  detail.mockRejectedValueOnce(new TypeError("offline"));
  await press("Confirm force-close");
  expect(await screen.findByRole("alert")).toHaveTextContent(/visit status/);
  expect(button("Confirm force-close")).toBeDisabled();
  expect(screen.getByLabelText("Reason")).toHaveDisplayValue(reason);
  await press("Retry");
  expect(command).toHaveBeenCalledTimes(1);
  expect(await screen.findByText(/Couldn’t confirm the result/)).toBeVisible();
  expect(screen.getByLabelText("Reason")).toHaveDisplayValue(reason);
  await press("Confirm force-close");
  expect(command.mock.calls[1]).toEqual(command.mock.calls[0]);
  expect(command).toHaveBeenCalledWith(endpoint + "/force-close", {
    reason,
    submissionId: expect.any(String),
  });
  expect(
    await screen.findByText("Force-closed by Admin · " + reason),
  ).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Accept visit" }),
  ).not.toBeOnTheScreen();
  visit = {
    ...visit,
    canReview: true,
    lateCompletedAt: resolvedAt,
    order: visitOrder,
    failureReasons: ["late_completion", "invalid_capture_time"],
  };
  await press("Refresh");
  expect(
    await screen.findByText(/Late submission.*session stayed closed/),
  ).toBeVisible();
  expect(
    screen.getByText("Photo or evidence time outside the capture window"),
  ).toBeVisible();
  expect(button("Accept visit")).toBeEnabled();
  expect(
    screen.queryByRole("button", { name: "Force-close session" }),
  ).not.toBeOnTheScreen();
});

it("removes stale actions after a conflicting decision and hides purged evidence", async () => {
  command.mockImplementation(() => {
    visit = {
      ...visit,
      canReview: false,
      reviewStatus: "admin_rejected",
      resolvedAt,
      evidencePurgedAt: resolvedAt,
      photoAvailable: false,
      notes: null,
      evidence: null,
      reference: null,
    };
    return reply({ error: "Already reviewed" }, 409);
  });
  await open();
  await press("Reject visit");
  await user.paste(screen.getByLabelText("Reason"), "Incorrect location");
  await press("Confirm rejection");
  expect(
    await screen.findByText(/This visit or its order changed/),
  ).toBeVisible();
  expect(
    await screen.findByText(/Photo and GPS evidence removed/),
  ).toBeVisible();
  expect(
    screen.queryByRole("button", {
      name: /View photo|Accept visit|Reject visit/,
    }),
  ).not.toBeOnTheScreen();
  expect(screen.queryByText("GPS reading 1")).not.toBeOnTheScreen();
});

it("keeps a cancelled Order closed and uses the acknowledged hold state if refresh fails", async () => {
  const order = {
    ...visitOrder,
    cancelledAt: resolvedAt,
    activeHolds: ["visit_review"] as typeof visitOrder.activeHolds,
  };
  visit = { ...visit, order };
  await open();
  await press("Reject visit");
  expect(
    screen.getByText("The linked order will stay cancelled."),
  ).toBeVisible();
  await user.paste(screen.getByLabelText("Reason"), "Confirmed wrong shop");
  detail.mockRejectedValueOnce(new Error("Offline"));
  command.mockResolvedValueOnce(
    reply({
      visitId: id,
      reviewStatus: "admin_rejected",
      resolvedAt,
      orders: [{ ...order, activeHolds: [] }],
    }),
  );
  await press("Confirm rejection");
  expect(await screen.findByRole("status")).toHaveTextContent(
    "Visit rejected by Admin.",
  );
  expect(
    await screen.findByText("Couldn’t load the latest visit details."),
  ).toBeVisible();
  expect(screen.getByText("Cancelled")).toBeVisible();
  expect(screen.getByText("No active holds")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Reject visit" }),
  ).not.toBeOnTheScreen();
  expect(screen.queryByText("Visit review hold")).not.toBeOnTheScreen();
});
