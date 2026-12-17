import {
  render,
  screen,
  userEvent,
  fireEvent,
} from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Platform } from "react-native";
import { createShopCommandSchema } from "@sales-app/shared";
import * as Location from "expo-location";
import RegisterNewShopScreen from "../../../app/(admin)/shops/new";
import { EditShopForm } from "../../features/shops/edit-shop-form";
import { shopAdmin, store } from "../../test/shop-fixtures";
import { hideKeyboard, showKeyboard } from "../../test/android-keyboard";
import { useAuthStore } from "../../stores/authStore";

jest.mock("expo-router", () => ({
  useIsFocused: () => true,
  useNavigation: () => ({
    isFocused: () => true,
    addListener: () => jest.fn(),
  }),
  useRouter: () => ({ replace: jest.fn(), back: jest.fn() }),
}));
jest.mock("expo-router/react-navigation", () => ({
  usePreventRemove: jest.fn(),
}));
jest.mock("../../lib/constants", () => ({ API_BASE_URL: "https://api.test" }));

const granted: Location.LocationPermissionResponse = {
  status: Location.PermissionStatus.GRANTED,
  granted: true,
  canAskAgain: true,
  expires: "never",
  android: { accuracy: "fine" },
};
const reading: Location.LocationObject = {
  timestamp: Date.parse("2026-10-08T01:31:24Z"),
  mocked: false,
  coords: {
    latitude: 19.02,
    longitude: 72.88,
    accuracy: 10,
    altitude: null,
    altitudeAccuracy: null,
    heading: null,
    speed: null,
  },
};

const fetchMock = jest.fn();
const originalFetch = globalThis.fetch;
beforeEach(() => {
  jest
    .mocked(Location.requestForegroundPermissionsAsync)
    .mockResolvedValue(granted);
  jest.mocked(Location.getCurrentPositionAsync).mockResolvedValue(reading);
  jest.mocked(Location.hasServicesEnabledAsync).mockResolvedValue(true);
  useAuthStore.setState({ status: "signedIn", user: shopAdmin });
  globalThis.fetch = fetchMock;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  jest.restoreAllMocks();
  jest.resetAllMocks();
});

async function openRegistration() {
  await render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })
      }
    >
      <RegisterNewShopScreen />
    </QueryClientProvider>,
  );
}

async function startRegistration() {
  const user = userEvent.setup();
  await openRegistration();
  await user.type(screen.getByLabelText("Shop name"), store.name);
  await user.type(screen.getByLabelText("Primary phone"), store.primaryPhone);
  await user.press(screen.getByRole("button", { name: "Continue" }));
  return user;
}

it("keeps Continue above the Android phone pad and releases its space on the next step", async () => {
  jest.replaceProperty(Platform, "OS", "android");
  const user = userEvent.setup();
  await openRegistration();
  await user.paste(screen.getByLabelText("Shop name"), store.name);
  await user.type(screen.getByLabelText("Primary phone"), store.primaryPhone, {
    skipBlur: true,
  });
  await showKeyboard(0);
  expect(screen.root).toHaveStyle({ paddingBottom: 300 });
  await user.press(screen.getByRole("button", { name: "Continue" }));
  await hideKeyboard();
  expect(screen.root).toHaveStyle({ paddingBottom: 0 });
  expect(
    screen.getByRole("heading", { name: "Location Details" }),
  ).toBeVisible();
});

it("reserves Android keyboard space while correcting an address and accepts Save with the keyboard open", async () => {
  jest.replaceProperty(Platform, "OS", "android");
  const user = userEvent.setup();
  const onSubmit = jest.fn().mockResolvedValue(store);
  await render(
    <EditShopForm
      shop={{ ...store, approvalStatus: "rejected", addressLine: null }}
      correctionReason="Please add the street address."
      changed={false}
      onSubmit={onSubmit}
      onClose={jest.fn()}
    />,
  );
  await user.type(
    screen.getByLabelText("Address (optional)"),
    "22 Market Road",
    {
      skipBlur: true,
    },
  );
  await showKeyboard(0);
  expect(screen.root).toHaveStyle({ paddingBottom: 300 });
  await user.press(screen.getByRole("button", { name: "Save changes" }));
  expect(onSubmit).toHaveBeenCalledWith({
    addressLine: "22 Market Road",
    expectedVersion: store.version,
  });
  await hideKeyboard();
  expect(screen.root).toHaveStyle({ paddingBottom: 0 });
});

it("requires a location and sends only explicit coordinates when there is no address", async () => {
  fetchMock
    .mockRejectedValueOnce(new Error("lost response"))
    .mockResolvedValueOnce(new Response(JSON.stringify(store)));
  const user = await startRegistration();
  const submit = screen.getByRole("button", { name: "Submit" });
  await user.press(submit);
  expect(fetchMock).not.toHaveBeenCalled();
  await user.type(screen.getByLabelText("Latitude"), "0");
  await user.type(screen.getByLabelText("Longitude"), "-40.5");
  await user.press(submit);
  expect(
    await screen.findByText(/Couldn’t confirm the result/),
  ).toBeOnTheScreen();
  await user.press(submit);
  expect(await screen.findByText("Shop Registered!")).toBeOnTheScreen();
  const first = createShopCommandSchema.parse(
    JSON.parse(fetchMock.mock.calls[0][1].body),
  );
  expect(first).toMatchObject({
    name: store.name,
    primaryPhone: store.primaryPhone,
    referenceLocation: { source: "manual", latitude: 0, longitude: -40.5 },
  });
  expect(first).not.toHaveProperty("addressLine");
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual(first);
});

it("blocks submission after denial and can retry a new request with approximate permission", async () => {
  jest
    .mocked(Location.requestForegroundPermissionsAsync)
    .mockResolvedValueOnce({
      status: Location.PermissionStatus.DENIED,
      granted: false,
      canAskAgain: true,
      expires: "never",
    })
    .mockResolvedValueOnce({ ...granted, android: { accuracy: "coarse" } });
  jest.mocked(Location.getCurrentPositionAsync).mockResolvedValueOnce({
    ...reading,
    mocked: true,
    coords: { ...reading.coords, accuracy: 140 },
  });
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(store)));
  const user = await startRegistration();
  await user.press(
    screen.getByRole("button", { name: "Use current location" }),
  );
  expect(
    await screen.findByText(/Location permission denied/),
  ).toBeOnTheScreen();
  await user.press(screen.getByRole("button", { name: "Submit" }));
  expect(fetchMock).not.toHaveBeenCalled();
  expect(Location.getCurrentPositionAsync).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Latitude")).toHaveDisplayValue("");
  await user.press(
    screen.getByRole("button", { name: "Retry current location" }),
  );
  expect(await screen.findByText("Approximate permission")).toBeVisible();
  expect(screen.getByText("Mock location detected")).toBeVisible();
  expect(screen.getByText("Reported accuracy 140 m")).toBeVisible();
  await user.press(screen.getByRole("button", { name: "Submit" }));
  expect(await screen.findByText("Shop Registered!")).toBeVisible();
  expect(JSON.parse(fetchMock.mock.calls[0][1].body).referenceLocation).toEqual(
    {
      source: "device_current",
      latitude: reading.coords.latitude,
      longitude: reading.coords.longitude,
      requestedAccuracy: "high",
      reportedHorizontalAccuracyM: 140,
      fixTime: new Date(reading.timestamp).toISOString(),
      permissionPrecision: "approximate",
      mockedSignal: "mocked",
    },
  );
});

it("distinguishes disabled services, GPS errors and invalid accuracy, keeping manual entry available", async () => {
  jest.mocked(Location.hasServicesEnabledAsync).mockResolvedValueOnce(false);
  jest
    .mocked(Location.getCurrentPositionAsync)
    .mockRejectedValueOnce(new Error("No GPS signal"));
  jest.mocked(Location.getCurrentPositionAsync).mockResolvedValueOnce({
    ...reading,
    coords: { ...reading.coords, accuracy: null },
  });
  const user = await startRegistration();
  await user.press(
    screen.getByRole("button", { name: "Use current location" }),
  );
  expect(await screen.findByText(/Location services are off/)).toBeVisible();
  expect(Location.getCurrentPositionAsync).not.toHaveBeenCalled();
  await user.press(
    screen.getByRole("button", { name: "Retry current location" }),
  );
  expect(await screen.findByText(/GPS is unavailable/)).toBeVisible();
  await user.press(
    screen.getByRole("button", { name: "Retry current location" }),
  );
  expect(
    await screen.findByText(/incomplete or invalid reading/),
  ).toBeVisible();
  await user.press(screen.getByRole("button", { name: "Submit" }));
  expect(fetchMock).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Longitude")).toHaveDisplayValue("");
  await user.type(screen.getByLabelText("Latitude"), "25");
  expect(screen.queryByText(/invalid reading/)).not.toBeOnTheScreen();
});

it("discards a late fix after cancellation", async () => {
  let finish!: (reading: Location.LocationObject) => void;
  jest.mocked(Location.getCurrentPositionAsync).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const user = await startRegistration();
  await user.press(
    screen.getByRole("button", { name: "Use current location" }),
  );
  await user.press(
    await screen.findByRole("button", { name: "Cancel location request" }),
  );
  await user.type(screen.getByLabelText("Latitude"), "30");
  finish(reading);
  await user.type(screen.getByLabelText("Longitude"), "-25");
  expect(screen.getByLabelText("Latitude")).toHaveDisplayValue("30");
  expect(screen.queryByText("Current device location")).not.toBeOnTheScreen();
});

it("preserves provenance and the draft when the server flags an earlier field", async () => {
  fetchMock
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: "Validation failed",
          fields: { primaryPhone: ["Check the phone number"] },
        }),
        { status: 400 },
      ),
    )
    .mockResolvedValueOnce(new Response(JSON.stringify(store)));
  const user = await startRegistration();
  await user.type(screen.getByLabelText("Address (optional)"), " Main Road ");
  await user.press(
    screen.getByRole("button", { name: "Use current location" }),
  );
  expect(Location.getCurrentPositionAsync).toHaveBeenCalledWith({
    accuracy: Location.Accuracy.High,
  });
  await user.press(screen.getByRole("button", { name: "Submit" }));
  expect(await screen.findByText("Check the phone number")).toBeOnTheScreen();
  expect(screen.getByLabelText("Shop name")).toHaveDisplayValue(store.name);
  await user.type(screen.getByLabelText("Primary phone"), "5");
  await user.press(screen.getByRole("button", { name: "Continue" }));
  await user.press(screen.getByRole("button", { name: "Submit" }));
  expect(await screen.findByText("Shop Registered!")).toBeOnTheScreen();
  const edited = createShopCommandSchema.parse(
    JSON.parse(fetchMock.mock.calls[1][1].body),
  );
  expect(edited.submissionId).not.toEqual(
    JSON.parse(fetchMock.mock.calls[0][1].body).submissionId,
  );
  expect(edited).toMatchObject({
    name: store.name,
    primaryPhone: store.primaryPhone + "5",
    addressLine: "Main Road",
    referenceLocation: {
      source: "device_current",
      latitude: 19.02,
      longitude: 72.88,
      requestedAccuracy: "high",
      reportedHorizontalAccuracyM: 10,
      fixTime: new Date(reading.timestamp).toISOString(),
      permissionPrecision: "precise",
      mockedSignal: "not_mocked",
    },
  });
});

it("requires an explicit pin, drops prior device evidence and preserves the moved pin through Back", async () => {
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(store)));
  const user = await startRegistration();
  await user.press(
    screen.getByRole("button", { name: "Use current location" }),
  );
  expect(await screen.findByText("Precise permission")).toBeVisible();
  await user.press(screen.getByRole("button", { name: "Pick on map" }));
  expect(screen.getByRole("button", { name: "Use pin" })).toBeDisabled();
  await fireEvent.press(screen.getByTestId("map-view"), {
    nativeEvent: { coordinate: { latitude: 21.01, longitude: 77 } },
  });
  await fireEvent(screen.getByTestId("shop-location-pin"), "dragEnd", {
    nativeEvent: { coordinate: { latitude: 21, longitude: 77 } },
  });
  await user.press(screen.getByRole("button", { name: "Use pin" }));
  await user.press(screen.getByRole("button", { name: "Back" }));
  await user.press(screen.getByRole("button", { name: "Continue" }));
  expect(screen.getByLabelText("Latitude")).toHaveDisplayValue("21");
  expect(screen.getByLabelText("Longitude")).toHaveDisplayValue("77");
  await user.press(screen.getByRole("button", { name: "Submit" }));
  expect(await screen.findByText("Shop Registered!")).toBeVisible();
  expect(JSON.parse(fetchMock.mock.calls[0][1].body).referenceLocation).toEqual(
    {
      source: "manual",
      latitude: 21,
      longitude: 77,
    },
  );
});
