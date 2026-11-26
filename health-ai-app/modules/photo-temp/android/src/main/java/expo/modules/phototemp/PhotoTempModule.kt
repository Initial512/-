package expo.modules.phototemp

import android.content.pm.ApplicationInfo
import android.graphics.Bitmap
import android.net.Uri
import androidx.exifinterface.media.ExifInterface
import java.io.IOException
import android.system.Os
import android.system.OsConstants
import android.system.ErrnoException
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import java.util.UUID
import java.util.concurrent.atomic.AtomicReference
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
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
  private data class PendingPick(val request: PhotoPickerRequest, val result: CompletableDeferred<List<Uri>>)
  private lateinit var picker: AppContextActivityResultLauncher<PhotoPickerRequest, List<Uri>>
  private val pendingPick = AtomicReference<PendingPick?>()
  private val pickerCleanup = mutableSetOf<String>()

  private val storeDelegate = lazy {
    val cacheDir = requireNotNull(appContext.reactContext?.let { appContext.cacheDirectory }) {
      "react context is unavailable"
    }
    PhotoTempStore(cacheDir, logger = AndroidPhotoTempLogger())
  }
  private val store by storeDelegate

  override fun definition() = ModuleDefinition {
    Name("ExpoPhotoTemp")

    OnDestroy {
      pendingPick.getAndSet(null)?.result?.cancel()
      if (storeDelegate.isInitialized()) store.close()
    }

    AsyncFunction("initialize") {
      photoOperation { store.initialize().toMap() }
    }.runOnQueue(Queues.DEFAULT)

    // Expo resolves the native SharedRef and validates the Bitmap payload. Camera and Manipulator are prebuilt modules. before invoking Kotlin.
    AsyncFunction("savePictureRef") { picture: SharedRef<Bitmap>, options: PhotoTempSaveOptions? ->
      saveRef(picture, options, "expo.modules.camera.PictureRef")
    }.runOnQueue(Queues.DEFAULT)

    AsyncFunction("saveImageRef") { image: SharedRef<Bitmap>, options: PhotoTempSaveOptions? ->
      saveRef(image, options, "expo.modules.imagemanipulator.ImageRef")
    }.runOnQueue(Queues.DEFAULT)

    RegisterActivityContracts {
      // A restored result without a live caller has no valid meal/review context. Import nothing.
      picker = registerForActivityResult(PhotoPickerContract()) { request, uris ->
        pendingPick.get()?.takeIf { it.request == request }?.result?.complete(uris)
      }
    }

    AsyncFunction("pickImages") Coroutine { limit: Int ->
      val pending = PendingPick(PhotoPickerRequest(UUID.randomUUID().toString(), limit), CompletableDeferred())
      if (limit !in 1..10 || !pendingPick.compareAndSet(null, pending)) {
        throw CodedException("E_PICKER_REQUEST", "invalid limit or picker already open", null)
      }
      val imported = mutableListOf<PhotoTempSaveSuccess>()
      try {
        withContext(Dispatchers.Main) {
          picker.launch(pending.request) { uris -> pending.result.complete(uris) }
        }
        val uris = pending.result.await()
        withContext(Dispatchers.IO) {
          pickerCleanup.removeAll { store.release(it).deleted }
          val resolver = requireNotNull(appContext.reactContext).contentResolver
          for (uri in uris) {
            if (uri.scheme != "content") throw CodedException("E_IMAGE_URI", "expected content URI", null)
            imported.add(requireSaved(store.importImage(resolver, uri)))
          }
          imported.map { (it.toMap() - "format" - "qualityPercent") + ("exif" to readCaptureExif(it.uri)) }
        }
      } catch (error: Exception) {
        imported.forEach { if (!store.release(it.fileId).deleted) pickerCleanup.add(it.fileId) }
        if (error is kotlinx.coroutines.CancellationException || error is CodedException) throw error
        throw CodedException("E_IMAGE_IMPORT", "unable to import selected images", null)
      } finally {
        pending.result.cancel()
        pendingPick.compareAndSet(pending, null)
      }
    }

    AsyncFunction("promoteJpeg") { fileId: String, name: String ->
      photoOperation { store.promoteJpeg(fileId, appContext.persistentFilesDirectory, name) }
    }.runOnQueue(Queues.DEFAULT)

    AsyncFunction("release") { fileId: String ->
      store.release(fileId).toMap()
    }.runOnQueue(Queues.DEFAULT)

    // Batch names/types off the JS thread. Read-only and confined to this app's photos root.
    AsyncFunction("listPhotoFiles") { datasetRoot: String ->
      try {
        PhotoDirectory.list(appContext.persistentFilesDirectory, datasetRoot) { file ->
          try {
            val mode = Os.lstat(file.absolutePath).st_mode // API 21+, including minSdk 24.
            when {
              OsConstants.S_ISLNK(mode) -> PhotoDirectory.EntryType.LINK
              OsConstants.S_ISDIR(mode) -> PhotoDirectory.EntryType.DIRECTORY
              OsConstants.S_ISREG(mode) -> PhotoDirectory.EntryType.FILE
              else -> PhotoDirectory.EntryType.OTHER
            }
          } catch (error: ErrnoException) {
            if (error.errno == OsConstants.ENOENT) null
            else throw IOException("unable to inspect private photo entry")
          }
        }
      } catch (_: Exception) {
        throw CodedException("E_PHOTO_LIST", "unable to enumerate private photos", null)
      }
    }.runOnQueue(Queues.DEFAULT)

    AsyncFunction("staleCacheBytes") {
      photoOperation { store.staleCacheBytes() }
    }

    AsyncFunction("recoverStaleSessions") {
      photoOperation { store.recoverStaleSessions().toMap() }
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

  private fun <T> photoOperation(work: () -> T): T = try {
    work()
  } catch (error: PhotoTempException) {
    throw CodedException(error.errorCode, "private photo operation failed", null)
  } catch (_: Exception) {
    throw CodedException("E_PHOTO_IO", "private photo operation failed", null)
  }

  private fun readCaptureExif(uri: String): Map<String, String> {
    val path = Uri.parse(uri).path ?: return emptyMap()
    return try {
      val exif = ExifInterface(path)
      val original = exif.getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL) ?: return emptyMap()
      val offset = exif.getAttribute(ExifInterface.TAG_OFFSET_TIME_ORIGINAL)
      buildMap {
        put("DateTimeOriginal", original)
        if (offset != null) put("OffsetTimeOriginal", offset)
      }
    } catch (_: IOException) {
      emptyMap()
    } catch (_: IllegalArgumentException) {
      emptyMap()
    }
  }

  private fun saveRef(ref: SharedRef<Bitmap>, options: PhotoTempSaveOptions?, expectedClass: String): Map<String, Any> {
    if (ref.javaClass.name != expectedClass) {
      throw CodedException("E_IMAGE_REF", "unexpected native image reference", null)
    }
    val quality = (options?.quality ?: 1.0).coerceIn(0.0, 1.0)
    return requireSaved(store.save(ref.ref, (quality * 100).roundToInt())).toMap()
  }

  private fun requireSaved(outcome: PhotoTempSaveOutcome): PhotoTempSaveSuccess = when (outcome) {
    is PhotoTempSaveOutcome.Success -> outcome.value
    is PhotoTempSaveOutcome.Failure -> throw CodedException(outcome.code, outcome.message, null)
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
