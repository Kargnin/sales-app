import { useEffect, useState } from "react";
import { BackHandler, Platform } from "react-native";
import { useNavigation } from "expo-router";
import {
  usePreventRemove,
  type NavigationAction,
} from "expo-router/react-navigation";
import { ActionDialog } from "./ActionDialog";
import { Button } from "../ui/button";
import { Text } from "../ui/text";

// An in-memory submission ID lives only as long as the form. Replay the
// intercepted navigation action only after an explicit choice to leave.
export function WizardExitGuard({
  pending,
  message,
  onClose,
}: {
  pending: boolean;
  message: string;
  onClose: () => void;
}) {
  const navigation = useNavigation();
  const [action, setAction] = useState<NavigationAction>();
  usePreventRemove(true, ({ data }) => {
    if (!pending) setAction(data.action);
  });

  useEffect(() => {
    if (Platform.OS !== "android") return;
    // A deep link may have no previous route, so Android Back can exit
    // without dispatching a navigation action.
    const listener = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!navigation.isFocused()) return false;
      if (!pending) onClose();
      return true;
    });
    return () => listener.remove();
  }, [navigation, onClose, pending]);

  if (!action || pending) return null;
  const stay = () => setAction(undefined);
  return (
    <ActionDialog pending={false} hasInput={false} onClose={stay}>
      <Text variant="heading-sm" color="midnight" role="heading">
        Leave without confirmation?
      </Text>
      <Text>{message}</Text>
      <Button onPress={stay}>Stay here</Button>
      <Button variant="secondary" onPress={() => navigation.dispatch(action)}>
        Leave anyway
      </Button>
    </ActionDialog>
  );
}
