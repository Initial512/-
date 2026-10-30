package expo.modules.nativeconfig

import android.app.Activity
import android.content.res.Configuration
import android.os.Looper
import android.os.SystemClock
import java.lang.ref.WeakReference
import java.util.UUID

/** Process lifetime state, independent of Activity / module / JS instance lifetimes. Main thread only. */
internal object NativeConfigState {
  private val processId = UUID.randomUUID().toString()
  private var activity = WeakReference<Activity>(null)
  private var activitySequence = 0L
  private var lifecycleSequence = 0L
  private var resumeSequence = 0L
  private var configurationSequence = 0L
  private var state = "unknown"
  private var configuration: Configuration? = null

  private fun assertMain() = check(Looper.myLooper() == Looper.getMainLooper())
  private fun observe(value: Configuration) {
    val old = configuration
    if (old == null || old != value) {
      configurationSequence++
      configuration = Configuration(value)
    }
  }
  fun created(value: Activity) {
    assertMain()
    activity = WeakReference(value)
    activitySequence++
    lifecycleSequence++
    state = "created"
    observe(value.resources.configuration)
  }
  fun resumed(value: Activity) {
    assertMain()
    // Never infer a missed onCreate callback from merely having a currentActivity.
    if (activity.get() !== value) return
    observe(value.resources.configuration)
    lifecycleSequence++
    resumeSequence++
    state = "resumed"
  }
  fun paused(value: Activity) {
    assertMain()
    if (activity.get() !== value) return
    lifecycleSequence++
    state = "paused"
  }
  fun destroyed(value: Activity) {
    assertMain()
    if (activity.get() !== value) return
    lifecycleSequence++
    state = "destroyed"
    activity.clear()
  }
  fun changed(value: Configuration) {
    assertMain()
    // Application notification is an invalidation even if the Activity resource catches up later.
    configurationSequence++
    configuration = Configuration(value)
  }
  fun snapshot(current: Activity?): Map<String, Any> {
    assertMain()
    val tracked = activity.get()
    val validActivity = current != null && current === tracked && !current.isFinishing && !current.isDestroyed
    var scale = 0.0
    var readable = false
    if (validActivity) {
      try {
        val latest = Configuration(current!!.resources.configuration)
        observe(latest) // Active read also detects changes without an Application callback.
        scale = latest.fontScale.toDouble()
        readable = scale.isFinite() && scale > 0
      } catch (_: Exception) { readable = false }
    }
    return mapOf(
      "version" to 1,
      "processId" to processId,
      "activitySequence" to activitySequence.toDouble(),
      "lifecycleSequence" to lifecycleSequence.toDouble(),
      "resumeSequence" to resumeSequence.toDouble(),
      "configurationSequence" to configurationSequence.toDouble(),
      "state" to state,
      "fontScale" to scale,
      "valid" to (validActivity && readable && state == "resumed"),
      "capturedAtElapsedMs" to SystemClock.elapsedRealtime().toDouble()
    )
  }
}
