package expo.modules.phototemp

import android.app.Activity
import android.content.ClipData
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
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
  private val picker = PhotoPickerRequests(::save, { mapOf("uri" to it.uri) }, { true })

  @Test
  fun selectionAndCancellationReturnToTheirCaller() = withHost { host ->
    val selection = startPick(host)
    deliver(host, selection.requestCode, newUri)
    assertEquals(listOf(newUri.toString()), selection.await().getOrThrow())

    val cancellation = startPick(host)
    deliver(host, cancellation.requestCode, null)
    assertEquals(emptyList<String>(), cancellation.await().getOrThrow())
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
    assertEquals(listOf(newUri.toString()), retry.await().getOrThrow())
  }

  @Test
  fun returningWithSelectionAfterLongStayStillCompletes() = withHost { host ->
    val selection = startPick(host)
    host.moveToState(Lifecycle.State.STARTED)
    delay(PICKER_RESULT_GRACE_MS + 250)
    assertFalse(selection.outcome.isCompleted)
    deliver(host, selection.requestCode, newUri)
    host.moveToState(Lifecycle.State.RESUMED)
    assertEquals(listOf(newUri.toString()), selection.await().getOrThrow())
  }

  @Test
  fun missingResultsDoNotAccumulateInSavedRegistryState() = exerciseAbandonedResults(deliverLate = false)

  @Test
  fun lateResultsDoNotAccumulateInSavedRegistryState() = exerciseAbandonedResults(deliverLate = true)

  private fun exerciseAbandonedResults(deliverLate: Boolean) = withHost { host ->
    val baseline = registryState(host)
    var previousCode: Int? = null
    repeat(4) {
      val abandoned = startPick(host)
      if (deliverLate) previousCode?.let { deliver(host, it, oldUri) }
      assertEquals(baseline, registryState(host))
      assertEquals("E_PICKER_RESULT_MISSING", (abandoned.await().exceptionOrNull() as CodedException).code)
      assertEquals(baseline, registryState(host))
      previousCode = abandoned.requestCode
    }

    val retry = startPick(host)
    if (deliverLate) previousCode?.let { deliver(host, it, oldUri) }
    deliver(host, retry.requestCode, newUri)
    assertEquals(listOf(newUri.toString()), retry.await().getOrThrow())
    assertEquals(baseline, registryState(host))
  }

  @Test
  fun recreatedActivityAllowsRetryAndIgnoresOldResult() = withHost { host ->
    val cache = ApplicationProvider.getApplicationContext<android.content.Context>().cacheDir
    val parent = java.nio.file.Files.createTempDirectory(cache.toPath(), "picker-session").toFile()
    val store = PhotoTempStore(parent)
    try {
      val initial = store.initialize()
      val abandoned = startPick(host)
      lateinit var oldActivity: PhotoPickerTestActivity
      host.onActivity { oldActivity = it }
      host.recreate()
      assertEquals("E_PICKER_INTERRUPTED", (abandoned.await().exceptionOrNull() as CodedException).code)
      val reopened = store.initialize()
      assertTrue(reopened.reused)
      assertEquals(initial.sessionId, reopened.sessionId)
      assertEquals(PhotoTempRecoveryStats(), reopened.recovery)

      val retry = startPick(host)
      assertNotEquals(abandoned.requestCode, retry.requestCode)
      deliver(host, abandoned.requestCode, oldUri)
      host.onActivity {
        picker.onActivityResult(oldActivity, retry.requestCode, Activity.RESULT_OK, Intent().setData(oldUri))
      }
      assertFalse(retry.outcome.isCompleted)
      deliver(host, retry.requestCode, newUri)
      assertEquals(listOf(newUri.toString()), retry.await().getOrThrow())
    } finally {
      store.close()
      parent.deleteRecursively()
    }
  }

  @Test
  fun moduleDestructionInterruptsTheWaitingPickExactlyOnce() = withHost { host ->
    val abandoned = startPick(host)
    picker.destroy()
    assertEquals("E_PICKER_INTERRUPTED", (abandoned.await().exceptionOrNull() as CodedException).code)

    val replacement = PhotoPickerRequests(::save, { mapOf("uri" to it.uri) }, { true })
    val retry = startPick(host, replacement)
    deliver(host, abandoned.requestCode, oldUri)
    assertFalse(retry.promise.outcome.isCompleted)
    deliver(host, retry.requestCode, newUri)
    assertEquals(listOf(newUri.toString()), retry.await().getOrThrow())
    assertEquals(1, abandoned.promise.settlements.get())
  }

  @Test
  fun recreationDuringImportReleasesOnlyOldFilesAndNewPickCanComplete() = withHost { host ->
    val cache = ApplicationProvider.getApplicationContext<android.content.Context>().cacheDir
    val staged = java.nio.file.Files.createTempDirectory(cache.toPath(), "picker-import").toFile()
    val readStarted = CompletableDeferred<Unit>()
    val resumeRead = CountDownLatch(1)
    val oldFilesDeleted = CompletableDeferred<Unit>()
    val lateUri = Uri.parse("content://picker-test/late")
    val requests = PhotoPickerRequests(
      importImage = { uri ->
        if (uri == lateUri) {
          readStarted.complete(Unit)
          check(resumeRead.await(15, TimeUnit.SECONDS))
        }
        val photo = save(uri)
        File(staged, photo.fileId).writeText(photo.uri)
        photo
      },
      describeImage = { mapOf("uri" to it.uri) },
      releaseImage = { id ->
        File(staged, id).delete().also {
          if (id == "late" && it) oldFilesDeleted.complete(Unit)
        }
      }
    )
    try {
      val abandoned = startPick(host, requests, limit = 2)
      host.onActivity { activity ->
        val clip = ClipData.newRawUri("old photos", oldUri).apply { addItem(ClipData.Item(lateUri)) }
        activity.deliver(
          abandoned.requestCode, Activity.RESULT_OK, Intent().apply { clipData = clip }
        )
      }
      withTimeout(5_000) { readStarted.await() }
      assertTrue(File(staged, "old").isFile)
      host.recreate()
      assertEquals("E_PICKER_INTERRUPTED", (abandoned.await().exceptionOrNull() as CodedException).code)

      val retry = startPick(host, requests)
      deliver(host, retry.requestCode, newUri)
      assertEquals(listOf(newUri.toString()), retry.await().getOrThrow())
      resumeRead.countDown()
      withTimeout(5_000) { oldFilesDeleted.await() }
      assertEquals(setOf("new"), staged.list()?.toSet())
      assertEquals(1, abandoned.promise.settlements.get())
    } finally {
      requests.destroy()
      resumeRead.countDown()
      staged.deleteRecursively()
    }
  }

  private fun withHost(test: suspend CoroutineScope.(ActivityScenario<PhotoPickerTestActivity>) -> Unit) {
    ActivityScenario.launch(PhotoPickerTestActivity::class.java).use { host ->
      runBlocking { test(host) }
    }
  }

  private fun CoroutineScope.startPick(
    host: ActivityScenario<PhotoPickerTestActivity>,
    requests: PhotoPickerRequests = picker,
    limit: Int = 1
  ): Pick {
    val promise = PickerPromise()
    var requestCode = -1
    host.onActivity { activity ->
      activity.forwardResult = requests::onActivityResult
      requests.pick(CoroutineScope(coroutineContext + Dispatchers.Main.immediate), activity, limit, promise)
      requestCode = activity.lastRequestCode
    }
    return Pick(requestCode, promise)
  }

  private fun deliver(host: ActivityScenario<PhotoPickerTestActivity>, requestCode: Int, uri: Uri?) {
    host.onActivity { activity ->
      val resultCode = if (uri == null) Activity.RESULT_CANCELED else Activity.RESULT_OK
      activity.deliver(requestCode, resultCode, uri?.let { Intent().setData(it) })
    }
  }

  private fun registryState(host: ActivityScenario<PhotoPickerTestActivity>): List<Int> {
    lateinit var state: List<Int>
    host.onActivity { activity ->
      val saved = Bundle()
      activity.activityResultRegistry.onSaveInstanceState(saved)
      state = listOf(
        checkNotNull(saved.getStringArrayList("KEY_COMPONENT_ACTIVITY_REGISTERED_KEYS")).size,
        checkNotNull(saved.getStringArrayList("KEY_COMPONENT_ACTIVITY_LAUNCHED_KEYS")).size,
        checkNotNull(saved.getBundle("KEY_COMPONENT_ACTIVITY_PENDING_RESULT")).size()
      )
    }
    return state
  }

  private fun save(uri: Uri) =
    PhotoTempSaveSuccess(requireNotNull(uri.lastPathSegment), uri.toString(), 1, 1, 1, "session", 0)

  private data class Pick(val requestCode: Int, val promise: PickerPromise) {
    val outcome get() = promise.outcome
    suspend fun await(): Result<List<String>> = withTimeout(PICKER_RESULT_GRACE_MS * 2) { outcome.await() }
  }

  private class PickerPromise : Promise {
    val settlements = AtomicInteger()
    val outcome = CompletableDeferred<Result<List<String>>>()

    override fun resolve(value: Any?) {
      settlements.incrementAndGet()
      outcome.complete(Result.success((value as List<*>).map { (it as Map<*, *>)["uri"] as String }))
    }

    override fun reject(code: String?, message: String?, cause: Throwable?) {
      settlements.incrementAndGet()
      outcome.complete(Result.failure(CodedException(checkNotNull(code), checkNotNull(message), cause)))
    }
  }
}

class PhotoPickerTestActivity : ComponentActivity() {
  var lastRequestCode = -1
    private set
  var forwardResult: ((Activity, Int, Int, Intent?) -> Unit)? = null

  @Deprecated("Intercepts the external picker in tests")
  override fun startActivityForResult(intent: Intent, requestCode: Int, options: Bundle?) {
    lastRequestCode = requestCode
  }

  @Suppress("DEPRECATION")
  fun deliver(requestCode: Int, resultCode: Int, data: Intent?) {
    super.onActivityResult(requestCode, resultCode, data)
    forwardResult?.invoke(this, requestCode, resultCode, data)
  }
}
