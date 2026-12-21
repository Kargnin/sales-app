import { useEffect } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { CheckingSession } from "../../src/components/layout/route-guard";
import { receiveInvitation } from "../../src/features/auth/invitation";

export default function InvitationLink() {
  const { "#": fragment } = useLocalSearchParams();
  useEffect(() => {
    const valid = receiveInvitation(fragment);
    router.replace(valid ? "/login" : "/login?error=invitation");
  }, [fragment]);
  return <CheckingSession />;
}
