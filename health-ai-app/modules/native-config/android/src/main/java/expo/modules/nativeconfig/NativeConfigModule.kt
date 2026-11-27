package expo.modules.nativeconfig

import android.content.Context
import android.util.Log
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class NativeConfigModule : Module() {
  private fun syncDiagnosticPreferences() =
    appContext.reactContext?.getSharedPreferences("qingshi_sync_support", Context.MODE_PRIVATE)

  override fun definition() = ModuleDefinition {
    Name("NativeConfig")
    Constants("applicationId" to appContext.reactContext?.packageName)
    AsyncFunction("getSnapshot") { requestId: String ->
      NativeConfigState.snapshot(appContext.currentActivity) + ("requestId" to requestId)
    }.runOnQueue(Queues.MAIN)
    Function("isSyncDiagnosticAvailable") {
      syncDiagnosticPreferences()?.getBoolean("bootstrap_acceptance_captured", false) == false
    }
    Function("emitSyncDiagnostic") { lines: List<String> ->
      val preferences = syncDiagnosticPreferences()
      if (lines.size in 1..250 && lines.all { it.length in 1..2048 } && preferences != null &&
        !preferences.getBoolean("bootstrap_acceptance_captured", false) &&
        preferences.edit().putBoolean("bootstrap_acceptance_captured", true).commit()) {
        lines.forEach { Log.i("QingshiSyncDiag", it) }
      }
    }
  }
}
