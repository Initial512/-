package expo.modules.phototemp

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.io.RandomAccessFile
import java.nio.channels.FileChannel
import java.nio.channels.FileLock
import java.util.UUID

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
    assertEquals(1, again.recovery.sessionsScanned)
    assertEquals(1, again.recovery.activeSessionsSkipped)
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
}
