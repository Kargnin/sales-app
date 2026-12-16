import {
  render,
  screen,
  userEvent,
  fireEvent,
} from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createShopCommandSchema } from "@sales-app/shared";
import * as Location from "expo-location";
import RegisterNewShopScreen from "../../../app/(admin)/shops/new";
import { shopAdmin, store } from "../../test/shop-fixtures";
import { useAuthStore } from "../../stores/authStore";

jest.mock("expo-router", () => ({
  useRouter: () => ({ replace: jest.fn(), back: jest.fn() }),
}));
jest.mock("expo-location", () => ({
  Accuracy: { High: 4 },
  PermissionStatus: { GRANTED: "granted", DENIED: "denied" },
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
}));
jest.mock("../../lib/constants", () => ({ API_BASE_URL: "https://api.test" }));

const fetchMock = jest.fn();
const originalFetch = globalThis.fetch;
beforeEach(() => {
  useAuthStore.setState({ status: "signedIn", user: shopAdmin });
  globalThis.fetch = fetchMock;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  jest.resetAllMocks();
});

async function startRegistration() {
  const user = userEvent.setup();
  await render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })
      }
    >
      <RegisterNewShopScreen />
    </QueryClientProvider>,
  );
  await user.type(screen.getByLabelText("Shop name"), store.name);
  await user.type(screen.getByLabelText("Primary phone"), store.primaryPhone);
  await user.press(screen.getByRole("button", { name: "Continue" }));
  return user;
}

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

it("does not accept invalid current location evidence or save a fabricated pin", async () => {
  jest
    .mocked(Location.requestForegroundPermissionsAsync)
    .mockResolvedValueOnce({
      status: Location.PermissionStatus.DENIED,
      granted: false,
      canAskAgain: true,
      expires: "never",
    });
  const user = await startRegistration();
  await user.press(
    screen.getByRole("button", { name: "Use current location" }),
  );
  expect(
    await screen.findByText(/Couldn’t get a current reading/),
  ).toBeOnTheScreen();
  await user.press(screen.getByRole("button", { name: "Submit" }));
  expect(fetchMock).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Latitude")).toHaveDisplayValue("");
});

it("preserves provenance and the draft when the server flags an earlier field", async () => {
  const timestamp = Date.parse("2026-10-08T01:31:24Z");
  jest
    .mocked(Location.requestForegroundPermissionsAsync)
    .mockResolvedValueOnce({
      status: Location.PermissionStatus.GRANTED,
      granted: true,
      canAskAgain: true,
      expires: "never",
      android: { accuracy: "fine" },
    });
  jest.mocked(Location.getCurrentPositionAsync).mockResolvedValueOnce({
    timestamp,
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
  });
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
      fixTime: new Date(timestamp).toISOString(),
      permissionPrecision: "precise",
      mockedSignal: "not_mocked",
    },
  });
});

it("marks a map tap as manual and preserves it through Back", async () => {
  const user = await startRegistration();
  await user.press(screen.getByRole("button", { name: "Pick on map" }));
  expect(screen.getByRole("button", { name: "Use pin" })).toBeDisabled();
  await fireEvent.press(screen.getByTestId("map-view"), {
    nativeEvent: { coordinate: { latitude: 21, longitude: 77 } },
  });
  await user.press(screen.getByRole("button", { name: "Use pin" }));
  await user.press(screen.getByRole("button", { name: "Back" }));
  await user.press(screen.getByRole("button", { name: "Continue" }));
  expect(screen.getByLabelText("Latitude")).toHaveDisplayValue("21");
  expect(screen.getByLabelText("Longitude")).toHaveDisplayValue("77");
});
