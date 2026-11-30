package expo.modules.phototemp

import android.app.Activity
import android.content.Intent
import android.net.Uri
import androidx.activity.ComponentActivity
import androidx.annotation.MainThread
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicReference
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

internal class PhotoPickerRequests(
  private val importImage: (Uri) -> PhotoTempSaveSuccess,
  private val describeImage: (PhotoTempSaveSuccess) -> Map<String, Any>,
  private val releaseImage: (String) -> Boolean
) {
  private class PendingPick(val promise: Promise) {
    lateinit var job: Job
  }

  private val pendingPick = AtomicReference<PendingPick?>()
  private val session = PhotoPickerSession()
  private val pickerCleanup = ConcurrentHashMap.newKeySet<String>()
  @Volatile private var destroyed = false

  @MainThread
  fun pick(scope: CoroutineScope, activity: ComponentActivity?, limit: Int, promise: Promise) {
    if (limit !in 1..10 || pendingPick.get() != null) {
      throw CodedException("E_PICKER_REQUEST", "invalid limit or picker already open", null)
    }
    val pending = PendingPick(promise)
    pending.job = scope.launch(start = CoroutineStart.LAZY) { runPick(activity, limit, pending) }
    pendingPick.set(pending)
    if (destroyed || !pending.job.start()) {
      interrupt(pending, "photo picker module was destroyed")
    }
  }

  fun destroy() {
    destroyed = true
    // Settle the caller before Expo cancels its queue and tears down the JS runtime.
    pendingPick.get()?.let { interrupt(it, "photo picker module was destroyed") }
  }

  @MainThread
  fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
    session.onActivityResult(activity, requestCode, resultCode, data)
  }

  private fun interrupt(pending: PendingPick, message: String) {
    if (!pendingPick.compareAndSet(pending, null)) return
    pending.job.cancel()
    pending.promise.reject("E_PICKER_INTERRUPTED", message, null)
  }

  private suspend fun runPick(activity: ComponentActivity?, limit: Int, pending: PendingPick) {
    val imported = mutableListOf<PhotoTempSaveSuccess>()
    val lifecycle = activity?.lifecycle
    val observer = object : DefaultLifecycleObserver {
      override fun onDestroy(owner: LifecycleOwner) {
        interrupt(pending, "photo picker activity was destroyed")
      }
    }

    try {
      val outcome = runCatching {
        if (activity == null || lifecycle?.currentState == Lifecycle.State.DESTROYED) {
          throw CodedException("E_PICKER_INTERRUPTED", "photo picker activity is unavailable", null)
        }
        lifecycle?.addObserver(observer)
        val uris = session.awaitResult(activity, limit)
        withContext(Dispatchers.IO) {
          pickerCleanup.removeAll { runCatching { releaseImage(it) }.getOrDefault(false) }
          for (uri in uris) {
            ensureActive()
            if (uri.scheme != "content") throw CodedException("E_IMAGE_URI", "expected content URI", null)
            imported.add(importImage(uri))
          }
          ensureActive()
          imported.map(describeImage)
        }
      }

      val photos = outcome.getOrNull()
      if (photos != null && pendingPick.compareAndSet(pending, null)) {
        pending.promise.resolve(photos)
        return
      }

      // A provider read can finish after cancellation. Only release IDs recorded by this request.
      if (imported.isNotEmpty()) {
        withContext(NonCancellable) {
          withContext(Dispatchers.IO) {
            for (photo in imported) {
              if (!runCatching { releaseImage(photo.fileId) }.getOrDefault(false)) {
                pickerCleanup.add(photo.fileId)
              }
            }
          }
        }
      }
      val error = outcome.exceptionOrNull()
      if (error != null && pendingPick.compareAndSet(pending, null)) {
        val failure = when (error) {
          is CodedException -> error
          is CancellationException -> CodedException("E_PICKER_INTERRUPTED", "photo picker was interrupted", null)
          else -> CodedException("E_IMAGE_IMPORT", "unable to import selected images", null)
        }
        pending.promise.reject(failure)
      }
    } finally {
      lifecycle?.removeObserver(observer)
    }
  }
}
