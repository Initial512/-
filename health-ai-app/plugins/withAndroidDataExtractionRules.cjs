const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const fs = require('node:fs/promises');
const path = require('node:path');

// https://developer.android.com/identity/data/autobackup
const DOMAINS = ['root', 'file', 'database', 'sharedpref', 'external', 'device_root', 'device_file', 'device_database', 'device_sharedpref'];
function dataExtractionRules() {
  const excludes = DOMAINS.map(domain => `    <exclude domain="${domain}" path="." />`).join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>\n<data-extraction-rules>\n  <cloud-backup>\n${excludes}\n  </cloud-backup>\n  <device-transfer>\n${excludes}\n  </device-transfer>\n</data-extraction-rules>\n`;
}
function applyDataExtractionManifest(manifest) {
  const application = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
  application.$['android:dataExtractionRules'] = '@xml/data_extraction_rules';
  return manifest;
}
module.exports = config => {
  config = withAndroidManifest(config, mod => {
    mod.modResults = applyDataExtractionManifest(mod.modResults);
    return mod;
  });
  return withDangerousMod(config, ['android', async mod => {
    const target = path.join(mod.modRequest.platformProjectRoot, 'app/src/main/res/xml/data_extraction_rules.xml');
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, dataExtractionRules());
    return mod;
  }]);
};
module.exports.dataExtractionRules = dataExtractionRules;
module.exports.applyDataExtractionManifest = applyDataExtractionManifest;
