const { getPostHogExpoConfig } = require("posthog-react-native/metro");
const { withNativewind } = require("nativewind/metro");
const path = require("path");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "..", "..");

const config = getPostHogExpoConfig(projectRoot);

// Monorepo: watch workspace root so Metro can resolve @sales-app/shared
config.watchFolders = [workspaceRoot];

module.exports = withNativewind(config);
