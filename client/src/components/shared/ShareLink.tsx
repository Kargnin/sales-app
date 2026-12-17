import { useState } from "react";
import { Share, View } from "react-native";
import { setStringAsync } from "expo-clipboard";
import { Button } from "../ui/button";
import { Text } from "../ui/text";

const copied = {
  signing: "Signing link copied.",
  status: "Status link copied.",
  invitation: "Invitation link copied.",
};

export function ShareLink({
  kind,
  url,
  disabled,
}: {
  kind: keyof typeof copied;
  url: string;
  disabled: boolean;
}) {
  const [busy, setBusy] = useState<"copy" | "share" | null>(null);
  const [feedback, setFeedback] = useState<{
    message: string;
    error?: boolean;
  }>();
  const web = process.env.EXPO_OS === "web";

  async function handle(action: "copy" | "share") {
    if (disabled || busy) return;
    setBusy(action);
    setFeedback(undefined);
    try {
      if (action === "copy") {
        if (web) await navigator.clipboard.writeText(url);
        else if (!(await setStringAsync(url))) throw new Error();
        setFeedback({ message: copied[kind] });
      } else {
        const result = await Share.share({ message: url });
        // Android reports a shared action as soon as the chooser opens.
        setFeedback({
          message:
            result.action === Share.dismissedAction
              ? "Sharing cancelled."
              : "Share sheet opened.",
        });
      }
    } catch {
      setFeedback({
        error: true,
        message:
          action === "copy"
            ? "Couldn’t copy the link."
            : "Couldn’t open the share sheet.",
      });
    } finally {
      setBusy(null);
    }
  }

  return (
    <View className="gap-2">
      <View className="flex-row flex-wrap gap-2">
        {!web && (
          <Button
            className="grow px-3"
            disabled={disabled || !!busy}
            loading={busy === "share"}
            onPress={() => handle("share")}
          >
            {`Share ${kind} link`}
          </Button>
        )}
        <Button
          className="grow px-3"
          variant={web ? "primary" : "secondary"}
          disabled={disabled || !!busy}
          loading={busy === "copy"}
          onPress={() => handle("copy")}
        >
          {`Copy ${kind} link`}
        </Button>
      </View>
      {feedback && (
        <Text
          role={feedback.error ? "alert" : "status"}
          accessibilityLiveRegion="polite"
        >
          {feedback.message}
        </Text>
      )}
    </View>
  );
}
