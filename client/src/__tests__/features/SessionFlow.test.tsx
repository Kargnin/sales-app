import { act, render, screen, userEvent } from "@testing-library/react-native";
import { QueryClientProvider } from "@tanstack/react-query";
import RootLayout from "../../../app/_layout";
import TeamScreen from "../../../app/(admin)/team";
import { LoginForm } from "../../features/auth/login-form";
import { queryClient } from "../../lib/queryClient";
import { storage } from "../../lib/storage";
import { useAuthStore } from "../../stores/authStore";

jest.mock("../../../global.css", () => ({}));
jest.mock("../../lib/constants", () => ({ API_BASE_URL: "https://api.test" }));
jest.mock("../../lib/storage", () => ({
  storage: {
    getItem: jest.fn(),
    setItem: jest.fn(),
    deleteItem: jest.fn(),
  },
}));
jest.mock("expo-linking", () => ({ createURL: jest.fn() }));
jest.mock("expo-router", () => {
  const { Text, TextInput } = require("react-native");
  const { useState } = require("react");
  const Stack = ({ children }: React.PropsWithChildren) => children;
  Stack.Protected = ({
    guard,
    children,
  }: React.PropsWithChildren<{ guard: boolean }>) => (guard ? children : null);
  Stack.Screen = ({ name }: { name: string }) => {
    const [draft, setDraft] = useState("");
    return (
      <>
        <Text>{name}</Text>
        {name === "(admin)" && (
          <TextInput
            accessibilityLabel="Private draft"
            value={draft}
            onChangeText={setDraft}
          />
        )}
      </>
    );
  };
  return { Stack, useRouter: () => ({}) };
});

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

beforeEach(() => {
  globalThis.fetch = fetchMock;
  jest.mocked(storage.getItem).mockResolvedValue(JSON.stringify(tokens));
});

afterEach(() => {
  queryClient.clear();
  fetchMock.mockReset();
  jest.clearAllMocks();
  globalThis.fetch = originalFetch;
});

it("hides the private routes while disconnected and opens the authenticated route after retry", async () => {
  const user = userEvent.setup();
  fetchMock
    .mockRejectedValueOnce(new Error("No connection"))
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ ...owner, tenantName: "Business" })),
    );
  await render(<RootLayout />);
  const retry = await screen.findByRole("button", { name: "Try again" });
  expect(screen.queryByText("(admin)")).not.toBeOnTheScreen();
  expect(screen.queryByText("(auth)")).not.toBeOnTheScreen();
  await user.press(retry);
  expect(await screen.findByText("(admin)")).toBeOnTheScreen();
  expect(screen.queryByText("(salesman)")).not.toBeOnTheScreen();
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
  await render(<LoginForm />);
  const name = screen.getByLabelText("Username or email");
  await user.type(name, "alex");
  await user.type(screen.getByLabelText("Password"), "12345");
  await user.press(screen.getByRole("button", { name: "Sign In" }));
  expect(
    await screen.findByText("Use your registered email"),
  ).toBeOnTheScreen();
  expect(name).toHaveDisplayValue("alex");
});

it("renders the Admin independently of the empty Salesman collection", async () => {
  fetchMock
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ ...owner, tenantName: "Business" })),
    )
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          admin: owner,
          salesmen: [],
          pagination: {
            totalCount: 0,
            totalPages: 0,
            currentPage: 1,
            limit: 10,
          },
        }),
      ),
    );
  await useAuthStore.getState().hydrate();
  await render(
    <QueryClientProvider client={queryClient}>
      <TeamScreen />
    </QueryClientProvider>,
  );
  expect(await screen.findByText("Administrator")).toBeOnTheScreen();
  expect(screen.getByText(owner.username)).toBeOnTheScreen();
  expect(screen.getByText("No Salesmen have joined yet.")).toBeOnTheScreen();
  expect(
    queryClient.getQueryData([owner.tenantId, owner.id, "employees", 1]),
  ).toBeDefined();
});

it("remounts private screens when changing accounts with the same role", async () => {
  const user = userEvent.setup();
  const account = { ...owner, tenantName: "Business" };
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(account)));
  await render(<RootLayout />);
  const draft = await screen.findByLabelText("Private draft");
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
  expect(screen.getByLabelText("Private draft")).toHaveDisplayValue("");
});
