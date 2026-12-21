import {
  createVisitSchema,
  MAX_VISIT_PHOTO_BYTES,
  MAX_VISIT_PHOTO_DIMENSION,
  type User,
} from "@sales-app/shared";
import { waitFor } from "@testing-library/react-native";
import { CameraView } from "expo-camera";
import { type UploadOptions } from "expo-file-system";
import { getProviderCookie } from "../../lib/provider";
import {
  captureVisitPhoto,
  missingVisitPhoto,
  requestVisitCamera,
} from "../../lib/visitPhoto.native";
import { useAuthStore } from "../../stores/authStore";
import { store } from "../../test/shop-fixtures";

const capturedAt = "2026-12-16T00:10:20.000Z";
const capture = {
  shopId: store.id,
  evidenceCapturedAt: capturedAt,
  readings: [],
};
const mediaId = "5e19633d-b85b-4c1a-a41f-89eb20c82981";
const receipt = { source: "live_camera", mediaId, capturedAt };
const endpoint = `https://api.test/api/visits/photo-uploads/${mediaId}`;
const user: User = {
  id: "e2fdaca2-cde5-485a-a7ff-4ee2ac705766",
  tenantId: store.tenantId,
  email: "visitor@example.com",
  phone: null,
  role: "salesman",
  username: "Visitor",
  tenantName: "Store",
  status: "active",
  createdAt: capturedAt,
};
const mockPermission = jest.fn();
const mockPicture = { width: 2250, height: 3000, release: jest.fn() };
const mockTake = jest.fn();
const mockImage = { saveAsync: jest.fn(), release: jest.fn() };
const mockThumbnail = { saveAsync: jest.fn(), release: jest.fn() };
const mockContext = {
  resize: jest.fn(),
  renderAsync: jest.fn(),
  release: jest.fn(),
};
const mockUpload = jest.fn();
const mockRelease = jest.fn();
const mockCreateUpload = jest.fn((_url: string, options: UploadOptions) => ({
  uploadAsync: () => {
    options.onProgress?.({ bytesSent: 100, totalBytes: 400 });
    return mockUpload();
  },
  release: mockRelease,
}));
const mockDelete = jest.fn();
const mockClear = jest.fn();
const mockMove = jest.fn();
let mockSize: number;
const mockFetch = jest.fn();
const originalFetch = globalThis.fetch;

jest.mock("../../lib/constants", () => ({ API_BASE_URL: "https://api.test" }));
jest.mock("expo-camera", () => ({
  Camera: { requestCameraPermissionsAsync: () => mockPermission() },
  CameraView: class {
    takePictureAsync = mockTake;
  },
}));
jest.mock("expo-crypto", () => ({ randomUUID: () => mediaId }));
jest.mock("expo-image-manipulator", () => ({
  ImageManipulator: { manipulate: () => mockContext },
  SaveFormat: { JPEG: "jpeg" },
}));
jest.mock("expo-file-system", () => ({
  Paths: { cache: "file://cache" },
  UploadType: { BINARY_CONTENT: 0 },
  Directory: class {
    exists = true;
    create = jest.fn();
    delete = mockClear;
  },
  File: class {
    exists = true;
    size = mockSize;
    moveSync = mockMove;
    delete = mockDelete;
    createUploadTask = mockCreateUpload;
    uri: string;
    constructor(uri: string) {
      this.uri = uri;
    }
  },
}));

const response = (payload: unknown, status = 200) => ({
  status,
  body: JSON.stringify(payload),
});

beforeEach(() => {
  jest.useFakeTimers({ now: new Date(capturedAt) });
  globalThis.fetch = mockFetch;
  mockSize = 400;
  mockPermission.mockResolvedValue({ granted: true });
  mockTake.mockResolvedValue(mockPicture);
  mockContext.renderAsync
    .mockReset()
    .mockResolvedValueOnce(mockImage)
    .mockResolvedValue(mockThumbnail);
  mockImage.saveAsync.mockResolvedValue({ uri: "file://cache/compressed.jpg" });
  mockUpload.mockResolvedValue(response(receipt));
  mockFetch.mockResolvedValue(new Response(null, { status: 204 }));
  useAuthStore.setState({ status: "signedIn", user });
});
afterEach(async () => {
  await useAuthStore.getState().logout();
  globalThis.fetch = originalFetch;
  jest.useRealTimers();
  jest.clearAllMocks();
});

async function draft() {
  const result = await captureVisitPhoto(new CameraView({}), store.id);
  if (result.source !== "draft") throw new Error("Expected a camera draft.");
  return result;
}

it("keeps the local draft out of commands and sends only an acknowledged receipt", async () => {
  expect(await requestVisitCamera()).toBeNull();
  const photo = await draft();
  expect(mockTake).toHaveBeenCalledWith({ pictureRef: true });
  expect(mockContext.resize.mock.calls).toEqual([
    [{ height: MAX_VISIT_PHOTO_DIMENSION }],
    [{ height: 512 }],
  ]);
  expect(photo.previewSource()).toBe(mockThumbnail);
  expect(mockThumbnail.saveAsync).not.toHaveBeenCalled();
  expect(mockThumbnail.release).not.toHaveBeenCalled();
  expect(mockImage.saveAsync).toHaveBeenCalledWith({
    format: "jpeg",
    compress: 0.75,
  });
  for (const ref of [mockPicture, mockImage, mockContext]) {
    expect(ref.release).toHaveBeenCalledTimes(1);
  }
  expect(mockMove).toHaveBeenCalledTimes(1);
  expect(JSON.parse(JSON.stringify(photo))).toEqual({ source: "draft" });
  expect(createVisitSchema.safeParse({ ...capture, photo }).success).toBe(
    false,
  );

  jest.advanceTimersByTime(10_000);
  const progress = jest.fn();
  const result = await photo.upload(progress);
  const [url, options] = mockCreateUpload.mock.calls[0];
  expect(url.split("?")[0]).toBe(endpoint);
  expect(Object.fromEntries(new URL(url).searchParams)).toEqual({
    shopId: store.id,
    source: "live_camera",
    capturedAt,
  });
  expect(options).toMatchObject({
    httpMethod: "PUT",
    uploadType: 0,
    sessionType: "foreground",
    headers: {
      "Content-Type": "image/jpeg",
      Cookie: "better-auth.session_token=test",
      "X-Expected-User": user.id,
    },
  });
  expect(progress).toHaveBeenCalledWith({ bytesSent: 100, totalBytes: 400 });
  expect(result).toEqual(receipt);
  expect(createVisitSchema.parse({ ...capture, photo: result }).photo).toEqual(
    receipt,
  );
  expect(mockDelete).toHaveBeenCalledTimes(1);
  expect(mockRelease).toHaveBeenCalledTimes(1);
  expect(photo.previewSource()).toBeUndefined();
  expect(mockThumbnail.release).toHaveBeenCalledTimes(1);
});

it("scales a landscape shot by width alone and drops the unsent preview on discard", async () => {
  mockTake.mockResolvedValueOnce({ ...mockPicture, width: 3000, height: 2250 });
  const photo = await draft();
  expect(mockContext.resize.mock.calls).toEqual([
    [{ width: MAX_VISIT_PHOTO_DIMENSION }],
    [{ width: 512 }],
  ]);
  expect(photo.previewSource()).toBe(mockThumbnail);
  await photo.discard();
  expect(photo.previewSource()).toBeUndefined();
  expect(mockThumbnail.release).toHaveBeenCalledTimes(1);
  expect(mockDelete).toHaveBeenCalledTimes(1);
  expect(mockCreateUpload).not.toHaveBeenCalled();
  expect(mockFetch).not.toHaveBeenCalled();
});

it("keeps the original JPEG when the in-memory preview alone fails", async () => {
  mockContext.renderAsync.mockRejectedValueOnce(new Error("Preview failed"));
  const photo = await draft();
  expect(photo.previewSource()).toBeUndefined();
  await expect(photo.upload()).resolves.toEqual(receipt);
  expect(mockImage.saveAsync).toHaveBeenCalledTimes(1);
  expect(mockDelete).toHaveBeenCalledTimes(1);
});

it("records explicit missing reasons for permission, unavailable camera and capture failure", async () => {
  mockPermission.mockResolvedValueOnce({ granted: false });
  await expect(requestVisitCamera()).resolves.toEqual(
    missingVisitPhoto("permission_denied"),
  );
  await expect(captureVisitPhoto(null, store.id)).resolves.toEqual(
    missingVisitPhoto("camera_unavailable"),
  );
  await expect(
    // @ts-expect-error A library URI cannot be passed as a camera.
    captureVisitPhoto("file://gallery.jpg", store.id),
  ).resolves.toEqual(missingVisitPhoto("camera_unavailable"));
  expect(mockTake).not.toHaveBeenCalled();
  mockImage.saveAsync.mockRejectedValueOnce(new Error("No space"));
  await expect(
    captureVisitPhoto(new CameraView({}), store.id),
  ).resolves.toEqual(missingVisitPhoto("capture_failed"));
  expect(mockPicture.release).toHaveBeenCalled();
  expect(mockImage.release).toHaveBeenCalled();
  expect(mockThumbnail.release).toHaveBeenCalledTimes(1);
  expect(mockCreateUpload).not.toHaveBeenCalled();
});

it("deletes an oversized JPEG before upload", async () => {
  mockSize = MAX_VISIT_PHOTO_BYTES + 1;
  await expect(
    captureVisitPhoto(new CameraView({}), store.id),
  ).resolves.toEqual(missingVisitPhoto("capture_failed"));
  expect(mockDelete).toHaveBeenCalled();
  expect(mockThumbnail.release).toHaveBeenCalledTimes(1);
  expect(mockCreateUpload).not.toHaveBeenCalled();
});

it("retries explicitly with the same file and UUID, refreshing the session cookie", async () => {
  const photo = await draft();
  mockUpload.mockRejectedValueOnce(
    new Error("Lost response for file://private.jpg"),
  );
  await expect(photo.upload()).rejects.toThrow(
    "Couldn’t upload the photo. Please retry.",
  );
  expect(mockUpload).toHaveBeenCalledTimes(1);
  expect(mockDelete).not.toHaveBeenCalled();
  expect(photo.previewSource()).toBe(mockThumbnail);
  expect(mockThumbnail.release).not.toHaveBeenCalled();
  jest.advanceTimersByTime(50_000);
  jest
    .mocked(getProviderCookie)
    .mockResolvedValueOnce("better-auth.session_token=second");
  await expect(photo.upload()).resolves.toEqual(receipt);
  expect(mockImage.saveAsync).toHaveBeenCalledTimes(1);
  expect(photo.previewSource()).toBeUndefined();
  expect(mockThumbnail.release).toHaveBeenCalledTimes(1);
  expect(mockCreateUpload.mock.contexts[0]).toBe(
    mockCreateUpload.mock.contexts[1],
  );
  const [first, next] = mockCreateUpload.mock.calls;
  expect(next[0]).toBe(first[0]);
  expect(next[1].headers?.Cookie).toBe("better-auth.session_token=second");
});

it("rejects a mismatched acknowledgement and explicitly discards the orphan before proceeding without a photo", async () => {
  const photo = await draft();
  mockUpload.mockResolvedValueOnce(response({ ...receipt, mediaId: store.id }));
  await expect(photo.upload()).rejects.toThrow("Invalid photo receipt.");
  await photo.discard();
  expect(mockDelete).toHaveBeenCalled();
  expect(mockFetch).toHaveBeenCalledWith(
    endpoint,
    expect.objectContaining({
      method: "DELETE",
      headers: expect.objectContaining({
        "X-Expected-User": user.id,
        Cookie: "better-auth.session_token=test",
      }),
    }),
  );
  await expect(photo.upload()).rejects.toThrow("Take a new visit photo.");
  expect(
    createVisitSchema.parse({
      ...capture,
      photo: missingVisitPhoto("upload_failed"),
    }).photo,
  ).toEqual({ source: "missing", reason: "upload_failed" });
});

async function startTransfer() {
  const photo = await draft();
  let complete!: () => void;
  mockUpload.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        complete = () => resolve(response(receipt));
      }),
  );
  const pending = photo.upload();
  await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
  const signal = mockCreateUpload.mock.calls[0][1].signal;
  return { photo, pending, signal, complete };
}

it("blocks concurrent uploads, cancels native work and ignores late success", async () => {
  const { photo, pending, signal, complete } = await startTransfer();
  await expect(photo.upload()).rejects.toThrow("Upload already in progress.");
  photo.cancel();
  expect(signal?.aborted).toBe(true);
  complete();
  await expect(pending).rejects.toThrow("Upload cancelled.");
  expect(mockDelete).not.toHaveBeenCalled();
  await expect(photo.upload()).resolves.toEqual(receipt);
  await photo.discard();
  expect(mockFetch).toHaveBeenCalledTimes(1);
});

it("aborts and clears private files on logout without sending a stale draft as another user", async () => {
  const { photo, pending, signal, complete } = await startTransfer();
  await useAuthStore.getState().logout();
  expect(mockClear).toHaveBeenCalled();
  expect(photo.previewSource()).toBeUndefined();
  expect(signal?.aborted).toBe(true);
  useAuthStore.setState({
    status: "signedIn",
    user: { ...user, id: store.id },
  });
  complete();
  await expect(pending).rejects.toThrow("Account changed.");
  await expect(photo.upload()).rejects.toThrow("Take a new visit photo.");
  await photo.discard();
  expect(mockThumbnail.release).toHaveBeenCalledTimes(1);
  expect(mockFetch).not.toHaveBeenCalled();
});

it("applies normal session expiry handling to native transfers", async () => {
  const photo = await draft();
  mockUpload.mockResolvedValueOnce(response({ error: "Expired" }, 401));
  await expect(photo.upload()).rejects.toMatchObject({ status: 401 });
  expect(useAuthStore.getState().status).toBe("signedOut");
  expect(mockClear).toHaveBeenCalled();
});
