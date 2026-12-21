import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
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
  phase: "permission" | "live" | "frozen";
  draft?: VisitPhotoDraft;
};
type CameraResult = Awaited<ReturnType<typeof captureVisitPhoto>>;
type Sample = Omit<VisitEvidenceCapture, "photo">;
type Result = { evidence: VisitEvidenceCapture; warnings: string[] };
type State =
  | { step: "idle"; error?: string }
  | {
      step:
        | "permission"
        | "preview"
        | "ready"
        | "taking"
        | "location"
        | "first"
        | "second";
    }
  | { step: "upload"; progress?: number }
  | ({ step: "retry"; issue?: string } & Result)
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
      if (next === "background" && active.current?.phase === "live") cancel();
    });
    return () => subscription.remove();
  }, [focused, cancel]);

  function accept(result: Result) {
    const attempt = active.current;
    if (!attempt) return;
    if (result.evidence.photo.source === "missing") {
      discard(attempt.draft);
      attempt.draft = undefined;
    }
    // The parent can now submit this exact receipt. Only an explicit retake
    // may discard it, since unmount can follow a lost Visit acknowledgement.
    active.current = null;
    setState({ ...result, step: "done", draft: attempt.draft });
    onChange(result.evidence);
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
      setState({ step: "upload" });
      try {
        photo = await capture.upload(({ bytesSent, totalBytes }) => {
          if (active.current === attempt && totalBytes > 0)
            setState((previous) =>
              previous.step === "upload"
                ? {
                    step: "upload",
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
      setState({ ...result, step: "retry", issue });
    else if (result.warnings.length) setState({ ...result, step: "review" });
    else accept(result);
  }

  async function collect(attempt: Attempt, photo: CameraResult) {
    if (active.current !== attempt) {
      if (photo.source === "draft") discard(photo);
      return;
    }
    if (photo.source === "draft") attempt.draft = photo;
    attempt.phase = "permission";
    setState({ step: "location" });
    const { readings, issue } = await captureReadings(
      attempt.controller.signal,
      (step) => {
        attempt.phase = "live";
        setState({ step });
      },
    );
    if (active.current !== attempt) return;
    attempt.phase = "frozen";
    const sample = { readings, evidenceCapturedAt: new Date().toISOString() };
    await finish(attempt, photo, sample, issue);
  }

  async function openCamera() {
    if (active.current) return;
    const attempt: Attempt = {
      controller: new AbortController(),
      phase: "permission",
    };
    active.current = attempt;
    setState({ step: "permission" });
    try {
      const missing = await requestVisitCamera();
      if (active.current !== attempt) return;
      if (missing) return collect(attempt, missing);
      attempt.phase = "live";
      setState({ step: "preview" });
    } catch {
      if (active.current !== attempt) return;
      cancel();
      setState({
        step: "idle",
        error: "Couldn’t open the camera. Check your session and retry.",
      });
    }
  }

  async function takePhoto(camera: CameraView | null) {
    const attempt = active.current;
    if (!attempt || state.step !== "ready") return;
    setState({ step: "taking" });
    try {
      const photo = await captureVisitPhoto(camera, shopId);
      return collect(attempt, photo);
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
    openCamera,
    takePhoto,
    cancel,
    cameraReady() {
      if (state.step === "preview" && active.current)
        setState({ step: "ready" });
    },
    mountError() {
      if (
        active.current &&
        (state.step === "preview" || state.step === "ready")
      )
        void collect(active.current, missingVisitPhoto("camera_unavailable"));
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
      if (state.step === "done") {
        discard(state.draft);
        onChange(null);
      } else cancel();
      void openCamera();
    },
  };
}
