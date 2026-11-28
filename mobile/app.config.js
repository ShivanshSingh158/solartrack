const fs = require("fs");
const path = require("path");
const baseConfig = require("./app.json");

module.exports = () => {
  const expo = {
    ...baseConfig.expo,
    android: {
      ...baseConfig.expo.android,
    },
  };

  const envGoogleServices = process.env.GOOGLE_SERVICES_JSON;
  const localGoogleServices = path.join(__dirname, "google-services.json");

  if (envGoogleServices) {
    expo.android.googleServicesFile = envGoogleServices;
  } else if (fs.existsSync(localGoogleServices)) {
    expo.android.googleServicesFile = "./google-services.json";
  }

  return { expo };
};
