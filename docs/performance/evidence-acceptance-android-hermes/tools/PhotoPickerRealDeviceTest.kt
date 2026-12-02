package expo.modules.phototemp

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import java.io.File
import java.util.UUID
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Real Android Photo Picker acceptance. Copy next to the module androidTest sources and declare
 * PhotoPickerRealDeviceActivity in androidTest/AndroidManifest.xml. Unlike PhotoPickerTestActivity,
 * the host below always delegates startActivityForResult to Android.
 */
@RunWith(AndroidJUnit4::class)
class PhotoPickerRealDeviceTest {
  private val context = ApplicationProvider.getApplicationContext<android.content.Context>()
  private val action = requireNotNull(InstrumentationRegistry.getArguments().getString("action")) {
    "action is required: select, cancel, missing or recreate"
  }

  @Test
  fun realSystemPickerFlow() = withHost { host ->
    val parent = File(context.cacheDir, "real-picker-${UUID.randomUUID()}").also { it.mkdirs() }
    val store = PhotoTempStore(parent)
    val imported = mutableListOf<PhotoTempSaveSuccess>()
    val requests = PhotoPickerRequests(
      importImage = { uri ->
        when (val outcome = store.importImage(context.contentResolver, uri)) {
          is PhotoTempSaveOutcome.Success -> outcome.value.also { imported += it }
          is PhotoTempSaveOutcome.Failure -> throw CodedException(outcome.code, outcome.message, null)
        }
      },
      describeImage = { mapOf("width" to it.width, "height" to it.height, "byteSize" to it.byteSize) },
      releaseImage = { store.release(it).deleted },
    )
    try {
      store.initialize()
      when (action) {
        "select" -> {
          val pick = startPick(host, requests)
          event("await_selection", pick.requestCode)
          val result = pick.await()
          assertEquals(1, result.getOrThrow().size)
          assertEquals(1, imported.size)
          event("selected", pick.requestCode, imported)
        }
        "cancel" -> {
          val pick = startPick(host, requests)
          event("await_cancellation", pick.requestCode)
          assertEquals(emptyList<Any>(), pick.await().getOrThrow())
          assertTrue(imported.isEmpty())
          event("cancelled", pick.requestCode, imported)
        }
        "missing" -> {
          val abandoned = startPick(host, requests, dropResult = true)
          event("await_missing_result", abandoned.requestCode)
          assertEquals("E_PICKER_RESULT_MISSING", abandoned.await().exceptionOrNull().code())
          val retry = startPick(host, requests)
          assertNotEquals(abandoned.requestCode, retry.requestCode)
          deliver(host, abandoned, Uri.parse("content://acceptance/stale"))
          delay(300)
          assertFalse(retry.outcome.isCompleted)
          assertTrue(imported.isEmpty())
          event("await_retry_selection", retry.requestCode)
          assertEquals(1, retry.await().getOrThrow().size)
          assertEquals(1, imported.size)
          event("retry_selected_stale_ignored", retry.requestCode, imported)
        }
        "recreate" -> {
          val abandoned = startPick(host, requests, dropResult = true)
          event("await_activity_recreate", abandoned.requestCode)
          delay(1_500)
          // Drive the framework recreation directly. ActivityScenario.recreate() can resume its
          // auxiliary floating activity instead of this host after an external picker closes.
          host.onActivity { it.recreate() }
          assertEquals("E_PICKER_INTERRUPTED", abandoned.await().exceptionOrNull().code())
          assertTrue(store.initialize().reused)
          val retry = startPick(host, requests)
          assertNotEquals(abandoned.requestCode, retry.requestCode)
          host.onActivity { activity ->
            abandoned.activity?.let { old ->
              requests.onActivityResult(old, abandoned.requestCode, Activity.RESULT_OK,
                Intent().setData(Uri.parse("content://acceptance/stale")))
              activity.deliver(retry.requestCode, Activity.RESULT_CANCELED, null, old)
            }
          }
          delay(300)
          assertTrue(imported.isEmpty())
          event("await_retry_selection", retry.requestCode)
          // The synthetic cancellation above belongs to the new activity but is deliberately sent
          // with the old Activity identity; it must not cancel the retry.
          assertFalse(retry.outcome.isCompleted)
          assertEquals(1, retry.await().getOrThrow().size)
          assertEquals(1, imported.size)
          event("recreated_retry_selected_stale_ignored", retry.requestCode, imported)
        }
        else -> throw IllegalArgumentException("unknown action: $action")
      }
    } finally {
      event("finished", -1, imported)
      requests.destroy()
      store.close()
      parent.deleteRecursively()
    }
  }

  private fun withHost(test: suspend CoroutineScope.(ActivityScenario<PhotoPickerRealDeviceActivity>) -> Unit) {
    ActivityScenario.launch(PhotoPickerRealDeviceActivity::class.java).use { host ->
      runBlocking { test(host) }
    }
  }

  private fun CoroutineScope.startPick(
    host: ActivityScenario<PhotoPickerRealDeviceActivity>,
    requests: PhotoPickerRequests,
    dropResult: Boolean = false,
  ): RealPick {
    val promise = RealPromise()
    var requestCode = -1
    host.onActivity { activity ->
      activity.forwardResult = requests::onActivityResult
      activity.dropNextResult = dropResult
      requests.pick(CoroutineScope(coroutineContext + Dispatchers.Main.immediate), activity, 1, promise)
      requestCode = activity.lastRequestCode
      Log.i("AcceptPicker", "ACCEPT_PICKER {\"event\":\"start_pick\",\"requestCode\":$requestCode,\"activity\":${System.identityHashCode(activity)}}")
    }
    val activity = host.withActivity { it }
    return RealPick(requestCode, promise, activity)
  }

  private fun deliver(host: ActivityScenario<PhotoPickerRealDeviceActivity>, old: RealPick, uri: Uri) {
    host.onActivity { current ->
      old.activity?.let { activity ->
        current.deliver(old.requestCode, Activity.RESULT_OK, Intent().setData(uri), activity)
      }
    }
  }

  private suspend fun RealPick.await(): Result<List<Map<String, Any>>> =
    withTimeout(30_000) { outcome.await() }

  private fun event(name: String, requestCode: Int, imported: List<PhotoTempSaveSuccess> = emptyList()) {
    val details = JSONObject()
      .put("event", name)
      .put("action", action)
      .put("requestCode", requestCode)
      .put("importCount", imported.size)
    imported.lastOrNull()?.let {
      assertEquals(2048, it.width)
      assertEquals(1536, it.height)
      assertEquals(484481, it.byteSize)
      details.put("width", it.width).put("height", it.height).put("byteSize", it.byteSize)
    }
    Log.i("AcceptPicker", "ACCEPT_PICKER $details")
  }

  private fun Throwable?.code(): String? = (this as? CodedException)?.code

  private data class RealPick(
    val requestCode: Int,
    val promise: RealPromise,
    val activity: PhotoPickerRealDeviceActivity?,
  ) {
    val outcome get() = promise.outcome
  }

  private class RealPromise : Promise {
    val settlements = AtomicInteger()
    val outcome = CompletableDeferred<Result<List<Map<String, Any>>>>()

    override fun resolve(value: Any?) {
      settlements.incrementAndGet()
      outcome.complete(Result.success((value as List<*>).map { it as Map<String, Any> }))
    }

    override fun reject(code: String?, message: String?, cause: Throwable?) {
      settlements.incrementAndGet()
      outcome.complete(Result.failure(CodedException(requireNotNull(code), requireNotNull(message), cause)))
    }
  }
}

private fun <T : Activity> ActivityScenario<T>.withActivity(block: (T) -> T): T {
  lateinit var value: T
  onActivity { value = block(it) }
  return value
}

class PhotoPickerRealDeviceActivity : ComponentActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    Log.i("AcceptPicker", "ACCEPT_PICKER {\"event\":\"activity_create\",\"activity\":${System.identityHashCode(this)}}")
  }

  override fun onDestroy() {
    Log.i("AcceptPicker", "ACCEPT_PICKER {\"event\":\"activity_destroy\",\"activity\":${System.identityHashCode(this)}}")
    super.onDestroy()
  }

  var lastRequestCode = -1
    private set
  var forwardResult: ((Activity, Int, Int, Intent?) -> Unit)? = null
  var dropNextResult = false

  @Deprecated("Delegates to the real Android Photo Picker for acceptance")
  override fun startActivityForResult(intent: Intent, requestCode: Int, options: Bundle?) {
    lastRequestCode = requestCode
    super.startActivityForResult(intent, requestCode, options)
  }

  @Deprecated("Activity result bridge required by the production picker")
  override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
    super.onActivityResult(requestCode, resultCode, data)
    Log.i("AcceptPicker", "ACCEPT_PICKER {\"event\":\"activity_result\",\"requestCode\":$requestCode,\"resultCode\":$resultCode,\"activity\":${System.identityHashCode(this)}}")
    if (dropNextResult) {
      dropNextResult = false
      Log.i("AcceptPicker", "ACCEPT_PICKER {\"event\":\"real_result_deliberately_dropped\",\"requestCode\":$requestCode}")
      return
    }
    forwardResult?.invoke(this, requestCode, resultCode, data)
  }

  fun deliver(requestCode: Int, resultCode: Int, data: Intent?, identity: Activity = this) {
    forwardResult?.invoke(identity, requestCode, resultCode, data)
  }
}
