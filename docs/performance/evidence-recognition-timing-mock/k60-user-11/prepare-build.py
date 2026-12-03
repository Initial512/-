"""Apply the K60-only fixture, transport guard and log export to a disposable source copy."""

import hashlib
import shutil
import sys
from pathlib import Path

app = Path(sys.argv[1]).resolve()
fixture = Path(__file__).with_name("fixed-fixture.jpg")
package = "com.aihealth.mvp.framediag"
origin = "http://127.0.0.1:39141"


def edit(path, old, new):
    file = app / path
    content = file.read_text()
    assert content.count(old) == 1, path
    file.write_text(content.replace(old, new))


def seal_fixture_input():
    submit = "src/application/submitPhoto.ts"
    digest = hashlib.sha256(fixture.read_bytes()).hexdigest()
    edit(
        submit,
        "import { finishRetake }",
        "import { File } from 'expo-file-system';\nimport * as Crypto from 'expo-crypto';\nimport { toHex } from '../infrastructure/photos/hex.ts';\nimport { finishRetake }",
    )
    edit(
        submit,
        "  const persisted = await persistPhoto",
        f"""  const fixtureSha256 = toHex(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, await new File(input.sourceUri).bytes()));
  if (fixtureSha256 !== '{digest}') throw new Error('Select the fixed Qingshi frame fixture');
  const persisted = await persistPhoto""",
    )
    edit(
        submit,
        "    logger.info('submit.created',",
        """    console.log('FRAME_DIAG_FIXTURE ' + JSON.stringify({ operationId: jobId, mealId: res.mealId, source: input.captureSource, fixtureSha256 }));
    logger.info('submit.created',""",
    )


def after_prebuild():
    main = app / "android/app/src/main"
    manifest = main / "AndroidManifest.xml"
    assert 'android:usesCleartextTraffic="false"' in manifest.read_text()
    edit(
        str(manifest.relative_to(app)),
        "<application ",
        '<application android:networkSecurityConfig="@xml/recognition_timing_network" ',
    )
    network = main / "res/xml/recognition_timing_network.xml"
    network.parent.mkdir(exist_ok=True)
    network.write_text("""<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="false">
    <trust-anchors />
  </base-config>
  <domain-config cleartextTrafficPermitted="true">
    <domain includeSubdomains="false">127.0.0.1</domain>
  </domain-config>
</network-security-config>
""")
    return


if sys.argv[2:] == ["fixture"]:
    seal_fixture_input()
    raise SystemExit

if sys.argv[2:] == ["native"]:
    after_prebuild()
    raise SystemExit

edit(
    "app.config.cjs",
    "  if (!nativeTest) return versioned;",
    f"""  if (!nativeTest) return {{
    ...versioned, name: '轻食记·首帧验收',
    updates: {{ ...versioned.updates, enabled: false }},
    android: {{ ...versioned.android, package: '{package}', allowBackup: false }},
  }};""",
)

api = "src/application/accounts/api.ts"
edit(
    api,
    """  const url = new URL(base);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error('账号服务必须使用 HTTPS');""",
    f"  if (base !== '{origin}') throw new Error('Frame acceptance transport requires the fixed USB loopback origin');",
)

composition = app / "src/bootstrap/composition.ts"
text = composition.read_text()
start = text.index("  const webPreview =")
end = text.index("    pollingActivity:", start)
text = (
    text[:start]
    + f"""  if (nativeApplicationId !== '{package}') throw new Error('Unexpected diagnostic applicationId');
  await prepareRecognitionFixture();
  const db = await openHealthDatabase();
  await createDatabaseScope(db).runAsync("INSERT OR IGNORE INTO app_settings(key,value) VALUES('health_onboarding_seen','1')");
  const origin = '{origin}';
  const allowed = (input: RequestInfo | URL, method?: string) => typeof input === 'string' && (
    (method === 'POST' && input === origin + '/v1/ai/recognitions')
    || (method === 'GET' && input.startsWith(origin + '/v1/ai/operations/')
      && /^[0-9a-f-]{{36}}$/i.test(input.slice((origin + '/v1/ai/operations/').length)))
  );
  if (allowed('https://external-provider.invalid/v1/ai/recognitions', 'POST')) throw new Error('Non-loopback origin accepted');
  const transport = createAccountHttp(origin, (input, init) => {{
    if (!allowed(input, init?.method)) throw new Error('Non-mock request blocked before fetch');
    return fetch(input, init);
  }});
  console.log('FRAME_DIAG_POLICY ' + JSON.stringify({{
    applicationId: nativeApplicationId, mockOrigin: origin, externalOriginRejectedBeforeFetch: true,
  }}));
  const visionGateway = createVisionGateway(() => 'k60-frame-mock',
    (path, body, method, signal, onStart, onStatus) => transport.requestWithHttpStatus!(
      path, body, undefined, method, onStatus ?? (() => {{}}), signal, onStart,
    ), true);
  return {{
    db,
    recovery: createRecoveryCoordinator(db, readNativeConfiguration),
    files: expoFileOps,
    visionGateway,
"""
    + text[end:]
)
text = text.replace("import { fetch as expoFetch } from 'expo/fetch';\n", "")
text = text.replace(
    "import { accountApiUrl, GATEWAY_TEST_APPLICATION_ID, isAccountDevelopmentEnabled, isManagedGatewayBuild, isManagedGatewayEnabled, isWebAccountPreview } from '../config/accountFlags.ts';\n",
    "",
)
text = text.replace(
    "import { hasCurrentAgreements } from '../application/accounts/agreements.ts';\n",
    "",
)
text = text.replace(
    "import { AccountError } from '../application/accounts/api.ts';",
    "import { createAccountHttp } from '../application/accounts/api.ts';\nimport { createDatabaseScope } from '../infrastructure/persistence/sqlDatabase.ts';",
)
text = text.replace(
    "import { createRemoteRecipeCatalog } from '../infrastructure/recipes/remoteCatalog.ts';\n",
    "",
)
text = text.replace(
    "import { readNativeConfiguration, nativeApplicationId }",
    "import { readNativeConfiguration, nativeApplicationId, prepareRecognitionFixture }",
)
text = text.replace(
    "    recipeCatalog: managedGateway ? createRemoteRecipeCatalog(scoped?.uninstrumentedDb ?? db, accountApiUrl(), isOnlineNow, expoFetch as typeof fetch, Date.now, scoped?.files ?? expoFileOps) : undefined,\n    ...(scoped ? { canCreateHealthProfile: scoped.canCreateHealthProfile } : {}),\n",
    "",
)
text = text.replace(
    "isOnline: webPreview ? async () => false : isOnlineNow,", "isOnline: isOnlineNow,"
)
composition.write_text(text)

camera = app / "src/app/overlays/CameraOverlay.tsx"
text = camera.read_text()
before = text.index("import { MealCameraScreen")
part = text.index("export function CameraOverlay")
camera.write_text(
    """import { prepareRecognitionFixture } from '../../../modules/native-config/index.ts';
"""
    + text[before : text.index("const cameraPhotos")]
    + """const cameraPhotos: CameraPhotoPort = {
  async capture(_view, isActive) {
    const uri = await prepareRecognitionFixture();
    if (!isActive()) return undefined;
    return { uri, width: 1280, height: 960, capturedAtUtc: Date.now() };
  },
  async release() {},
};

"""
    + text[part:]
)

logger = "src/infrastructure/logging/logger.ts"
edit(
    logger,
    "  buffer.push(entry);",
    """  if (entry.event === 'recognition.timing' && detail) console.log('FRAME_DIAG_TIMING ' + detail);
  buffer.push(entry);""",
)

native_ts = "modules/native-config/index.ts"
edit(
    native_ts,
    "  applicationId?: string;",
    "  applicationId?: string;\n  prepareRecognitionFixture(): Promise<string>;",
)
edit(
    native_ts,
    "export const nativeApplicationId = module?.applicationId ?? null;",
    f"""export const nativeApplicationId = module?.applicationId ?? null;

let frameFixture: Promise<string> | undefined;
export function prepareRecognitionFixture() {{
  if (!module || nativeApplicationId !== '{package}') throw new Error('Invalid frame test application');
  return frameFixture ??= module.prepareRecognitionFixture();
}}""",
)

native = "modules/native-config/android"
kt = native + "/src/main/java/expo/modules/nativeconfig/NativeConfigModule.kt"
edit(
    kt,
    "import android.content.Context",
    """import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Process
import android.provider.MediaStore
import java.io.File""",
)
edit(
    kt,
    '    AsyncFunction("getSnapshot")',
    f"""    AsyncFunction("prepareRecognitionFixture") {{
      val context = requireNotNull(appContext.reactContext)
      check(context.packageName == "{package}" && Process.myUid() / 100000 == 11)
      val filename = "Qingshi-K60-Fixed-Frame.jpg"
      val file = File(context.cacheDir, filename)
      context.assets.open(filename).use {{ input -> file.outputStream().use {{ input.copyTo(it) }} }}
      val prefs = context.getSharedPreferences("qingshi_frame_acceptance", Context.MODE_PRIVATE)
      if (!prefs.getBoolean("fixture_published", false)) {{
        val values = ContentValues().apply {{
          put(MediaStore.Images.Media.DISPLAY_NAME, filename)
          put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg")
          put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/QingshiFrameAcceptance")
          put(MediaStore.Images.Media.IS_PENDING, 1)
        }}
        val resolver = context.contentResolver
        val asset = requireNotNull(resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values))
        try {{
          requireNotNull(resolver.openOutputStream(asset)).use {{ output ->
            file.inputStream().use {{ it.copyTo(output) }}
          }}
          resolver.update(asset, ContentValues().apply {{ put(MediaStore.Images.Media.IS_PENDING, 0) }}, null, null)
          prefs.edit().putBoolean("fixture_published", true).apply()
          Log.i("QingshiFrameDiag", "fixed-fixture-published user=11 name=" + filename)
        }} catch (error: Exception) {{
          resolver.delete(asset, null, null)
          throw error
        }}
      }}
      Uri.fromFile(file).toString()
    }}
    AsyncFunction("getSnapshot")""",
)
seal_fixture_input()
assets = app / native / "src/main/assets"
assets.mkdir(parents=True, exist_ok=True)
shutil.copyfile(fixture, assets / "Qingshi-K60-Fixed-Frame.jpg")
