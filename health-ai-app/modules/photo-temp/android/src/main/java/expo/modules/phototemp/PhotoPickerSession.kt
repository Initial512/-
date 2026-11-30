package expo.modules.phototemp

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.view.ViewTreeObserver
import androidx.activity.ComponentActivity
import androidx.annotation.MainThread
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import expo.modules.kotlin.exception.CodedException
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive

internal const val PICKER_RESULT_GRACE_MS = 5_000L

internal class PhotoPickerSession {
  private class WaitingResult(
    val activity: Activity,
    val requestCode: Int,
    val contract: PhotoPickerContract,
    val result: CompletableDeferred<List<Uri>> = CompletableDeferred()
  )

  private var waiting: WaitingResult? = null

  @MainThread
  fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
    val pending = waiting ?: return
    if (pending.activity !== activity || pending.requestCode != requestCode) return
    waiting = null
    runCatching { pending.contract.parseResult(resultCode, data) }
      .fold(pending.result::complete, pending.result::completeExceptionally)
  }

  @MainThread
  @Suppress("DEPRECATION") // Receive the result through Expo's host Activity callback without a saved registry entry.
  suspend fun awaitResult(activity: ComponentActivity, limit: Int): List<Uri> {
    val requestCode = nextRequestCode.getAndUpdate { if (it <= LAST_REQUEST_CODE) it + 1 else it }
    if (requestCode > LAST_REQUEST_CODE) {
      throw CodedException("E_PICKER_REQUEST", "photo picker request codes exhausted", null)
    }
    val pending = WaitingResult(activity, requestCode, PhotoPickerContract(limit))
    val lifecycle = activity.lifecycle
    val decor = activity.window.decorView
    val focusObserver = decor.viewTreeObserver
    val handler = Handler(Looper.getMainLooper())
    val missingResult = Runnable {
      if (waiting === pending && decor.hasWindowFocus() && lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) {
        waiting = null
        pending.result.completeExceptionally(CodedException("E_PICKER_RESULT_MISSING", "photo picker returned without a result", null))
      }
    }

    // Only count time with the host resumed and focused. The picker may stay open indefinitely.
    val focusListener = ViewTreeObserver.OnWindowFocusChangeListener { focused ->
      handler.removeCallbacks(missingResult)
      if (focused && lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) {
        handler.postDelayed(missingResult, PICKER_RESULT_GRACE_MS)
      }
    }
    val activityObserver = object : DefaultLifecycleObserver {
      override fun onResume(owner: LifecycleOwner) = focusListener.onWindowFocusChanged(decor.hasWindowFocus())

      override fun onPause(owner: LifecycleOwner) = handler.removeCallbacks(missingResult)
    }

    return try {
      currentCoroutineContext().ensureActive()
      waiting = pending
      lifecycle.addObserver(activityObserver)
      focusObserver.addOnWindowFocusChangeListener(focusListener)
      activity.startActivityForResult(pending.contract.createIntent(activity, Unit), requestCode, null)
      pending.result.await()
    } finally {
      // A cancelled waiter can unwind after its replacement starts.
      if (waiting === pending) waiting = null
      handler.removeCallbacks(missingResult)
      lifecycle.removeObserver(activityObserver)
      val observer = if (focusObserver.isAlive) focusObserver else decor.viewTreeObserver
      observer.removeOnWindowFocusChangeListener(focusListener)
    }
  }

  private companion object {
    // Reserve this range for PhotoTemp. AndroidX and Expo allocate codes starting at 0x10000.
    // Never reuse a code within the process, even when Activity or Expo module instances change.
    const val LAST_REQUEST_CODE = 0xFFFE
    val nextRequestCode = AtomicInteger(0x5000)
  }
}
