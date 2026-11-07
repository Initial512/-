package expo.modules.phototemp

import android.content.pm.ApplicationInfo
import android.graphics.Bitmap
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.kotlin.sharedobjects.SharedRef
import expo.modules.kotlin.types.OptimizedRecord
import kotlin.math.roundToInt

@OptimizedRecord
internal data class PhotoTempSaveOptions(
  @Field val quality: Double = 1.0
) : Record

class PhotoTempModule : Module() {
  private val store: PhotoTempStore by lazy {
    val cacheDir = requireNotNull(appContext.reactContext?.cacheDir) {
      "react context is unavailable"
    }
    PhotoTempStore(cacheDir, logger = AndroidPhotoTempLogger())
  }

  override fun definition() = ModuleDefinition {
    Name("ExpoPhotoTemp")

    AsyncFunction("initialize") {
      store.initialize().toMap()
    }.runOnQueue(Queues.DEFAULT)

    /**
     * 直接接收 expo-camera 的 PictureRef。声明为 SharedRef<Bitmap> 后，Expo Modules
     * 的 SharedRefTypeConverter 会按 ref 的实际类型检查，不需要依赖 expo-camera 的 Kotlin 类。
     */
    AsyncFunction("savePictureRef") { picture: SharedRef<Bitmap>, options: PhotoTempSaveOptions? ->
      val quality = (options?.quality ?: 1.0).coerceIn(0.0, 1.0)
      when (val outcome = store.save(picture.ref, (quality * 100).roundToInt())) {
        is PhotoTempSaveOutcome.Success -> outcome.value.toMap()
        is PhotoTempSaveOutcome.Failure -> throw CodedException(outcome.code, outcome.message, null)
      }
    }.runOnQueue(Queues.DEFAULT)

    AsyncFunction("release") { fileId: String ->
      store.release(fileId).toMap()
    }.runOnQueue(Queues.DEFAULT)

    AsyncFunction("recoverStaleSessions") {
      store.recoverStaleSessions().toMap()
    }.runOnQueue(Queues.DEFAULT)

    // 只在可调试宿主注册；正式包即使被调用也不存在这些入口。
    val debuggable = ((appContext.reactContext?.applicationInfo?.flags ?: 0) and
      ApplicationInfo.FLAG_DEBUGGABLE) != 0
    if (debuggable) {
      AsyncFunction("debugTerminateInWindow") { window: String ->
        when (window.uppercase()) {
          "A" -> store.debugTerminateBeforeCreate()
          "B" -> store.debugWritePartialPartThenTerminate()
          "C" -> {
            store.debugSaveThenTerminateAfterPublish()
            true
          }
          else -> throw CodedException("E_INVALID_WINDOW", "window must be A, B or C", null)
        }
      }.runOnQueue(Queues.DEFAULT)
    }
  }

  private fun PhotoTempInitializeResult.toMap(): Map<String, Any> = mapOf(
    "sessionId" to sessionId,
    "created" to created,
    "reused" to reused,
    "recovery" to recovery.toMap()
  )

  private fun PhotoTempRecoveryStats.toMap(): Map<String, Any> = mapOf(
    "sessionsScanned" to sessionsScanned,
    "staleSessionsRemoved" to staleSessionsRemoved,
    "activeSessionsSkipped" to activeSessionsSkipped,
    "unknownEntriesSkipped" to unknownEntriesSkipped,
    "partFilesRemoved" to partFilesRemoved,
    "completeFilesRemoved" to completeFilesRemoved,
    "bytesRemoved" to bytesRemoved,
    "failures" to failures
  )

  private fun PhotoTempSaveSuccess.toMap(): Map<String, Any> = mapOf(
    "fileId" to fileId,
    "uri" to uri,
    "width" to width,
    "height" to height,
    "byteSize" to byteSize,
    "sessionId" to sessionId,
    "format" to "jpg",
    "qualityPercent" to qualityPercent
  )

  private fun PhotoTempReleaseOutcome.toMap(): Map<String, Any> = mapOf(
    "fileId" to fileId,
    "deleted" to deleted,
    "status" to status
  )
}
