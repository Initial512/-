package expo.modules.phototemp

import android.graphics.Bitmap
import android.util.Log

internal const val ROOT_DIR_NAME = "photo-temp"
internal const val SESSION_LOCK_FILE_NAME = "session.lock"
internal const val PART_SUFFIX = ".part"
internal const val PHOTO_SUFFIX = ".jpg"
internal const val PREVIEW_SUFFIX = ".preview.jpg"

internal val UUID_PATTERN = Regex("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")

/**
 * 日志只允许事件名与计数、窗口代号。绝对路径、file:// URI、图像数据一律不写日志。
 */
internal fun interface PhotoTempLogger {
  fun log(level: String, event: String, fields: Map<String, Any?>)
}

internal object NoopPhotoTempLogger : PhotoTempLogger {
  override fun log(level: String, event: String, fields: Map<String, Any?>) = Unit
}

internal class AndroidPhotoTempLogger : PhotoTempLogger {
  override fun log(level: String, event: String, fields: Map<String, Any?>) {
    val detail = fields.entries.joinToString(" ") { (key, value) -> "$key=$value" }
    val message = if (detail.isEmpty()) event else "$event $detail"
    when (level) {
      "w" -> Log.w(TAG, message)
      "e" -> Log.e(TAG, message)
      else -> Log.i(TAG, message)
    }
  }

  private companion object {
    const val TAG = "ExpoPhotoTemp"
  }
}

internal class PhotoTempException(
  val errorCode: String,
  message: String
) : Exception(message)

internal data class PhotoTempPreviewSpec(
  val maxShortEdgePx: Int,
  val maxLongEdgePx: Int,
  val qualityPercent: Int = 80
)

internal data class PhotoTempPreviewInfo(
  val uri: String,
  val width: Int,
  val height: Int,
  val byteSize: Long,
  val qualityPercent: Int
)

internal data class PhotoTempSaveSuccess(
  val fileId: String,
  val uri: String,
  val width: Int,
  val height: Int,
  val byteSize: Long,
  val sessionId: String,
  val qualityPercent: Int,
  val preview: PhotoTempPreviewInfo? = null
)

internal sealed class PhotoTempSaveOutcome {
  data class Success(val value: PhotoTempSaveSuccess) : PhotoTempSaveOutcome()
  data class Failure(val code: String, val message: String) : PhotoTempSaveOutcome()
}

internal data class PhotoTempReleaseOutcome(
  val fileId: String,
  val deleted: Boolean,
  val status: String
)

internal data class PhotoTempRecoveryStats(
  val sessionsScanned: Int = 0,
  val staleSessionsRemoved: Int = 0,
  val activeSessionsSkipped: Int = 0,
  val unknownEntriesSkipped: Int = 0,
  val partFilesRemoved: Int = 0,
  val completeFilesRemoved: Int = 0,
  val bytesRemoved: Long = 0,
  val failures: Int = 0
)

internal data class PhotoTempInitializeResult(
  val sessionId: String,
  val created: Boolean,
  val reused: Boolean,
  // Retained for bridge compatibility. Initialization leaves recovery to maintenance.
  val recovery: PhotoTempRecoveryStats = PhotoTempRecoveryStats()
)

internal data class PhotoTempManagedFile(
  val fileId: String,
  val file: java.io.File,
  val sessionId: String,
  val width: Int,
  val height: Int,
  val byteSize: Long,
  val previewFile: java.io.File? = null,
  val previewByteSize: Long = 0L,
  val previewPartFile: java.io.File? = null,
  val originalPromoted: Boolean = false
)

internal fun computePreviewDimensions(
  width: Int,
  height: Int,
  spec: PhotoTempPreviewSpec
): Pair<Int, Int>? {
  if (width <= 0 || height <= 0) return null
  if (spec.maxShortEdgePx <= 0 || spec.maxLongEdgePx <= 0) return null
  val shortEdge = minOf(width, height)
  val longEdge = maxOf(width, height)
  val effectiveLongEdge = maxOf(spec.maxLongEdgePx, spec.maxShortEdgePx)
  val scale = minOf(
    1.0,
    spec.maxShortEdgePx.toDouble() / shortEdge.toDouble(),
    effectiveLongEdge.toDouble() / longEdge.toDouble()
  )
  if (scale >= 1.0) return null
  val targetWidth = maxOf(1, Math.round(width * scale).toInt())
  val targetHeight = maxOf(1, Math.round(height * scale).toInt())
  if (targetWidth >= width && targetHeight >= height) return null
  return targetWidth to targetHeight
}

internal fun Bitmap.isUsableForPhotoTemp(): Boolean = !isRecycled && width > 0 && height > 0
