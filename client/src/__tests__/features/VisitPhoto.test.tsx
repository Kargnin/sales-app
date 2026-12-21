import {
  act,
  fireEvent,
  render,
  screen,
  userEvent,
  waitFor,
} from "@testing-library/react-native";
import { Platform } from "react-native";
import { MAX_VISIT_PHOTO_BYTES } from "@sales-app/shared";
import { VisitPhoto } from "../../features/visits/visit-photo";
import { getProviderCookie } from "../../lib/provider";
import { useAuthStore } from "../../stores/authStore";
import { shopAdmin } from "../../test/shop-fixtures";
import { visitDetail } from "../../test/visit-detail";

jest.mock("../../lib/constants", () => ({ API_BASE_URL: "https://api.test" }));
jest.mock("expo-router", () => ({ useIsFocused: () => true }));

const request = jest.fn();
const originalFetch = globalThis.fetch;
const providerCookie = jest.mocked(getProviderCookie);
const createUrl = jest.fn(() => "blob:private-photo");
const revokeUrl = jest.fn();
const user = userEvent.setup();
const label = "Live camera evidence";
const press = async (name: string) =>
  user.press(await screen.findByRole("button", { name }));
const open = (
  dimensions = { width: 1200, height: 900 },
  onImageError = jest.fn(),
) =>
  render(
    <VisitPhoto
      id={visitDetail.id}
      dimensions={dimensions}
      online
      onImageError={onImageError}
    />,
  );

beforeEach(() => {
  useAuthStore.setState({ status: "signedIn", user: shopAdmin });
  globalThis.fetch = request;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  providerCookie.mockResolvedValue("better-auth.session_token=test");
  request.mockReset();
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

it("does not start a native download without a provider cookie", async () => {
  providerCookie.mockResolvedValueOnce("");
  await open();
  await press("View photo");
  await waitFor(() => expect(useAuthStore.getState().status).toBe("signedOut"));
  expect(screen.queryByLabelText(label)).not.toBeOnTheScreen();
  expect(request).not.toHaveBeenCalled();
});

it.each([
  [1152, 1536],
  [1600, 900],
  [900, 1600],
  [1001, 751],
])(
  "keeps the %i × %i frame stable if the decoder rounds the width",
  async (width, height) => {
    await open({ width, height });
    await press("View photo");
    const image = await screen.findByLabelText(label);
    const source = image.props.source;
    expect(image).toHaveProp("cachePolicy", "none");
    expect(image).toHaveProp("contentFit", "contain");
    // Yoga derives height before it applies maxWidth, so both limits matter.
    const frame = {
      width: "100%" as const,
      aspectRatio: width / height,
      maxWidth: 480 * (width / height),
      maxHeight: 480,
    };
    expect(image).toHaveStyle(frame);
    await fireEvent(image, "load", {
      nativeEvent: { cacheType: "none", source: { width: width - 1, height } },
    });
    expect(image).toBeOnTheScreen();
    expect(image).toHaveStyle(frame);
    expect(image).toHaveProp("source", source);
    expect(providerCookie).toHaveBeenCalledTimes(1);
    await press("Hide photo");
    expect(screen.queryByLabelText(label)).not.toBeOnTheScreen();
  },
);

it("rejects late credentials after switching account and removes an already mounted preview", async () => {
  let finish!: (cookie: string) => void;
  providerCookie.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  await open();
  await press("View photo");
  const next = { ...shopAdmin, id: visitDetail.salesmanId };
  await act(() => useAuthStore.setState({ user: next }));
  await act(() => finish("old-cookie"));
  expect(screen.queryByLabelText(label)).not.toBeOnTheScreen();
  providerCookie.mockResolvedValueOnce("new-cookie");
  await press("View photo");
  const image = await screen.findByLabelText(label);
  expect(image).toHaveProp("source", [
    {
      uri: "https://api.test/api/visits/" + visitDetail.id + "/photo",
      cacheKey: expect.any(String),
      headers: { Cookie: "new-cookie", "X-Expected-User": next.id },
    },
  ]);
  await act(() => useAuthStore.setState({ user: shopAdmin }));
  expect(screen.queryByLabelText(label)).not.toBeOnTheScreen();
  expect(screen.getByRole("button", { name: "View photo" })).toBeEnabled();
});

describe("web Visit evidence", () => {
  beforeEach(() => {
    jest.replaceProperty(Platform, "OS", "web");
    providerCookie.mockResolvedValue(undefined);
    jest.spyOn(URL, "createObjectURL").mockImplementation(createUrl);
    jest.spyOn(URL, "revokeObjectURL").mockImplementation(revokeUrl);
  });
  const jpeg = (size: number) =>
    new Response(new ArrayBuffer(size), {
      headers: { "Content-Type": "image/jpeg" },
    });

  it("shows progress and rechecks visit access after an HTTP denial", async () => {
    const onImageError = jest.fn();
    let finish!: (reply: Response) => void;
    request.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await open({ width: 1200, height: 900 }, onImageError);
    await press("View photo");
    expect(screen.getByRole("status")).toHaveTextContent("Loading photo…");
    await act(() =>
      finish(
        new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 }),
      ),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /load the photo/,
    );
    expect(screen.queryByRole("status")).not.toBeOnTheScreen();
    expect(onImageError).toHaveBeenCalledTimes(1);
    expect(createUrl).not.toHaveBeenCalled();
  });

  it("expires the session on an unauthorized photo read without creating an object URL", async () => {
    request.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Session expired" }), {
        status: 401,
      }),
    );
    await open();
    await press("View photo");
    await waitFor(() =>
      expect(useAuthStore.getState().status).toBe("signedOut"),
    );
    expect(request).toHaveBeenCalledTimes(1);
    expect(createUrl).not.toHaveBeenCalled();
    expect(screen.queryByLabelText(label)).not.toBeOnTheScreen();
  });

  it("uses the cookie jar and expected identity and revokes the object URL when hidden", async () => {
    request.mockResolvedValueOnce(jpeg(32));
    await open();
    expect(request).not.toHaveBeenCalled();
    await press("View photo");
    const image = await screen.findByLabelText(label);
    expect(request).toHaveBeenCalledWith(
      "https://api.test/api/visits/" + visitDetail.id + "/photo",
      expect.objectContaining({
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-Expected-User": shopAdmin.id,
        },
      }),
    );
    expect(image).toHaveProp("source", [{ uri: "blob:private-photo" }]);
    expect(image).toHaveStyle({ aspectRatio: 4 / 3 });
    await fireEvent(image, "load", {
      nativeEvent: { cacheType: "none", source: { width: 1199, height: 900 } },
    });
    expect(image).toHaveStyle({ aspectRatio: 4 / 3 });
    await press("Hide photo");
    expect(request).toHaveBeenCalledTimes(1);
    expect(revokeUrl).toHaveBeenCalledWith("blob:private-photo");
  });

  it("rejects wrong, empty and oversized responses and cancels an in-flight retry", async () => {
    let finish!: (response: Response) => void;
    request
      .mockResolvedValueOnce(new Response("{}"))
      .mockResolvedValueOnce(jpeg(0))
      .mockResolvedValueOnce(jpeg(MAX_VISIT_PHOTO_BYTES + 1))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      );
    await open();
    await press("View photo");
    await press("Retry photo");
    await press("Retry photo");
    await press("Retry photo");
    await press("Cancel photo download");
    expect(request.mock.calls.at(-1)?.[1].signal.aborted).toBe(true);
    await act(() => finish(jpeg(8)));
    expect(createUrl).not.toHaveBeenCalled();
    expect(screen.queryByLabelText(label)).not.toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "View photo" })).toBeEnabled();
  });
});
