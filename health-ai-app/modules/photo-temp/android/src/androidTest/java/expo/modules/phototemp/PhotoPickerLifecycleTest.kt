package expo.modules.phototemp

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import expo.modules.kotlin.exception.CodedException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class PhotoPickerLifecycleTest {
  private val oldUri = Uri.parse("content://picker-test/old")
  private val newUri = Uri.parse("content://picker-test/new")

  @Test
  fun selectionAndCancellationReturnToTheirCaller() = withHost { host ->
    val selection = startPick(host)
    deliver(host, selection.requestCode, newUri)
    assertEquals(listOf(newUri), selection.await().getOrThrow())

    val cancellation = startPick(host)
    deliver(host, cancellation.requestCode, null)
    assertEquals(emptyList<Uri>(), cancellation.await().getOrThrow())
  }

  @Test
  fun missingResultAfterReturningAllowsRetryAndIgnoresLateResult() = withHost { host ->
    val abandoned = startPick(host)
    host.moveToState(Lifecycle.State.STARTED)
    delay(PICKER_RESULT_GRACE_MS + 250)
    assertFalse(abandoned.outcome.isCompleted)

    host.moveToState(Lifecycle.State.RESUMED)
    assertEquals("E_PICKER_RESULT_MISSING", (abandoned.await().exceptionOrNull() as CodedException).code)

    val retry = startPick(host)
    assertNotEquals(abandoned.requestCode, retry.requestCode)
    deliver(host, abandoned.requestCode, oldUri)
    assertFalse(retry.outcome.isCompleted)
    deliver(host, retry.requestCode, newUri)
    assertEquals(listOf(newUri), retry.await().getOrThrow())
  }

  @Test
  fun recreatedActivityAllowsRetryAndIgnoresOldResult() = withHost { host ->
    val abandoned = startPick(host)
    host.recreate()
    assertEquals("E_PICKER_INTERRUPTED", (abandoned.await().exceptionOrNull() as CodedException).code)

    val retry = startPick(host)
    assertNotEquals(abandoned.requestCode, retry.requestCode)
    deliver(host, abandoned.requestCode, oldUri)
    assertFalse(retry.outcome.isCompleted)
    deliver(host, retry.requestCode, newUri)
    assertEquals(listOf(newUri), retry.await().getOrThrow())
  }

  @Test
  fun cancellingTheWaitUnregistersTheAbandonedPicker() = withHost { host ->
    val signal = CompletableDeferred<List<Uri>>()
    val abandoned = startPick(host, signal)
    signal.cancel()
    assertTrue(abandoned.await().exceptionOrNull() is CancellationException)

    val retry = startPick(host)
    deliver(host, abandoned.requestCode, oldUri)
    assertFalse(retry.outcome.isCompleted)
    deliver(host, retry.requestCode, newUri)
    assertEquals(listOf(newUri), retry.await().getOrThrow())
  }

  private fun withHost(test: suspend CoroutineScope.(ActivityScenario<PhotoPickerTestActivity>) -> Unit) {
    ActivityScenario.launch(PhotoPickerTestActivity::class.java).use { host ->
      runBlocking { test(host) }
    }
  }

  private fun CoroutineScope.startPick(
    host: ActivityScenario<PhotoPickerTestActivity>,
    signal: CompletableDeferred<List<Uri>> = CompletableDeferred()
  ): Pick {
    val outcome = CompletableDeferred<Result<List<Uri>>>()
    var requestCode = -1
    host.onActivity { activity ->
      launch(Dispatchers.Main.immediate) {
        outcome.complete(runCatching { awaitPhotoPickerResult(activity, 1, signal) })
      }
      requestCode = activity.lastRequestCode
    }
    return Pick(requestCode, outcome)
  }

  private fun deliver(host: ActivityScenario<PhotoPickerTestActivity>, requestCode: Int, uri: Uri?) {
    host.onActivity { activity ->
      val resultCode = if (uri == null) Activity.RESULT_CANCELED else Activity.RESULT_OK
      activity.activityResultRegistry.dispatchResult(requestCode, resultCode, uri?.let { Intent().setData(it) })
    }
  }

  private data class Pick(val requestCode: Int, val outcome: CompletableDeferred<Result<List<Uri>>>) {
    suspend fun await(): Result<List<Uri>> = withTimeout(PICKER_RESULT_GRACE_MS * 2) { outcome.await() }
  }
}

class PhotoPickerTestActivity : ComponentActivity() {
  var lastRequestCode = -1
    private set

  @Deprecated("Intercepts the external picker in tests")
  override fun startActivityForResult(intent: Intent, requestCode: Int, options: Bundle?) {
    lastRequestCode = requestCode
  }
}
