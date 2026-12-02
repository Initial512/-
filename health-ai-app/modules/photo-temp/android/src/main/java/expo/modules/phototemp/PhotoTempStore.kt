package expo.modules.phototemp

import android.content.ContentResolver
import android.graphics.BitmapFactory
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Process as AndroidProcess
import java.io.File
import android.system.Os
import android.system.OsConstants
import android.system.ErrnoException
import java.io.FileOutputStream
import java.io.IOException
import java.io.RandomAccessFile
import java.nio.channels.FileChannel
import java.nio.channels.FileLock
import java.nio.channels.OverlappingFileLockException
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/**
 * 受控临时照片保存器（Android 原型）。
 *
 * 目录约束：
 * - 只写入 `<cacheDir>/photo-temp/<sessionId>/`
 * - 文件名由 UUID 生成，先写 `.part`，fsync 后同目录 rename 发布
 * - 从不触碰 Document/photos、系统相册或 CacheDirectory 其他内容
 */
internal class PhotoTempStore(
  private val cacheDir: File,
  private val sessionIdFactory: () -> String = { UUID.randomUUID().toString() },
  private val fileIdFactory: () -> String = { UUID.randomUUID().toString() },
  private val logger: PhotoTempLogger = NoopPhotoTempLogger
) {
  // 仅测试与原生终止窗口验证使用；生产流程保持 null。
  internal var beforeCreateHook: (() -> Unit)? = null
  internal var writeFaultHook: ((File) -> Unit)? = null
  internal var afterPublishHook: ((File) -> Unit)? = null
  internal var previewWriteFaultHook: ((File) -> Unit)? = null
  internal var previewBitmapFactoryOverride: ((Bitmap, Int, Int) -> Bitmap)? = null
  internal var deleteOverride: ((File) -> Boolean)? = null
  internal var renameOverride: ((File, File) -> Boolean)? = null
  internal var formalMoveOverride: ((File, File) -> Unit)? = null

  private val stateLock = Any()
  private val managedFiles = ConcurrentHashMap<String, PhotoTempManagedFile>()
  private val pendingWrites = mutableMapOf<String, PendingWrite>()
  // 仅记录本进程内成功释放（或确认已不存在）的 fileId。用于区分幂等重放与真正未知的 ID。
  private val releasedFileIds = mutableSetOf<String>()
  private var activeSession: Session? = null
  private var closed = false

  fun initialize(): PhotoTempInitializeResult = synchronized(stateLock) {
    if (closed) throw PhotoTempException("E_SESSION_CLOSED", "photo session closed")
    val existing = activeSession
    if (existing != null) {
      return PhotoTempInitializeResult(existing.id, created = false, reused = true)
    }

    val root = ensuredRoot()
    val sessionId = sessionIdFactory()
    requireUuid(sessionId, "E_INVALID_SESSION_ID")
    val dir = ensureSessionDir(root, File(root, sessionId))
    synchronized(sessionCreationLock) {
      // A directory already visible to recovery must never be adopted as a new session.
      if (!dir.mkdir()) {
        throw PhotoTempException("E_SESSION_CREATE_FAILED", "could not create session directory")
      }

      val handle = try {
        acquireSessionLock(dir)
      } catch (error: Throwable) {
        runCatching { dir.delete() }
        throw error
      }
      activeSession = Session(sessionId, dir, handle)
    }

    logger.log("i", "session.created", emptyMap())
    return PhotoTempInitializeResult(sessionId, created = true, reused = false)
  }

  fun recoverStaleSessions(): PhotoTempRecoveryStats = synchronized(recoveryLock) {
    recoverInternal(ensuredRoot())
  }

  fun staleCacheBytes(): Long = synchronized(recoveryLock) {
    recoverInternal(ensuredRoot(), measure = true).bytesRemoved
  }

  fun save(bitmap: Bitmap, qualityPercent: Int, preview: PhotoTempPreviewSpec? = null): PhotoTempSaveOutcome {
    if (!bitmap.isUsableForPhotoTemp()) {
      return PhotoTempSaveOutcome.Failure("E_INVALID_BITMAP", "bitmap is empty or already recycled")
    }
    val quality = qualityPercent.coerceIn(0, 100)
    val outcome = writePhoto(".jpg", quality, { bitmap.width to bitmap.height }) { output ->
      if (!bitmap.compress(Bitmap.CompressFormat.JPEG, quality, output)) {
        throw PhotoTempException("E_ENCODE_FAILED", "bitmap compression failed")
      }
    }
    return finalizeSaveWithPreview(outcome, bitmap.width, bitmap.height, preview) { fileId, sessionId, targetWidth, targetHeight, previewQuality ->
      var scaled: Bitmap? = null
      try {
        scaled = (previewBitmapFactoryOverride ?: { src, w, h -> Bitmap.createScaledBitmap(src, w, h, true) })
          .invoke(bitmap, targetWidth, targetHeight)
        val rendered = scaled
        attachPreview(fileId, sessionId, rendered.width, rendered.height, previewQuality) { output ->
          if (!rendered.compress(Bitmap.CompressFormat.JPEG, previewQuality, output)) {
            throw PhotoTempException("E_PREVIEW_ENCODE_FAILED", "preview bitmap compression failed")
          }
        }
      } finally {
        val candidate = scaled
        if (candidate != null && candidate !== bitmap && !candidate.isRecycled) {
          candidate.recycle()
        }
      }
    }
  }

  internal fun saveSyntheticForJvmTest(
    width: Int,
    height: Int,
    qualityPercent: Int,
    originalBytes: ByteArray,
    preview: PhotoTempPreviewSpec? = null,
    previewBytesFactory: ((Int, Int) -> ByteArray)? = null
  ): PhotoTempSaveOutcome {
    val quality = qualityPercent.coerceIn(0, 100)
    val outcome = writePhoto(".jpg", quality, { width to height }) { output ->
      output.write(originalBytes)
    }
    return finalizeSaveWithPreview(outcome, width, height, preview) { fileId, sessionId, targetWidth, targetHeight, previewQuality ->
      val bytes = previewBytesFactory?.invoke(targetWidth, targetHeight)
        ?: byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0xD9.toByte())
      attachPreview(fileId, sessionId, targetWidth, targetHeight, previewQuality) { output ->
        output.write(bytes)
      }
    }
  }

  private fun finalizeSaveWithPreview(
    outcome: PhotoTempSaveOutcome,
    width: Int,
    height: Int,
    preview: PhotoTempPreviewSpec?,
    generatePreview: (fileId: String, sessionId: String, targetWidth: Int, targetHeight: Int, previewQuality: Int) -> PhotoTempPreviewInfo?
  ): PhotoTempSaveOutcome {
    if (outcome !is PhotoTempSaveOutcome.Success) return outcome
    val saved = outcome.value
    val previewInfo = if (preview != null) {
      val dims = computePreviewDimensions(width, height, preview)
      if (dims != null) {
        val previewQuality = preview.qualityPercent.coerceIn(0, 100)
        try {
          generatePreview(saved.fileId, saved.sessionId, dims.first, dims.second, previewQuality)
        } catch (error: Throwable) {
          val code = when (error) {
            is PhotoTempException -> error.errorCode
            is OutOfMemoryError -> "E_PREVIEW_OOM"
            else -> "E_PREVIEW_UNEXPECTED"
          }
          logger.log("w", "preview.failed", mapOf("code" to code))
          null
        }
      } else {
        null
      }
    } else {
      null
    }
    val sessionInvalidation = synchronized(stateLock) {
      val current = activeSession
      when {
        closed -> PhotoTempSaveOutcome.Failure("E_SESSION_CLOSED", "photo session closed")
        current == null || current.id != saved.sessionId ->
          PhotoTempSaveOutcome.Failure("E_SESSION_CHANGED", "session changed during save")
        else -> null
      }
    }
    if (sessionInvalidation != null) {
      return sessionInvalidation
    }
    return if (previewInfo != null) {
      PhotoTempSaveOutcome.Success(saved.copy(preview = previewInfo))
    } else {
      outcome
    }
  }

  internal fun attachPreview(
    fileId: String,
    sessionId: String,
    width: Int,
    height: Int,
    quality: Int,
    write: (FileOutputStream) -> Unit
  ): PhotoTempPreviewInfo? {
    val reservationKey = "$fileId$PREVIEW_SUFFIX"
    val reservation = synchronized(stateLock) {
      if (closed) return null
      val session = activeSession ?: return null
      if (session.id != sessionId) return null
      val owner = managedFiles[fileId] ?: return null
      if (owner.sessionId != session.id || owner.originalPromoted || owner.previewFile != null) return null
      val part = ensureInsideSession(session, File(session.dir, "$fileId$PREVIEW_SUFFIX$PART_SUFFIX"))
      val target = ensureInsideSession(session, File(session.dir, "$fileId$PREVIEW_SUFFIX"))
      if (pendingWrites.containsKey(reservationKey) || part.exists() || target.exists()) return null
      PendingWrite(session, reservationKey, part, target).also { pendingWrites[reservationKey] = it }
    }
    val session = reservation.session
    val part = reservation.part
    val target = reservation.target
    var published = false
    return try {
      FileOutputStream(part).use { output ->
        write(output)
        previewWriteFaultHook?.invoke(part)
        output.flush()
        output.fd.sync()
      }
      if (!part.isFile || part.length() <= 0L) {
        throw PhotoTempException("E_PREVIEW_PART_EMPTY", "preview partial file is missing or empty")
      }
      val byteSize = synchronized(stateLock) {
        val owner = managedFiles[fileId]
        if (closed || activeSession !== session || pendingWrites[reservationKey] !== reservation || owner == null || owner.sessionId != session.id || owner.originalPromoted) {
          throw PhotoTempException("E_PREVIEW_OWNER_GONE", "owner photo was released before preview publication")
        }
        if (target.exists()) {
          throw PhotoTempException("E_FILE_ID_COLLISION", "preview target file already exists")
        }
        val renamed = renameOverride?.invoke(part, target) ?: part.renameTo(target)
        if (!renamed) {
          throw PhotoTempException("E_PREVIEW_RENAME_FAILED", "preview atomic rename failed")
        }
        published = true
        if (!target.isFile || target.length() <= 0L) {
          throw PhotoTempException("E_PREVIEW_MISSING", "published preview file is missing or empty")
        }
        val size = target.length()
        managedFiles[fileId] = owner.copy(previewFile = target, previewByteSize = size)
        size
      }
      logger.log(
        "i",
        "preview.published",
        mapOf("width" to width, "height" to height, "bytes" to byteSize, "quality" to quality)
      )
      PhotoTempPreviewInfo(
        uri = fileUriString(target),
        width = width,
        height = height,
        byteSize = byteSize,
        qualityPercent = quality
      )
    } catch (error: Throwable) {
      if (published) {
        synchronized(stateLock) {
          val owner = managedFiles[fileId]
          if (owner != null && owner.previewFile == target) {
            managedFiles[fileId] = owner.copy(previewFile = null, previewByteSize = 0L)
          }
        }
        runCatching { if (target.exists()) deleteFile(target) }
      }
      val partGone = !part.exists() || runCatching { deleteFile(part) }.getOrDefault(false) || !part.exists()
      if (!partGone) {
        synchronized(stateLock) {
          val owner = managedFiles[fileId]
          if (owner != null && owner.sessionId == session.id) {
            managedFiles[fileId] = owner.copy(previewPartFile = part)
          }
        }
      }
      val code = when (error) {
        is PhotoTempException -> error.errorCode
        is OutOfMemoryError -> "E_PREVIEW_OOM"
        is IOException -> "E_PREVIEW_IO"
        else -> "E_PREVIEW_UNEXPECTED"
      }
      logger.log("w", "preview.failed", mapOf("code" to code))
      null
    } finally {
      synchronized(stateLock) {
        if (pendingWrites[reservationKey] === reservation) pendingWrites.remove(reservationKey)
        if (closed) finishClose()
      }
    }
  }

  fun importImage(resolver: ContentResolver, uri: Uri): PhotoTempSaveOutcome {
    val mime = resolver.getType(uri)?.lowercase()
    val suffix = when (mime) {
      "image/jpeg" -> ".jpg"
      "image/png" -> ".png"
      "image/webp" -> ".webp"
      "image/heic", "image/heif" -> ".heic"
      "image/gif" -> ".gif"
      else -> return PhotoTempSaveOutcome.Failure("E_IMAGE_FORMAT", "unsupported image type")
    }
    return writePhoto(suffix, 0, { part ->
      val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeFile(part.path, bounds)
      val matchingMime = bounds.outMimeType == mime ||
        (suffix == ".heic" && bounds.outMimeType in setOf("image/heif", "image/heic"))
      if (bounds.outWidth <= 0 || bounds.outHeight <= 0 || !matchingMime) {
        throw PhotoTempException("E_IMAGE_FORMAT", "image bytes do not match the declared type")
      }
      validateImportedImageDimensions(bounds.outWidth, bounds.outHeight)
      bounds.outWidth to bounds.outHeight
    }) { output ->
      val source = resolver.openInputStream(uri)
        ?: throw PhotoTempException("E_IMAGE_UNREADABLE", "image stream is unavailable")
      source.use { input ->
        val buffer = ByteArray(64 * 1024)
        var total = 0L
        while (true) {
          val count = input.read(buffer)
          if (count < 0) break
          total += count
          if (total > 40L * 1024 * 1024) {
            throw PhotoTempException("E_IMAGE_TOO_LARGE", "image exceeds the size limit")
          }
          output.write(buffer, 0, count)
        }
      }
    }
  }

  private fun writePhoto(
    suffix: String,
    quality: Int,
    dimensions: (File) -> Pair<Int, Int>,
    write: (FileOutputStream) -> Unit
  ): PhotoTempSaveOutcome {
    val reservation = synchronized(stateLock) {
      if (closed) return PhotoTempSaveOutcome.Failure("E_SESSION_CLOSED", "photo session closed")
      val session = activeSession
        ?: return PhotoTempSaveOutcome.Failure("E_NOT_INITIALIZED", "initialize() must run before saving")
      val fileId = fileIdFactory()
      if (!UUID_PATTERN.matches(fileId)) {
        return PhotoTempSaveOutcome.Failure("E_INVALID_FILE_ID", "file id must be a lowercase UUID")
      }

      val part = ensureInsideSession(session, File(session.dir, "$fileId$suffix$PART_SUFFIX"))
      val target = ensureInsideSession(session, File(session.dir, "$fileId$suffix"))
      if (pendingWrites.containsKey(fileId) || managedFiles.containsKey(fileId) || part.exists() || target.exists()) {
        return PhotoTempSaveOutcome.Failure("E_FILE_ID_COLLISION", "generated file id already exists")
      }
      PendingWrite(session, fileId, part, target).also { pendingWrites[fileId] = it }
    }
    val session = reservation.session
    val fileId = reservation.fileId
    val part = reservation.part
    val target = reservation.target

    var partCreated = false
    var published = false
    return try {
      beforeCreateHook?.invoke()
      FileOutputStream(part).use { output ->
        partCreated = true
        write(output)
        writeFaultHook?.invoke(part)
        output.flush()
        output.fd.sync()
      }
      if (!part.isFile || part.length() <= 0L) {
        throw PhotoTempException("E_PART_FILE_EMPTY", "partial file is missing or empty")
      }
      val (width, height) = dimensions(part)
      val byteSize = synchronized(stateLock) {
        if (closed || activeSession !== session || pendingWrites[fileId] !== reservation) {
          throw PhotoTempException("E_SESSION_CHANGED", "session changed before photo publication")
        }
        if (target.exists()) {
          throw PhotoTempException("E_FILE_ID_COLLISION", "target file appeared before rename")
        }
        val renamed = renameOverride?.invoke(part, target) ?: part.renameTo(target)
        if (!renamed) {
          throw PhotoTempException("E_RENAME_FAILED", "atomic rename failed")
        }
        published = true
        if (!target.isFile || target.length() <= 0L) {
          throw PhotoTempException("E_PUBLISHED_FILE_MISSING", "published file is missing or empty")
        }

        val byteSize = target.length()
        managedFiles[fileId] = PhotoTempManagedFile(
          fileId = fileId,
          file = target,
          sessionId = session.id,
          width = width,
          height = height,
          byteSize = byteSize
        )
        byteSize
      }
      logger.log(
        "i",
        "save.published",
        mapOf(
          "width" to width,
          "height" to height,
          "bytes" to byteSize,
          "quality" to quality
        )
      )
      afterPublishHook?.invoke(target)
      PhotoTempSaveOutcome.Success(
        PhotoTempSaveSuccess(
          fileId = fileId,
          uri = fileUriString(target),
          width = width,
          height = height,
          byteSize = byteSize,
          sessionId = session.id,
          qualityPercent = quality
        )
      )
    } catch (error: Throwable) {
      synchronized(stateLock) { managedFiles.remove(fileId) }
      runCatching { if (part.exists()) deleteFile(part) }
      if (published) {
        runCatching { if (target.exists()) deleteFile(target) }
      }
      val code = when (error) {
        is PhotoTempException -> error.errorCode
        is IOException -> "E_WRITE_IO"
        else -> "E_WRITE_UNEXPECTED"
      }
      logger.log(
        "e",
        "save.failed",
        mapOf("code" to code, "partCreated" to partCreated, "published" to published)
      )
      PhotoTempSaveOutcome.Failure(code, "photo temp save failed")
    } finally {
      synchronized(stateLock) {
        if (pendingWrites[fileId] === reservation) pendingWrites.remove(fileId)
        if (closed) finishClose()
      }
    }
  }

  fun promoteJpeg(fileId: String, filesDir: File, name: String) = synchronized(stateLock) {
    val session = requireActiveSession()
    val entry = managedFiles[fileId]
    if (entry == null || entry.sessionId != session.id || entry.originalPromoted || !entry.file.name.endsWith(".jpg")) {
      throw PhotoTempException("E_PHOTO_OWNERSHIP", "JPEG is not owned by the current session")
    }
    if (!Regex("[A-Za-z0-9-]{8,64}(?:\\.thumb)?\\.jpg").matches(name)) {
      throw PhotoTempException("E_PHOTO_DESTINATION", "invalid formal photo name")
    }
    val base = filesDir.canonicalFile
    val dir = File(base, "photos")
    if (dir.canonicalFile != dir || (!dir.isDirectory && !dir.mkdirs())) {
      throw PhotoTempException("E_PHOTO_DESTINATION", "formal directory is unavailable")
    }
    val target = File(dir, name)
    if (target.canonicalFile != target || target.exists()) {
      throw PhotoTempException("E_PHOTO_DESTINATION", "formal photo already exists")
    }
    val source = ensureInsideSession(session, entry.file)
    val moveOverride = formalMoveOverride
    if (moveOverride != null) {
      moveOverride(source, target)
    } else {
      try {
        Os.lstat(target.path)
        throw PhotoTempException("E_PHOTO_DESTINATION", "formal photo already exists")
      } catch (error: ErrnoException) {
        if (error.errno != OsConstants.ENOENT) {
          throw PhotoTempException("E_PHOTO_DESTINATION", "formal destination is unavailable")
        }
      }
      try {
        Os.rename(source.path, target.path)
      } catch (_: ErrnoException) {
        throw PhotoTempException("E_PHOTO_MOVE", "unable to publish formal photo")
      }
    }
    val previewFiles = listOfNotNull(entry.previewFile, entry.previewPartFile)
    if (previewFiles.isEmpty()) {
      managedFiles.remove(fileId)
      releasedFileIds.add(fileId)
      return@synchronized
    }
    var previewsGone = true
    for (previewFile in previewFiles) {
      val contained = runCatching { ensureInsideSession(session, previewFile) }.isSuccess
      val gone = contained && (!previewFile.exists() || runCatching { deleteFile(previewFile) }.getOrDefault(false) || !previewFile.exists())
      if (!gone) previewsGone = false
    }
    if (previewsGone) {
      managedFiles.remove(fileId)
      releasedFileIds.add(fileId)
    } else {
      managedFiles[fileId] = entry.copy(originalPromoted = true)
      logger.log("w", "promote.preview_cleanup_failed", emptyMap())
    }
    Unit
  }

  fun release(fileId: String): PhotoTempReleaseOutcome = synchronized(stateLock) {
    val normalized = normalizeUuid(fileId)
      ?: return PhotoTempReleaseOutcome(fileId, deleted = false, status = "invalid_file_id")
    val session = activeSession
      ?: return PhotoTempReleaseOutcome(normalized, deleted = false, status = "not_initialized")
    val entry = managedFiles[normalized]
    if (entry == null) {
      // 只有本进程内已成功释放的 fileId 才允许幂等成功；未知 ID 仍必须拒绝。
      return if (releasedFileIds.contains(normalized)) {
        logger.log("i", "release.already_absent", emptyMap())
        PhotoTempReleaseOutcome(normalized, deleted = true, status = "already_absent")
      } else {
        PhotoTempReleaseOutcome(normalized, deleted = false, status = "unknown_file_id")
      }
    }

    if (entry.sessionId != session.id) {
      return PhotoTempReleaseOutcome(normalized, deleted = false, status = "wrong_session")
    }
    val filesToDelete = buildList {
      if (!entry.originalPromoted) add(entry.file)
      entry.previewFile?.let { add(it) }
      entry.previewPartFile?.let { add(it) }
    }
    if (filesToDelete.any { runCatching { ensureInsideSession(session, it) }.isFailure }) {
      return PhotoTempReleaseOutcome(normalized, deleted = false, status = "path_outside_root")
    }
    val existing = filesToDelete.filter { it.exists() }
    if (existing.isEmpty()) {
      managedFiles.remove(normalized)
      releasedFileIds.add(normalized)
      logger.log("i", "release.already_absent", emptyMap())
      return PhotoTempReleaseOutcome(normalized, deleted = true, status = "already_absent")
    }
    var failed = false
    for (file in existing) {
      if (!deleteFile(file)) failed = true
    }
    if (failed) {
      // 保留 managed 条目，允许后续重试；不能把真实删除失败伪装成幂等成功。
      logger.log("w", "release.failed", emptyMap())
      return PhotoTempReleaseOutcome(normalized, deleted = false, status = "delete_failed")
    }
    managedFiles.remove(normalized)
    releasedFileIds.add(normalized)
    val bytes = (if (entry.originalPromoted) 0L else entry.byteSize) + entry.previewByteSize
    logger.log("i", "release.released", mapOf("bytes" to bytes))
    return PhotoTempReleaseOutcome(normalized, deleted = true, status = "released")
  }

  /**
   * 仅测试使用：模拟进程在窗口 A 前终止（文件尚未创建）。
   */
  internal fun debugTerminateBeforeCreate(): Nothing {
    requireActiveSession()
    logger.log("w", "process.terminate", mapOf("window" to "A"))
    terminateProcess()
  }

  /**
   * 仅测试使用：模拟进程在窗口 B 终止（`.part` 只写入了一小段 JPEG 头）。
   */
  internal fun debugWritePartialPartThenTerminate(): Nothing {
    val session = requireActiveSession()
    val fileId = newFileId()
    val part = ensureInsideSession(session, File(session.dir, "$fileId$PHOTO_SUFFIX$PART_SUFFIX"))
    if (part.exists()) throw PhotoTempException("E_FILE_ID_COLLISION", "partial file already exists")
    FileOutputStream(part).use { output ->
      // SOI + 不完整 APP0：文件故意不可解码，且没有 rename。
      output.write(byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0xE0.toByte(), 0x00.toByte(), 0x10.toByte(),
        0x4A.toByte(), 0x46.toByte(), 0x49.toByte(), 0x46.toByte(), 0x00.toByte()))
      output.flush()
      output.fd.sync()
    }
    logger.log("w", "process.terminate", mapOf("window" to "B"))
    terminateProcess()
  }

  /**
   * 仅测试使用：走真实保存路径，rename 完成后、URI 返回 JS 前终止进程（窗口 C）。
   */
  internal fun debugSaveThenTerminateAfterPublish(): PhotoTempSaveOutcome {
    val bitmap = Bitmap.createBitmap(8, 8, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.RED) }
    val previous = afterPublishHook
    afterPublishHook = {
      logger.log("w", "process.terminate", mapOf("window" to "C"))
      terminateProcess()
    }
    return try {
      save(bitmap, 100)
    } finally {
      afterPublishHook = previous
      if (!bitmap.isRecycled) bitmap.recycle()
    }
  }

  fun close() = synchronized(stateLock) {
    closed = true
    finishClose()
  }

  private fun finishClose() {
    if (pendingWrites.isNotEmpty()) return
    val session = activeSession ?: return
    activeSession = null
    try {
      // Keep the session lock until the private temporary files have been removed.
      runCatching { cleanupSession(session.dir.parentFile!!, session.dir, measure = false) }
    } finally {
      session.handle.release()
      managedFiles.clear()
      releasedFileIds.clear()
    }
  }

  internal fun shutdownForTests() {
    synchronized(stateLock) {
      activeSession?.handle?.release()
      activeSession = null
      managedFiles.clear()
      releasedFileIds.clear()
    }
  }

  private fun recoverInternal(root: File, measure: Boolean = false): PhotoTempRecoveryStats {
    var stats = PhotoTempRecoveryStats()
    val entries = root.listFiles() ?: return stats.copy(failures = 1)
    // After listing, wait for any in-process creation visible in that snapshot to finish locking.
    // Sessions created later have fresh directory names. Keep enumeration and deletion outside these locks.
    val current = synchronized(stateLock) { synchronized(sessionCreationLock) { activeSession } }
    for (entry in entries) {
      stats = stats.copy(sessionsScanned = stats.sessionsScanned + 1)
      val canonicalDir = runCatching { entry.canonicalFile }.getOrNull()
      if (!entry.isDirectory || canonicalDir == null || canonicalDir != entry || canonicalDir.parentFile != root) {
        stats = stats.copy(unknownEntriesSkipped = stats.unknownEntriesSkipped + 1)
        continue
      }
      if (current != null && canonicalDir == current.dir) {
        stats = stats.copy(activeSessionsSkipped = stats.activeSessionsSkipped + 1)
        continue
      }
      if (!UUID_PATTERN.matches(entry.name)) {
        stats = stats.copy(unknownEntriesSkipped = stats.unknownEntriesSkipped + 1)
        continue
      }
      when (probeSessionLock(canonicalDir, measure)) {
        LockProbe.ACTIVE -> stats = stats.copy(activeSessionsSkipped = stats.activeSessionsSkipped + 1)
        LockProbe.UNKNOWN -> stats = stats.copy(failures = stats.failures + 1)
        LockProbe.STALE -> {
          val cleanup = cleanupSession(root, canonicalDir, measure)
          stats = stats.copy(
            staleSessionsRemoved = stats.staleSessionsRemoved + if (cleanup.sessionRemoved) 1 else 0,
            partFilesRemoved = stats.partFilesRemoved + cleanup.partFiles,
            completeFilesRemoved = stats.completeFilesRemoved + cleanup.completeFiles,
            bytesRemoved = stats.bytesRemoved + cleanup.bytes,
            failures = stats.failures + cleanup.failures
          )
        }
      }
    }
    if (!measure && (stats.staleSessionsRemoved > 0 || stats.failures > 0)) {
      logger.log(
        "i",
        "recovery.finished",
        mapOf(
          "staleSessions" to stats.staleSessionsRemoved,
          "activeSessions" to stats.activeSessionsSkipped,
          "partFiles" to stats.partFilesRemoved,
          "completeFiles" to stats.completeFilesRemoved,
          "failures" to stats.failures
        )
      )
    }
    return stats
  }

  private fun cleanupSession(root: File, dir: File, measure: Boolean): CleanupOutcome {
    if (dir.canonicalFile.parentFile != root) {
      return CleanupOutcome(failures = 1)
    }
    val children = dir.listFiles() ?: return CleanupOutcome(failures = 1)
    var partFiles = 0
    var completeFiles = 0
    var bytes = 0L
    var failures = 0
    for (child in children) {
      val canonical = runCatching { child.canonicalFile }.getOrNull()
      if (canonical == null || canonical.parentFile != dir || canonical != child || canonical.isDirectory) {
        // 符号链接、子目录或路径伪装一律不删除，计入失败。
        failures += 1
        continue
      }
      val size = canonical.length()
      if (!measure && !deleteFile(canonical)) {
        failures += 1
        continue
      }
      bytes += size
      when {
        canonical.name == SESSION_LOCK_FILE_NAME -> Unit
        canonical.name.endsWith(PART_SUFFIX) -> partFiles += 1
        else -> completeFiles += 1
      }
    }
    if (!measure && !dir.delete()) failures += 1
    return CleanupOutcome(partFiles, completeFiles, bytes, failures, sessionRemoved = !measure && failures == 0)
  }

  private fun probeSessionLock(dir: File, measure: Boolean): LockProbe {
    val lockFile = File(dir, SESSION_LOCK_FILE_NAME)
    val canonical = runCatching { lockFile.canonicalFile }.getOrNull()
    if (canonical == null || canonical.parentFile != dir) return LockProbe.UNKNOWN
    if (measure && !canonical.exists()) return LockProbe.STALE
    return try {
      RandomAccessFile(canonical, "rw").use { access ->
        access.channel.use { channel ->
          val lock = channel.tryLock()
          if (lock == null) {
            LockProbe.ACTIVE
          } else {
            runCatching { lock.release() }
            LockProbe.STALE
          }
        }
      }
    } catch (_: OverlappingFileLockException) {
      // 同一进程已持有锁：视为活动 session，绝不删除。
      LockProbe.ACTIVE
    } catch (_: IOException) {
      LockProbe.UNKNOWN
    } catch (_: SecurityException) {
      LockProbe.UNKNOWN
    }
  }

  private fun acquireSessionLock(dir: File): LockHandle {
    val lockFile = ensureInsideRoot(File(dir, SESSION_LOCK_FILE_NAME))
    val access = RandomAccessFile(lockFile, "rw")
    val channel = access.channel
    val lock = try {
      channel.tryLock()
    } catch (error: Throwable) {
      runCatching { channel.close() }
      runCatching { access.close() }
      throw error
    }
    if (lock == null) {
      runCatching { channel.close() }
      runCatching { access.close() }
      throw PhotoTempException("E_SESSION_LOCKED", "session lock is held by another process")
    }
    return LockHandle(access, channel, lock)
  }

  private fun ensuredRoot(): File {
    val cache = runCatching { cacheDir.canonicalFile }.getOrElse {
      throw PhotoTempException("E_CACHE_UNAVAILABLE", "cache directory is unavailable")
    }
    if (!cache.isDirectory) throw PhotoTempException("E_CACHE_UNAVAILABLE", "cache directory is unavailable")
    val root = File(cache, ROOT_DIR_NAME)
    if (!root.exists() && !root.mkdirs() && !root.isDirectory) {
      throw PhotoTempException("E_ROOT_CREATE_FAILED", "could not create photo-temp root")
    }
    val canonical = runCatching { root.canonicalFile }.getOrElse {
      throw PhotoTempException("E_ROOT_UNAVAILABLE", "photo-temp root is unavailable")
    }
    if (canonical.parentFile != cache || canonical.name != ROOT_DIR_NAME || !canonical.isDirectory) {
      throw PhotoTempException("E_ROOT_OUTSIDE_CACHE", "photo-temp root escapes the cache directory")
    }
    return canonical
  }

  private fun ensureSessionDir(root: File, dir: File): File {
    val canonical = runCatching { dir.canonicalFile }.getOrElse {
      throw PhotoTempException("E_SESSION_PATH_INVALID", "session path is invalid")
    }
    if (canonical.parentFile != root || canonical.name != dir.name) {
      throw PhotoTempException("E_SESSION_OUTSIDE_ROOT", "session directory escapes the photo-temp root")
    }
    return canonical
  }

  private fun ensureInsideSession(session: Session, file: File): File {
    val canonical = runCatching { file.canonicalFile }.getOrElse {
      throw PhotoTempException("E_FILE_PATH_INVALID", "file path is invalid")
    }
    if (canonical.parentFile != session.dir) {
      throw PhotoTempException("E_FILE_OUTSIDE_SESSION", "file escapes the session directory")
    }
    return canonical
  }

  internal fun ensureInsideRoot(file: File): File {
    val root = ensuredRoot()
    val canonical = runCatching { file.canonicalFile }.getOrElse {
      throw PhotoTempException("E_PATH_INVALID", "file path is invalid")
    }
    val prefix = root.path + File.separator
    if (canonical.path != root.path && !canonical.path.startsWith(prefix)) {
      throw PhotoTempException("E_PATH_OUTSIDE_ROOT", "file escapes the photo-temp root")
    }
    return canonical
  }

  private fun requireActiveSession(): Session = (if (closed) null else activeSession)
    ?: throw PhotoTempException("E_NOT_INITIALIZED", "initialize() must run before this operation")

  private fun newFileId(): String {
    val fileId = fileIdFactory()
    requireUuid(fileId, "E_INVALID_FILE_ID")
    return fileId
  }

  private fun requireUuid(value: String, code: String) {
    if (!UUID_PATTERN.matches(value)) throw PhotoTempException(code, "value must be a lowercase UUID")
  }

  private fun normalizeUuid(value: String): String? {
    if (!UUID_PATTERN.matches(value)) return null
    return runCatching { UUID.fromString(value).toString() }.getOrNull()
  }

  private fun fileUriString(file: File): String =
    runCatching { Uri.fromFile(file)?.toString() }.getOrNull() ?: file.toURI().toString()

  private fun deleteFile(file: File): Boolean = deleteOverride?.invoke(file) ?: file.delete()

  private fun terminateProcess(): Nothing {
    AndroidProcess.killProcess(AndroidProcess.myPid())
    Thread.sleep(5_000)
    throw IllegalStateException("process termination requested")
  }

  private class Session(
    val id: String,
    val dir: File,
    val handle: LockHandle
  )

  private data class PendingWrite(
    val session: Session,
    val fileId: String,
    val part: File,
    val target: File
  )

  private class LockHandle(
    private val access: RandomAccessFile,
    private val channel: FileChannel,
    private val lock: FileLock
  ) {
    fun release() {
      runCatching { lock.release() }
      runCatching { channel.close() }
      runCatching { access.close() }
    }
  }

  private enum class LockProbe { ACTIVE, STALE, UNKNOWN }

  private data class CleanupOutcome(
    val partFiles: Int = 0,
    val completeFiles: Int = 0,
    val bytes: Long = 0,
    val failures: Int = 0,
    val sessionRemoved: Boolean = false
  )

  private companion object {
    val sessionCreationLock = Any()
    val recoveryLock = Any()
  }
}


internal fun validateImportedImageDimensions(width: Int, height: Int) {
  if (width.toLong() * height.toLong() > 250_000_000L) {
    throw PhotoTempException("E_IMAGE_TOO_LARGE", "image exceeds 250 million pixels")
  }
}
