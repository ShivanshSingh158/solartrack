const { withMainActivity } = require("expo/config-plugins");

/**
 * Ensure Android never blocks screenshots or screen recordings (e.g. on Login or
 * Android 15+ automatic sensitive-content hiding). Explicitly clears FLAG_SECURE
 * and sets Window decorView contentSensitivity to CONTENT_SENSITIVITY_NOT_SENSITIVE (2).
 */
function withAllowScreenshots(config) {
  return withMainActivity(config, (cfg) => {
    let contents = cfg.modResults.contents;

    const ensureImport = (imp) => {
      if (!contents.includes(imp)) {
        contents = contents.replace(
          /^(package\s+[^\r\n]+[\r\n]+)/m,
          `$1import ${imp}\n`
        );
      }
    };

    ensureImport("android.os.Build");
    ensureImport("android.view.View");
    ensureImport("android.view.WindowManager");

    if (!contents.includes("WindowManager.LayoutParams.FLAG_SECURE")) {
      const injectCode = [
        "    window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)",
        "    if (Build.VERSION.SDK_INT >= 35) {",
        "      try {",
        "        View::class.java",
        '          .getMethod("setContentSensitivity", Int::class.javaPrimitiveType)',
        "          .invoke(window.decorView, 2)",
        "      } catch (_: Throwable) {}",
        "    }",
      ].join("\n");

      if (contents.includes("super.onCreate(null)")) {
        contents = contents.replace(
          "super.onCreate(null)",
          `super.onCreate(null)\n${injectCode}`
        );
      } else if (contents.includes("super.onCreate(savedInstanceState)")) {
        contents = contents.replace(
          "super.onCreate(savedInstanceState)",
          `super.onCreate(savedInstanceState)\n${injectCode}`
        );
      }
    }

    cfg.modResults.contents = contents;
    return cfg;
  });
}

module.exports = withAllowScreenshots;
