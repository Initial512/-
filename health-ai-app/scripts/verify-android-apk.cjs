const { execFileSync } = require('node:child_process');
const { resolve } = require('node:path');
const { version, androidVersionCode } = require('../package.json');
const { XML } = require('expo/config-plugins');
const { SINGLE_REQUEST_APPLICATION_ID, BUILD_METADATA_PREFIX } = require('../plugins/androidBuildProfile.cjs');

async function verifyApkMetadata(manifestXml, zipEntries, expectedProfile, expectedGitSha) {
  if (!['preview', 'single-request', 'hosted-internal'].includes(expectedProfile) || !/^[0-9a-f]{40}$/u.test(expectedGitSha ?? '')) {
    throw new Error('Expected preview, single-request or hosted-internal and a full Git commit SHA');
  }
  const singleRequest = expectedProfile === 'single-request';
  const expectedId = singleRequest ? SINGLE_REQUEST_APPLICATION_ID : 'com.aihealth.mvp';
  const { manifest } = await XML.parseXMLAsync(manifestXml);
  const applicationId = manifest.$.package;
  const application = manifest.application?.[0];
  if (applicationId !== expectedId || !application) {
    throw new Error(`Application ID mismatch: expected ${expectedId}, got ${applicationId}`);
  }
  const versionName = manifest.$['android:versionName'];
  const versionCode = manifest.$['android:versionCode'];
  if (versionName !== version || versionCode !== String(androidVersionCode)) {
    throw new Error(`APK version mismatch: expected ${version}/${androidVersionCode}, got ${versionName}/${versionCode}`);
  }
  if (manifest.$['android:sharedUserId'] || application.$['android:allowBackup'] !== 'false') {
    throw new Error('APK does not have the expected private storage configuration');
  }
  if (application.$['android:usesCleartextTraffic'] !== 'false' ||
      (application.activity ?? []).some(activity => (activity['intent-filter'] ?? []).some(filter =>
        filter.category?.some(category => category.$['android:name'] === 'android.intent.category.BROWSABLE')))) {
    throw new Error('APK has a cleartext or externally browsable activity configuration');
  }
  for (const [key, expected] of Object.entries({ profile: expectedProfile, gitSha: expectedGitSha, singleRequest: String(singleRequest) })) {
    const entries = (application['meta-data'] ?? []).filter(item => item.$['android:name'] === BUILD_METADATA_PREFIX + key);
    if (entries.length !== 1 || entries[0].$['android:value'] !== expected) {
      throw new Error(`APK build metadata mismatch for ${key}: expected ${expected}`);
    }
  }
  const abi = [...new Set(zipEntries.split(/\r?\n/u).flatMap(entry => /^lib\/([^/]+)\/[^/]+\.so$/u.exec(entry)?.[1] ?? []))].sort();
  if (abi.length !== 1 || abi[0] !== 'arm64-v8a') {
    throw new Error(`APK ABI mismatch: expected arm64-v8a, got ${abi.join(', ') || 'none'}`);
  }
  return { applicationId, profile: expectedProfile, gitSha: expectedGitSha, abi, singleRequest,
    versionName, versionCode };
}

async function main() {
  const [profile, gitSha, file] = process.argv.slice(2);
  if (!file || process.argv.length !== 5) throw new Error('Usage: npm run verify:apk -- <preview|single-request|hosted-internal> <git-sha> <apk>');
  const apk = resolve(file);
  execFileSync('apksigner', ['verify', '--verbose', apk], { stdio: 'inherit' });
  const manifest = execFileSync('apkanalyzer', ['manifest', 'print', apk], { encoding: 'utf8' });
  const entries = execFileSync('unzip', ['-Z1', apk], { encoding: 'utf8' });
  const metadata = await verifyApkMetadata(manifest, entries, profile, gitSha);
  process.stderr.write('Checks the embedded Git SHA claim against the expected SHA. The signature was checked, while source-tree provenance needs separate build evidence.\n');
  process.stdout.write(JSON.stringify(metadata, null, 2) + '\n');
}

if (require.main === module) {
  main().catch(error => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = { verifyApkMetadata };
