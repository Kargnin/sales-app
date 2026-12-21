import "react-native-reanimated";
import { BackHandler, Linking, Platform } from "react-native";
import { act, screen, userEvent } from "@testing-library/react-native";
import { onlineManager } from "@tanstack/react-query";
import { renderRouter } from "expo-router/testing-library";
import { router } from "expo-router";
import * as Location from "expo-location";
import {
  createShopCommandSchema,
  shopTransitionSchemas,
  updateShopCommandSchema,
} from "@sales-app/shared";
import { queryClient } from "../../../lib/queryClient";
import { useAuthStore } from "../../../stores/authStore";
import {
  bakery,
  emptyFieldActivity,
  pendingReview,
  shopAdmin,
  store,
} from "../../../test/shop-fixtures";

jest.mock("expo-network", () => ({
  addNetworkStateListener: () => ({ remove: jest.fn() }),
}));
jest.unmock("expo-router");
jest.unmock("react-native-safe-area-context");
jest.mock("../../../../global.css", () => ({}));
jest.mock("../../../lib/constants", () => ({
  API_BASE_URL: "https://api.test",
}));

const initialUrl = `/field/shops/${store.id}`;
const salesman = {
  ...shopAdmin,
  id: "8c757778-1dd5-4dd6-bb14-78d96a790bf5",
  role: "salesman",
} as const;
const registered = { ...store, registeredByUserId: salesman.id };
const own = { ...registered, rejectionReason: null };
const reason = "Correct the phone number";
const rejected = {
  ...own,
  approvalStatus: "rejected",
  rejectionReason: reason,
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
const originalFetch = globalThis.fetch;
let available = store;
const read = jest.fn();
const write = jest.fn();
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const contacts = /^(Call |WhatsApp |Directions to )/;

beforeEach(() => {
  available = store;
  jest.spyOn(Linking, "openURL").mockResolvedValue(true);
  read.mockImplementation(() => reply(store));
  globalThis.fetch = jest.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const { pathname } = new URL(String(input));
      if (pathname === "/api/users/me") return reply(salesman);
      if (pathname === "/api/dashboard/metrics")
        return reply(emptyFieldActivity);
      if (init?.body)
        return write(pathname, init.method, JSON.parse(String(init.body)));
      if (pathname === "/api/notifications/unread-count")
        return reply({ unreadCount: 0 });
      if (pathname === "/api/visits/sessions")
        return reply({
          sessions: [],
          visitor: null,
          serverTime: store.createdAt,
          pagination: {
            ...pendingReview.pagination,
            totalCount: 0,
            totalPages: 0,
          },
        });
      if (pathname === "/api/shops")
        return reply({
          shops: [available],
          pagination: pendingReview.pagination,
        });
      if (pathname === "/api/notifications")
        return reply({
          notifications: [
            {
              id: "e6e07ccb-b5ec-4e1a-8425-991ea12c85b6",
              type: "shop_approval",
              destination: "shop_detail",
              title: "Shop rejected",
              message: store.name + " was rejected.",
              relatedEntityId: store.id,
              createdAt: store.createdAt,
              isRead: false,
            },
          ],
          unreadCount: 1,
          readThrough: "a".repeat(64),
          pagination: pendingReview.pagination,
        });
      return read(pathname);
    },
  );
});

afterEach(() => {
  jest.restoreAllMocks();
  queryClient.clear();
  onlineManager.setOnline(true);
  globalThis.fetch = originalFetch;
  read.mockReset();
  write.mockReset();
});

it("opens another registrant’s available shop and hands off only the requested action", async () => {
  const user = userEvent.setup();
  await renderRouter("./app", { initialUrl });
  expect(
    await screen.findByRole("heading", { name: store.name }),
  ).toBeVisible();
  expect(read).toHaveBeenCalledWith("/api/shops/" + store.id);
  expect(screen.getByText("Approved")).toBeVisible();
  expect(screen.getByText(store.primaryPhone)).toBeVisible();
  expect(screen.getByText("Untrusted location")).toBeVisible();
  expect(screen.getByTestId("shop-marker-" + store.id)).toBeVisible();
  expect(
    screen.queryByRole("button", {
      name: /Review|Edit|Archive|Confirm location|New Order|Approval history/,
    }),
  ).not.toBeOnTheScreen();
  expect(Linking.openURL).not.toHaveBeenCalled();
  jest
    .mocked(Linking.openURL)
    .mockRejectedValueOnce(new Error("No phone handler"));
  await user.press(await button("Call " + store.name));
  expect(await screen.findByRole("alert")).toHaveTextContent(/Couldn’t open/);
  await user.press(await button("WhatsApp " + store.name));
  expect(screen.queryByRole("alert")).not.toBeOnTheScreen();
  await user.press(await button("Directions to " + store.name));
  expect(jest.mocked(Linking.openURL).mock.calls).toEqual([
    ["tel:+919876543210"],
    ["https://wa.me/919876543210"],
    ["https://www.google.com/maps/dir/?api=1&destination=19.119697,72.84642"],
  ]);
}, 15000);

it("resolves the inbox to the current submission and returns to the same unread notice", async () => {
  const user = userEvent.setup();
  read
    .mockResolvedValueOnce(reply(rejected))
    .mockResolvedValueOnce(
      reply({ ...own, approvalStatus: "pending_approval" }),
    )
    .mockResolvedValueOnce(reply(own));
  await renderRouter("./app", { initialUrl: "/notifications" });
  await user.press(await button("View shop"));
  expect(await screen.findByText(reason)).toBeVisible();
  expect(read).toHaveBeenCalledWith("/api/shops/submissions/" + store.id);
  expect(
    screen.queryByRole("button", { name: contacts }),
  ).not.toBeOnTheScreen();
  await user.press(await button("Refresh"));
  expect(await screen.findByText("Pending Approval")).toBeVisible();
  expect(screen.queryByText(reason)).not.toBeOnTheScreen();
  expect(
    screen.queryByRole("button", { name: contacts }),
  ).not.toBeOnTheScreen();
  await user.press(await button("Refresh"));
  expect(await screen.findByText("Approved")).toBeVisible();
  expect(await button("Call " + store.name)).toBeEnabled();
  await user.press(await button("Back"));
  expect(await screen.findByLabelText("Unread, Shop rejected")).toBeVisible();
  expect(read).toHaveBeenCalledTimes(3);
});

it("hides actions until refresh succeeds and removes cached details after archive", async () => {
  const user = userEvent.setup();
  let finish!: (result: Response) => void;
  read
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    )
    .mockRejectedValueOnce(new TypeError("network error"))
    .mockResolvedValueOnce(reply(store))
    .mockResolvedValueOnce(reply({ error: "Shop not found" }, 404));
  await renderRouter("./app", { initialUrl });
  expect(await screen.findByLabelText("Loading shop")).toBeVisible();
  await act(() => finish(reply(store)));
  expect(await button("Call " + store.name)).toBeEnabled();
  await act(() => onlineManager.setOnline(false));
  expect(await screen.findByRole("alert")).toHaveTextContent(/offline/);
  expect(
    screen.queryByRole("button", { name: contacts }),
  ).not.toBeOnTheScreen();
  await act(() => onlineManager.setOnline(true));
  expect(await screen.findByText(/Showing saved shop details/)).toBeVisible();
  expect(screen.getByText(store.name)).toBeVisible();
  expect(
    screen.queryByRole("button", { name: contacts }),
  ).not.toBeOnTheScreen();
  await user.press(await button("Retry"));
  expect(await button("Call " + store.name)).toBeEnabled();
  await user.press(await button("Refresh"));
  expect(await screen.findByText("This shop is unavailable.")).toBeVisible();
  expect(screen.queryByText(store.primaryPhone)).not.toBeOnTheScreen();
  expect(
    queryClient.getQueryData([
      salesman.tenantId,
      salesman.id,
      "shops",
      store.id,
    ]),
  ).toBeUndefined();
});

it("rejects someone else’s submission even when the response has a valid shape", async () => {
  read.mockResolvedValueOnce(
    reply({ ...rejected, registeredByUserId: shopAdmin.id }),
  );
  await renderRouter("./app", {
    initialUrl: initialUrl + "?source=submissions",
  });
  expect(await button("Retry")).toBeEnabled();
  expect(screen.queryByText(reason)).not.toBeOnTheScreen();
  expect(screen.queryByText(store.primaryPhone)).not.toBeOnTheScreen();
});

it("drops an archived shop from both directories and details before returning offline", async () => {
  const user = userEvent.setup();
  const scope = [salesman.tenantId, salesman.id];
  const otherPage = [...scope, "shops", { page: 1, search: "Corner" }];
  const pagination = pendingReview.pagination;
  available = registered;
  read
    .mockResolvedValueOnce(reply(registered))
    .mockResolvedValueOnce(reply({ shops: [own], pagination }))
    .mockResolvedValueOnce(reply(own))
    .mockResolvedValueOnce(reply({ error: "Shop not found" }, 404));
  await renderRouter("./app", { initialUrl: "/field" });
  queryClient.setQueryData(otherPage, { shops: [bakery], pagination });
  await user.press(await button(/^Shop Shree/));
  await screen.findByText("Reference location");
  await user.press(await button("Back"));
  await user.press(await button("My Submissions"));
  await user.press(await button(/^Shop Shree/));
  await screen.findByText("Reference location");
  await user.press(await button("Refresh"));
  expect(await screen.findByText("This shop is unavailable.")).toBeVisible();
  await act(() => onlineManager.setOnline(false));
  await user.press(await button("Back"));
  expect(await button("My Submissions")).toBeSelected();
  expect(screen.queryByText(store.name)).not.toBeOnTheScreen();
  await user.press(await button("Available Shops"));
  expect(screen.queryByText(store.primaryPhone)).not.toBeOnTheScreen();
  for (const resource of ["shops", "shop-submissions"]) {
    expect(
      queryClient.getQueryData([...scope, resource, store.id]),
    ).toBeUndefined();
  }
  expect(queryClient.getQueryData(otherPage)).toEqual({
    shops: [bakery],
    pagination,
  });
});

it("blocks Admin deep links before reading and lets the user sign out", async () => {
  const user = userEvent.setup();
  jest.mocked(globalThis.fetch).mockResolvedValueOnce(reply(shopAdmin));
  await renderRouter("./app", { initialUrl });
  expect(
    await screen.findByRole("heading", { name: "Access denied" }),
  ).toBeVisible();
  expect(read).not.toHaveBeenCalled();
  await user.press(await button("Sign out"));
  expect(await button("Continue with Google")).toBeVisible();
});

it("drops private Shop details on session expiry", async () => {
  const user = userEvent.setup();
  await renderRouter("./app", { initialUrl });
  expect(await screen.findByText(store.primaryPhone)).toBeVisible();
  read.mockResolvedValueOnce(reply({ error: "Expired" }, 401));
  await user.press(await button("Refresh"));
  expect(await button("Continue with Google")).toBeVisible();
  expect(screen.queryByText(store.primaryPhone)).not.toBeOnTheScreen();
  expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
});

const newRoute = "/field/shops/new";
const submissionUrl = initialUrl + "?source=submissions";

it("opens field registration, retries High GPS after denial and resolves a lost receipt once", async () => {
  const user = userEvent.setup();
  const pending = { ...registered, approvalStatus: "pending_approval" };
  const latitude = store.referenceLocation.latitude;
  const longitude = store.referenceLocation.longitude;
  jest
    .mocked(Location.requestForegroundPermissionsAsync)
    .mockResolvedValueOnce({
      status: Location.PermissionStatus.DENIED,
      granted: false,
      canAskAgain: true,
      expires: "never",
    })
    .mockResolvedValueOnce({
      status: Location.PermissionStatus.GRANTED,
      granted: true,
      canAskAgain: true,
      expires: "never",
      android: { accuracy: "fine" },
    });
  jest.mocked(Location.hasServicesEnabledAsync).mockResolvedValueOnce(true);
  jest.mocked(Location.getCurrentPositionAsync).mockResolvedValueOnce({
    timestamp: Date.parse(store.createdAt),
    mocked: false,
    coords: {
      latitude,
      longitude,
      accuracy: 12,
      altitude: null,
      altitudeAccuracy: null,
      heading: null,
      speed: null,
    },
  });
  write
    .mockRejectedValueOnce(new TypeError("lost response"))
    .mockResolvedValueOnce(reply(pending, 201));
  read.mockResolvedValueOnce(reply({ ...pending, rejectionReason: null }));

  await renderRouter("./app", { initialUrl: "/field" });
  await user.press(await button("Register shop"));
  await user.paste(await screen.findByLabelText("Shop name"), store.name);
  await user.paste(screen.getByLabelText("Primary phone"), "+91 (98765) 43210");
  await user.press(await button("Continue"));
  await user.press(await button("Use current location"));
  expect(await screen.findByText(/Location permission denied/)).toBeVisible();
  await user.press(await button("Submit"));
  expect(write).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Longitude")).toHaveDisplayValue("");
  await user.press(await button("Retry current location"));
  expect(await screen.findByText("Reported accuracy 12 m")).toBeVisible();
  expect(Location.getCurrentPositionAsync).toHaveBeenCalledWith({
    accuracy: Location.Accuracy.High,
  });
  await user.press(await button("Submit"));
  expect(await screen.findByText(/Couldn’t confirm the result/)).toBeVisible();
  expect(screen.queryByText("Shop submitted")).not.toBeOnTheScreen();
  await user.press(await button("Close wizard"));
  expect(await screen.findByText(/check My Submissions/)).toBeVisible();
  await user.press(await button("Stay here"));
  expect(await button("Use current location")).toBeDisabled();
  await act(() => onlineManager.setOnline(false));
  expect(await button("Submit")).toBeDisabled();
  await act(() => onlineManager.setOnline(true));
  expect(write).toHaveBeenCalledTimes(1);
  await user.press(await button("Submit"));
  expect(await screen.findByText("Shop submitted")).toBeVisible();
  expect(screen.getByText(/is pending approval/)).toBeVisible();
  const body = createShopCommandSchema.parse(write.mock.calls[0][2]);
  expect(body).toEqual({
    name: store.name,
    primaryPhone: store.primaryPhone,
    submissionId: expect.any(String),
    referenceLocation: {
      source: "device_current",
      latitude,
      longitude,
      reportedHorizontalAccuracyM: 12,
      requestedAccuracy: "high",
      fixTime: store.createdAt,
      permissionPrecision: "precise",
      mockedSignal: "not_mocked",
    },
  });
  expect(write.mock.calls).toEqual([
    ["/api/shops", "POST", body],
    ["/api/shops", "POST", body],
  ]);
  await user.press(await button("View submission"));
  expect(await screen.findByText("Pending Approval")).toBeVisible();
  expect(read).toHaveBeenCalledWith("/api/shops/submissions/" + store.id);
  expect(
    screen.queryByRole("button", {
      name: /Correct details|Resubmit shop|Approve shop/,
    }),
  ).not.toBeOnTheScreen();
  await user.press(await button("Back"));
  expect(await button("Register shop")).toBeVisible();
}, 15000);

async function submitManualRegistration() {
  const user = userEvent.setup();
  await renderRouter("./app", { initialUrl: "/field" });
  await user.press(await button("Register shop"));
  await user.paste(await screen.findByLabelText("Shop name"), store.name);
  await user.paste(screen.getByLabelText("Primary phone"), store.primaryPhone);
  await user.press(await button("Continue"));
  await user.paste(screen.getByLabelText("Latitude"), "19.11");
  await user.paste(screen.getByLabelText("Longitude"), "72.84");
  await user.press(await button("Submit"));
  return user;
}

it("keeps a pending registration on Android Back, then warns before leaving offline", async () => {
  jest.replaceProperty(Platform, "OS", "android");
  const listeners = jest.spyOn(BackHandler, "addEventListener");
  const hardwareBack = async () => {
    const handle = listeners.mock.calls.at(-1)![1];
    await act(() => {
      expect(handle()).toBe(true);
    });
  };
  let fail!: () => void;
  write.mockReturnValueOnce(
    new Promise((_, reject) => {
      fail = () => reject(new TypeError("lost response"));
    }),
  );
  const user = await submitManualRegistration();
  await hardwareBack();
  await act(() => router.back());
  expect(await button("Close wizard")).toBeDisabled();
  expect(await button("Back")).toBeDisabled();
  expect(
    screen.queryByText("Leave without confirmation?"),
  ).not.toBeOnTheScreen();
  await act(() => fail());
  expect(await screen.findByText(/Couldn’t confirm the result/)).toBeVisible();
  await act(() => onlineManager.setOnline(false));
  await hardwareBack();
  expect(await screen.findByText(/check My Submissions/)).toBeVisible();
  await user.press(await button("Stay here"));
  expect(screen.getByLabelText("Longitude")).toHaveDisplayValue("72.84");
  await user.press(await button("Back"));
  await user.press(await button("Leave anyway"));
  expect(await button("Register shop")).toBeDisabled();
  expect(write).toHaveBeenCalledTimes(1);
});

it("still clears an uncertain registration when a retry expires the session", async () => {
  write
    .mockRejectedValueOnce(new TypeError("lost response"))
    .mockResolvedValueOnce(reply({ error: "Expired" }, 401));
  const user = await submitManualRegistration();
  expect(await screen.findByText(/Couldn’t confirm the result/)).toBeVisible();
  await user.press(await button("Submit"));
  expect(await button("Continue with Google")).toBeVisible();
  expect(
    screen.queryByText("Leave without confirmation?"),
  ).not.toBeOnTheScreen();
  expect(screen.queryByLabelText("Longitude")).not.toBeOnTheScreen();
});

it("corrects the rejected Shop and retries resubmission using its saved version", async () => {
  const user = userEvent.setup();
  const edited = {
    ...registered,
    primaryPhone: "+918888888888",
    approvalStatus: "rejected",
    version: 4,
  };
  const pending = { ...edited, approvalStatus: "pending_approval", version: 5 };
  read
    .mockResolvedValueOnce(reply(rejected))
    .mockResolvedValueOnce(reply({ ...edited, rejectionReason: reason }))
    .mockResolvedValueOnce(reply({ ...pending, rejectionReason: null }));
  write
    .mockRejectedValueOnce(new TypeError("lost edit"))
    .mockResolvedValueOnce(reply(edited))
    .mockRejectedValueOnce(new TypeError("lost resubmission"))
    .mockResolvedValueOnce(reply(pending));
  await renderRouter("./app", { initialUrl: submissionUrl });
  await user.press(await button("Correct details"));
  expect(screen.getByText(reason)).toBeVisible();
  const phone = screen.getByLabelText("Primary phone");
  await user.clear(phone);
  await user.paste(phone, edited.primaryPhone);
  await user.press(await button("Save changes"));
  expect(await screen.findByText(/Couldn’t confirm the result/)).toBeVisible();
  expect(phone).toHaveDisplayValue(edited.primaryPhone);
  await user.press(await button("Save changes"));
  expect(await screen.findByText(edited.primaryPhone)).toBeVisible();
  expect(screen.getByText(reason)).toBeVisible();
  expect(screen.getByText("Rejected")).toBeVisible();
  await user.press(await button("Resubmit shop"));
  expect(await screen.findByText(/Couldn’t confirm the result/)).toBeVisible();
  await user.press(await button("Resubmit shop"));
  expect(await screen.findByText("Pending Approval")).toBeVisible();
  expect(screen.queryByText(reason)).not.toBeOnTheScreen();
  const edit = updateShopCommandSchema.parse(write.mock.calls[0][2]);
  const resubmit = shopTransitionSchemas.resubmit.parse(write.mock.calls[2][2]);
  expect(edit).toEqual({
    expectedVersion: rejected.version,
    primaryPhone: edited.primaryPhone,
    submissionId: expect.any(String),
  });
  expect(resubmit.expectedVersion).toBe(edited.version);
  expect(resubmit.submissionId).not.toBe(edit.submissionId);
  const path = "/api/shops/" + store.id;
  expect(write.mock.calls).toEqual([
    [path, "PATCH", edit],
    [path, "PATCH", edit],
    [path + "/resubmit", "POST", resubmit],
    [path + "/resubmit", "POST", resubmit],
  ]);
});

it("denies the field form to an Admin despite their registration permission", async () => {
  jest.mocked(globalThis.fetch).mockResolvedValueOnce(reply(shopAdmin));
  await renderRouter("./app", { initialUrl: newRoute });
  expect(
    await screen.findByRole("heading", { name: "Access denied" }),
  ).toBeVisible();
  expect(screen.queryByLabelText("Shop name")).not.toBeOnTheScreen();
  expect(write).not.toHaveBeenCalled();
});

it("drops a private registration draft when a different Salesman takes over", async () => {
  const user = userEvent.setup();
  await renderRouter("./app", { initialUrl: newRoute });
  await user.paste(
    await screen.findByLabelText("Shop name"),
    "Private field draft",
  );
  await act(() =>
    useAuthStore.setState({ user: { ...salesman, id: store.id } }),
  );
  expect(
    screen.queryByDisplayValue("Private field draft"),
  ).not.toBeOnTheScreen();
  expect(write).not.toHaveBeenCalled();
});

it("shows the latest review when a second session changes a rejected Shop during correction", async () => {
  const user = userEvent.setup();
  const newer = {
    ...registered,
    version: rejected.version + 1,
    approvalStatus: "pending_approval",
  };
  read
    .mockResolvedValueOnce(reply(rejected))
    .mockResolvedValueOnce(reply({ ...newer, rejectionReason: null }));
  write.mockResolvedValueOnce(
    reply({ error: "Shop has changed", current: newer }, 409),
  );
  await renderRouter("./app", { initialUrl: submissionUrl });
  await user.press(await button("Correct details"));
  await user.type(screen.getByLabelText("Shop name"), " Ltd");
  await user.press(await button("Save changes"));
  expect(await screen.findByText(/This shop has changed/)).toBeVisible();
  await user.press(await button("Discard edits and review shop"));
  expect(await screen.findByText("Pending Approval")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Resubmit shop" }),
  ).not.toBeOnTheScreen();
  expect(write).toHaveBeenCalledTimes(1);
});
