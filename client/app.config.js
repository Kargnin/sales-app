const fs = require("node:fs");
const path = require("node:path");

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

  return {
    ...config,
    android: {
      ...config.android,
      config: {
        ...config.android?.config,
        googleMaps: { apiKey },
      },
    },
    extra: { ...config.extra, androidMapsConfigured },
  };
};
