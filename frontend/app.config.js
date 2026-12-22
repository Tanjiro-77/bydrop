const fs = require("fs");
const path = require("path");
const baseConfig = require("./app.json");

const EXTRA_PLUGINS = [
  "expo-secure-store",
];

function resolveExistingFile(candidatePath) {
  if (!candidatePath) return undefined;
  const resolved = path.isAbsolute(candidatePath)
    ? candidatePath
    : path.resolve(__dirname, candidatePath);
  return fs.existsSync(resolved) ? resolved : undefined;
}

module.exports = ({ config } = {}) => {
  const sourceExpo = {
    ...(config || {}),
    ...(baseConfig.expo || {}),
  };

  const androidConfig = {
    ...(sourceExpo.android || {}),
  };

  const envGoogleServices = resolveExistingFile(
    process.env.GOOGLE_SERVICES_JSON_PATH
  );
  const localGoogleServices = resolveExistingFile(
    path.join(__dirname, "google-services.json")
  );

  if (envGoogleServices) {
    androidConfig.googleServicesFile = envGoogleServices;
  } else if (localGoogleServices) {
    androidConfig.googleServicesFile = "./google-services.json";
  } else {
    delete androidConfig.googleServicesFile;
  }

  const existingPlugins = sourceExpo.plugins || [];
  const mergedPlugins = [...existingPlugins];
  for (const p of EXTRA_PLUGINS) {
    const exists = existingPlugins.some((entry) =>
      Array.isArray(entry) ? entry[0] === p : entry === p
    );
    if (!exists) mergedPlugins.push(p);
  }

  return {
    expo: {
      ...sourceExpo,
      android: androidConfig,
      plugins: mergedPlugins,
    },
  };
};