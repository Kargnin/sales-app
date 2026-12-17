import { useEffect, useState } from "react";
import { Image } from "react-native";
import { useIsFocused } from "expo-router";
import { Button } from "../../components/ui/button";
import { Text } from "../../components/ui/text";
import { requestJpeg } from "../../lib/http";
import { withSession } from "../../stores/authStore";

// Mount only on a focused visit. Keep private bytes out of the query cache,
// navigation state and file system, and release them on hide or navigation.
export function VisitPhoto({ id, online }: { id: string; online: boolean }) {
  const focused = useIsFocused();
  return focused ? <PhotoPreview key={id} id={id} online={online} /> : null;
}

function PhotoPreview({ id, online }: { id: string; online: boolean }) {
  const [visible, setVisible] = useState(false);
  const [uri, setUri] = useState<string>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    const { signal } = controller;
    void withSession((userId) =>
      requestJpeg(`/api/visits/${id}/photo`, userId, signal),
    )
      .then((result) => {
        if (!signal.aborted) setUri(result);
      })
      .catch(() => {
        if (!signal.aborted) {
          setFailed(true);
          setVisible(false);
        }
      });
    return () => controller.abort();
  }, [id, visible]);

  return (
    <>
      {visible && uri && (
        <Image
          accessible
          accessibilityLabel="Live camera evidence"
          source={{ uri }}
          resizeMode="contain"
          className="w-full h-80 rounded-10 bg-surface-recessed"
          onError={() => {
            setUri(undefined);
            setVisible(false);
            setFailed(true);
          }}
        />
      )}
      {failed && (
        <Text role="alert">
          Couldn’t load the photo. Refresh the visit or try again.
        </Text>
      )}
      <Button
        variant="secondary"
        disabled={!visible && !online}
        onPress={() => {
          setUri(undefined);
          setFailed(false);
          setVisible(!visible);
        }}
      >
        {visible
          ? uri
            ? "Hide photo"
            : "Cancel photo download"
          : failed
            ? "Retry photo"
            : "View photo"}
      </Button>
    </>
  );
}
