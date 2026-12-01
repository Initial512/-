package expo.modules.phototemp

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.net.URI
import java.nio.channels.FileChannel
import java.nio.channels.FileLock
import java.util.UUID
import java.util.concurrent.Callable
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/**
 * 纯 JVM 单元测试：覆盖 session、锁、恢复、路径校验等不依赖 Android Bitmap 的逻辑。
 * JPEG 编码、文件解码、进程终止与 Expo 桥接由 androidTest 设备测试覆盖。
 */
class PhotoTempStoreJvmTest {
  private val parents = mutableListOf<File>()
  private val stores = mutableListOf<PhotoTempStore>()

  @After
  fun tearDown() {
    stores.forEach { runCatching { it.shutdownForTests() } }
    parents.forEach { runCatching { it.deleteRecursively() } }
    stores.clear()
    parents.clear()
  }

  private data class Fixture(val parent: File, val root: File, val store: PhotoTempStore)

  private fun createStore(logger: PhotoTempLogger = NoopPhotoTempLogger): Fixture {
    val parent = File(System.getProperty("java.io.tmpdir"), "photo-temp-jvm-${UUID.randomUUID()}").also { it.mkdirs() }
    val store = PhotoTempStore(parent, logger = logger)
    parents += parent
    stores += store
    return Fixture(parent, File(parent, ROOT_DIR_NAME), store)
  }

  private fun sessionDir(fixture: Fixture, sessionId: String): File = File(fixture.root, sessionId)

  @Test
  fun closeRemovesOriginalFilesAndDoesNotReuseTheSession() {
    val fixture = createStore()
    val directory = sessionDir(fixture, fixture.store.initialize().sessionId)
    File(directory, "${UUID.randomUUID()}.jpg").writeText("synthetic original")
    fixture.store.close()
    assertFalse(directory.exists())
    fixture.store.close()
    try {
      fixture.store.initialize()
      throw AssertionError("closed store accepted a session")
    } catch (error: PhotoTempException) {
      assertEquals("E_SESSION_CLOSED", error.errorCode)
    }
  }

  @Test
  fun importedImagePixelLimitUsesLongAndAllowsBoundary() {
    validateImportedImageDimensions(25000, 10000)
    for ((width, height) in listOf(25001 to 10000, Int.MAX_VALUE to Int.MAX_VALUE)) {
      try {
        validateImportedImageDimensions(width, height)
        throw AssertionError("oversized image accepted")
      } catch (error: PhotoTempException) {
        assertEquals("E_IMAGE_TOO_LARGE", error.errorCode)
      }
    }
  }

  @Test
  fun initializeCreatesSessionInsideOwnRoot() {
    val fixture = createStore()
    val init = fixture.store.initialize()

    assertTrue(init.created)
    assertFalse(init.reused)
    assertTrue(UUID_PATTERN.matches(init.sessionId))
    assertEquals(fixture.parent.canonicalPath, fixture.root.parentFile!!.canonicalPath)
    assertEquals(ROOT_DIR_NAME, fixture.root.name)
    val session = sessionDir(fixture, init.sessionId)
    assertTrue(session.isDirectory)
    assertEquals(fixture.root.canonicalPath, session.parentFile!!.canonicalPath)
    assertTrue(File(session, SESSION_LOCK_FILE_NAME).isFile)

    val again = fixture.store.initialize()
    assertTrue(again.reused)
    assertFalse(again.created)
    assertEquals(init.sessionId, again.sessionId)
    assertEquals(PhotoTempRecoveryStats(), again.recovery)
  }

  @Test
  fun firstInitializeLeavesOldDirectoriesForMaintenance() {
    val fixture = createStore()
    val stale = List(32) {
      File(fixture.root, UUID.randomUUID().toString()).also { dir ->
        assertTrue(dir.mkdirs())
        repeat(16) { File(dir, "$it.jpg").writeBytes(byteArrayOf(1)) }
      }
    }

    val init = fixture.store.initialize()
    val remaining = stale.count(File::isDirectory)
    assertEquals("initialize scanned ${init.recovery.sessionsScanned} entries and left $remaining old sessions",
      stale.size, remaining)
    assertEquals(PhotoTempRecoveryStats(), init.recovery)
    assertTrue(File(sessionDir(fixture, init.sessionId), SESSION_LOCK_FILE_NAME).isFile)

    val stats = fixture.store.recoverStaleSessions()
    assertEquals(33, stats.sessionsScanned)
    assertEquals(32, stats.staleSessionsRemoved)
    assertEquals(512, stats.completeFilesRemoved)
    assertEquals(1, stats.activeSessionsSkipped)
    assertEquals(0, stats.failures)
    assertTrue(stale.none(File::exists))
  }

  @Test
  fun firstInitializeCanFinishWhileMaintenanceIsDeletingAnOldFile() {
    val fixture = createStore()
    val staleDir = File(fixture.root, UUID.randomUUID().toString()).also { assertTrue(it.mkdirs()) }
    val stalePhoto = File(staleDir, "stale.jpg").canonicalFile.apply { writeBytes(byteArrayOf(1)) }
    val deleting = CountDownLatch(1)
    val resumeDeletion = CountDownLatch(1)
    val worker = Executors.newFixedThreadPool(2)
    fixture.store.deleteOverride = { photo ->
      if (photo == stalePhoto) {
        deleting.countDown()
        check(resumeDeletion.await(10, TimeUnit.SECONDS))
      }
      photo.delete()
    }
    try {
      val maintenance = worker.submit<PhotoTempRecoveryStats> { fixture.store.recoverStaleSessions() }
      assertTrue(deleting.await(3, TimeUnit.SECONDS))
      val firstUse = worker.submit<PhotoTempInitializeResult> { fixture.store.initialize() }
      val init = firstUse.get(3, TimeUnit.SECONDS)
      assertTrue(init.created)
      assertTrue(stalePhoto.isFile)
      val current = sessionDir(fixture, init.sessionId)
      assertTrue(File(current, SESSION_LOCK_FILE_NAME).isFile)
      val currentPhoto = File(current, "current.jpg").apply { writeBytes(byteArrayOf(2)) }
      assertEquals(init.sessionId, fixture.store.initialize().sessionId)

      resumeDeletion.countDown()
      assertEquals(1, maintenance.get(3, TimeUnit.SECONDS).staleSessionsRemoved)
      assertFalse(staleDir.exists())
      assertTrue(currentPhoto.isFile)
      assertEquals(1, fixture.store.recoverStaleSessions().activeSessionsSkipped)
    } finally {
      resumeDeletion.countDown()
      worker.shutdown()
      assertTrue(worker.awaitTermination(10, TimeUnit.SECONDS))
    }
  }

  @Test
  fun recoveryRemovesStaleSessionsAndProtectsCurrentAndUnknownEntries() {
    val fixture = createStore()
    val init = fixture.store.initialize()
    val current = sessionDir(fixture, init.sessionId)

    val stale = File(fixture.root, UUID.randomUUID().toString()).also { it.mkdirs() }
    File(stale, "${UUID.randomUUID()}.jpg$PART_SUFFIX").writeBytes(byteArrayOf(1, 2, 3))
    File(stale, "${UUID.randomUUID()}.jpg").writeBytes(byteArrayOf(4, 5, 6, 7))
    File(stale, SESSION_LOCK_FILE_NAME).writeText("orphan")

    val unknown = File(fixture.root, "not-a-uuid").also { it.mkdirs() }
    File(unknown, "keep.txt").writeText("keep")

    val stats = fixture.store.recoverStaleSessions()
    assertEquals(1, stats.staleSessionsRemoved)
    assertEquals(1, stats.partFilesRemoved)
    assertEquals(1, stats.completeFilesRemoved)
    assertEquals(1, stats.unknownEntriesSkipped)
    assertEquals(0, stats.failures)
    assertFalse(stale.exists())
    assertTrue(current.isDirectory)
    assertTrue(File(unknown, "keep.txt").isFile)

    val repeated = fixture.store.recoverStaleSessions()
    assertEquals(0, repeated.staleSessionsRemoved)
    assertEquals(0, repeated.failures)
    assertEquals(1, repeated.unknownEntriesSkipped)
    assertTrue(current.isDirectory)
  }

  @Test
  fun recoverySkipsSessionHeldByAnotherLockThenCleansAfterRelease() {
    val fixture = createStore()
    fixture.store.initialize()
    val locked = File(fixture.root, UUID.randomUUID().toString()).also { it.mkdirs() }
    File(locked, "${UUID.randomUUID()}.jpg").writeBytes(byteArrayOf(1))
    val access = RandomAccessFile(File(locked, SESSION_LOCK_FILE_NAME), "rw")
    val channel: FileChannel = access.channel
    val lock: FileLock? = channel.tryLock()
    assertNotNull(lock)

    try {
      val stats = fixture.store.recoverStaleSessions()
      assertTrue(stats.activeSessionsSkipped >= 2)
      assertEquals(0, stats.staleSessionsRemoved)
      assertTrue(locked.isDirectory)
    } finally {
      runCatching { lock?.release() }
      runCatching { channel.close() }
      runCatching { access.close() }
    }

    val afterRelease = fixture.store.recoverStaleSessions()
    assertEquals(1, afterRelease.staleSessionsRemoved)
    assertFalse(locked.exists())
  }

  @Test
  fun recoveryCountsDeleteFailuresAndKeepsSession() {
    val fixture = createStore()
    fixture.store.initialize()
    val stale = File(fixture.root, UUID.randomUUID().toString()).also { it.mkdirs() }
    File(stale, "keep.jpg").writeBytes(byteArrayOf(1, 2))
    fixture.store.deleteOverride = { file -> if (file.name == "keep.jpg") false else file.delete() }

    val stats = fixture.store.recoverStaleSessions()
    fixture.store.deleteOverride = null

    assertTrue(stats.failures >= 1)
    assertEquals(0, stats.staleSessionsRemoved)
    assertTrue(File(stale, "keep.jpg").isFile)

    val retry = fixture.store.recoverStaleSessions()
    assertEquals(0, retry.failures)
    assertEquals(1, retry.staleSessionsRemoved)
    assertFalse(stale.exists())
  }

  @Test
  fun releaseRejectsTraversalAndUnknownIdsWithoutTouchingFiles() {
    val fixture = createStore()
    fixture.store.initialize()
    val outsider = File(fixture.parent, "outside.jpg").apply { writeBytes(byteArrayOf(1)) }

    for (fileId in listOf("../outside", "../../outside.jpg", "/tmp/outside.jpg", "not-a-uuid")) {
      val result = fixture.store.release(fileId)
      assertFalse(result.deleted)
      assertEquals("invalid_file_id", result.status)
    }
    val unknown = fixture.store.release(UUID.randomUUID().toString())
    assertFalse(unknown.deleted)
    assertEquals("unknown_file_id", unknown.status)
    assertTrue(outsider.isFile)
  }

  @Test
  fun unknownReleaseDoesNotAffectSessionLockOrRecovery() {
    val fixture = createStore()
    val init = fixture.store.initialize()
    val unknown = fixture.store.release(UUID.randomUUID().toString())
    assertFalse(unknown.deleted)
    assertEquals("unknown_file_id", unknown.status)

    val stats = fixture.store.recoverStaleSessions()
    assertTrue(stats.activeSessionsSkipped >= 1)
    assertEquals(0, stats.staleSessionsRemoved)
    assertEquals(0, stats.failures)

    val current = sessionDir(fixture, init.sessionId)
    assertTrue(current.isDirectory)
    assertTrue(File(current, SESSION_LOCK_FILE_NAME).isFile)
    val reused = fixture.store.initialize()
    assertTrue(reused.reused)
    assertEquals(init.sessionId, reused.sessionId)
  }

  @Test
  fun ensureInsideRootRejectsOutsidePaths() {
    val fixture = createStore()
    fixture.store.initialize()
    val cases = listOf(
      File(fixture.root, "../escape.jpg"),
      File("/tmp/escape.jpg"),
      File(fixture.root, "session/../../escape.jpg")
    )
    for (candidate in cases) {
      val rejected = runCatching { fixture.store.ensureInsideRoot(candidate) }.isFailure
      assertTrue("必须拒绝 ${candidate.path}", rejected)
    }
  }

  @Test
  fun computePreviewDimensionsRespectsOrientationCoverCropAndBounds() {
    val spec3x = PhotoTempPreviewSpec(maxShortEdgePx = 840, maxLongEdgePx = 1512, qualityPercent = 80)
    // 4:3 landscape & 3:4 portrait (12MP)
    assertEquals(1120 to 840, computePreviewDimensions(4000, 3000, spec3x))
    assertEquals(840 to 1120, computePreviewDimensions(3000, 4000, spec3x))
    // 16:9 landscape & 9:16 portrait
    assertEquals(1493 to 840, computePreviewDimensions(4000, 2250, spec3x))
    assertEquals(840 to 1493, computePreviewDimensions(2250, 4000, spec3x))
    // 1:1 square
    assertEquals(840 to 840, computePreviewDimensions(3000, 3000, spec3x))
    // 4:1 panorama is capped by maxLongEdgePx
    assertEquals(1512 to 378, computePreviewDimensions(4000, 1000, spec3x))
    assertEquals(378 to 1512, computePreviewDimensions(1000, 4000, spec3x))
    // Already within bounds -> null (reuse original, never upscale)
    assertEquals(null, computePreviewDimensions(600, 450, spec3x))
    assertEquals(null, computePreviewDimensions(840, 1120, spec3x))
    // Invalid dimensions or spec -> null
    assertEquals(null, computePreviewDimensions(0, 3000, spec3x))
    assertEquals(null, computePreviewDimensions(4000, 3000, PhotoTempPreviewSpec(0, 1512)))
  }

  @Test
  fun attachedPreviewFailureKeepsOriginalIntactAndCleansPartFile() {
    val fixture = createStore()
    val init = fixture.store.initialize()
    val dir = sessionDir(fixture, init.sessionId)
    fixture.store.previewWriteFaultHook = { throw IllegalStateException("injected preview fault") }

    val outcome = fixture.store.saveSyntheticForJvmTest(
      width = 4000,
      height = 3000,
      qualityPercent = 100,
      originalBytes = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0x01, 0x02),
      preview = PhotoTempPreviewSpec(840, 1512, 80)
    )
    assertTrue("预览失败不得导致原图保存失败，实际 $outcome", outcome is PhotoTempSaveOutcome.Success)
    val saved = (outcome as PhotoTempSaveOutcome.Success).value
    assertEquals(4000, saved.width)
    assertEquals(3000, saved.height)
    assertEquals(null, saved.preview)
    val files = dir.listFiles()?.map { it.name }?.sorted() ?: emptyList<String>()
    assertEquals(listOf("${saved.fileId}.jpg", SESSION_LOCK_FILE_NAME), files)

    assertTrue(fixture.store.release(saved.fileId).deleted)
    assertEquals(listOf(SESSION_LOCK_FILE_NAME), dir.listFiles()?.map { it.name }?.sorted() ?: emptyList<String>())
  }

  @Test
  fun previewPartDeleteFailureRemainsOwnedUntilReleaseDeletesEveryFile() {
    val fixture = createStore()
    val init = fixture.store.initialize()
    val dir = sessionDir(fixture, init.sessionId)
    val originalPayload = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0x31, 0x32, 0xFF.toByte(), 0xD9.toByte())
    fixture.store.previewWriteFaultHook = { throw IOException("injected preview write failure") }
    fixture.store.deleteOverride = { file ->
      if (file.name.endsWith("$PREVIEW_SUFFIX$PART_SUFFIX")) false else file.delete()
    }

    val outcome = fixture.store.saveSyntheticForJvmTest(
      width = 4000,
      height = 3000,
      qualityPercent = 100,
      originalBytes = originalPayload,
      preview = PhotoTempPreviewSpec(840, 1512, 80)
    )
    assertTrue("预览写盘失败仍应返回可读原图，实际 $outcome", outcome is PhotoTempSaveOutcome.Success)
    val saved = (outcome as PhotoTempSaveOutcome.Success).value
    val originalFile = File(dir, "${saved.fileId}.jpg")
    val previewPartFile = File(dir, "${saved.fileId}$PREVIEW_SUFFIX$PART_SUFFIX")
    assertEquals(null, saved.preview)
    assertTrue(originalFile.readBytes().contentEquals(originalPayload))
    assertTrue("首次删除失败必须留下待重试的预览 .part", previewPartFile.isFile)

    // 释放期间故障仍在：不得误报成功，也不得丢掉同一 fileId 的重试所有权。
    fixture.store.deleteOverride = { false }
    val failed = fixture.store.release(saved.fileId)
    assertFalse(failed.deleted)
    assertEquals("delete_failed", failed.status)
    assertTrue(originalFile.isFile)
    assertTrue(previewPartFile.isFile)

    // 恢复删除能力后，同一 fileId 必须清掉原图和残留 .part，才允许报告 released。
    fixture.store.deleteOverride = null
    val released = fixture.store.release(saved.fileId)
    assertTrue(released.deleted)
    assertEquals("released", released.status)
    assertFalse(originalFile.exists())
    assertFalse(previewPartFile.exists())
    assertEquals(listOf(SESSION_LOCK_FILE_NAME), dir.listFiles()?.map { it.name }?.sorted() ?: emptyList<String>())

    val idempotent = fixture.store.release(saved.fileId)
    assertTrue(idempotent.deleted)
    assertEquals("already_absent", idempotent.status)
    assertEquals(listOf(SESSION_LOCK_FILE_NAME), dir.listFiles()?.map { it.name }?.sorted() ?: emptyList<String>())
  }

  @Test
  fun releaseDeletesBothOriginalAndAttachedPreviewAndRetriesPartialFailure() {
    val fixture = createStore()
    val init = fixture.store.initialize()
    val dir = sessionDir(fixture, init.sessionId)

    val outcome = fixture.store.saveSyntheticForJvmTest(
      width = 4000,
      height = 3000,
      qualityPercent = 100,
      originalBytes = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0x10, 0x20),
      preview = PhotoTempPreviewSpec(840, 1512, 80)
    ) as PhotoTempSaveOutcome.Success
    val saved = outcome.value
    val preview = saved.preview
    assertNotNull(preview)
    assertEquals(1120, preview!!.width)
    assertEquals(840, preview.height)
    val origFile = File(dir, "${saved.fileId}.jpg")
    val previewFile = File(dir, "${saved.fileId}$PREVIEW_SUFFIX")
    assertTrue(origFile.isFile)
    assertTrue(previewFile.isFile)

    // Inject preview delete failure only: original gets deleted, preview remains, release must return delete_failed
    fixture.store.deleteOverride = { file -> if (file.name.endsWith(PREVIEW_SUFFIX)) false else file.delete() }
    val failed = fixture.store.release(saved.fileId)
    assertFalse(failed.deleted)
    assertEquals("delete_failed", failed.status)
    assertFalse(origFile.exists())
    assertTrue(previewFile.isFile)

    // Clear fault and retry release: deletes remaining preview and transitions to released / already_absent
    fixture.store.deleteOverride = null
    val retried = fixture.store.release(saved.fileId)
    assertTrue(retried.deleted)
    assertEquals("released", retried.status)
    assertFalse(previewFile.exists())

    val idempotent = fixture.store.release(saved.fileId)
    assertTrue(idempotent.deleted)
    assertEquals("already_absent", idempotent.status)
  }

  @Test
  fun recoveryCleansStalePreviewAndPreviewPartFiles() {
    val fixture = createStore()
    fixture.store.initialize()
    val stale = File(fixture.root, UUID.randomUUID().toString()).also { it.mkdirs() }
    val id = UUID.randomUUID().toString()
    File(stale, "$id.jpg").writeBytes(byteArrayOf(1, 2))
    File(stale, "$id$PREVIEW_SUFFIX").writeBytes(byteArrayOf(3, 4))
    File(stale, "$id$PREVIEW_SUFFIX$PART_SUFFIX").writeBytes(byteArrayOf(5))
    File(stale, SESSION_LOCK_FILE_NAME).writeText("orphan")

    val stats = fixture.store.recoverStaleSessions()
    assertEquals(1, stats.staleSessionsRemoved)
    assertEquals(1, stats.partFilesRemoved)
    assertEquals(2, stats.completeFilesRemoved)
    assertEquals(0, stats.failures)
    assertFalse(stale.exists())
  }

  @Test
  fun promoteKeepsPreviewRetryableWhenPreviewDeleteFails() {
    val fixture = createStore()
    val init = fixture.store.initialize()
    val dir = sessionDir(fixture, init.sessionId)
    val filesDir = File(fixture.parent, "formal-root").also { it.mkdirs() }
    val originalPayload = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0x41, 0x42, 0xFF.toByte(), 0xD9.toByte())

    fixture.store.formalMoveOverride = { src, dst ->
      if (!src.renameTo(dst)) throw PhotoTempException("E_PHOTO_MOVE", "synthetic move failed")
    }
    val outcome = fixture.store.saveSyntheticForJvmTest(
      width = 4000,
      height = 3000,
      qualityPercent = 100,
      originalBytes = originalPayload,
      preview = PhotoTempPreviewSpec(840, 1512, 80)
    ) as PhotoTempSaveOutcome.Success
    val saved = outcome.value
    assertNotNull(saved.preview)
    val previewFile = File(dir, "${saved.fileId}$PREVIEW_SUFFIX")
    assertTrue(previewFile.isFile)

    // 单独让 .preview.jpg 删除失败
    fixture.store.deleteOverride = { file -> if (file.name.endsWith(PREVIEW_SUFFIX)) false else file.delete() }
    fixture.store.promoteJpeg(saved.fileId, filesDir, "promoted-photo.jpg")

    // 原图已晋升到正式目录且可读；临时预览仍留在活动会话目录
    val formalFile = File(filesDir, "photos/promoted-photo.jpg")
    assertTrue(formalFile.isFile)
    assertTrue(formalFile.readBytes().contentEquals(originalPayload))
    assertFalse(File(dir, "${saved.fileId}.jpg").exists())
    assertTrue(previewFile.isFile)

    // 保持删除故障再调用 release(fileId)：应返回 delete_failed 并保留重试状态
    val failedRelease = fixture.store.release(saved.fileId)
    assertFalse(failedRelease.deleted)
    assertEquals("delete_failed", failedRelease.status)
    assertTrue(previewFile.isFile)
    assertTrue(formalFile.isFile)

    // 解除删除故障后再次释放：应删除预览且保留正式照片
    fixture.store.deleteOverride = null
    val retriedRelease = fixture.store.release(saved.fileId)
    assertTrue(retriedRelease.deleted)
    assertEquals("released", retriedRelease.status)
    assertFalse(previewFile.exists())
    assertTrue(formalFile.isFile)
    assertTrue(formalFile.readBytes().contentEquals(originalPayload))

    // 再释放一次应幂等返回 already_absent
    val idempotent = fixture.store.release(saved.fileId)
    assertTrue(idempotent.deleted)
    assertEquals("already_absent", idempotent.status)
    assertTrue(formalFile.isFile)
  }

  @Test
  fun closeDuringPreviewWriteReturnsSessionClosedAndCleansSessionFiles() {
    val fileId = UUID.randomUUID().toString()
    val parent = File(System.getProperty("java.io.tmpdir"), "photo-temp-jvm-${UUID.randomUUID()}").also { it.mkdirs() }
    val store = PhotoTempStore(parent, fileIdFactory = { fileId })
    parents += parent
    stores += store

    val init = store.initialize()
    val dir = File(File(parent, ROOT_DIR_NAME), init.sessionId)
    val originalFile = File(dir, "$fileId.jpg")
    val previewFile = File(dir, "$fileId$PREVIEW_SUFFIX")
    val previewPartFile = File(dir, "$fileId$PREVIEW_SUFFIX$PART_SUFFIX")
    val originalPayload = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0x51, 0x52, 0xFF.toByte(), 0xD9.toByte())

    val enteredPreviewWrite = CountDownLatch(1)
    val allowPreviewFinish = CountDownLatch(1)
    val hookWindowError = AtomicReference<Throwable?>(null)
    val executor = Executors.newSingleThreadExecutor()

    store.previewWriteFaultHook = { part ->
      try {
        assertEquals(previewPartFile.canonicalPath, part.canonicalPath)
        assertTrue("触发预览写入钩子时原图应已发布", originalFile.isFile)
        assertTrue("触发预览写入钩子时预览 .part 应已写入", part.isFile && part.length() > 0L)
        assertFalse("触发预览写入钩子时预览尚未发布", previewFile.exists())
      } catch (error: Throwable) {
        hookWindowError.set(error)
      }
      enteredPreviewWrite.countDown()
      if (!allowPreviewFinish.await(10, TimeUnit.SECONDS)) {
        throw IllegalStateException("timed out waiting for close() during preview write")
      }
    }

    try {
      val saving = executor.submit(Callable {
        store.saveSyntheticForJvmTest(
          width = 4000,
          height = 3000,
          qualityPercent = 100,
          originalBytes = originalPayload,
          preview = PhotoTempPreviewSpec(840, 1512, 80)
        )
      })

      assertTrue("必须进入预览 .part 写入窗口", enteredPreviewWrite.await(5, TimeUnit.SECONDS))
      hookWindowError.get()?.let { throw it }

      // 在原图已发布、预览 .part 已写入且预览尚未发布的窗口关闭原生会话
      store.close()
      allowPreviewFinish.countDown()

      val outcome = saving.get(5, TimeUnit.SECONDS)
      val returnedOriginalExists = (outcome as? PhotoTempSaveOutcome.Success)
        ?.let { File(URI.create(it.value.uri)).exists() }
      assertTrue(
        "预览写入期间会话销毁必须返回 Failure 而非 Success；实际=$outcome, returnedOriginalExists=$returnedOriginalExists",
        outcome is PhotoTempSaveOutcome.Failure
      )
      assertEquals("E_SESSION_CLOSED", (outcome as PhotoTempSaveOutcome.Failure).code)
      assertFalse("会话清理应回收原图", originalFile.exists())
      assertFalse("会话清理应回收预览", previewFile.exists())
      assertFalse("会话清理应回收预览 .part", previewPartFile.exists())
      assertFalse("会话清理应移除会话目录", dir.exists())
    } finally {
      store.previewWriteFaultHook = null
      allowPreviewFinish.countDown()
      executor.shutdownNow()
    }
  }

  @Test
  fun previewScalingOrWriteFailureWithActiveSessionStillReturnsReadableOriginal() {
    val fixture = createStore()
    val init = fixture.store.initialize()
    val dir = sessionDir(fixture, init.sessionId)
    val originalPayload = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0x61, 0x62, 0xFF.toByte(), 0xD9.toByte())
    val spec = PhotoTempPreviewSpec(840, 1512, 80)

    // 1. 缩放/生成阶段故障（如 OOM），会话仍有效：应继续返回可读原图，无 preview
    val scalingFaultOutcome = fixture.store.saveSyntheticForJvmTest(
      width = 4000,
      height = 3000,
      qualityPercent = 100,
      originalBytes = originalPayload,
      preview = spec,
      previewBytesFactory = { _, _ -> throw OutOfMemoryError("synthetic preview scaling OOM") }
    )
    assertTrue("缩放故障且会话有效应返回 Success，实际 $scalingFaultOutcome", scalingFaultOutcome is PhotoTempSaveOutcome.Success)
    val scalingSaved = (scalingFaultOutcome as PhotoTempSaveOutcome.Success).value
    assertEquals(null, scalingSaved.preview)
    val scalingOriginal = File(URI.create(scalingSaved.uri))
    assertTrue(scalingOriginal.isFile)
    assertTrue(scalingOriginal.readBytes().contentEquals(originalPayload))
    assertFalse(File(dir, "${scalingSaved.fileId}$PREVIEW_SUFFIX").exists())
    assertFalse(File(dir, "${scalingSaved.fileId}$PREVIEW_SUFFIX$PART_SUFFIX").exists())

    // 2. 预览写盘阶段故障（如 IOException），会话仍有效：应继续返回可读原图，无 preview
    fixture.store.previewWriteFaultHook = { throw IOException("injected preview disk write failure") }
    val writeFaultOutcome = try {
      fixture.store.saveSyntheticForJvmTest(
        width = 4000,
        height = 3000,
        qualityPercent = 100,
        originalBytes = originalPayload,
        preview = spec
      )
    } finally {
      fixture.store.previewWriteFaultHook = null
    }
    assertTrue("写盘故障且会话有效应返回 Success，实际 $writeFaultOutcome", writeFaultOutcome is PhotoTempSaveOutcome.Success)
    val writeSaved = (writeFaultOutcome as PhotoTempSaveOutcome.Success).value
    assertEquals(null, writeSaved.preview)
    val writeOriginal = File(URI.create(writeSaved.uri))
    assertTrue(writeOriginal.isFile)
    assertTrue(writeOriginal.readBytes().contentEquals(originalPayload))
    assertFalse(File(dir, "${writeSaved.fileId}$PREVIEW_SUFFIX").exists())
    assertFalse(File(dir, "${writeSaved.fileId}$PREVIEW_SUFFIX$PART_SUFFIX").exists())

    assertTrue(fixture.store.release(scalingSaved.fileId).deleted)
    assertTrue(fixture.store.release(writeSaved.fileId).deleted)
    assertEquals(listOf(SESSION_LOCK_FILE_NAME), dir.listFiles()?.map { it.name }?.sorted() ?: emptyList<String>())
  }
}
