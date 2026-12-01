package expo.modules.phototemp

import android.app.Activity
import android.content.ClipData
import android.content.Intent
import androidx.core.content.FileProvider
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.net.Uri
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.nio.channels.FileChannel
import java.nio.channels.FileLock
import java.util.UUID
import java.util.concurrent.Callable
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

@RunWith(AndroidJUnit4::class)
class PhotoTempStoreTest {
  private val context = InstrumentationRegistry.getInstrumentation().targetContext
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

  private fun createStore(
    logger: PhotoTempLogger = NoopPhotoTempLogger,
    fileIdFactory: () -> String = { UUID.randomUUID().toString() }
  ): Fixture {
    val parent = File(context.cacheDir, "photo-temp-tests/${UUID.randomUUID()}").also { it.mkdirs() }
    val store = PhotoTempStore(parent, fileIdFactory = fileIdFactory, logger = logger)
    parents += parent
    stores += store
    return Fixture(parent, File(parent, ROOT_DIR_NAME), store)
  }

  private fun sessionDir(fixture: Fixture, init: PhotoTempInitializeResult): File =
    File(fixture.root, init.sessionId)

  private fun visibleFiles(dir: File): List<String> =
    dir.listFiles()?.map { it.name }?.sorted() ?: emptyList()

  private fun createBitmap(width: Int = 80, height: Int = 60): Bitmap {
    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    canvas.drawColor(Color.rgb(28, 96, 160))
    val paint = Paint()
    for (x in 0 until width) {
      paint.color = Color.rgb(x % 256, (x * 3) % 256, (x * 7) % 256)
      canvas.drawLine(x.toFloat(), 0f, x.toFloat(), height.toFloat(), paint)
    }
    return bitmap
  }

  private fun jpegStart(file: File): ByteArray = file.readBytes().copyOfRange(0, 3)

  private fun assertJpeg(file: File) {
    assertArrayEquals(
      "文件必须是 JPEG（SOI + marker）",
      byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte()),
      jpegStart(file)
    )
  }

  private fun decodeBounds(file: File): BitmapFactory.Options {
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.absolutePath, options)
    return options
  }

  @Test
  fun pickerContractPreservesResultOrderAndEnforcesFallbackLimit() {
    val selected = List(3) { Uri.parse("content://fixtures/$it") }
    val clip = ClipData.newRawUri("selected", selected[1])
    clip.addItem(ClipData.Item(selected[0]))
    clip.addItem(ClipData.Item(selected[2]))
    val intent = Intent().apply { clipData = clip }
    val multi = PhotoPickerContract(2)
    assertEquals(listOf(selected[1], selected[0]), multi.parseResult(Activity.RESULT_OK, intent))
    assertEquals(listOf(selected[2]), PhotoPickerContract(1).parseResult(Activity.RESULT_OK, Intent().setData(selected[2])))
    assertTrue(multi.parseResult(Activity.RESULT_CANCELED, intent).isEmpty())
  }

  @Test
  fun importsContentBytesAndRejectsMismatchedUnreadableAndOversizedFiles() {
    val fixture = createStore()
    val init = fixture.store.initialize()
    fun uri(file: File) = FileProvider.getUriForFile(context, context.packageName + ".photo-fixtures", file)
    val jpeg = File(fixture.parent, "source.jpg")
    val bitmap = createBitmap()
    try {
      jpeg.outputStream().use { assertTrue(bitmap.compress(Bitmap.CompressFormat.JPEG, 95, it)) }
    } finally { bitmap.recycle() }

    val result = fixture.store.importImage(context.contentResolver, uri(jpeg)) as PhotoTempSaveOutcome.Success
    val saved = File(Uri.parse(result.value.uri).path!!)
    assertArrayEquals(jpeg.readBytes(), saved.readBytes())
    assertEquals(80, decodeBounds(saved).outWidth)
    assertTrue(fixture.store.release(result.value.fileId).deleted)

    val wrongType = File(fixture.parent, "wrong.png")
    jpeg.copyTo(wrongType)
    val oversized = File(fixture.parent, "oversized.jpg")
    RandomAccessFile(oversized, "rw").use { it.setLength(40L * 1024 * 1024 + 1) }
    assertEquals("E_IMAGE_FORMAT", (fixture.store.importImage(context.contentResolver, uri(wrongType)) as PhotoTempSaveOutcome.Failure).code)
    assertEquals("E_IMAGE_TOO_LARGE", (fixture.store.importImage(context.contentResolver, uri(oversized)) as PhotoTempSaveOutcome.Failure).code)
    assertTrue(fixture.store.importImage(context.contentResolver, uri(File(fixture.parent, "missing.jpg"))) is PhotoTempSaveOutcome.Failure)
    assertEquals(listOf(SESSION_LOCK_FILE_NAME), visibleFiles(sessionDir(fixture, init)))
  }

  @Test
  fun promotedJpegSurvivesReleaseAndSessionRecovery() {
    val fixture = createStore()
    fixture.store.initialize()
    val bitmap = createBitmap(120, 70)
    val result = try {
      fixture.store.save(bitmap, 85) as PhotoTempSaveOutcome.Success
    } finally { bitmap.recycle() }
    fixture.store.promoteJpeg(result.value.fileId, fixture.parent, "owned-id.thumb.jpg")
    assertEquals("already_absent", fixture.store.release(result.value.fileId).status)
    fixture.store.shutdownForTests()
    fixture.store.recoverStaleSessions()

    val formal = File(fixture.parent, "photos/owned-id.thumb.jpg")
    val decoded = BitmapFactory.decodeFile(formal.path)
    assertNotNull(decoded)
    try {
      assertEquals(120, decoded.width)
      assertEquals(70, decoded.height)
    } finally { decoded.recycle() }
  }

  @Test
  fun initialize_createsOnlyOwnSessionDirectory() {
    val fixture = createStore()
    val init = fixture.store.initialize()

    assertTrue(init.created)
    assertFalse(init.reused)
    assertTrue(UUID_PATTERN.matches(init.sessionId))
    assertTrue(fixture.root.isDirectory)
    assertTrue(sessionDir(fixture, init).isDirectory)
    assertEquals(fixture.root.canonicalPath, sessionDir(fixture, init).parentFile!!.canonicalPath)
    assertTrue(File(sessionDir(fixture, init), SESSION_LOCK_FILE_NAME).isFile)

    val second = fixture.store.initialize()
    assertFalse(second.created)
    assertTrue(second.reused)
    assertEquals(init.sessionId, second.sessionId)
    assertEquals(PhotoTempRecoveryStats(), second.recovery)
  }

  @Test
  fun save_writesDecodableJpegWithMatchingDimensions() {
    val fixture = createStore()
    val init = fixture.store.initialize()
    val bitmap = createBitmap(80, 60)
    try {
      val outcome = fixture.store.save(bitmap, 100)
      assertTrue("保存应成功，实际 $outcome", outcome is PhotoTempSaveOutcome.Success)
      val result = (outcome as PhotoTempSaveOutcome.Success).value
      assertEquals(80, result.width)
      assertEquals(60, result.height)
      assertEquals(init.sessionId, result.sessionId)
      assertTrue(result.uri.startsWith("file://"))
      val file = File(requireNotNull(Uri.parse(result.uri).path))
      assertTrue(file.isFile)
      assertEquals(sessionDir(fixture, init).canonicalPath, file.parentFile!!.canonicalPath)
      assertEquals(file.length(), result.byteSize)
      assertJpeg(file)
      val bounds = decodeBounds(file)
      assertEquals(80, bounds.outWidth)
      assertEquals(60, bounds.outHeight)
      assertNotNull(BitmapFactory.decodeFile(file.absolutePath))

      val files = visibleFiles(sessionDir(fixture, init))
      assertTrue(files.none { it.endsWith(PART_SUFFIX) })
      assertEquals(1, files.count { it.endsWith(PHOTO_SUFFIX) })
      println("[photo-temp-test] save file=${file.name} width=${result.width} height=${result.height} bytes=${result.byteSize} quality=${result.qualityPercent}")
    } finally {
      bitmap.recycle()
    }
  }

  @Test
  fun save_partFileIsRenamedToPublishedFile() {
    val fixture = createStore()
    val init = fixture.store.initialize()
    val bitmap = createBitmap()
    try {
      val outcome = fixture.store.save(bitmap, 100)
      assertTrue(outcome is PhotoTempSaveOutcome.Success)
      val files = visibleFiles(sessionDir(fixture, init))
      assertEquals(listOf("${(outcome as PhotoTempSaveOutcome.Success).value.fileId}.jpg", SESSION_LOCK_FILE_NAME), files)
    } finally {
      bitmap.recycle()
    }
  }

  @Test
  fun jpegQualityPreservesDimensionsAndFormat() {
    val fixture = createStore()
    fixture.store.initialize()
    val bitmap = createBitmap(120, 90)
    try {
      val highOutcome = fixture.store.save(bitmap, 100) as PhotoTempSaveOutcome.Success
      val lowOutcome = fixture.store.save(bitmap, 50) as PhotoTempSaveOutcome.Success
      val high = File(Uri.parse(highOutcome.value.uri).path!!)
      val low = File(Uri.parse(lowOutcome.value.uri).path!!)
      assertJpeg(high)
      assertJpeg(low)
      assertEquals(120, decodeBounds(high).outWidth)
      assertEquals(90, decodeBounds(low).outHeight)
      assertTrue(
        "quality 50 文件应不大于 quality 100：50=${low.length()} 100=${high.length()}",
        low.length() <= high.length()
      )
      assertEquals(100, highOutcome.value.qualityPercent)
      assertEquals(50, lowOutcome.value.qualityPercent)
      println("[photo-temp-test] quality=100 bytes=${high.length()} quality=50 bytes=${low.length()} width=${highOutcome.value.width} height=${highOutcome.value.height}")
      assertTrue(fixture.store.release(highOutcome.value.fileId).deleted)
      assertTrue(fixture.store.release(lowOutcome.value.fileId).deleted)
    } finally {
      bitmap.recycle()
    }
  }

  @Test
  fun writeFailureCleansPartAndNeverPublishesFormalFile() {
    val fixedId = UUID.randomUUID().toString()
    val fixture = createStore(fileIdFactory = { fixedId })
    val init = fixture.store.initialize()
    val bitmap = createBitmap()
    fixture.store.writeFaultHook = { throw IllegalStateException("injected mid-write failure") }
    try {
      val outcome = fixture.store.save(bitmap, 100)
      assertTrue(outcome is PhotoTempSaveOutcome.Failure)
      assertEquals("E_WRITE_UNEXPECTED", (outcome as PhotoTempSaveOutcome.Failure).code)
      assertEquals(listOf(SESSION_LOCK_FILE_NAME), visibleFiles(sessionDir(fixture, init)))

      fixture.store.writeFaultHook = null
      val retry = fixture.store.save(bitmap, 100)
      assertTrue("失败后必须释放 fileId 预留，实际 $retry", retry is PhotoTempSaveOutcome.Success)
      assertEquals(listOf("$fixedId.jpg", SESSION_LOCK_FILE_NAME), visibleFiles(sessionDir(fixture, init)))
    } finally {
      bitmap.recycle()
    }
  }

  @Test
  fun renameFailureReturnsFailureAndCleansPartFile() {
    val fixture = createStore()
    val init = fixture.store.initialize()
    val bitmap = createBitmap()
    fixture.store.renameOverride = { _, _ -> false }
    try {
      val outcome = fixture.store.save(bitmap, 100)
      assertTrue(outcome is PhotoTempSaveOutcome.Failure)
      assertEquals("E_RENAME_FAILED", (outcome as PhotoTempSaveOutcome.Failure).code)
      assertEquals(listOf(SESSION_LOCK_FILE_NAME), visibleFiles(sessionDir(fixture, init)))
    } finally {
      bitmap.recycle()
    }
  }

  @Test
  fun fileIdCollisionNeverOverwritesExistingFile() {
    val fixedId = UUID.randomUUID().toString()
    val fixture = createStore(fileIdFactory = { fixedId })
    val init = fixture.store.initialize()
    val target = File(sessionDir(fixture, init), "$fixedId.jpg")
    val original = byteArrayOf(1, 2, 3, 4)
    target.writeBytes(original)
    val bitmap = createBitmap()
    try {
      val outcome = fixture.store.save(bitmap, 100)
      assertTrue(outcome is PhotoTempSaveOutcome.Failure)
      assertEquals("E_FILE_ID_COLLISION", (outcome as PhotoTempSaveOutcome.Failure).code)
      assertArrayEquals(original, target.readBytes())
    } finally {
      bitmap.recycle()
    }
  }

  @Test
  fun slowSaveDoesNotBlockReleaseOrPromoteOfOtherFiles() {
    val fixture = createStore()
    fixture.store.initialize()
    val releaseBitmap = createBitmap()
    val promoteBitmap = createBitmap()
    val slowBitmap = createBitmap()
    val enteredSlowWrite = CountDownLatch(1)
    val finishSlowWrite = CountDownLatch(1)
    val executor = Executors.newFixedThreadPool(3)
    try {
      val released = fixture.store.save(releaseBitmap, 100) as PhotoTempSaveOutcome.Success
      val promoted = fixture.store.save(promoteBitmap, 100) as PhotoTempSaveOutcome.Success
      val releasedFile = File(Uri.parse(released.value.uri).path!!)
      fixture.store.beforeCreateHook = {
        enteredSlowWrite.countDown()
        if (!finishSlowWrite.await(10, TimeUnit.SECONDS)) {
          throw IllegalStateException("timed out waiting to finish slow save")
        }
      }

      val slowSave = executor.submit(Callable { fixture.store.save(slowBitmap, 100) })
      assertTrue("必须进入慢保存窗口", enteredSlowWrite.await(5, TimeUnit.SECONDS))
      val release = executor.submit(Callable { fixture.store.release(released.value.fileId) })
      val promote = executor.submit(Callable {
        fixture.store.promoteJpeg(promoted.value.fileId, fixture.parent, "promoted-during-save.jpg")
        true
      })

      val releaseOutcome = release.get(5, TimeUnit.SECONDS)
      assertTrue("release 不得等待另一个慢保存", releaseOutcome.deleted)
      assertEquals("released", releaseOutcome.status)
      assertTrue("promote 不得等待另一个慢保存", promote.get(5, TimeUnit.SECONDS))
      assertFalse(releasedFile.exists())
      assertTrue(File(fixture.parent, "photos/promoted-during-save.jpg").isFile)
      assertFalse(slowSave.isDone)

      finishSlowWrite.countDown()
      val slowOutcome = slowSave.get(5, TimeUnit.SECONDS)
      assertTrue("慢保存本身仍应成功，实际 $slowOutcome", slowOutcome is PhotoTempSaveOutcome.Success)
    } finally {
      fixture.store.beforeCreateHook = null
      finishSlowWrite.countDown()
      executor.shutdownNow()
      releaseBitmap.recycle()
      promoteBitmap.recycle()
      slowBitmap.recycle()
    }
  }

  @Test
  fun concurrentSameFileIdRejectsSecondWriterWithoutOverwriting() {
    val fixedId = UUID.randomUUID().toString()
    val fixture = createStore(fileIdFactory = { fixedId })
    val init = fixture.store.initialize()
    val firstBitmap = createBitmap(80, 60)
    val secondBitmap = createBitmap(31, 17)
    val enteredFirstWrite = CountDownLatch(1)
    val finishFirstWrite = CountDownLatch(1)
    val executor = Executors.newFixedThreadPool(2)
    try {
      fixture.store.beforeCreateHook = {
        enteredFirstWrite.countDown()
        if (!finishFirstWrite.await(10, TimeUnit.SECONDS)) {
          throw IllegalStateException("timed out waiting to finish first save")
        }
      }
      val firstSave = executor.submit(Callable { fixture.store.save(firstBitmap, 100) })
      assertTrue("第一个写入必须持有 fileId 预留", enteredFirstWrite.await(5, TimeUnit.SECONDS))
      val secondSave = executor.submit(Callable { fixture.store.save(secondBitmap, 100) })

      val secondOutcome = secondSave.get(5, TimeUnit.SECONDS)
      assertTrue("同 ID 并发写入必须立即拒绝，实际 $secondOutcome", secondOutcome is PhotoTempSaveOutcome.Failure)
      assertEquals("E_FILE_ID_COLLISION", (secondOutcome as PhotoTempSaveOutcome.Failure).code)
      assertFalse(firstSave.isDone)

      finishFirstWrite.countDown()
      val firstOutcome = firstSave.get(5, TimeUnit.SECONDS)
      assertTrue("第一个写入必须成功，实际 $firstOutcome", firstOutcome is PhotoTempSaveOutcome.Success)
      val saved = (firstOutcome as PhotoTempSaveOutcome.Success).value
      assertEquals(fixedId, saved.fileId)
      val file = File(Uri.parse(saved.uri).path!!)
      assertEquals(80, decodeBounds(file).outWidth)
      assertEquals(60, decodeBounds(file).outHeight)
      assertEquals(listOf("$fixedId.jpg", SESSION_LOCK_FILE_NAME), visibleFiles(sessionDir(fixture, init)))
    } finally {
      fixture.store.beforeCreateHook = null
      finishFirstWrite.countDown()
      executor.shutdownNow()
      firstBitmap.recycle()
      secondBitmap.recycle()
    }
  }

  @Test
  fun sessionShutdownDuringSlowSavePreventsPublicationAndCleansPart() {
    val fixture = createStore()
    val init = fixture.store.initialize()
    val bitmap = createBitmap()
    val enteredSlowWrite = CountDownLatch(1)
    val finishSlowWrite = CountDownLatch(1)
    val executor = Executors.newFixedThreadPool(2)
    try {
      fixture.store.writeFaultHook = {
        enteredSlowWrite.countDown()
        if (!finishSlowWrite.await(10, TimeUnit.SECONDS)) {
          throw IllegalStateException("timed out waiting to invalidate session")
        }
      }
      val saving = executor.submit(Callable { fixture.store.save(bitmap, 100) })
      assertTrue("必须进入 .part 写入窗口", enteredSlowWrite.await(5, TimeUnit.SECONDS))
      val shutdown = executor.submit(Callable {
        fixture.store.shutdownForTests()
        true
      })
      assertTrue("session 切换不得等待慢保存", shutdown.get(5, TimeUnit.SECONDS))

      finishSlowWrite.countDown()
      val outcome = saving.get(5, TimeUnit.SECONDS)
      assertTrue("失效 session 不得发布文件，实际 $outcome", outcome is PhotoTempSaveOutcome.Failure)
      assertEquals("E_SESSION_CHANGED", (outcome as PhotoTempSaveOutcome.Failure).code)
      assertEquals(listOf(SESSION_LOCK_FILE_NAME), visibleFiles(sessionDir(fixture, init)))

      val next = fixture.store.initialize()
      assertTrue(next.created)
      assertFalse(next.reused)
      assertTrue(sessionDir(fixture, init).isDirectory)
      assertEquals(1, fixture.store.recoverStaleSessions().staleSessionsRemoved)
      assertFalse(sessionDir(fixture, init).exists())
      assertTrue(sessionDir(fixture, next).isDirectory)
    } finally {
      fixture.store.writeFaultHook = null
      finishSlowWrite.countDown()
      executor.shutdownNow()
      bitmap.recycle()
    }
  }

  @Test
  fun releaseDeletesOnlyManagedFileAndIsIdempotent() {
    val fixture = createStore()
    val init = fixture.store.initialize()
    val first = createBitmap(60, 40)
    val second = createBitmap(50, 30)
    try {
      val firstOutcome = fixture.store.save(first, 100) as PhotoTempSaveOutcome.Success
      val secondOutcome = fixture.store.save(second, 100) as PhotoTempSaveOutcome.Success
      val firstFile = File(Uri.parse(firstOutcome.value.uri).path!!)
      val secondFile = File(Uri.parse(secondOutcome.value.uri).path!!)
      assertTrue(firstFile.isFile)
      assertTrue(secondFile.isFile)

      val released = fixture.store.release(firstOutcome.value.fileId)
      assertTrue(released.deleted)
      assertEquals("released", released.status)
      assertFalse(firstFile.exists())
      assertTrue(secondFile.isFile)

      val repeat = fixture.store.release(firstOutcome.value.fileId)
      assertTrue(repeat.deleted)
      assertEquals("already_absent", repeat.status)

      val third = fixture.store.release(firstOutcome.value.fileId)
      assertTrue(third.deleted)
      assertEquals("already_absent", third.status)
      assertTrue("重复释放不得影响其他文件", secondFile.isFile)

      val unknown = fixture.store.release(UUID.randomUUID().toString())
      assertFalse(unknown.deleted)
      assertEquals("unknown_file_id", unknown.status)

      val unmanaged = File(sessionDir(fixture, init), "${UUID.randomUUID()}.jpg").apply { writeBytes(byteArrayOf(9)) }
      val unmanagedRelease = fixture.store.release(unmanaged.nameWithoutExtension)
      assertFalse(unmanagedRelease.deleted)
      assertEquals("unknown_file_id", unmanagedRelease.status)
      assertTrue(unmanaged.isFile)
    } finally {
      first.recycle()
      second.recycle()
    }
  }

  @Test
  fun releaseRejectsPathTraversalAndCrossDirectoryIds() {
    val fixture = createStore()
    fixture.store.initialize()
    val outsider = File(fixture.parent, "outside-target.jpg").apply { writeBytes(byteArrayOf(7, 8)) }
    val parentLike = File(fixture.parent, "other-store").apply { mkdirs() }
    assertTrue(outsider.isFile)

    for (fileId in listOf(
      "../../outside-target",
      "../outside-target.jpg",
      "/data/data/external.jpg",
      "${UUID.randomUUID()}/../../outside-target",
      "%2e%2e%2foutside-target"
    )) {
      val outcome = fixture.store.release(fileId)
      assertFalse("必须拒绝：$fileId", outcome.deleted)
      assertEquals("invalid_file_id", outcome.status)
    }
    assertTrue(outsider.isFile)
    assertTrue(parentLike.isDirectory)
  }

  @Test
  fun releaseManagedFileThatDisappearedIsIdempotent() {
    val fixture = createStore()
    fixture.store.initialize()
    val bitmap = createBitmap()
    try {
      val outcome = fixture.store.save(bitmap, 100) as PhotoTempSaveOutcome.Success
      val file = File(Uri.parse(outcome.value.uri).path!!)
      assertTrue(file.delete())

      val first = fixture.store.release(outcome.value.fileId)
      assertTrue(first.deleted)
      assertEquals("already_absent", first.status)

      val repeat = fixture.store.release(outcome.value.fileId)
      assertTrue(repeat.deleted)
      assertEquals("already_absent", repeat.status)

      val unknown = fixture.store.release(UUID.randomUUID().toString())
      assertFalse(unknown.deleted)
      assertEquals("unknown_file_id", unknown.status)
    } finally {
      bitmap.recycle()
    }
  }

  @Test
  fun concurrentReleaseSameFileIsIdempotent() {
    val fixture = createStore()
    fixture.store.initialize()
    val first = createBitmap(60, 40)
    val second = createBitmap(50, 30)
    val executor = Executors.newFixedThreadPool(2)
    try {
      val firstOutcome = fixture.store.save(first, 100) as PhotoTempSaveOutcome.Success
      val secondOutcome = fixture.store.save(second, 100) as PhotoTempSaveOutcome.Success
      val firstFile = File(Uri.parse(firstOutcome.value.uri).path!!)
      val secondFile = File(Uri.parse(secondOutcome.value.uri).path!!)
      assertTrue(firstFile.isFile)
      assertTrue(secondFile.isFile)

      val start = CountDownLatch(1)
      val futures = listOf(
        executor.submit(Callable {
          start.await(2, TimeUnit.SECONDS)
          fixture.store.release(firstOutcome.value.fileId)
        }),
        executor.submit(Callable {
          start.await(2, TimeUnit.SECONDS)
          fixture.store.release(firstOutcome.value.fileId)
        })
      )
      start.countDown()
      val outcomes = futures.map { it.get(5, TimeUnit.SECONDS) }

      assertTrue("并发释放两次都必须符合幂等语义，实际 $outcomes", outcomes.all { it.deleted })
      assertEquals(
        listOf("already_absent", "released"),
        outcomes.map { it.status }.sorted()
      )
      assertFalse("只能发生一次实际删除", firstFile.exists())
      assertTrue("不得影响其他文件", secondFile.isFile)

      val remaining = fixture.store.release(secondOutcome.value.fileId)
      assertTrue(remaining.deleted)
      assertEquals("released", remaining.status)
      assertFalse(secondFile.exists())
    } finally {
      executor.shutdownNow()
      first.recycle()
      second.recycle()
    }
  }

  @Test
  fun deleteFailureKeepsManagedEntryAndAllowsRetry() {
    val fixture = createStore()
    fixture.store.initialize()
    val bitmap = createBitmap()
    try {
      val outcome = fixture.store.save(bitmap, 100) as PhotoTempSaveOutcome.Success
      val file = File(Uri.parse(outcome.value.uri).path!!)
      assertTrue(file.isFile)

      fixture.store.deleteOverride = { false }
      val failed = fixture.store.release(outcome.value.fileId)
      assertFalse(failed.deleted)
      assertEquals("delete_failed", failed.status)
      assertTrue("删除失败必须保留文件和管理状态", file.isFile)

      val failedAgain = fixture.store.release(outcome.value.fileId)
      assertFalse("删除失败不得被当成已释放", failedAgain.deleted)
      assertEquals("delete_failed", failedAgain.status)

      fixture.store.deleteOverride = null
      val retry = fixture.store.release(outcome.value.fileId)
      assertTrue(retry.deleted)
      assertEquals("released", retry.status)
      assertFalse(file.exists())

      val after = fixture.store.release(outcome.value.fileId)
      assertTrue(after.deleted)
      assertEquals("already_absent", after.status)
    } finally {
      bitmap.recycle()
    }
  }

  @Test
  fun repeatReleaseDoesNotAffectRecoveryOrSessionLock() {
    val fixture = createStore()
    val init = fixture.store.initialize()
    val bitmap = createBitmap()
    try {
      val outcome = fixture.store.save(bitmap, 100) as PhotoTempSaveOutcome.Success
      assertTrue(fixture.store.release(outcome.value.fileId).deleted)
      assertTrue(fixture.store.release(outcome.value.fileId).deleted)

      val stats = fixture.store.recoverStaleSessions()
      assertTrue("当前 session 必须被保护", stats.activeSessionsSkipped >= 1)
      assertEquals(0, stats.staleSessionsRemoved)
      assertEquals(0, stats.failures)
      val current = sessionDir(fixture, init)
      assertTrue(current.isDirectory)
      assertTrue(File(current, SESSION_LOCK_FILE_NAME).isFile)

      val third = fixture.store.release(outcome.value.fileId)
      assertTrue(third.deleted)
      assertEquals("already_absent", third.status)
      val reused = fixture.store.initialize()
      assertTrue(reused.reused)
      assertEquals(init.sessionId, reused.sessionId)
    } finally {
      bitmap.recycle()
    }
  }

  @Test
  fun recoveryRemovesStaleSessionsAndProtectsCurrentSession() {
    val fixture = createStore()
    val init = fixture.store.initialize()
    val root = fixture.root
    val currentDir = sessionDir(fixture, init)

    val stale = File(root, UUID.randomUUID().toString()).also { it.mkdirs() }
    File(stale, "${UUID.randomUUID()}.jpg$PART_SUFFIX").writeBytes(byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0x00))
    File(stale, "${UUID.randomUUID()}.jpg").writeBytes(byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0x01))

    val staleLockOnly = File(root, UUID.randomUUID().toString()).also { it.mkdirs() }
    File(staleLockOnly, SESSION_LOCK_FILE_NAME).writeText("orphan")

    val unknown = File(root, "not-a-uuid").also { it.mkdirs() }
    File(unknown, "keep.txt").writeText("not ours")

    val stats = fixture.store.recoverStaleSessions()
    println("[photo-temp-test] recovery stats=$stats")
    assertTrue("必须发现当前 session", stats.activeSessionsSkipped >= 1)
    assertEquals(2, stats.staleSessionsRemoved)
    assertEquals(1, stats.partFilesRemoved)
    assertEquals(1, stats.completeFilesRemoved)
    assertEquals(1, stats.unknownEntriesSkipped)
    assertEquals(0, stats.failures)
    assertTrue(stats.bytesRemoved > 0)
    assertFalse(stale.exists())
    assertFalse(staleLockOnly.exists())
    assertTrue(unknown.isDirectory)
    assertTrue(File(unknown, "keep.txt").isFile)
    assertTrue(currentDir.isDirectory)
    assertTrue(File(currentDir, SESSION_LOCK_FILE_NAME).isFile)

    val repeated = fixture.store.recoverStaleSessions()
    assertEquals(0, repeated.staleSessionsRemoved)
    assertEquals(0, repeated.failures)
    assertEquals(1, repeated.unknownEntriesSkipped)
    assertTrue(repeated.activeSessionsSkipped >= 1)
    assertTrue(currentDir.isDirectory)
  }

  @Test
  fun recoverySkipsSessionHeldByLiveLock() {
    val fixture = createStore()
    fixture.store.initialize()
    val lockedDir = File(fixture.root, UUID.randomUUID().toString()).also { it.mkdirs() }
    File(lockedDir, "${UUID.randomUUID()}.jpg").writeBytes(byteArrayOf(0xFF.toByte(), 0xD8.toByte()))
    val lockFile = File(lockedDir, SESSION_LOCK_FILE_NAME)
    val access = RandomAccessFile(lockFile, "rw")
    val channel: FileChannel = access.channel
    val lock: FileLock? = channel.tryLock()
    assertNotNull(lock)

    try {
      val stats = fixture.store.recoverStaleSessions()
      assertTrue("活动 session 必须被跳过", stats.activeSessionsSkipped >= 2)
      assertEquals(0, stats.staleSessionsRemoved)
      assertEquals(0, stats.failures)
      assertTrue(lockedDir.isDirectory)
    } finally {
      runCatching { lock?.release() }
      runCatching { channel.close() }
      runCatching { access.close() }
    }

    val afterRelease = fixture.store.recoverStaleSessions()
    assertEquals(1, afterRelease.staleSessionsRemoved)
    assertFalse(lockedDir.exists())
  }

  @Test
  fun recoveryCountsDeleteFailuresAndLeavesSession() {
    val fixture = createStore()
    fixture.store.initialize()
    val stale = File(fixture.root, UUID.randomUUID().toString()).also { it.mkdirs() }
    File(stale, "keep.jpg").writeBytes(byteArrayOf(0xFF.toByte(), 0xD8.toByte()))

    fixture.store.deleteOverride = { file -> if (file.name == "keep.jpg") false else file.delete() }
    val stats = fixture.store.recoverStaleSessions()
    fixture.store.deleteOverride = null

    assertTrue("删除失败必须计数", stats.failures >= 1)
    assertEquals(0, stats.staleSessionsRemoved)
    assertTrue(stale.isDirectory)
    assertTrue(File(stale, "keep.jpg").isFile)
  }

  @Test
  fun recoveryNeverTouchesDocumentPhotosOrUnrelatedCache() {
    val fixture = createStore()
    fixture.store.initialize()

    val documentPhotos = File(context.filesDir, "photos").also { it.mkdirs() }
    val documentMarker = File(documentPhotos, "formal-photo.jpg").apply { writeBytes(byteArrayOf(1, 2, 3)) }
    val unrelatedCache = File(context.cacheDir, "unrelated-cache-marker.txt").apply { writeText("keep") }
    val siblingOfRoot = File(fixture.parent, "unrelated-sibling.txt").apply { writeText("keep") }

    val stale = File(fixture.root, UUID.randomUUID().toString()).also { it.mkdirs() }
    File(stale, "${UUID.randomUUID()}.jpg$PART_SUFFIX").writeBytes(byteArrayOf(0xFF.toByte()))

    fixture.store.recoverStaleSessions()

    assertTrue(documentMarker.isFile)
    assertTrue(documentPhotos.isDirectory)
    assertTrue(unrelatedCache.isFile)
    assertTrue(siblingOfRoot.isFile)
    assertFalse(stale.exists())
  }

  @Test
  fun saveWithPreviewGeneratesBoundedPreviewPreservesOriginalAndReleasesTogether() {
    val fixture = createStore()
    val init = fixture.store.initialize()
    val landscape = createBitmap(2400, 1800)
    val portrait = createBitmap(1800, 2400)
    try {
      val spec = PhotoTempPreviewSpec(maxShortEdgePx = 840, maxLongEdgePx = 1512, qualityPercent = 80)
      val landOutcome = fixture.store.save(landscape, 100, spec) as PhotoTempSaveOutcome.Success
      val landPreview = landOutcome.value.preview
      assertNotNull(landPreview)
      assertEquals(2400, landOutcome.value.width)
      assertEquals(1800, landOutcome.value.height)
      assertEquals(1120, landPreview!!.width)
      assertEquals(840, landPreview.height)
      val landOrigFile = File(Uri.parse(landOutcome.value.uri).path!!)
      val landPrevFile = File(Uri.parse(landPreview.uri).path!!)
      assertJpeg(landOrigFile)
      assertJpeg(landPrevFile)
      assertEquals(2400, decodeBounds(landOrigFile).outWidth)
      assertEquals(1800, decodeBounds(landOrigFile).outHeight)
      assertEquals(1120, decodeBounds(landPrevFile).outWidth)
      assertEquals(840, decodeBounds(landPrevFile).outHeight)

      val portOutcome = fixture.store.save(portrait, 100, spec) as PhotoTempSaveOutcome.Success
      val portPreview = portOutcome.value.preview
      assertNotNull(portPreview)
      assertEquals(840, portPreview!!.width)
      assertEquals(1120, portPreview.height)

      // Preview failure must still return valid original
      fixture.store.previewBitmapFactoryOverride = { _, _, _ -> throw OutOfMemoryError("synthetic preview OOM") }
      val fallbackOutcome = fixture.store.save(landscape, 100, spec) as PhotoTempSaveOutcome.Success
      fixture.store.previewBitmapFactoryOverride = null
      assertEquals(null, fallbackOutcome.value.preview)
      assertEquals(2400, fallbackOutcome.value.width)
      assertEquals(1800, fallbackOutcome.value.height)

      assertTrue(fixture.store.release(landOutcome.value.fileId).deleted)
      assertFalse(landOrigFile.exists())
      assertFalse(landPrevFile.exists())
      assertTrue(fixture.store.release(portOutcome.value.fileId).deleted)
      assertTrue(fixture.store.release(fallbackOutcome.value.fileId).deleted)
      assertEquals(listOf(SESSION_LOCK_FILE_NAME), visibleFiles(sessionDir(fixture, init)))
    } finally {
      fixture.store.previewBitmapFactoryOverride = null
      landscape.recycle()
      portrait.recycle()
    }
  }

  @Test
  fun promoteWithPreviewDeleteFailureKeepsRetryStateAndPreservesFormalPhoto() {
    val fixture = createStore()
    val init = fixture.store.initialize()
    val bitmap = createBitmap(2400, 1800)
    try {
      val spec = PhotoTempPreviewSpec(maxShortEdgePx = 840, maxLongEdgePx = 1512, qualityPercent = 80)
      val outcome = fixture.store.save(bitmap, 100, spec) as PhotoTempSaveOutcome.Success
      val saved = outcome.value
      val preview = saved.preview
      assertNotNull(preview)
      val previewFile = File(Uri.parse(preview!!.uri).path!!)
      assertTrue(previewFile.isFile)

      fixture.store.deleteOverride = { file -> if (file.name.endsWith(PREVIEW_SUFFIX)) false else file.delete() }
      fixture.store.promoteJpeg(saved.fileId, fixture.parent, "promoted-with-preview.jpg")

      val formal = File(fixture.parent, "photos/promoted-with-preview.jpg")
      assertTrue(formal.isFile)
      assertEquals(2400, decodeBounds(formal).outWidth)
      assertEquals(1800, decodeBounds(formal).outHeight)
      assertTrue(previewFile.isFile)

      val stillFailing = fixture.store.release(saved.fileId)
      assertFalse(stillFailing.deleted)
      assertEquals("delete_failed", stillFailing.status)
      assertTrue(previewFile.isFile)
      assertTrue(formal.isFile)

      fixture.store.deleteOverride = null
      val recovered = fixture.store.release(saved.fileId)
      assertTrue(recovered.deleted)
      assertEquals("released", recovered.status)
      assertFalse(previewFile.exists())
      assertEquals(listOf(SESSION_LOCK_FILE_NAME), visibleFiles(sessionDir(fixture, init)))
      val decoded = BitmapFactory.decodeFile(formal.path)
      assertNotNull(decoded)
      try {
        assertEquals(2400, decoded.width)
        assertEquals(1800, decoded.height)
      } finally { decoded.recycle() }

      val repeat = fixture.store.release(saved.fileId)
      assertTrue(repeat.deleted)
      assertEquals("already_absent", repeat.status)
    } finally {
      fixture.store.deleteOverride = null
      bitmap.recycle()
    }
  }

  @Test
  fun closeDuringPreviewWriteReturnsSessionClosedAndCleansSessionFiles() {
    val fileId = UUID.randomUUID().toString()
    val fixture = createStore(fileIdFactory = { fileId })
    val init = fixture.store.initialize()
    val dir = sessionDir(fixture, init)
    val originalFile = File(dir, "$fileId.jpg")
    val previewFile = File(dir, "$fileId$PREVIEW_SUFFIX")
    val previewPartFile = File(dir, "$fileId$PREVIEW_SUFFIX$PART_SUFFIX")
    val bitmap = createBitmap(2400, 1800)
    val enteredPreviewWrite = CountDownLatch(1)
    val allowPreviewFinish = CountDownLatch(1)
    val hookWindowError = AtomicReference<Throwable?>(null)
    val executor = Executors.newSingleThreadExecutor()

    fixture.store.previewWriteFaultHook = { part ->
      try {
        assertEquals(previewPartFile.canonicalPath, part.canonicalPath)
        assertTrue(originalFile.isFile)
        assertTrue(part.isFile && part.length() > 0L)
        assertFalse(previewFile.exists())
      } catch (error: Throwable) {
        hookWindowError.set(error)
      }
      enteredPreviewWrite.countDown()
      if (!allowPreviewFinish.await(10, TimeUnit.SECONDS)) {
        throw IllegalStateException("timed out waiting for close() during preview write")
      }
    }

    try {
      val spec = PhotoTempPreviewSpec(maxShortEdgePx = 840, maxLongEdgePx = 1512, qualityPercent = 80)
      val saving = executor.submit(Callable { fixture.store.save(bitmap, 100, spec) })
      assertTrue(enteredPreviewWrite.await(5, TimeUnit.SECONDS))
      hookWindowError.get()?.let { throw it }

      fixture.store.close()
      allowPreviewFinish.countDown()

      val outcome = saving.get(5, TimeUnit.SECONDS)
      assertTrue("预览写入期间关闭会话不得返回 Success，实际 $outcome", outcome is PhotoTempSaveOutcome.Failure)
      assertEquals("E_SESSION_CLOSED", (outcome as PhotoTempSaveOutcome.Failure).code)
      assertFalse(originalFile.exists())
      assertFalse(previewFile.exists())
      assertFalse(previewPartFile.exists())
      assertFalse(dir.exists())
    } finally {
      fixture.store.previewWriteFaultHook = null
      allowPreviewFinish.countDown()
      executor.shutdownNow()
      bitmap.recycle()
    }
  }

  @Test
  fun previewWriteFailureWithActiveSessionStillReturnsReadableOriginal() {
    val fixture = createStore()
    val init = fixture.store.initialize()
    val dir = sessionDir(fixture, init)
    val bitmap = createBitmap(2400, 1800)
    try {
      val spec = PhotoTempPreviewSpec(maxShortEdgePx = 840, maxLongEdgePx = 1512, qualityPercent = 80)
      fixture.store.previewWriteFaultHook = { throw IOException("injected preview disk write fault") }
      val outcome = fixture.store.save(bitmap, 100, spec)
      fixture.store.previewWriteFaultHook = null
      assertTrue("预览写盘故障且会话有效应返回 Success，实际 $outcome", outcome is PhotoTempSaveOutcome.Success)
      val saved = (outcome as PhotoTempSaveOutcome.Success).value
      assertEquals(null, saved.preview)
      val origFile = File(Uri.parse(saved.uri).path!!)
      assertTrue(origFile.isFile)
      assertJpeg(origFile)
      assertEquals(2400, decodeBounds(origFile).outWidth)
      assertEquals(1800, decodeBounds(origFile).outHeight)
      assertEquals(listOf("${saved.fileId}.jpg", SESSION_LOCK_FILE_NAME), visibleFiles(dir))
      assertTrue(fixture.store.release(saved.fileId).deleted)
    } finally {
      fixture.store.previewWriteFaultHook = null
      bitmap.recycle()
    }
  }

  @Test
  fun logsAreRedacted() {
    val logger = RecordingLogger()
    val fixture = createStore(logger = logger)
    val init = fixture.store.initialize()
    val bitmap = createBitmap(40, 30)
    try {
      val outcome = fixture.store.save(bitmap, 100) as PhotoTempSaveOutcome.Success
      assertTrue(fixture.store.release(outcome.value.fileId).deleted)
      fixture.store.recoverStaleSessions()
      assertTrue(logger.lines.isNotEmpty())
      for (line in logger.lines) {
        assertFalse("日志不得包含绝对路径: $line", line.contains(fixture.parent.absolutePath))
        assertFalse("日志不得包含 URI: $line", line.contains("file://"))
        assertFalse("日志不得包含文件名: $line", line.contains(".jpg"))
        assertFalse("日志不得包含 sessionId: $line", line.contains(init.sessionId))
        assertFalse("日志不得包含 fileId: $line", line.contains(outcome.value.fileId))
      }
    } finally {
      bitmap.recycle()
    }
  }

  private class RecordingLogger : PhotoTempLogger {
    val lines = mutableListOf<String>()
    override fun log(level: String, event: String, fields: Map<String, Any?>) {
      lines += "$level $event " + fields.entries.joinToString(" ") { "${it.key}=${it.value}" }
    }
  }
}
