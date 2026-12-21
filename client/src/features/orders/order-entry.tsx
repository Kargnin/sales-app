import { useEffect, useEffectEvent, useState } from "react";
import {
  BackHandler,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  View,
} from "react-native";
import { router, Stack, useIsFocused, useNavigation } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import {
  type FieldVisit,
  isAvailableShop,
  type OrderDraft,
  type User,
} from "@sales-app/shared";
import {
  finished,
  type useFieldVisitDetail,
} from "../../hooks/queries/useFieldVisits";
import { LoadError } from "../../components/shared/LoadError";
import { Button } from "../../components/ui/button";
import { Text } from "../../components/ui/text";
import { useShop } from "../../hooks/queries/useShops";
import { useOnline } from "../../hooks/useOnline";
import { useOrderDraft } from "../../stores/orderDraft";
import { OrderProducts, OrderShops } from "./order-selection";
import { OrderIntake, OrderReview } from "./order-review";
import { useOrderEntry } from "./use-order-entry";

export function OrderEntry({
  user,
  initialShop,
  session,
  onAccepted,
  onClose,
}: {
  user: User;
  initialShop?: string;
  session?: ReturnType<typeof useFieldVisitDetail>;
  onAccepted: (id: string) => void;
  onClose: () => void;
}) {
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const focused = useIsFocused();
  const online = useOnline();
  const unreadable = useOrderDraft((state) => state.unreadable);
  const [discarding, setDiscarding] = useState(false);
  const field = user.role === "salesman";
  const visit = session?.detail.data?.visit;
  const [selectedShop, setShopId] = useState(initialShop);
  const shopId = session ? visit?.shopId : selectedShop;
  const [intake, setIntake] = useState<OrderDraft["intakeMethod"]>();
  const intakeMethod = field ? (session ? "in_person" : "phone") : intake;
  const entry = useOrderEntry(
    user,
    (id) => {
      if (navigation.isFocused()) onAccepted(id);
    },
    session,
  );
  const { items, busy, error, quote, needsCheck } = entry;
  const [restoring, setRestoring] = useState(field && !!items.length);
  const showCheck = needsCheck;
  const showDiscard = !showCheck && (!!items.length || unreadable);
  const checkingVisit = !!session?.detail.isFetching;
  const blockedVisit =
    session && (!visit || session.detail.error || finished(visit));

  function chooseShop(id?: string) {
    Keyboard.dismiss();
    entry.edit();
    if (field && items.length) setRestoring(true);
    setShopId(id);
  }
  function back() {
    if (busy) return;
    if (discarding) setDiscarding(false);
    else if (!needsCheck && !blockedVisit && quote) entry.edit();
    else if (!needsCheck && shopId && !session && !(field && initialShop))
      chooseShop();
    else if (router.canGoBack()) router.back();
    else onClose();
  }
  const onSystemBack = useEffectEvent(() => {
    back();
    return true;
  });
  useEffect(() => {
    if (!focused || Platform.OS !== "android") return;
    const listener = BackHandler.addEventListener(
      "hardwareBackPress",
      onSystemBack,
    );
    return () => listener.remove();
  }, [focused]);
  const draftNotice = !!items.length && (
    <Text role="status">
      Unsent draft · {items.length}{" "}
      {items.length === 1 ? "product" : "products"}.{" "}
      {field
        ? "Only quantities were saved. Choose the original visit or the shop for a phone order."
        : "Choose the shop and how the order was received to review today’s prices."}
    </Text>
  );
  return (
    <KeyboardAvoidingView
      className="flex-1 bg-canvas"
      behavior="padding"
      keyboardVerticalOffset={headerHeight}
    >
      <Stack.Screen
        options={{
          headerShown: true,
          headerBackVisible: false,
          gestureEnabled: !busy,
          headerLeft: () => (
            <Button
              variant="secondary"
              className="w-[48px] px-0 bg-transparent"
              accessibilityLabel="Back"
              disabled={busy}
              onPress={back}
            >
              <Ionicons name="arrow-back" size={22} />
            </Button>
          ),
          title: showCheck
            ? "Check submission"
            : quote && !blockedVisit
              ? "Review order"
              : shopId || session
                ? "New order"
                : "Select shop",
          headerRight:
            showDiscard && !discarding
              ? () => (
                  <Button
                    variant="secondary"
                    className="bg-transparent px-2"
                    accessibilityLabel="Discard draft"
                    disabled={busy}
                    onPress={() => setDiscarding(true)}
                  >
                    Discard
                  </Button>
                )
              : undefined,
        }}
      />
      <View
        className="flex-1 w-full max-w-2xl self-center"
        style={{ paddingBottom: field ? insets.bottom : 0 }}
      >
        {discarding || unreadable || showCheck ? (
          <ScrollView
            contentInsetAdjustmentBehavior="automatic"
            contentContainerStyle={{ padding: 16, gap: 16 }}
          >
            {showCheck ? (
              <>
                <Text variant="heading-sm" role="heading">
                  Submission unconfirmed
                </Text>
                <Text>
                  Check whether this order was received before trying again.
                  This check won’t submit anything.
                </Text>
                {!online && (
                  <Text role="alert">Reconnect to check this order.</Text>
                )}
                <Button loading={busy} disabled={!online} onPress={entry.check}>
                  Check submission
                </Button>
              </>
            ) : (
              <>
                <Text variant="heading-sm" role="heading">
                  Discard draft?
                </Text>
                <Text>
                  {unreadable
                    ? "This saved draft couldn’t be read. Check your orders before starting over."
                    : "This removes all selected products and quantities."}
                </Text>
                <Button
                  onPress={() => {
                    if (entry.discard()) {
                      setDiscarding(false);
                      setRestoring(false);
                      setIntake(undefined);
                      if (!field) setShopId(undefined);
                    }
                  }}
                >
                  Discard draft
                </Button>
                {!unreadable && (
                  <Button
                    variant="secondary"
                    onPress={() => setDiscarding(false)}
                  >
                    Keep editing
                  </Button>
                )}
              </>
            )}
            {error && <Text role="alert">{error.message}</Text>}
          </ScrollView>
        ) : blockedVisit ? (
          <View className="gap-3 p-4">
            {session.denied ? (
              <Text role="alert">This visit is unavailable.</Text>
            ) : !online ? (
              <Text role="alert">Reconnect to verify this visit.</Text>
            ) : session.detail.error ? (
              <LoadError
                message="Couldn’t verify this visit."
                onRetry={session.detail.refetch}
                retrying={checkingVisit}
              />
            ) : visit ? (
              <Text role="alert">This visit has already finished.</Text>
            ) : (
              <Text role="status">Checking visit…</Text>
            )}
          </View>
        ) : quote ? (
          <OrderReview
            key={String(quote.changed)}
            {...quote}
            creator={user.username}
            field={field}
            visit={visit}
            items={items}
            online={online}
            busy={busy || checkingVisit}
            error={error?.message}
            onChange={entry.change}
            onSubmit={entry.submit}
            onEdit={entry.edit}
            onRecheck={entry.review}
          />
        ) : shopId ? (
          <Products
            user={user}
            shopId={shopId}
            visit={visit}
            entry={entry}
            busy={busy || checkingVisit}
            onRestore={restoring ? () => setRestoring(false) : undefined}
            online={online}
            intakeMethod={intakeMethod}
            setIntake={setIntake}
            onBack={() => chooseShop()}
          />
        ) : (
          <OrderShops
            tenantId={user.tenantId}
            onSelect={chooseShop}
            header={
              field ? (
                <>
                  {draftNotice}
                  <Button
                    variant="secondary"
                    onPress={() => router.replace("/(salesman)/field/visits")}
                  >
                    Choose an unfinished visit
                  </Button>
                  <Text variant="heading-sm" role="heading">
                    Choose a shop for a phone order
                  </Text>
                </>
              ) : (
                draftNotice || (
                  <Text variant="heading-sm" role="heading">
                    Approved shops
                  </Text>
                )
              )
            }
          />
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

function Products({
  user,
  shopId,
  visit,
  entry,
  busy,
  onRestore,
  online,
  intakeMethod,
  setIntake,
  onBack,
}: {
  user: User;
  shopId: string;
  visit?: FieldVisit;
  entry: ReturnType<typeof useOrderEntry>;
  busy: boolean;
  onRestore?: () => void;
  online: boolean;
  intakeMethod?: OrderDraft["intakeMethod"];
  setIntake: (method: OrderDraft["intakeMethod"]) => void;
  onBack: () => void;
}) {
  const { detail, denied } = useShop(shopId);
  const shop = detail.data;
  const { items, error } = entry;
  const switchShop = !visit && (
    <Button
      variant="secondary"
      className="px-4"
      disabled={busy}
      onPress={onBack}
    >
      Change shop
    </Button>
  );
  if (denied || detail.error || !shop || !isAvailableShop(shop)) {
    return (
      <View className="gap-3 p-4">
        {denied || (shop && !isAvailableShop(shop)) ? (
          <Text role="alert">This shop is unavailable for orders.</Text>
        ) : !online ? (
          <Text role="alert">Reconnect to verify this shop.</Text>
        ) : detail.isPending ? (
          <Text role="status">Checking shop…</Text>
        ) : (
          <LoadError
            message="Couldn’t verify this shop."
            onRetry={detail.refetch}
            retrying={detail.isFetching}
          />
        )}
        {switchShop}
      </View>
    );
  }
  if (onRestore)
    return (
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: 16, gap: 16 }}
      >
        <Text variant="heading" role="heading" color="midnight">
          {shop.name}
        </Text>
        <OrderIntake method={visit ? "in_person" : "phone"} visit={visit} />
        <Text>
          Only quantities were saved. Check that the draft belongs to this order
          before continuing.
        </Text>
        <Button
          disabled={busy || !online || detail.isFetching}
          onPress={onRestore}
        >
          {visit
            ? "Use draft for this visit"
            : "Use draft for this phone order"}
        </Button>
        {!online && <Text role="alert">Reconnect to verify this order.</Text>}
        {switchShop}
      </ScrollView>
    );
  return (
    <>
      <OrderProducts
        disabled={busy}
        items={items}
        onChange={(product, qty) => entry.change(product.id, qty, product)}
        header={
          <>
            <View className="flex-row items-center justify-between flex-wrap gap-3">
              <View className="flex-1 min-w-32">
                <Text variant="heading-sm" color="midnight">
                  {shop.name}
                </Text>
                <Text>Creator · {user.username}</Text>
              </View>
              {switchShop}
            </View>
            {detail.isFetching && online && (
              <Text role="status">Checking shop…</Text>
            )}
            {user.role === "salesman" && intakeMethod ? (
              <OrderIntake method={intakeMethod} visit={visit} />
            ) : (
              <>
                <Text variant="label-medium">
                  How did you receive this order?
                </Text>
                <View className="flex-row gap-2">
                  {(["phone", "in_person"] as const).map((method) => (
                    <Button
                      key={method}
                      className="flex-1 px-2"
                      variant={
                        intakeMethod === method ? "primary" : "secondary"
                      }
                      accessibilityState={{
                        selected: intakeMethod === method,
                        disabled: busy,
                      }}
                      disabled={busy}
                      onPress={() => setIntake(method)}
                    >
                      {method === "phone" ? "Phone" : "In person"}
                    </Button>
                  ))}
                </View>
              </>
            )}
          </>
        }
      />
      <View className="px-4 py-3 gap-2 bg-surface border-t border-stone-border">
        {error && <Text role="alert">{error.message}</Text>}
        {error?.unavailable && (
          <Button
            variant="secondary"
            onPress={() => entry.change(error.unavailable!, 0)}
          >
            Remove unavailable product
          </Button>
        )}
        {!online && (
          <Text role="alert">Reconnect to check prices and submit.</Text>
        )}
        <View className="flex-row items-center justify-between gap-2 flex-wrap">
          <Text accessibilityLiveRegion="polite" className="flex-1 min-w-24">
            {items.length
              ? `Unsent · ${items.length} ${items.length === 1 ? "product" : "products"}`
              : "Choose products"}
          </Text>
          <Button
            className="grow px-3"
            loading={busy}
            disabled={
              !online ||
              (user.role === "salesman" && detail.isFetching) ||
              !intakeMethod ||
              !items.length ||
              !!error?.unavailable
            }
            onPress={() => {
              Keyboard.dismiss();
              if (intakeMethod) entry.review({ shopId, intakeMethod, items });
            }}
          >
            Review order
          </Button>
        </View>
      </View>
    </>
  );
}
