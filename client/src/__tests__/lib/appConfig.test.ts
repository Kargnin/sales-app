const fs = require("node:fs");
const configure = require("../../../app.config.js");
const key = "synthetic-maps-key";

afterEach(() => jest.restoreAllMocks());

function mapsConfig(nativeKey: string | null, envKey = key, profile?: string) {
  jest.replaceProperty(process, "env", {
    ...process.env,
    EXPO_PUBLIC_AUTH_PROFILE: profile,
    GOOGLE_MAPS_ANDROID_API_KEY: envKey,
  });
  jest.spyOn(fs, "existsSync").mockReturnValueOnce(nativeKey !== null);
  jest
    .spyOn(fs, "readFileSync")
    .mockReturnValueOnce(
      `<meta-data android:name="com.google.android.geo.API_KEY" android:value="${nativeKey}"/>`,
    );
  return configure({
    config: { android: { package: "com.bmstudio.salesapp" } },
  });
}

it.each([undefined, "google-local"])(
  "exposes only the Maps match flag to Metro with auth profile %s",
  (profile) => {
    const config = mapsConfig(key, key, profile);
    expect(config.extra.androidMapsConfigured).toBe(true);
    expect(JSON.stringify(config)).not.toContain(key);
  },
);

it("writes the key into a fresh native manifest during prebuild", async () => {
  const config = mapsConfig(null);
  const application = { $: { "android:name": ".MainApplication" } };
  await config.mods.android.manifest({
    modRequest: {},
    modResults: { manifest: { application: [application] } },
  });
  expect(application).toMatchObject({
    "meta-data": [
      {
        $: {
          "android:name": "com.google.android.geo.API_KEY",
          "android:value": key,
        },
      },
    ],
  });
});

it.each([
  [null, key],
  ["stale-key", key],
  [key, ""],
])(
  "disables maps for native key %s and configured key %s",
  (nativeKey, envKey) => {
    expect(mapsConfig(nativeKey, envKey).extra.androidMapsConfigured).toBe(
      false,
    );
  },
);
