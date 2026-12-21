import { useState } from "react";
import { KeyboardAvoidingView, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { PageHeader } from "../../../src/components/layout/page-header";
import { TabScreen } from "../../../src/components/layout/TabScreen";
import { Button } from "../../../src/components/ui/button";
import { Text } from "../../../src/components/ui/text";
import { LoadError } from "../../../src/components/shared/LoadError";
import { SalesmanProfile } from "../../../src/features/team/salesman-profile";
import { useSalesman } from "../../../src/hooks/queries/useEmployees";
import { useOnline } from "../../../src/hooks/useOnline";

export default function SalesmanScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Details key={id} id={id} />;
}

function Details({ id }: { id: string }) {
  const online = useOnline();
  const { profile, change } = useSalesman(id);
  const [offboarded, setOffboarded] = useState(false);
  const { data, error, isFetching, refetch } = profile;
  const back = () => router.dismissTo("/(admin)/team");

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-canvas"
      behavior={process.env.EXPO_OS === "ios" ? "padding" : "height"}
    >
      <TabScreen
        header={
          <PageHeader
            title="Salesman profile"
            onBack={back}
            onRefresh={online && data ? () => void refetch() : undefined}
            refreshing={isFetching || change.isPending}
          />
        }
        keyboardShouldPersistTaps="handled"
        contentClassName="w-full max-w-xl self-center p-4 gap-4"
      >
        {offboarded || data === null ? (
          <>
            <Text role="status">
              {offboarded
                ? "Salesman permanently offboarded. Access has ended."
                : "This Salesman profile is unavailable."}
            </Text>
            <Button onPress={back}>Back to Team</Button>
          </>
        ) : (
          <>
            {!online ? (
              <Text role="alert">Reconnect to manage this profile.</Text>
            ) : error ? (
              <LoadError
                message={
                  data
                    ? "Couldn’t refresh this profile. Showing saved details."
                    : error.message
                }
                onRetry={refetch}
                retrying={isFetching}
              />
            ) : profile.isPending ? (
              <View
                accessible
                accessibilityLabel="Loading Salesman"
                className="h-32 rounded-10 bg-stone-border"
              />
            ) : null}
            {data && (
              <SalesmanProfile
                member={data}
                busy={change.isPending}
                disabled={!online || !!error || isFetching || change.isPending}
                error={change.error?.message}
                onReset={change.reset}
                onChange={(edit, onSaved) =>
                  change.mutate(edit, {
                    onSuccess: (result) => {
                      if (result === null) setOffboarded(true);
                      else onSaved?.(result);
                    },
                  })
                }
              />
            )}
          </>
        )}
      </TabScreen>
    </KeyboardAvoidingView>
  );
}
