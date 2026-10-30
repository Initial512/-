package expo.modules.nativeconfig

import android.app.Activity
import android.content.Context
import android.content.res.Configuration
import android.os.Bundle
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener

class NativeConfigPackage : Package {
  override fun createReactActivityLifecycleListeners(activityContext: Context): List<ReactActivityLifecycleListener> =
    listOf(object : ReactActivityLifecycleListener {
      override fun onCreate(activity: Activity, savedInstanceState: Bundle?) = NativeConfigState.created(activity)
      override fun onResume(activity: Activity) = NativeConfigState.resumed(activity)
      override fun onPause(activity: Activity) = NativeConfigState.paused(activity)
      override fun onDestroy(activity: Activity) = NativeConfigState.destroyed(activity)
    })

  override fun createApplicationLifecycleListeners(context: Context): List<ApplicationLifecycleListener> =
    listOf(object : ApplicationLifecycleListener {
      override fun onConfigurationChanged(newConfig: Configuration) = NativeConfigState.changed(newConfig)
    })
}
