package expo.modules.nativeconfig

import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class NativeConfigModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("NativeConfig")
    Constants("applicationId" to appContext.reactContext?.packageName)
    AsyncFunction("getSnapshot") { requestId: String ->
      NativeConfigState.snapshot(appContext.currentActivity) + ("requestId" to requestId)
    }.runOnQueue(Queues.MAIN)
  }
}
