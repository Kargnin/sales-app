// Keep the app’s Reanimated mock when loading Expo Router’s test helpers.
import "react-native-reanimated";
import { act, screen, userEvent } from "@testing-library/react-native";
import { renderRouter } from "expo-router/testing-library";
import { queryClient } from "../../lib/queryClient";
import { getMenuItems } from "../../components/layout/sideMenuItems";
import { useAuthStore } from "../../stores/authStore";
import { storage } from "../../lib/storage";

jest.unmock("expo-router");
jest.unmock("react-native-safe-area-context");
jest.mock("../../../global.css", () => ({}));
jest.mock("../../lib/constants", () => ({ API_BASE_URL: "https://api.test" }));
jest.mock("../../lib/storage", () => ({
  storage: {
    getItem: jest.fn(),
    setItem: jest.fn(),
    deleteItem: jest.fn(),
  },
}));

const owner = {
  id: "dc232bf4-8e41-4dfa-b7bb-da797419ce6f",
  tenantId: "c9328c60-e88e-42f7-9a83-54ccc80ee94e",
  username: "Mallory",
  email: "owner@example.com",
  phone: null,
  createdAt: "2026-11-02T08:00:00.000Z",
  role: "admin",
  status: "active",
} as const;
const tokens = { accessToken: "old", refreshToken: "refresh" };
const fetchMock = jest.fn();
const originalFetch = globalThis.fetch;

const account = { ...owner, tenantName: "Business" };
const emptyTeam = {
  admin: owner,
  salesmen: [],
  pagination: { currentPage: 1, totalPages: 0, totalCount: 0, limit: 10 },
};
const response = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

beforeEach(() => {
  globalThis.fetch = fetchMock;
  jest.mocked(storage.getItem).mockResolvedValue(JSON.stringify(tokens));
});

afterEach(() => {
  queryClient.clear();
  fetchMock.mockReset();
  jest.clearAllMocks();
  globalThis.fetch = originalFetch;
  jest.useRealTimers();
});

it("hides the private routes while disconnected and opens the authenticated route after retry", async () => {
  const user = userEvent.setup();
  fetchMock
    .mockRejectedValueOnce(new Error("No connection"))
    .mockResolvedValueOnce(response(account))
    .mockResolvedValueOnce(response(emptyTeam));
  await renderRouter("./app", { initialUrl: "/team" });
  const retry = await screen.findByRole("button", { name: "Try again" });
  expect(
    screen.queryByRole("button", { name: "Open side menu" }),
  ).not.toBeOnTheScreen();
  expect(
    screen.queryByRole("button", { name: "Sign In" }),
  ).not.toBeOnTheScreen();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await user.press(retry);
  expect(await screen.findByText("Administrator")).toBeOnTheScreen();
  expect(storage.deleteItem).not.toHaveBeenCalled();
});

it("shows the field message from the server and preserves the typed username", async () => {
  const user = userEvent.setup();
  fetchMock.mockResolvedValueOnce(
    new Response(
      JSON.stringify({
        error: "Validation failed",
        fields: { username: ["Use your registered email"] },
      }),
      { status: 400 },
    ),
  );
  jest.mocked(storage.getItem).mockResolvedValueOnce(null);
  await renderRouter("./app", { initialUrl: "/login" });
  const name = screen.getByLabelText("Username or email");
  await user.type(name, "alex");
  await user.type(screen.getByLabelText("Password"), "12345");
  await user.press(screen.getByRole("button", { name: "Sign In" }));
  expect(
    await screen.findByText("Use your registered email"),
  ).toBeOnTheScreen();
  expect(name).toHaveDisplayValue("alex");
});

it("remounts private screens when changing accounts with the same role", async () => {
  const user = userEvent.setup();
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(account)));
  await renderRouter("./app", { initialUrl: "/products/new" });
  const draft = await screen.findByLabelText("Product name");
  await user.type(draft, "old");
  expect(draft).toHaveDisplayValue("old");
  const next = {
    ...account,
    id: "00040eba-4b15-46f9-a616-349361fe37c1",
    tenantId: "63fef43a-6ad7-477b-aa71-b61e5c74f1d2",
  };
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify({ ...tokens, user: next })),
  );
  await act(async () => {
    await useAuthStore
      .getState()
      .login({ username: "next", password: "password" });
  });
  expect(screen.getByLabelText("Product name")).toHaveDisplayValue("");
});

it("blocks an Admin deep link through hydration and denies a Salesman without querying Team", async () => {
  let resolveSession!: (value: Response) => void;
  fetchMock.mockReturnValueOnce(
    new Promise((resolve) => {
      resolveSession = resolve;
    }),
  );
  await renderRouter("./app", { initialUrl: "/team" });
  expect(
    screen.getByRole("status", { name: "Checking your session" }),
  ).toBeOnTheScreen();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await act(() => resolveSession(response({ ...account, role: "salesman" })));
  expect(
    await screen.findByRole("heading", { name: "Access denied" }),
  ).toBeOnTheScreen();
  expect(
    screen.queryByRole("button", { name: "Open side menu" }),
  ).not.toBeOnTheScreen();
  expect(getMenuItems("salesman")).toEqual([]);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const user = userEvent.setup();
  await user.press(screen.getByRole("button", { name: "Go to home" }));
  expect(await screen.findByText(/Salesman experience/)).toBeOnTheScreen();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("allows only the signed-in Admin menu, then sign out removes Team state and routes to login", async () => {
  const user = userEvent.setup();
  fetchMock
    .mockResolvedValueOnce(response(account))
    .mockResolvedValueOnce(response(emptyTeam))
    .mockResolvedValueOnce(response({ message: "Signed out" }));
  await renderRouter("./app", { initialUrl: "/team" });
  expect(await screen.findByText("Administrator")).toBeOnTheScreen();
  expect(screen.getByText(owner.username)).toBeOnTheScreen();
  expect(screen.getByText("No Salesmen have joined yet.")).toBeOnTheScreen();
  expect(
    queryClient.getQueryData([owner.tenantId, owner.id, "employees", 1]),
  ).toBeDefined();
  await user.press(screen.getByRole("button", { name: "Open side menu" }));
  expect(
    screen.getByRole("link", { name: "Navigate to Team Management" }),
  ).toBeSelected();
  expect(screen.getAllByRole("link")).toHaveLength(5);
  await user.press(screen.getByRole("button", { name: "Sign out" }));
  expect(
    await screen.findByRole("button", { name: "Sign In" }),
  ).toBeOnTheScreen();
  expect(screen.queryByText("Administrator")).not.toBeOnTheScreen();
  expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  expect(storage.deleteItem).toHaveBeenCalledTimes(1);
});

it("removes the Admin navigator when a service request and refresh both reject the session", async () => {
  const expired = () => response({ error: "Expired" }, 401);
  fetchMock
    .mockResolvedValueOnce(response(account))
    .mockResolvedValueOnce(expired())
    .mockResolvedValueOnce(expired());
  await renderRouter("./app", { initialUrl: "/team" });
  expect(
    await screen.findByRole("button", { name: "Sign In" }),
  ).toBeOnTheScreen();
  expect(
    screen.queryByRole("button", { name: "Open side menu" }),
  ).not.toBeOnTheScreen();
  expect(storage.deleteItem).toHaveBeenCalledTimes(1);
});

it("rejects an Admin in the Salesman group and offers a working route home", async () => {
  const user = userEvent.setup();
  fetchMock.mockResolvedValueOnce(response(account));
  await renderRouter("./app", { initialUrl: "/(salesman)" });
  expect(
    await screen.findByRole("heading", { name: "Access denied" }),
  ).toBeOnTheScreen();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await user.press(screen.getByRole("button", { name: "Go to home" }));
  expect(await screen.findByText("Overview")).toBeOnTheScreen();
});
