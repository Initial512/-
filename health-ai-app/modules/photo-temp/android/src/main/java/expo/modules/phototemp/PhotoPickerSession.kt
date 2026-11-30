package expo.modules.phototemp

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
import java.util.UUID
import kotlinx.coroutines.CompletableDeferred

internal const val PICKER_RESULT_GRACE_MS = 5_000L

@MainThread
internal suspend fun awaitPhotoPickerResult(
  activity: ComponentActivity,
  limit: Int,
  result: CompletableDeferred<List<Uri>>
): List<Uri> {
  val lifecycle = activity.lifecycle
  if (lifecycle.currentState == Lifecycle.State.DESTROYED) {
    throw CodedException("E_PICKER_INTERRUPTED", "photo picker activity was destroyed", null)
  }

  // Android routes by request code. A fresh registry key prevents an abandoned result from reaching a retry.
  val launcher = activity.activityResultRegistry.register("photo-temp:${UUID.randomUUID()}", PhotoPickerContract(limit)) {
    result.complete(it)
  }
  val decor = activity.window.decorView
  val focusObserver = decor.viewTreeObserver
  val handler = Handler(Looper.getMainLooper())
  val missingResult = Runnable {
    if (decor.hasWindowFocus() && lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) {
      result.completeExceptionally(CodedException("E_PICKER_RESULT_MISSING", "photo picker returned without a result", null))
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

    override fun onDestroy(owner: LifecycleOwner) {
      result.completeExceptionally(CodedException("E_PICKER_INTERRUPTED", "photo picker activity was destroyed", null))
    }
  }

  return try {
    lifecycle.addObserver(activityObserver)
    focusObserver.addOnWindowFocusChangeListener(focusListener)
    if (!result.isCompleted) launcher.launch(Unit)
    result.await()
  } finally {
    handler.removeCallbacks(missingResult)
    lifecycle.removeObserver(activityObserver)
    val observer = if (focusObserver.isAlive) focusObserver else decor.viewTreeObserver
    observer.removeOnWindowFocusChangeListener(focusListener)
    launcher.unregister()
  }
}
