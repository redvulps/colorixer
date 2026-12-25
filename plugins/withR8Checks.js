const fs = require('fs');
const path = require('path');

const { withAppBuildGradle, withDangerousMod } = require('expo/config-plugins');

/**
 * Release builds go through R8, which removes and renames what no Kotlin or Java code calls. Expo
 * finds the constructor of a native view by reflection, and the C++ side of expo-gl looks up
 * GLContext.flush by name. expo-modules-core only covers the views that extend ExpoView, and
 * GLView does not: without these rules the app closes when the Studio opens, in release only.
 */
const RULES = `# Members found by reflection or by name (plugins/withR8Checks.js)
-keepclassmembers class * extends android.view.View {
  <init>(android.content.Context, expo.modules.kotlin.AppContext);
}
-keepclassmembers class expo.modules.gl.GLContext {
  void flush();
}
`;

/** Fails the build when R8 dropped one of those members anyway */
const CHECK = `apply from: new File(rootDir, '../plugins/checkR8.gradle')`;

const append = (text, block) => (text.includes(block) ? text : `${text.trimEnd()}\n\n${block}`);

module.exports = function withR8Checks(config) {
  config = withDangerousMod(config, [
    'android',
    (config) => {
      const file = path.join(config.modRequest.platformProjectRoot, 'app/proguard-rules.pro');
      fs.writeFileSync(file, append(fs.readFileSync(file, 'utf8'), RULES));
      return config;
    },
  ]);
  return withAppBuildGradle(config, (config) => {
    config.modResults.contents = append(config.modResults.contents, `${CHECK}\n`);
    return config;
  });
};
