import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const require = createRequire(import.meta.url);
const plugin = require('../plugins/withAndroidDataExtractionRules.cjs');
const { XML } = require('expo/config-plugins');

test('data extraction plugin excludes all storage domains from cloud and device transfer and is registered', async () => {
  const config = require('../app.config.cjs')({ config: require('../app.json').expo });
  assert.ok(config.plugins.includes('./plugins/withAndroidDataExtractionRules.cjs'));
  const parsed = await XML.parseXMLAsync(plugin.dataExtractionRules());
  const domains = ['root', 'file', 'database', 'sharedpref', 'external', 'device_root', 'device_file', 'device_database', 'device_sharedpref'];
  for (const kind of ['cloud-backup', 'device-transfer']) {
    const excludes = parsed['data-extraction-rules'][kind][0].exclude;
    assert.deepEqual(excludes.map((entry: { $: { domain: string } }) => entry.$.domain), domains);
    assert.ok(excludes.every((entry: { $: { path: string } }) => entry.$.path === '.'));
  }
  const manifest: { manifest: { application: { $: Record<string, string> }[] } } = { manifest: { application: [{ $: { 'android:name': '.MainApplication' } }] } };
  plugin.applyDataExtractionManifest(manifest);
  assert.equal(manifest.manifest.application[0]!.$['android:dataExtractionRules'], '@xml/data_extraction_rules');
  const once = structuredClone(manifest);
  assert.deepEqual(plugin.applyDataExtractionManifest(manifest), once);
});

test('real plugin mod writes extraction XML into generated Android resources', async () => {
  const root = await mkdtemp(join(tmpdir(), 'health-extraction-'));
  try {
    const android = join(root, 'android'); await mkdir(android);
    const config = plugin({ name: 'test', slug: 'test' });
    await config.mods.android.dangerous({ ...config, modResults: {}, modRequest: {
      projectRoot: root, platformProjectRoot: android, platform: 'android', modName: 'dangerous',
    } });
    assert.equal(await readFile(join(android, 'app/src/main/res/xml/data_extraction_rules.xml'), 'utf8'), plugin.dataExtractionRules());
  } finally { await rm(root, { recursive: true, force: true }); }
});
