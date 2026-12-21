import {
  hasPermission,
  MAX_VISIT_PHOTO_BYTES,
  MAX_VISIT_PHOTO_DIMENSION,
  uploadedVisitPhotoSchema,
  visitPhotoUploadSchema,
  z,
  type UploadedVisitPhoto,
  type VisitPhoto,
} from "@sales-app/shared";
import { Camera, CameraView } from "expo-camera";
import { randomUUID } from "expo-crypto";
import {
  File,
  UploadType,
  type UploadProgress,
  type UploadTask,
} from "expo-file-system";
import {
  ImageManipulator,
  SaveFormat,
  type ImageManipulatorContext,
  type ImageRef,
} from "expo-image-manipulator";
import { useAuthStore, withSession } from "../stores/authStore";
import { apiClient } from "./apiClient";
import { API_BASE_URL } from "./constants";
import { ApiError, parseApiResponse } from "./http";
import { getProviderCookie } from "./provider";
import { visitPhotoDirectory } from "./visitPhotoCache";

type MissingPhoto = Extract<VisitPhoto, { source: "missing" }>;

function requireVisitor() {
  const { user, status } = useAuthStore.getState();
  if (
    status !== "signedIn" ||
    !user ||
    !hasPermission(user.role, "visits:start")
  )
    throw new Error("Sign in as a salesman to take a visit photo.");
  return user;
}

export function missingVisitPhoto(
  reason: MissingPhoto["reason"],
): MissingPhoto {
  return { source: "missing", reason };
}

// Ask before mounting CameraView. A mount failure is camera_unavailable.
export async function requestVisitCamera(): Promise<MissingPhoto | null> {
  requireVisitor();
  try {
    const permission = await Camera.requestCameraPermissionsAsync();
    return permission.granted ? null : missingVisitPhoto("permission_denied");
  } catch {
    return missingVisitPhoto("camera_unavailable");
  }
}

// Only the compressed JPEG reaches the app's cache. Keep pixels native and
// release both full-size buffers before GPS collection or upload starts.
async function takeJpeg(camera: CameraView) {
  const picture = await camera.takePictureAsync({ pictureRef: true });
  let context: ImageManipulatorContext | undefined;
  let image: ImageRef | undefined;
  try {
    context = ImageManipulator.manipulate(picture);
    const { width, height } = picture;
    if (Math.max(width, height) > MAX_VISIT_PHOTO_DIMENSION) {
      context.resize(
        width > height
          ? { width: MAX_VISIT_PHOTO_DIMENSION }
          : { height: MAX_VISIT_PHOTO_DIMENSION },
      );
    }
    image = await context.renderAsync();
    // Render the same frame in memory while the JPEG encodes. Giving Glide
    // a local file URI instead would expose its path in Android diagnostics.
    context.resize(width > height ? { width: 512 } : { height: 512 });
    const [saved, thumbnail] = await Promise.allSettled([
      image.saveAsync({ format: SaveFormat.JPEG, compress: 0.75 }),
      context.renderAsync(),
    ]);
    const preview =
      thumbnail.status === "fulfilled" ? thumbnail.value : undefined;
    if (saved.status === "rejected") {
      preview?.release();
      throw saved.reason;
    }
    return { file: new File(saved.value.uri), preview };
  } finally {
    image?.release();
    context?.release();
    picture.release();
  }
}

function removeLocal(file?: File) {
  try {
    if (file?.exists) file.delete();
  } catch {
    // The dedicated directory is cleared on session reset.
  }
}

type Progress = (progress: UploadProgress) => void;

async function sendJpeg(
  file: File,
  endpoint: string,
  signal: AbortSignal,
  onProgress?: Progress,
) {
  return withSession(async (userId) => {
    if (!API_BASE_URL) throw new Error("The server address is missing.");
    const cookie = await getProviderCookie();
    if (signal.aborted) throw new Error("Upload cancelled.");
    if (!cookie) throw new ApiError(401, { error: "Please sign in." });

    let task: UploadTask | undefined;
    try {
      task = file.createUploadTask(API_BASE_URL + endpoint, {
        httpMethod: "PUT",
        uploadType: UploadType.BINARY_CONTENT,
        sessionType: "foreground",
        headers: {
          "Content-Type": "image/jpeg",
          Cookie: cookie,
          "X-Expected-User": userId,
        },
        onProgress,
        signal,
      });
      const { status, body } = await task.uploadAsync();
      return parseApiResponse(
        status,
        JSON.parse(body),
        uploadedVisitPhotoSchema,
      );
    } catch (error) {
      // Native exceptions can include filenames and request URLs.
      if (error instanceof ApiError) throw error;
      if (signal.aborted) throw new Error("Upload cancelled.");
      throw new Error("Couldn’t upload the photo. Please retry.");
    } finally {
      task?.release();
    }
  });
}

export interface VisitPhotoDraft {
  source: "draft";
  previewSource(): ImageRef | undefined;
  upload(onProgress?: Progress): Promise<UploadedVisitPhoto>;
  cancel(): void;
  discard(): Promise<void>;
}

// Call only after onCameraReady, while the preview is active. Neither a file
// URI nor arbitrary image bytes are accepted by the capture or upload API.
export async function captureVisitPhoto(
  camera: CameraView | null,
  shopId: string,
): Promise<VisitPhotoDraft | MissingPhoto> {
  const owner = requireVisitor();
  if (!(camera instanceof CameraView))
    return missingVisitPhoto("camera_unavailable");

  const { mediaId, ...query } = visitPhotoUploadSchema.parse({
    shopId,
    source: "live_camera",
    mediaId: randomUUID(),
    capturedAt: new Date().toISOString(),
  });
  let shot: Awaited<ReturnType<typeof takeJpeg>> | undefined;
  let closed = false;
  function clearLocal() {
    if (closed) return;
    closed = true;
    shot?.preview?.release();
    removeLocal(shot?.file);
  }

  try {
    shot = await takeJpeg(camera);
    if (!shot.file.size || shot.file.size > MAX_VISIT_PHOTO_BYTES) {
      clearLocal();
      return missingVisitPhoto("capture_failed");
    }
    const drafts = visitPhotoDirectory();
    drafts.create({ idempotent: true });
    shot.file.moveSync(drafts);
  } catch {
    clearLocal();
    return missingVisitPhoto("capture_failed");
  }

  const { file, preview } = shot;
  const isOwner = () => useAuthStore.getState().user === owner;
  if (!isOwner()) {
    clearLocal();
    throw new Error("Account changed. Please try again.");
  }

  const endpoint = `/api/visits/photo-uploads/${mediaId}`;
  const uploadPath = `${endpoint}?${new URLSearchParams(query)}`;
  let active: AbortController | undefined;
  let attempted = false;

  return {
    source: "draft",
    previewSource() {
      return !closed && isOwner() ? preview : undefined;
    },
    async upload(onProgress) {
      if (closed || !isOwner() || !file.exists)
        throw new Error("Take a new visit photo.");
      if (active) throw new Error("Upload already in progress.");
      const controller = new AbortController();
      active = controller;
      const { signal } = controller;
      const unsubscribe = useAuthStore.subscribe(() => {
        if (!isOwner()) controller.abort();
      });
      const timeout = setTimeout(() => controller.abort(), 60_000);
      try {
        attempted = true;
        const receipt = await sendJpeg(file, uploadPath, signal, onProgress);
        if (signal.aborted || !isOwner()) throw new Error("Upload cancelled.");
        if (
          receipt.mediaId !== mediaId ||
          receipt.capturedAt !== query.capturedAt
        )
          throw new Error("Invalid photo receipt.");
        clearLocal();
        return receipt;
      } finally {
        clearTimeout(timeout);
        unsubscribe();
        active = undefined;
      }
    },
    cancel() {
      active?.abort();
    },
    async discard() {
      active?.abort();
      clearLocal();
      // A lost response can still leave a server draft. After logout only
      // the server's orphan cleanup may remove it.
      if (attempted && isOwner())
        await apiClient(endpoint, z.undefined(), { method: "DELETE" });
    },
  };
}
