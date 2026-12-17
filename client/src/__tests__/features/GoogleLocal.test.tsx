import { render, screen, userEvent } from "@testing-library/react-native";
import { Platform } from "react-native";
import { LoginForm } from "../../features/auth/login-form";
import { signInProvider } from "../../lib/provider";
import AuthCallback from "../../../app/(auth)/auth/callback";
import { router } from "expo-router";
import {
  discardInvitation,
  useInvitation,
} from "../../features/auth/invitation";

jest.mock("../../lib/constants", () => ({
  API_BASE_URL: "http://localhost:3001",
  GOOGLE_LOCAL: true,
}));

it("explains blocked browser storage before and after sign-in and resumes the private invitation on retry", async () => {
  const os = jest.replaceProperty(Platform, "OS", "web");
  const previous = Object.getOwnPropertyDescriptor(
    globalThis,
    "sessionStorage",
  );
  const user = userEvent.setup();
  try {
    jest.mocked(signInProvider).mockResolvedValue("redirect");
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      get() {
        throw new Error("private browser diagnostics");
      },
    });
    await render(<LoginForm invited cancelled={false} />);
    await user.press(
      screen.getByRole("button", { name: "Continue with Google" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /Allow site storage/,
    );
    expect(signInProvider).not.toHaveBeenCalled();
    await screen.rerender(<AuthCallback />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /Allow site storage/,
    );
    expect(router.replace).not.toHaveBeenCalled();
    const token = "t".repeat(43);
    const removeItem = jest.fn();
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      value: { getItem: () => token, removeItem },
    });
    await user.press(screen.getByRole("button", { name: "Retry" }));
    expect(router.replace).toHaveBeenCalledWith("/login");
    expect(useInvitation.getState().token).toBe(token);
    expect(removeItem).toHaveBeenCalledWith("sales.pendingInvitation");
  } finally {
    discardInvitation();
    if (previous) Object.defineProperty(globalThis, "sessionStorage", previous);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
    os.restore();
    jest.mocked(signInProvider).mockReset();
    jest.mocked(router.replace).mockClear();
  }
});

it("offers just Google for the local profile, including during invitation acceptance", async () => {
  const user = userEvent.setup();
  jest.mocked(signInProvider).mockResolvedValueOnce("redirect");
  await render(<LoginForm invited cancelled={false} />);
  expect(
    screen.queryByRole("button", { name: "Continue with Apple" }),
  ).not.toBeOnTheScreen();
  await user.press(
    screen.getByRole("button", { name: "Continue with Google" }),
  );
  expect(signInProvider).toHaveBeenCalledWith("google");
});
