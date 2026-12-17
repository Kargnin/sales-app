import { useEffect, useEffectEvent, useState } from "react";
import {
  BackHandler,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  View,
} from "react-native";
import {
  router,
  Stack,
  useIsFocused,
  useLocalSearchParams,
  useNavigation,
} from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { Ionicons } from "@expo/vector-icons";
import {
  entityIdSchema,
  isAvailableShop,
  type OrderDraft,
  type User,
} from "@sales-app/shared";
import { RouteGuard } from "../../../src/components/layout/route-guard";
import { LoadError } from "../../../src/components/shared/LoadError";
import { Button } from "../../../src/components/ui/button";
import { Text } from "../../../src/components/ui/text";
import { useShop } from "../../../src/hooks/queries/useShops";
import { useOnline } from "../../../src/hooks/useOnline";
import { useOrderDraft } from "../../../src/stores/orderDraft";
import {
  OrderProducts,
  OrderShops,
} from "../../../src/features/orders/order-selection";
import { OrderReview } from "../../../src/features/orders/order-review";
import { useOrderEntry } from "../../../src/features/orders/use-order-entry";

export default function NewOrder() {
  const { shopId } = useLocalSearchParams<{ shopId?: string }>();
  return (
    <RouteGuard permission="orders:submit">
      {(user) => <Entry key={user.id} user={user} initialShop={shopId} />}
    </RouteGuard>
  );
}

function Entry({ user, initialShop }: { user: User; initialShop?: string }) {
  const headerHeight = useHeaderHeight();
  const navigation = useNavigation();
  const focused = useIsFocused();
  const online = useOnline();
  const unreadable = useOrderDraft((state) => state.unreadable);
  const [discarding, setDiscarding] = useState(false);
  const [shopId, setShopId] = useState(
    entityIdSchema.safeParse(initialShop).data,
  );
  const [intakeMethod, setIntake] = useState<OrderDraft["intakeMethod"]>();
  const entry = useOrderEntry(user, (id) => {
    if (navigation.isFocused())
      router.replace({ pathname: "/(admin)/orders/[id]", params: { id } });
  });
  const { items, busy, error, quote, needsCheck } = entry;
  const showCheck = needsCheck;
  const showDiscard = !showCheck && (!!items.length || unreadable);

  function chooseShop(id?: string) {
    Keyboard.dismiss();
    entry.edit();
    setShopId(id);
  }
  function back() {
    if (busy) return;
    if (discarding) setDiscarding(false);
    else if (!needsCheck && quote) entry.edit();
    else if (!needsCheck && shopId) chooseShop();
    else if (router.canGoBack()) router.back();
    else router.replace("/(admin)/orders");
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
      {items.length === 1 ? "product" : "products"}. Choose the shop and how the
      order was received to review today’s prices.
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
            : quote
              ? "Review order"
              : shopId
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
      <View className="flex-1 w-full max-w-2xl self-center">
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
                      setIntake(undefined);
                      setShopId(undefined);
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
        ) : quote ? (
          <OrderReview
            key={String(quote.changed)}
            {...quote}
            creator={user.username}
            items={items}
            online={online}
            busy={busy}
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
            entry={entry}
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
              draftNotice || (
                <Text variant="heading-sm" role="heading">
                  Approved shops
                </Text>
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
  entry,
  online,
  intakeMethod,
  setIntake,
  onBack,
}: {
  user: User;
  shopId: string;
  entry: ReturnType<typeof useOrderEntry>;
  online: boolean;
  intakeMethod?: OrderDraft["intakeMethod"];
  setIntake: (method: OrderDraft["intakeMethod"]) => void;
  onBack: () => void;
}) {
  const { detail, denied } = useShop(shopId);
  const shop = detail.data;
  const { items, busy, error } = entry;
  const switchShop = (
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
            <Text variant="label-medium">How did you receive this order?</Text>
            <View className="flex-row gap-2">
              {(["phone", "in_person"] as const).map((method) => (
                <Button
                  key={method}
                  className="flex-1 px-2"
                  variant={intakeMethod === method ? "primary" : "secondary"}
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
              !online || !intakeMethod || !items.length || !!error?.unavailable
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
