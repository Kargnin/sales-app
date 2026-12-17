const {
  CodeGenerator,
  withAppBuildGradle,
  withMainApplication,
} = require("expo/config-plugins");
const { posthogSettings } = require("../../posthog.config");

module.exports = function withAndroidCrashes(config) {
  const settings = posthogSettings();
  withAppBuildGradle(config, (mod) => {
    mod.modResults.contents = CodeGenerator.mergeContents({
      src: mod.modResults.contents,
      tag: "posthog-android",
      anchor: /^dependencies\s*\{/,
      offset: 0,
      comment: "//",
      newSrc: `android.sourceSets.main.java.srcDir("../../plugins/posthog/main")
android.sourceSets.test.java.srcDir("../../plugins/posthog/test")
dependencies {
    implementation("com.posthog:posthog-android:4.2.3")
    testImplementation("junit:junit:4.13.2")
}`,
    }).contents;
    return mod;
  });
  return withMainApplication(config, (mod) => {
    mod.modResults.contents = CodeGenerator.mergeContents({
      src: mod.modResults.contents,
      tag: "posthog-android",
      anchor: /super\.onCreate\(\)/,
      offset: 1,
      comment: "//",
      newSrc: settings
        ? `    if (!BuildConfig.DEBUG) telemetry.startCrashReports(this, "${settings.token}", "${settings.host}")`
        : "    // Crash reporting disabled for this build.",
    }).contents;
    return mod;
  });
};
