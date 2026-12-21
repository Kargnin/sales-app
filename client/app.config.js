const fs = require("node:fs");
const path = require("node:path");
const { AndroidConfig, withAndroidManifest } = require("expo/config-plugins");

module.exports = ({ config }) => {
  const apiKey = process.env.GOOGLE_MAPS_ANDROID_API_KEY?.trim();
  // Gradle embeds the public Expo config after prebuild. A key set only in
  // Metro must not enable a map in a build with missing or stale metadata.
  const manifest = path.join(
    __dirname,
    "android/app/src/main/AndroidManifest.xml",
  );
  const androidMapsConfigured =
    Boolean(apiKey) &&
    fs.existsSync(manifest) &&
    fs
      .readFileSync(manifest, "utf8")
      .match(
        /<meta-data\s+android:name="com\.google\.android\.geo\.API_KEY"\s+android:value="([^"]+)"/,
      )?.[1] === apiKey;

  // Metro serves android.config in development. Keep the key in the
  // prebuild-only manifest mod so clients receive just the match flag.
  config.extra = { ...config.extra, androidMapsConfigured };
  return withAndroidManifest(config, (mod) => {
    mod.modResults = AndroidConfig.GoogleMapsApiKey.setGoogleMapsApiKey(
      { android: { config: { googleMaps: { apiKey } } } },
      mod.modResults,
    );
    return mod;
  });
};
