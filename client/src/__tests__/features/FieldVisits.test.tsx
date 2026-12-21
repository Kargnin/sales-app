import "react-native-reanimated";
import { Platform } from "react-native";
import {
  act,
  fireEvent,
  render,
  screen,
  userEvent,
  waitFor,
} from "@testing-library/react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { onlineManager } from "@tanstack/react-query";
import { renderRouter } from "expo-router/testing-library";
import StartVisitScreen from "../../../app/field/visits/start";
import {
  createVisitCommandSchema,
  fieldVisitListItemSchema,
  fieldVisitSchema,
  fieldVisitSessionSchema,
  salesmanOrderDetailSchema,
  submissionSchema,
  visitListItemSchema,
  visitSchema,
  type FieldVisit,
} from "@sales-app/shared";
import { requestVisitCamera } from "../../lib/visitPhoto.native";
import { queryClient } from "../../lib/queryClient";
import { useAuthStore } from "../../stores/authStore";
import { emptyFieldActivity, shopAdmin, store } from "../../test/shop-fixtures";
import { visitDetail, visitOrder, visitTeam } from "../../test/visit-detail";
import { orderDetail } from "../../test/order-detail";

jest.mock("expo-network", () => ({
  addNetworkStateListener: () => ({ remove: jest.fn() }),
}));
jest.unmock("expo-router");
jest.unmock("react-native-safe-area-context");
jest.mock("../../../global.css", () => ({}));
jest.mock("../../lib/constants", () => ({ API_BASE_URL: "https://api.test" }));
jest.mock("../../lib/visitPhoto.native", () => ({
  requestVisitCamera: jest.fn(async () => ({
    source: "missing",
    reason: "permission_denied",
  })),
}));
jest.mock("../../features/visits/capture-readings", () => ({
  ...jest.requireActual("../../features/visits/capture-readings"),
  captureReadings: async () => ({ readings: [] }),
}));

const rep = {
  ...shopAdmin,
  id: visitDetail.salesmanId,
  role: "salesman",
} as const;
const { id, startedAt, expiresAt } = visitDetail;
const active = fieldVisitSchema.strip().parse({
  ...visitDetail,
  orderId: null,
  sessionStatus: "active",
  endedAt: null,
  reviewStatus: "pending_completion",
  failureReasons: [],
  notes: null,
});
const needsReview: FieldVisit = {
  ...active,
  reviewStatus: "review_required",
  notes: "Closed today",
  failureReasons: ["missing_photo", "missing_readings"],
  hadLivePhoto: false,
  missingPhotoReason: "permission_denied",
  readingCount: 0,
};
const verified: FieldVisit = {
  ...active,
  sessionStatus: "completed",
  endedAt: visitDetail.endedAt,
  resolvedAt: visitDetail.endedAt,
  reviewStatus: "auto_verified",
};
const rejected: FieldVisit = {
  ...needsReview,
  sessionStatus: "force_closed",
  endedAt: visitDetail.endedAt,
  reviewStatus: "admin_rejected",
  lateCompletedAt: "2026-12-15T06:20:00.000Z",
  resolvedAt: expiresAt,
  orderId: visitOrder.id,
};
const { pagination } = visitTeam;
const shopPath = "/field/shops/" + store.id;
const startPath = "/field/visits/start?shopId=" + store.id;
const detailPath = "/field/visits/" + id;
const listUrl = "/api/visits/sessions";
const finishUrl = "/api/visits/" + id + "/complete";
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
function detail(body: object) {
  return reply(
    fieldVisitSessionSchema.parse({
      serverTime: startedAt,
      shopAvailable: true,
      order: null,
      ...body,
    }),
  );
}
function row(visit: FieldVisit) {
  return visitListItemSchema.strip().parse({
    ...visit,
    salesmanName: visitDetail.salesmanName,
    canReview: false,
  });
}
function completion(visit: FieldVisit) {
  const { sessionStatus, endedAt, lateCompletedAt, reviewStatus } = visit;
  return reply({
    visitId: id,
    sessionStatus,
    endedAt,
    lateCompletedAt,
    reviewStatus,
  });
}
function sessions(visit?: FieldVisit) {
  return reply({
    sessions: visit ? [fieldVisitListItemSchema.strip().parse(visit)] : [],
    pagination: {
      ...pagination,
      totalCount: visit ? 1 : 0,
      totalPages: visit ? 1 : 0,
    },
    visitor: null,
    serverTime: startedAt,
  });
}
const read = jest.fn();
const list = jest.fn();
const history = jest.fn();
const receipt = jest.fn();
const write = jest.fn();
const originalFetch = globalThis.fetch;
const open = (initialUrl: string) => renderRouter("./app", { initialUrl });
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const press = async (name: string | RegExp) =>
  userEvent
    .setup()
    .press(await screen.findByRole("button", { name, disabled: false }));
const offline = (value: boolean) => act(() => onlineManager.setOnline(!value));

beforeEach(() => {
  read.mockImplementation(() => detail({ visit: active }));
  list.mockImplementation(() => sessions());
  history.mockImplementation(() =>
    reply({ visits: [row(verified)], pagination }),
  );
  globalThis.fetch = jest.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const { pathname, searchParams } = new URL(String(input));
      if (pathname === "/api/users/me") return reply(rep);
      if (pathname === "/api/dashboard/metrics")
        return reply(emptyFieldActivity);
      if (init?.method === "POST")
        return write(pathname, JSON.parse(String(init.body)));
      if (pathname === listUrl) return list(searchParams.get("shopId"));
      if (pathname === "/api/visits")
        return history(Object.fromEntries(searchParams));
      if (pathname === listUrl + "/" + id) return read(id);
      if (pathname === "/api/orders/" + visitOrder.id + "/signing")
        return reply({
          orderId: visitOrder.id,
          status: "not_requested",
          updatedAt: null,
        });
      if (pathname === "/api/orders/" + visitOrder.id)
        return reply(
          salesmanOrderDetailSchema.strip().parse({
            ...orderDetail,
            ...visitOrder,
            shopAvailable: true,
            activeHolds: [],
            cancellationRequest: null,
            visit: {
              startedAt,
              reviewStatus: rejected.reviewStatus,
              resolvedAt: rejected.resolvedAt,
              lateCompletedAt: rejected.lateCompletedAt,
            },
            history: [],
          }),
        );
      if (pathname.startsWith("/api/visits/submissions/"))
        return receipt(pathname.split("/").at(-1));
      if (pathname === "/api/shops/" + store.id) return reply(store);
      if (pathname === "/api/shops")
        return reply({ shops: [store], pagination });
      if (pathname === "/api/notifications/unread-count")
        return reply({ unreadCount: 1 });
      if (pathname === "/api/notifications")
        return reply({
          notifications: [
            {
              id: store.id,
              type: "visit_status",
              destination: "visit_detail",
              relatedEntityId: id,
              title: "Visit accepted",
              message: "Visit reviewed.",
              createdAt: startedAt,
              isRead: false,
            },
          ],
          pagination,
          unreadCount: 1,
          readThrough: "a".repeat(64),
        });
      throw new Error("Unexpected request " + pathname);
    },
  );
});

afterEach(() => {
  jest.useRealTimers();
  queryClient.clear();
  onlineManager.setOnline(true);
  globalThis.fetch = originalFetch;
  for (const mock of [read, list, receipt, write, history]) mock.mockReset();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

async function capture() {
  await press("Open camera");
  expect(await screen.findByText("Camera permission denied")).toBeVisible();
  expect(await button("Check in")).toBeDisabled();
  await press("Continue for Admin review");
  await userEvent
    .setup()
    .type(screen.getByLabelText("Visit notes (optional)"), "Closed today");
}

it.each(["/field/visits", startPath, detailPath])(
  "guards %s before a single visit request",
  async (route) => {
    jest.mocked(globalThis.fetch).mockResolvedValueOnce(reply(shopAdmin));
    await open(route);
    expect(await screen.findByText("Access denied")).toBeVisible();
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  },
);

it("keeps the camera native-only", async () => {
  jest.replaceProperty(Platform, "OS", "web");
  useAuthStore.setState({ status: "signedIn", user: rep });
  await render(
    <SafeAreaInsetsContext.Provider
      value={{ top: 0, bottom: 0, left: 0, right: 0 }}
    >
      <StartVisitScreen />
    </SafeAreaInsetsContext.Provider>,
  );
  expect(screen.getByText(/Open the mobile app/)).toBeVisible();
  expect(list).not.toHaveBeenCalled();
});

it.each(["Android Back", "Close camera"])(
  "returns from the live camera to the same unsent Start visit form with %s",
  async (dismiss) => {
    jest.mocked(requestVisitCamera).mockResolvedValueOnce(null);
    await open(startPath);
    await userEvent
      .setup()
      .type(
        await screen.findByLabelText("Visit notes (optional)"),
        "Side entrance",
      );
    await press("Open camera");
    const preview = screen.getByLabelText("Live storefront camera");
    expect(preview).toBeVisible();
    if (dismiss === "Android Back") await fireEvent(preview, "requestClose");
    else await press("Close camera");
    expect(
      screen.queryByLabelText("Live storefront camera"),
    ).not.toBeOnTheScreen();
    expect(screen.getByLabelText("Visit notes (optional)")).toHaveDisplayValue(
      "Side entrance",
    );
    expect(screen.getByText(store.name)).toBeVisible();
    expect(await button("Open camera")).toBeEnabled();
    expect(await button("Check in")).toBeDisabled();
    expect(write).not.toHaveBeenCalled();
  },
);

it("waits for a server read at expiry even when the phone clock is wrong", async () => {
  jest.useFakeTimers({ now: Date.parse("2042-01-01T00:00:00Z") });
  read
    .mockImplementationOnce(() =>
      detail({
        serverTime: new Date(Date.parse(expiresAt) - 5000).toISOString(),
        visit: active,
      }),
    )
    .mockImplementationOnce(() =>
      detail({
        serverTime: expiresAt,
        visit: { ...active, sessionStatus: "expired", endedAt: expiresAt },
      }),
    );
  await open(detailPath);
  expect(await screen.findByText("Visit in progress")).toBeVisible();
  expect(read).toHaveBeenCalledTimes(1);
  await act(async () => {
    await jest.advanceTimersByTimeAsync(5100);
  });
  expect(await screen.findByText("Expired")).toBeVisible();
  expect(screen.getByText(/won’t reopen/)).toBeVisible();
  expect(write).not.toHaveBeenCalled();
});

it("prevents duplicate starts and aborts the retry if the account changes during the receipt read", async () => {
  let reject!: (error: Error) => void;
  let resolve!: (response: Response) => void;
  write.mockReturnValueOnce(
    new Promise((_, fail) => {
      reject = fail;
    }),
  );
  receipt.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  await open(startPath);
  await capture();
  await press("Check in");
  expect(await button("Check in")).toBeBusy();
  await userEvent.setup().press(await button("Check in"));
  expect(write).toHaveBeenCalledTimes(1);
  await act(() => reject(new Error("lost")));
  await press("Check and retry start");
  const submissionId = receipt.mock.calls[0][0];
  await act(() => useAuthStore.setState({ user: { ...rep, id: store.id } }));
  await act(() => resolve(reply({ submissionId, visitId: null })));
  expect(write).toHaveBeenCalledTimes(1);
  expect(screen.queryByDisplayValue("Closed today")).not.toBeOnTheScreen();
});

it("does not show an empty list during a failed refresh or expose a colleague’s notes", async () => {
  list.mockRejectedValueOnce(new Error("timeout"));
  await open("/field/visits");
  expect(await button("Retry")).toBeEnabled();
  expect(screen.queryByText("No unfinished visits")).not.toBeOnTheScreen();
  list.mockImplementationOnce(() => sessions(active));
  await press("Retry");
  read.mockImplementationOnce(() =>
    detail({
      serverTime: startedAt,
      visit: { ...active, salesmanId: shopAdmin.id, notes: "Private note" },
    }),
  );
  await press(/Resume visit/);
  expect(await screen.findByText("Couldn’t load this visit.")).toBeVisible();
  expect(screen.queryByText("Private note")).not.toBeOnTheScreen();
  expect(
    screen.queryByRole("button", { name: "Finish without Order" }),
  ).not.toBeOnTheScreen();
});

it("shows a peer before requesting evidence, then resumes the Salesman's own active visit instead of starting twice", async () => {
  list
    .mockImplementationOnce(() =>
      reply({
        sessions: [],
        pagination,
        visitor: { salesmanName: "Priya", expiresAt },
        serverTime: startedAt,
      }),
    )
    .mockImplementationOnce(() => sessions(active));
  await open(shopPath);
  await press("Start visit");
  expect(await screen.findByText("Priya is visiting this shop")).toBeVisible();
  expect(list).toHaveBeenCalledWith(store.id);
  expect(
    screen.queryByRole("button", { name: "Open camera" }),
  ).not.toBeOnTheScreen();
  await press("Refresh");
  await press("Resume visit");
  expect(await screen.findByText("Visit in progress")).toBeVisible();
  expect(requestVisitCamera).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
  await press("Back");
  expect(await screen.findByText("Reference location")).toBeVisible();
});

it("preserves evidence on a lost start, checks the receipt and submits only an identical retry", async () => {
  write
    .mockRejectedValueOnce(new Error("timeout"))
    .mockImplementationOnce(() =>
      reply(visitSchema.strip().parse(needsReview), 201),
    )
    .mockImplementationOnce(() =>
      completion({
        ...needsReview,
        sessionStatus: "completed",
        endedAt: verified.endedAt,
      }),
    );
  receipt.mockImplementation((submissionId) =>
    reply({ submissionId, visitId: null }),
  );
  read.mockImplementation(() => detail({ visit: needsReview }));
  await open(shopPath);
  await press("Start visit");
  await capture();
  await press("Check in");
  const body = createVisitCommandSchema.parse(write.mock.calls[0][1]);
  expect(body).toMatchObject({
    shopId: store.id,
    notes: "Closed today",
    photo: { source: "missing", reason: "permission_denied" },
    readings: [],
  });
  expect(await button("Check and retry start")).toBeEnabled();
  expect(await button("Retake evidence")).toBeDisabled();
  expect(screen.getByLabelText("Visit notes (optional)")).toBeDisabled();
  await press("Back");
  await press("Stay here");
  await offline(true);
  expect(await button("Check and retry start")).toBeDisabled();
  await offline(false);
  expect(write).toHaveBeenCalledTimes(1);
  await press("Check and retry start");
  expect(receipt).toHaveBeenCalledWith(body.submissionId);
  expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
  expect(await screen.findByText("Visit in progress")).toBeVisible();
  expect(screen.getByText("Closed today")).toBeVisible();
  expect(screen.queryByText("GPS verified")).not.toBeOnTheScreen();
  await press("Finish without Order");
  expect(await screen.findByText("Needs review")).toBeVisible();
  expect(write.mock.calls[2][0]).toBe(finishUrl);
  await press("Done");
  expect(await screen.findByText("Reference location")).toBeVisible();
});

it("opens an acknowledged start after a failed status check without another POST", async () => {
  write.mockRejectedValueOnce(new Error("lost"));
  receipt
    .mockRejectedValueOnce(new Error("offline"))
    .mockImplementation((submissionId) => reply({ submissionId, visitId: id }));
  await open(startPath);
  await capture();
  await press("Check in");
  await press("Check and retry start");
  await press("Check and retry start");
  expect(await screen.findByText("Visit in progress")).toBeVisible();
  expect(write).toHaveBeenCalledTimes(1);
  expect(read).toHaveBeenCalledWith(id);
});

it("refreshes a contested shop after a conflicting start", async () => {
  write.mockImplementation(() => {
    list.mockImplementation(() =>
      reply({
        sessions: [],
        pagination,
        visitor: { salesmanName: "Priya", expiresAt },
        serverTime: startedAt,
      }),
    );
    return reply({ error: "A visit is already active at this Shop" }, 409);
  });
  await open(startPath);
  await capture();
  await press("Check in");
  expect(await screen.findByText("Priya is visiting this shop")).toBeVisible();
  expect(await button("Check in")).toBeDisabled();
});

it("recovers unfinished work from the server on launch and confirms a lost finish without a duplicate", async () => {
  list.mockImplementation(() => sessions(active));
  write.mockImplementation(() => {
    read.mockImplementation(() =>
      detail({ serverTime: verified.endedAt, visit: verified }),
    );
    list.mockImplementation(() => sessions());
    throw new Error("lost");
  });
  await open("/field");
  await userEvent
    .setup()
    .press(await screen.findByLabelText("Visits, tab, 2 of 4, 1 unfinished"));
  await press(/Resume visit/);
  expect(await screen.findByText("Visit in progress")).toBeVisible();
  await press("Finish without Order");
  await press("Check and retry finish");
  expect(await screen.findByText("GPS verified")).toBeVisible();
  expect(read).toHaveBeenCalledTimes(2);
  expect(write).toHaveBeenCalledTimes(1);
  await press("Done");
  expect(await screen.findByText("No unfinished visits")).toBeVisible();
  await press("Find a shop");
  expect(await button("Available Shops")).toBeSelected();
});

it.each(["expired", "force_closed"] as const)(
  "keeps a %s session closed when finishing late after interruption",
  async (sessionStatus) => {
    const closed = { ...active, sessionStatus, endedAt: expiresAt };
    write.mockRejectedValueOnce(new Error("lost")).mockImplementationOnce(() =>
      completion({
        ...closed,
        reviewStatus: "review_required",
        lateCompletedAt: "2026-12-15T06:36:00.000Z",
      }),
    );
    await open(detailPath);
    await press("Finish without Order");
    read.mockImplementation(() =>
      detail({ serverTime: expiresAt, visit: closed }),
    );
    await press("Check and retry finish");
    expect(await screen.findByText("Needs review")).toBeVisible();
    expect(screen.getByText(/Late completion received/)).toHaveTextContent(
      /session stayed closed/,
    );
    expect(
      screen.queryByRole("button", { name: "Finish without Order" }),
    ).not.toBeOnTheScreen();
    const first = write.mock.calls[0];
    expect(submissionSchema.safeParse(first[1]).success).toBe(true);
    expect(write.mock.calls[1]).toEqual(first);
    expect(read.mock.invocationCallOrder[1]).toBeLessThan(
      write.mock.invocationCallOrder[1],
    );
  },
);

it("shows the right completed visit from the inbox, including Admin provenance and a held order", async () => {
  read
    .mockImplementationOnce(() =>
      detail({
        serverTime: expiresAt,
        order: {
          activeHolds: ["visit_review", "cancellation"],
          cancelledAt: null,
        },
        visit: {
          ...needsReview,
          sessionStatus: "completed",
          endedAt: verified.endedAt,
          orderId: visitOrder.id,
        },
      }),
    )
    .mockImplementationOnce(() =>
      detail({
        serverTime: expiresAt,
        order: { activeHolds: ["cancellation"], cancelledAt: null },
        visit: {
          ...verified,
          reviewStatus: "admin_accepted",
          resolvedAt: expiresAt,
          orderId: visitOrder.id,
        },
      }),
    );
  await open("/notifications");
  await press("View visit");
  expect(
    await screen.findByText(/order is on hold for Admin review/),
  ).toBeVisible();
  await press("Refresh");
  expect(await screen.findByText("Accepted by Admin")).toBeVisible();
  expect(screen.getByText("Cancellation request hold")).toBeVisible();
  expect(screen.getByText(/Reviewed by Admin/)).toBeVisible();
  expect(
    screen.queryByText(/order is on hold for Admin review/),
  ).not.toBeOnTheScreen();
  expect(screen.queryByText("GPS verified")).not.toBeOnTheScreen();
  await press("Back");
  expect(await screen.findByText("Visit accepted")).toBeVisible();
});

it("requires a current read after reconnect, then removes private details on access loss", async () => {
  read
    .mockImplementationOnce(() => detail({ visit: active }))
    .mockRejectedValueOnce(new Error("lost"))
    .mockImplementationOnce(() => reply({ error: "Visit not found" }, 404));
  await open(detailPath);
  expect(await button("Finish without Order")).toBeEnabled();
  await offline(true);
  expect(await button("Finish without Order")).toBeDisabled();
  await offline(false);
  expect(await button("Retry")).toBeEnabled();
  expect(await button("Finish without Order")).toBeDisabled();
  await press("Retry");
  expect(await screen.findByText("This visit is unavailable.")).toBeVisible();
  expect(screen.queryByText(store.name)).not.toBeOnTheScreen();
  expect(write).not.toHaveBeenCalled();
});

it("paginates my visit history, keeps my place after a shop link, and resets the cursor for verification filters", async () => {
  const cursor = "c".repeat(64);
  const user = userEvent.setup();
  history.mockImplementation(({ cursor: next, reviewStatus }) =>
    reply({
      visits: [row(next || reviewStatus ? rejected : verified)],
      pagination: {
        ...pagination,
        totalPages: 2,
        totalCount: 11,
        currentPage: next ? 2 : 1,
        nextCursor: next ? null : cursor,
      },
    }),
  );
  read.mockImplementation(() =>
    detail({
      visit: rejected,
      order: { activeHolds: ["order_review"], cancelledAt: null },
    }),
  );
  await open("/field/visits");
  await press("History");
  expect(await screen.findByText("GPS verified")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Review queue" }),
  ).not.toBeOnTheScreen();
  await press("Today");
  await user.paste(screen.getByLabelText("Search by shop name"), " Shree ");
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(start.getDate() + 1);
  const filters = {
    limit: "10",
    search: "Shree",
    from: start.toISOString(),
    until: end.toISOString(),
  };
  await waitFor(() =>
    expect(history).toHaveBeenLastCalledWith({ ...filters, page: "1" }),
  );
  await press("Next");
  expect(await screen.findByText("Page 2 of 2")).toBeVisible();
  expect(history).toHaveBeenLastCalledWith({ ...filters, cursor });
  await press(/Force closed · Late completion · Rejected by Admin/);
  expect(await screen.findByText("Rejected by Admin")).toBeVisible();
  expect(screen.getByText(/separate Admin decision/)).toBeVisible();
  expect(
    screen.queryByRole("button", { name: /Finish|Accept|Reject|Force close/ }),
  ).not.toBeOnTheScreen();
  await press("View shop");
  expect(await screen.findByText("Reference location")).toBeVisible();
  await press("Back");
  await press("Done");
  expect(await screen.findByText("Page 2 of 2")).toBeVisible();
  expect(screen.getByLabelText("Search by shop name")).toHaveDisplayValue(
    " Shree ",
  );
  await press("Filter visits");
  expect(
    screen.queryByRole("heading", { name: "Salesman" }),
  ).not.toBeOnTheScreen();
  await press("Rejected by Admin");
  await press("Apply filters");
  expect(await screen.findByText("Page 1 of 2")).toBeVisible();
  expect(history).toHaveBeenLastCalledWith({
    ...filters,
    page: "1",
    reviewStatus: "admin_rejected",
  });
  await press("Unfinished");
  expect(await screen.findByText("No unfinished visits")).toBeVisible();
  expect(screen.queryByText("Rejected by Admin")).not.toBeOnTheScreen();
  expect(write).not.toHaveBeenCalled();
});

it("keeps a rejected Visit distinct from cancellation holds, release, and later Order cancellation", async () => {
  for (const order of [
    { activeHolds: ["order_review", "cancellation"], cancelledAt: null },
    { activeHolds: ["cancellation"], cancelledAt: null },
    { activeHolds: [], cancelledAt: null },
    { activeHolds: [], cancelledAt: expiresAt },
  ]) {
    read.mockImplementationOnce(() => detail({ visit: rejected, order }));
  }
  await open(detailPath);
  expect(await screen.findByText(/separate Admin decision/)).toBeVisible();
  expect(screen.getByText("Cancellation request hold")).toBeVisible();
  await press("Refresh");
  expect(await screen.findByText(/cancellation hold remains/)).toBeVisible();
  expect(screen.getByText("Rejected by Admin")).toBeVisible();
  await press("Refresh");
  expect(await screen.findByText(/released for fulfilment/)).toBeVisible();
  expect(screen.queryByText("Cancellation request hold")).not.toBeOnTheScreen();
  await press("View order");
  expect(await screen.findByText("Visit verification")).toBeVisible();
  await press("Back");
  expect(await screen.findByText(/linked order was cancelled/)).toBeVisible();
  expect(screen.getByText("Rejected by Admin")).toBeVisible();
  expect(screen.queryByText(/released for fulfilment/)).not.toBeOnTheScreen();
  expect(write).not.toHaveBeenCalled();
});

it("allows an unfinished expired visit at an archived shop to finish only without an order", async () => {
  const expired = {
    ...needsReview,
    sessionStatus: "expired",
    endedAt: expiresAt,
  } as const;
  history.mockImplementation(() =>
    reply({ visits: [row(expired)], pagination }),
  );
  read.mockImplementation(() =>
    detail({ visit: expired, shopAvailable: false }),
  );
  await open("/field/visits");
  await press("History");
  await press(/Expired · Submit late completion/);
  expect(await screen.findByText(/no longer available/)).toBeVisible();
  expect(await button("Finish without Order")).toBeEnabled();
  expect(
    screen.queryByRole("button", { name: /View shop|Finish with Order/ }),
  ).not.toBeOnTheScreen();
  expect(screen.queryByText("Needs review")).not.toBeOnTheScreen();
  expect(write).not.toHaveBeenCalled();
});

it("rejects a peer's history, retries, keeps saved rows on refresh failure and drops them on denial", async () => {
  history.mockImplementationOnce(() =>
    reply({
      visits: [
        row({ ...verified, salesmanId: shopAdmin.id, shopName: "Other shop" }),
      ],
      pagination,
    }),
  );
  await open("/field/visits");
  await press("History");
  expect(await screen.findByText("Couldn’t load visits.")).toBeVisible();
  expect(screen.queryByText("Other shop")).not.toBeOnTheScreen();
  await press("Retry");
  expect(await screen.findByText("GPS verified")).toBeVisible();
  await offline(true);
  expect(await button("Refresh visits")).toBeDisabled();
  history.mockRejectedValueOnce(new Error("timeout"));
  await offline(false);
  expect(
    await screen.findByText("Couldn’t refresh. Showing saved visits."),
  ).toBeVisible();
  expect(screen.getByText(store.name)).toBeVisible();
  history.mockImplementationOnce(() => reply({ error: "Access denied" }, 403));
  await press("Retry");
  expect(await screen.findByText("Access denied")).toBeVisible();
  expect(screen.queryByText(store.name)).not.toBeOnTheScreen();
  expect(
    queryClient.getQueriesData({
      queryKey: [rep.tenantId, rep.id, "field-visit-history"],
    }),
  ).toEqual([]);
});
