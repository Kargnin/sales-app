import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { AppState, Keyboard } from "react-native";
import type { CameraView } from "expo-camera";
import { useIsFocused } from "expo-router";
import type { VisitEvidenceCapture, VisitPhoto } from "@sales-app/shared";
import {
  captureVisitPhoto,
  missingVisitPhoto,
  requestVisitCamera,
  type VisitPhotoDraft,
} from "../../lib/visitPhoto.native";
import { useAuthStore } from "../../stores/authStore";
import { captureReadings, captureWarnings } from "./capture-readings";

type Attempt = {
  controller: AbortController;
  phase: "permission" | "camera" | "taking" | "live" | "frozen";
  draft?: VisitPhotoDraft;
};
type CameraResult = Awaited<ReturnType<typeof captureVisitPhoto>>;
type Sample = Omit<VisitEvidenceCapture, "photo">;
type Result = { evidence: VisitEvidenceCapture; warnings: string[] };
type State =
  | { step: "idle"; error?: string }
  | {
      step: "camera";
      status: "preview" | "ready" | "taking";
      signal: AbortSignal;
    }
  | { step: "permission" }
  | { step: "location" | "first" | "second"; photo: CameraResult }
  | { step: "upload"; photo: VisitPhotoDraft; progress?: number }
  | ({ step: "retry"; photo: CameraResult; issue?: string } & Result)
  | ({ step: "review" } & Result)
  | ({ step: "done"; draft?: VisitPhotoDraft } & Result);

function discard(draft?: VisitPhotoDraft) {
  // discard removes the local file immediately. If the DELETE cannot reach
  // the server, its scheduled orphan cleanup still owns the abandoned upload.
  void draft?.discard().catch(() => {});
}

export function useVisitCapture(
  shopId: string,
  onChange: (value: VisitEvidenceCapture | null) => void,
) {
  const focused = useIsFocused();
  const owner = useAuthStore((s) => s.user);
  const active = useRef<Attempt | null>(null);
  const [state, setState] = useState<State>({ step: "idle" });

  const cancel = useCallback(() => {
    const attempt = active.current;
    if (!attempt) return;
    active.current = null;
    attempt.controller.abort();
    discard(attempt.draft);
    setState({ step: "idle" });
  }, []);

  useEffect(() => {
    setState({ step: "idle" });
    return cancel;
  }, [cancel, shopId, owner]);

  // Android permission prompts can pause the host activity. Cancel only
  // live camera / GPS work on background, never the prompt or a frozen draft.
  useEffect(() => {
    if (!focused && active.current?.phase !== "frozen") cancel();
    const subscription = AppState.addEventListener("change", (next) => {
      const attempt = active.current;
      if (
        next === "background" &&
        attempt &&
        attempt.phase !== "permission" &&
        attempt.phase !== "frozen"
      )
        cancel();
    });
    return () => subscription.remove();
  }, [focused, cancel]);

  function accept({ evidence, warnings }: Result) {
    const attempt = active.current;
    if (!attempt) return;
    if (evidence.photo.source === "missing") {
      discard(attempt.draft);
      attempt.draft = undefined;
    }
    // The parent can now submit this exact receipt. Only an explicit retake
    // may discard it, since unmount can follow a lost Visit acknowledgement.
    active.current = null;
    setState({ evidence, warnings, step: "done", draft: attempt.draft });
    onChange(evidence);
  }

  async function finish(
    attempt: Attempt,
    capture: CameraResult,
    sample: Sample,
    issue?: string,
  ) {
    let photo: VisitPhoto;
    if (capture.source === "missing") photo = capture;
    else {
      setState({ step: "upload", photo: capture });
      try {
        photo = await capture.upload(({ bytesSent, totalBytes }) => {
          if (active.current === attempt && totalBytes > 0)
            setState((previous) =>
              previous.step === "upload"
                ? {
                    ...previous,
                    progress: Math.round((100 * bytesSent) / totalBytes),
                  }
                : previous,
            );
        });
      } catch {
        photo = missingVisitPhoto("upload_failed");
      }
    }

    if (active.current !== attempt) return;
    const evidence = { ...sample, photo };
    const result = { evidence, warnings: captureWarnings(evidence, issue) };
    if (photo.source === "missing" && photo.reason === "upload_failed")
      setState({ ...result, step: "retry", photo: capture, issue });
    else if (result.warnings.length) setState({ ...result, step: "review" });
    else accept(result);
  }

  function finishCamera(attempt: Attempt, photo: CameraResult) {
    if (active.current !== attempt) {
      if (photo.source === "draft") discard(photo);
      return;
    }
    if (photo.source === "draft") attempt.draft = photo;
    attempt.phase = "permission";
    setState({ step: "location", photo });
  }

  // Android can pause the activity behind a permission prompt. Commit the
  // camera unmount first so the preview is released while the user decides.
  const collectLocation = useEffectEvent(async (photo: CameraResult) => {
    const attempt = active.current;
    if (!attempt) return;
    const { readings, issue } = await captureReadings(
      attempt.controller.signal,
      (step) => {
        attempt.phase = "live";
        setState({ step, photo });
      },
    );
    if (active.current !== attempt) return;
    attempt.phase = "frozen";
    const sample = { readings, evidenceCapturedAt: new Date().toISOString() };
    await finish(attempt, photo, sample, issue);
  });

  useEffect(() => {
    if (state.step === "location") void collectLocation(state.photo);
  }, [state]);

  async function openCamera() {
    if (active.current) return;
    Keyboard.dismiss();
    const attempt: Attempt = {
      controller: new AbortController(),
      phase: "permission",
    };
    active.current = attempt;
    setState({ step: "permission" });
    try {
      const missing = await requestVisitCamera();
      if (active.current !== attempt) return;
      if (missing) return finishCamera(attempt, missing);
      attempt.phase = "camera";
      setState({
        step: "camera",
        status: "preview",
        signal: attempt.controller.signal,
      });
    } catch {
      if (active.current !== attempt) return;
      cancel();
      setState({
        step: "idle",
        error: "Couldn’t open the camera. Check your session and retry.",
      });
    }
  }

  // Native events can arrive after the popup has closed or been reopened.
  function cameraAttempt() {
    const attempt = active.current;
    if (
      state.step === "camera" &&
      state.signal === attempt?.controller.signal &&
      (attempt.phase === "camera" || attempt.phase === "taking")
    )
      return attempt;
  }

  async function takePhoto(camera: CameraView | null) {
    const attempt = cameraAttempt();
    if (
      state.step !== "camera" ||
      state.status !== "ready" ||
      attempt?.phase !== "camera"
    )
      return;
    attempt.phase = "taking";
    setState({ ...state, status: "taking" });
    try {
      const photo = await captureVisitPhoto(camera, shopId);
      finishCamera(attempt, photo);
    } catch {
      if (active.current !== attempt) return;
      cancel();
      setState({
        step: "idle",
        error: "Couldn’t save the photo. Check your session and retry.",
      });
    }
  }

  return {
    state,
    previewDraft:
      focused && "photo" in state && state.photo.source === "draft"
        ? state.photo
        : undefined,
    openCamera,
    takePhoto,
    cancel,
    closeCamera() {
      if (cameraAttempt()) cancel();
    },
    cameraReady() {
      if (
        state.step === "camera" &&
        state.status === "preview" &&
        cameraAttempt()?.phase === "camera"
      )
        setState({ ...state, status: "ready" });
    },
    mountError() {
      const attempt = cameraAttempt();
      if (attempt?.phase === "camera")
        finishCamera(attempt, missingVisitPhoto("camera_unavailable"));
    },
    retry() {
      if (!active.current?.draft || state.step !== "retry") return;
      const { readings, evidenceCapturedAt } = state.evidence;
      void finish(
        active.current,
        active.current.draft,
        { readings, evidenceCapturedAt },
        state.issue,
      );
    },
    continueForReview() {
      if (state.step === "review" || state.step === "retry") accept(state);
    },
    retake() {
      if (active.current && active.current.phase !== "frozen") return;
      if (state.step === "done") {
        discard(state.draft);
        onChange(null);
      } else cancel();
      void openCamera();
    },
  };
}
