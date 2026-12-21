import {
  act,
  fireEvent,
  render,
  screen,
  userEvent,
} from "@testing-library/react-native";
import { AppState, Platform } from "react-native";
import { SharedRef } from "expo";
import { CameraView } from "expo-camera";
import * as Location from "expo-location";
import { useIsFocused } from "expo-router";
import {
  visitEvidenceCaptureSchema,
  type VisitEvidenceCapture,
} from "@sales-app/shared";
import { VisitCapture } from "../../features/visits/visit-capture";
import {
  captureVisitPhoto,
  requestVisitCamera,
  type VisitPhotoDraft,
} from "../../lib/visitPhoto.native";
import { useAuthStore } from "../../stores/authStore";
import { shopAdmin, store } from "../../test/shop-fixtures";

jest.mock("expo-router", () => ({ useIsFocused: jest.fn() }));
jest.mock("../../lib/visitPhoto.native", () => ({
  ...jest.requireActual("../../lib/visitPhoto.native"),
  requestVisitCamera: jest.fn(),
  captureVisitPhoto: jest.fn(),
}));

const permission: Location.LocationPermissionResponse = {
  status: Location.PermissionStatus.GRANTED,
  granted: true,
  canAskAgain: true,
  expires: "never",
  android: { accuracy: "fine" },
};
const fix = (): Location.LocationObject => ({
  timestamp: Date.now(),
  mocked: false,
  coords: {
    latitude: 19.02,
    longitude: 72.88,
    accuracy: 8,
    altitude: null,
    altitudeAccuracy: null,
    heading: null,
    speed: null,
  },
});
const gps = jest.mocked(Location.getCurrentPositionAsync);
const authorize = jest.mocked(Location.requestForegroundPermissionsAsync);
const camera = jest.mocked(requestVisitCamera);
const take = jest.mocked(captureVisitPhoto);
const thumbnail = Object.assign(new SharedRef<"image">(), {
  nativeRefType: "image",
  __expo_shared_object_id__: 31,
  width: 384,
  height: 512,
  saveAsync: jest.fn(),
});
const draft: jest.Mocked<VisitPhotoDraft> = {
  source: "draft",
  previewSource: jest.fn(),
  upload: jest.fn(),
  cancel: jest.fn(),
  discard: jest.fn(),
};
const receipt = {
  source: "live_camera" as const,
  mediaId: "5e19633d-b85b-4c1a-a41f-89eb20c82981",
  capturedAt: "2026-12-16T00:10:20.000Z",
};
const onChange = jest.fn<void, [VisitEvidenceCapture | null]>();
const press = (name: string) =>
  userEvent.setup().press(screen.getByRole("button", { name }));
const advance = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
const preview = () => screen.getByLabelText("Live storefront camera");
const photoLabel = "Captured storefront photo";
const shutter = () => screen.getByRole("button", { name: "Take photo" });
const expectCameraClosed = () =>
  expect(
    screen.queryByLabelText("Live storefront camera"),
  ).not.toBeOnTheScreen();
const view = (disabled = false) => (
  <VisitCapture shopId={store.id} disabled={disabled} onChange={onChange} />
);
async function photograph() {
  await render(view());
  await press("Open camera");
  await fireEvent(preview(), "cameraReady");
  await press("Take photo");
}
beforeEach(() => {
  jest.useFakeTimers({ now: Date.parse(receipt.capturedAt) });
  useAuthStore.setState({
    status: "signedIn",
    user: { ...shopAdmin, role: "salesman" },
  });
  jest.mocked(useIsFocused).mockReturnValue(true);
  camera.mockResolvedValue(null);
  take.mockResolvedValue(draft);
  draft.previewSource.mockReturnValue(thumbnail);
  draft.upload.mockResolvedValue(receipt);
  draft.discard.mockResolvedValue(undefined);
  authorize.mockResolvedValue(permission);
  jest.mocked(Location.hasServicesEnabledAsync).mockResolvedValue(true);
  gps.mockImplementation(async () => fix());
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

it.each(["android", "ios"] as const)(
  "fits the full portrait viewfinder between the controls on %s",
  async (platform) => {
    jest.replaceProperty(Platform, "OS", platform);
    await render(view());
    await press("Open camera");
    expect(preview()).toHaveStyle({ height: "100%", aspectRatio: 3 / 4 });
    if (platform === "android") {
      expect(preview()).toHaveProp("ratio", "4:3");
      // A picture size overrides the camera's fit ratio on Android.
      expect(preview().props.pictureSize).toBeUndefined();
    } else {
      expect(preview()).toHaveProp("pictureSize", "Photo");
    }
  },
);

it("asks on demand, waits for the live camera, and freezes two current fixes before a slow upload", async () => {
  let complete!: () => void;
  draft.upload.mockImplementationOnce((progress) => {
    progress?.({ bytesSent: 25, totalBytes: 100 });
    return new Promise((resolve) => {
      complete = () => resolve(receipt);
    });
  });
  await render(view());
  expect(camera).not.toHaveBeenCalled();
  expectCameraClosed();
  await press("Open camera");
  expect(preview()).toBeVisible();
  expect(preview()).toHaveProp("facing", "back");
  expect(shutter()).toBeBusy();
  expect(shutter()).toBeDisabled();
  await press("Take photo");
  expect(take).not.toHaveBeenCalled();
  await fireEvent(preview(), "cameraReady");
  expect(shutter()).not.toBeBusy();
  expect(shutter()).toBeEnabled();
  await press("Take photo");
  expect(take).toHaveBeenCalledWith(expect.any(CameraView), store.id);
  expectCameraClosed();
  const photo = screen.getByLabelText(photoLabel);
  expect(photo).toHaveProp("source", thumbnail.__expo_shared_object_id__);
  expect(photo).toHaveProp("contentFit", "contain");
  expect(photo).toHaveProp("cachePolicy", "none");
  expect(photo).toHaveStyle({
    aspectRatio: 3 / 4,
    maxWidth: 132,
    maxHeight: 176,
  });
  expect(gps).toHaveBeenCalledTimes(1);
  expect(draft.upload).not.toHaveBeenCalled();
  const first = Date.now();
  await advance(3000);
  expect(gps).toHaveBeenCalledTimes(2);
  expect(gps.mock.calls.map(([options]) => options?.accuracy)).toEqual([
    Location.Accuracy.High,
    Location.Accuracy.High,
  ]);
  expect(screen.getByText(/25%/)).toBeVisible();
  expect(screen.getByLabelText(photoLabel)).toBeVisible();
  expect(onChange).not.toHaveBeenCalled();
  await advance(65_000);
  await act(() => complete());
  expect(screen.queryByLabelText(photoLabel)).not.toBeOnTheScreen();
  const evidence = visitEvidenceCaptureSchema.parse(onChange.mock.calls[0][0]);
  expect(evidence.photo).toEqual(receipt);
  expect(evidence.readings).toHaveLength(2);
  const [a, b] = evidence.readings;
  expect(a).toMatchObject({
    source: "device_current",
    permissionPrecision: "precise",
    requestedAccuracy: "high",
    reportedHorizontalAccuracyM: 8,
    mockedSignal: "not_mocked",
  });
  expect(
    Date.parse(b.fixTimestamp) - Date.parse(a.fixTimestamp),
  ).toBeGreaterThanOrEqual(3000);
  expect(Date.parse(evidence.evidenceCapturedAt)).toBeLessThanOrEqual(
    first + 3000,
  );
  await screen.rerender(view(true));
  expect(
    screen.getByRole("button", { name: "Retake evidence" }),
  ).toBeDisabled();
  await screen.unmount();
  expect(draft.discard).not.toHaveBeenCalled();
});

it("unmounts the camera before the first location permission prompt", async () => {
  let cameraAtPrompt;
  authorize.mockImplementationOnce(async () => {
    cameraAtPrompt = screen.queryByLabelText("Live storefront camera");
    return permission;
  });
  await photograph();
  expect(cameraAtPrompt).toBeNull();
  expect(authorize).toHaveBeenCalledTimes(1);
  await advance(3000);
  expect(gps).toHaveBeenCalledTimes(2);
});

it("reports a missing preview without invalidating the captured JPEG", async () => {
  draft.previewSource.mockReturnValue(undefined);
  await photograph();
  expect(screen.getByText(/Photo preview unavailable/)).toBeVisible();
  expect(screen.queryByLabelText(photoLabel)).not.toBeOnTheScreen();
  await advance(3000);
  expect(screen.queryByText(/Photo preview unavailable/)).not.toBeOnTheScreen();
  expect(onChange.mock.calls[0][0]?.photo).toEqual(receipt);
});

it("clears the visible photo and draft on sign-out before GPS finishes", async () => {
  await photograph();
  expect(screen.getByLabelText(photoLabel)).toBeVisible();
  await act(() => useAuthStore.setState({ status: "signedOut", user: null }));
  expect(screen.queryByLabelText(photoLabel)).not.toBeOnTheScreen();
  await advance(3000);
  expect(draft.discard).toHaveBeenCalledTimes(1);
  expect(draft.upload).not.toHaveBeenCalled();
  expect(onChange).not.toHaveBeenCalled();
});

it("saves and uploads only one photo when the shutter is tapped again while saving", async () => {
  const photo = Promise.withResolvers<VisitPhotoDraft>();
  take.mockReturnValueOnce(photo.promise);
  await photograph();
  expect(screen.getByText(/Saving photo/)).toBeVisible();
  expect(shutter()).toBeBusy();
  expect(shutter()).toBeDisabled();
  await press("Take photo");
  expect(take).toHaveBeenCalledTimes(1);
  expect(authorize).not.toHaveBeenCalled();
  await act(() => photo.resolve(draft));
  expectCameraClosed();
  await advance(3000);
  expect(draft.upload).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenCalledTimes(1);
});

it("discards a photo returned after Close without disturbing the reopened camera", async () => {
  const photo = Promise.withResolvers<VisitPhotoDraft>();
  take.mockReturnValueOnce(photo.promise);
  await photograph();
  await press("Close camera");
  expectCameraClosed();
  await press("Open camera");
  await act(() => photo.resolve(draft));
  expect(draft.discard).toHaveBeenCalledTimes(1);
  expect(screen.queryByLabelText(photoLabel)).not.toBeOnTheScreen();
  expect(authorize).not.toHaveBeenCalled();
  expect(draft.upload).not.toHaveBeenCalled();
  expect(onChange).not.toHaveBeenCalled();
  expect(shutter()).toBeDisabled();
  await fireEvent(preview(), "cameraReady");
  expect(shutter()).toBeEnabled();
});

it("gives 30 seconds total and keeps the first fix even if the second arrives too late", async () => {
  let finish!: () => void;
  gps
    .mockImplementationOnce(async () => fix())
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(fix());
        }),
    );
  await photograph();
  await advance(29_000);
  expect(draft.upload).not.toHaveBeenCalled();
  await advance(1000);
  expect(draft.upload).toHaveBeenCalledTimes(1);
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.getByText(/30 seconds/)).toBeVisible();
  await press("Continue for Admin review");
  await act(() => finish());
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange.mock.calls[0][0]?.readings).toHaveLength(1);
});

it("keeps approximate, mocked and missing-accuracy signals for explicit review", async () => {
  authorize.mockResolvedValueOnce({
    ...permission,
    android: { accuracy: "coarse" },
  });
  gps
    .mockResolvedValueOnce({
      ...fix(),
      mocked: true,
      coords: { ...fix().coords, accuracy: null },
    })
    .mockImplementationOnce(async () => ({ ...fix(), mocked: undefined }));
  await photograph();
  await advance(3000);
  expect(screen.getByText(/Approximate location/)).toBeVisible();
  expect(screen.getByText(/Mock location detected/)).toBeVisible();
  expect(onChange).not.toHaveBeenCalled();
  await press("Continue for Admin review");
  expect(onChange.mock.calls[0][0]?.readings).toMatchObject([
    {
      permissionPrecision: "approximate",
      mockedSignal: "mocked",
      reportedHorizontalAccuracyM: null,
    },
    { permissionPrecision: "approximate", mockedSignal: "unknown" },
  ]);
});

it("preserves denial of both permissions without sending a fictitious location or photo", async () => {
  camera.mockResolvedValueOnce({
    source: "missing",
    reason: "permission_denied",
  });
  authorize.mockResolvedValueOnce({ ...permission, granted: false });
  await render(view());
  await press("Open camera");
  expectCameraClosed();
  expect(screen.getByText(/Camera permission denied/)).toBeVisible();
  expect(screen.queryByLabelText(photoLabel)).not.toBeOnTheScreen();
  expect(screen.queryByText(/Photo preview unavailable/)).not.toBeOnTheScreen();
  expect(screen.getByText(/Location permission denied/)).toBeVisible();
  expect(take).not.toHaveBeenCalled();
  expect(gps).not.toHaveBeenCalled();
  expect(onChange).not.toHaveBeenCalled();
  await press("Continue for Admin review");
  expect(onChange).toHaveBeenCalledWith(
    expect.objectContaining({
      photo: { source: "missing", reason: "permission_denied" },
      readings: [],
    }),
  );
});

it("keeps the original capture time and draft across explicit upload retry", async () => {
  draft.upload.mockRejectedValueOnce(new Error("Lost acknowledgement"));
  await photograph();
  await advance(3000);
  const captured = Date.now();
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.getByLabelText(photoLabel)).toBeVisible();
  await advance(80_000);
  await press("Retry upload");
  expect(screen.queryByLabelText(photoLabel)).not.toBeOnTheScreen();
  expect(draft.upload).toHaveBeenCalledTimes(2);
  expect(gps).toHaveBeenCalledTimes(2);
  expect(take).toHaveBeenCalledTimes(1);
  expect(
    Date.parse(onChange.mock.calls[0][0]!.evidenceCapturedAt),
  ).toBeLessThanOrEqual(captured);
});

it("hides an unconfirmed photo while away and removes it on retake", async () => {
  draft.upload.mockRejectedValueOnce(new Error("Lost acknowledgement"));
  await photograph();
  await advance(3000);
  expect(screen.getByLabelText(photoLabel)).toBeVisible();
  jest.mocked(useIsFocused).mockReturnValue(false);
  await screen.rerender(view());
  expect(screen.queryByLabelText(photoLabel)).not.toBeOnTheScreen();
  jest.mocked(useIsFocused).mockReturnValue(true);
  await screen.rerender(view());
  expect(screen.getByLabelText(photoLabel)).toBeVisible();
  await press("Retake evidence");
  expect(screen.queryByLabelText(photoLabel)).not.toBeOnTheScreen();
  expect(preview()).toBeVisible();
  expect(draft.discard).toHaveBeenCalledTimes(1);
  expect(draft.upload).toHaveBeenCalledTimes(1);
  expect(onChange).not.toHaveBeenCalled();
});

it("discards an abandoned upload and records its failure only on explicit consent", async () => {
  draft.upload.mockRejectedValueOnce(new Error("Lost acknowledgement"));
  await photograph();
  await advance(3000);
  expect(onChange).not.toHaveBeenCalled();
  await press("Continue for Admin review");
  expect(draft.discard).toHaveBeenCalledTimes(1);
  expect(screen.queryByLabelText(photoLabel)).not.toBeOnTheScreen();
  expect(onChange.mock.calls[0][0]?.photo).toEqual({
    source: "missing",
    reason: "upload_failed",
  });
});

it("ignores startup events and timeouts from a preview released in the background", async () => {
  const listener = jest.spyOn(AppState, "addEventListener");
  await render(view());
  await press("Open camera");
  // Native events from the first view can arrive after it has unmounted.
  const { onCameraReady, onMountError } = preview().props;
  await advance(10_000);
  const change = listener.mock.calls[0][1];
  await act(() => change("background"));
  expectCameraClosed();
  await act(() => change("active"));
  expect(camera).toHaveBeenCalledTimes(1);
  expectCameraClosed();
  await press("Open camera");
  await advance(6000);
  await act(() => onCameraReady());
  expect(shutter()).toBeDisabled();
  await act(() => onMountError({ nativeEvent: { message: "interrupted" } }));
  await fireEvent(preview(), "cameraReady");
  await advance(15_000);
  expect(shutter()).toBeEnabled();
  expect(authorize).not.toHaveBeenCalled();
});

it("cancels a foreground capture when interrupted, without a second request on resume", async () => {
  const listener = jest.spyOn(AppState, "addEventListener");
  await photograph();
  const change = listener.mock.calls[0][1];
  await act(() => change("background"));
  await advance(30_000);
  await act(() => change("active"));
  expect(gps).toHaveBeenCalledTimes(1);
  expect(draft.discard).toHaveBeenCalled();
  expect(draft.upload).not.toHaveBeenCalled();
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.queryByLabelText(photoLabel)).not.toBeOnTheScreen();
  expect(screen.getByRole("button", { name: "Open camera" })).toBeEnabled();
});

it("ignores a late camera result for the previous account and discards its private file", async () => {
  let finish!: () => void;
  take.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve(draft);
      }),
  );
  await photograph();
  await act(() =>
    useAuthStore.setState({
      user: { ...shopAdmin, role: "salesman", id: store.id },
    }),
  );
  await act(() => finish());
  expect(draft.discard).toHaveBeenCalledTimes(1);
  expect(gps).not.toHaveBeenCalled();
  expect(onChange).not.toHaveBeenCalled();
});

it("keeps the second fix when the first has impossible coordinates", async () => {
  gps.mockImplementationOnce(async () => ({
    ...fix(),
    coords: { ...fix().coords, longitude: 200 },
  }));
  await photograph();
  await advance(3000);
  expect(screen.getByText(/valid GPS reading/)).toBeVisible();
  expect(onChange).not.toHaveBeenCalled();
  await press("Continue for Admin review");
  const evidence = visitEvidenceCaptureSchema.parse(onChange.mock.calls[0][0]);
  expect(evidence.readings).toMatchObject([{ longitude: 72.88 }]);
});

it.each([60_000, 60_001])(
  "checks both the photo and a fix at %i ms old, measured before upload",
  async (age) => {
    gps.mockImplementationOnce(async () => ({
      ...fix(),
      timestamp: Date.now() + 3000 - age,
    }));
    draft.upload.mockImplementationOnce(async () => ({
      ...receipt,
      capturedAt: new Date(Date.now() - age).toISOString(),
    }));
    await photograph();
    await advance(3000);
    if (age > 60_000) {
      expect(onChange).not.toHaveBeenCalled();
      expect(screen.getByText(/Outdated GPS reading/)).toBeVisible();
      expect(screen.getByText(/outside the capture window/)).toBeVisible();
      await press("Continue for Admin review");
    }
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]?.readings).toHaveLength(2);
  },
);

it("shows camera mount failures and keeps usable GPS readings for review", async () => {
  await render(view());
  await press("Open camera");
  await fireEvent(preview(), "mountError", {
    nativeEvent: { message: "device unavailable" },
  });
  expectCameraClosed();
  await advance(3000);
  expect(take).not.toHaveBeenCalled();
  expect(screen.getByText("Camera unavailable")).toBeVisible();
  expect(onChange).not.toHaveBeenCalled();
  await press("Continue for Admin review");
  expect(onChange.mock.calls[0][0]?.photo).toEqual({
    source: "missing",
    reason: "camera_unavailable",
  });
  expect(onChange.mock.calls[0][0]?.readings).toHaveLength(2);
});

it("starts the 15-second camera timeout only after permission and asks before proceeding without a photo", async () => {
  const access = Promise.withResolvers<null>();
  camera.mockReturnValueOnce(access.promise);
  await render(view());
  await press("Open camera");
  await advance(20_000);
  expectCameraClosed();
  expect(authorize).not.toHaveBeenCalled();
  await act(() => access.resolve(null));
  await advance(14_999);
  expect(preview()).toBeVisible();
  await advance(1);
  expectCameraClosed();
  await advance(3000);
  expect(screen.getByText("Camera unavailable")).toBeVisible();
  expect(screen.getByRole("button", { name: "Retake evidence" })).toBeEnabled();
  expect(onChange).not.toHaveBeenCalled();
  expect(draft.upload).not.toHaveBeenCalled();
  await press("Continue for Admin review");
  expect(onChange.mock.calls[0][0]?.photo).toEqual({
    source: "missing",
    reason: "camera_unavailable",
  });
});

it("survives Android permission dialogs pausing the activity", async () => {
  const listener = jest.spyOn(AppState, "addEventListener");
  const prompt = () => {
    const change = listener.mock.calls[0][1];
    change("background");
    change("active");
  };
  camera.mockImplementationOnce(async () => {
    prompt();
    return null;
  });
  authorize.mockImplementationOnce(async () => {
    prompt();
    return permission;
  });
  await photograph();
  await advance(3000);
  expect(onChange.mock.calls[0][0]?.photo).toEqual(receipt);
});

it("abandons a cancelled capture without accepting a late upload receipt", async () => {
  let finish!: () => void;
  draft.upload.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve(receipt);
      }),
  );
  await photograph();
  await advance(3000);
  expect(screen.getByText(/Uploading photo/)).toBeVisible();
  await press("Cancel capture");
  expect(draft.discard).toHaveBeenCalledTimes(1);
  expect(screen.queryByLabelText(photoLabel)).not.toBeOnTheScreen();
  await act(() => finish());
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Open camera" })).toBeEnabled();
});

it("clears previously accepted evidence immediately when retaking it", async () => {
  await photograph();
  await advance(3000);
  expect(onChange).toHaveBeenCalledTimes(1);
  await press("Retake evidence");
  expect(onChange).toHaveBeenLastCalledWith(null);
  expect(draft.discard).toHaveBeenCalledTimes(1);
  expect(preview()).toBeVisible();
  expect(shutter()).toBeDisabled();
  expect(screen.getByRole("button", { name: "Close camera" })).toBeEnabled();
});
