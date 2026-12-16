import { AppState } from "react-native";
import {
  focusManager,
  onlineManager,
  QueryObserver,
} from "@tanstack/react-query";
import { addNetworkStateListener } from "expo-network";
import { waitFor } from "@testing-library/react-native";
import { queryClient } from "../../lib/queryClient";
import { observeReadLifecycle } from "../../lib/readLifecycle";

jest.mock("expo-network", () => ({ addNetworkStateListener: jest.fn() }));

const key = ["tenant", "member", "products", { page: 1 }];

afterEach(() => {
  queryClient.clear();
  onlineManager.setOnline(true);
  focusManager.setFocused(undefined);
  jest.restoreAllMocks();
});

it("bounds bursts of inactive searches without evicting a mounted list", () => {
  queryClient.setQueryData(key, "on screen");
  const stop = new QueryObserver(queryClient, { queryKey: key }).subscribe(
    jest.fn(),
  );
  const search = (i: number) => [...key.slice(0, 3), { search: String(i) }];
  try {
    for (let i = 0; i < 50; i++) {
      queryClient.setQueryData(search(i), i);
    }
    expect(queryClient.getQueryCache().getAll()).toHaveLength(32);
    expect(queryClient.getQueryData(key)).toBe("on screen");
    expect(queryClient.getQueryData(search(0))).toBeUndefined();
    expect(queryClient.getQueryData(search(49))).toBe(49);
  } finally {
    stop();
  }
});

it("revalidates active reads on reconnect and stale reads on native foreground", async () => {
  const removeApp = jest.fn();
  const removeNetwork = jest.fn();
  const appListener = jest
    .spyOn(AppState, "addEventListener")
    .mockReturnValue({ remove: removeApp });
  const networkListener = jest
    .mocked(addNetworkStateListener)
    .mockReturnValue({ remove: removeNetwork });
  const cleanup = observeReadLifecycle();
  const change = appListener.mock.calls[0][1];
  const network = networkListener.mock.calls[0][0];
  queryClient.mount();
  queryClient.setQueryData(key, "cached");
  const read = jest
    .fn()
    .mockResolvedValueOnce("connected")
    .mockResolvedValueOnce("updated");
  const stop = new QueryObserver(queryClient, {
    queryKey: key,
    queryFn: read,
  }).subscribe(jest.fn());
  try {
    network({ isConnected: false });
    expect(read).not.toHaveBeenCalled();
    network({ isConnected: true, isInternetReachable: true });
    await waitFor(() =>
      expect(queryClient.getQueryData(key)).toBe("connected"),
    );
    change("background");
    queryClient.setQueryData(key, "old", { updatedAt: Date.now() - 61_000 });
    change("active");
    await waitFor(() => expect(queryClient.getQueryData(key)).toBe("updated"));
    expect(read).toHaveBeenCalledTimes(2);
  } finally {
    stop();
    queryClient.unmount();
    cleanup?.();
  }
  expect(removeApp).toHaveBeenCalledTimes(1);
  expect(removeNetwork).toHaveBeenCalledTimes(1);
});
