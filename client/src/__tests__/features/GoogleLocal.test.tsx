import { render, screen, userEvent } from "@testing-library/react-native";
import { LoginForm } from "../../features/auth/login-form";
import { signInProvider } from "../../lib/provider";

jest.mock("../../lib/constants", () => ({
  API_BASE_URL: "http://localhost:3001",
  GOOGLE_LOCAL: true,
}));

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
