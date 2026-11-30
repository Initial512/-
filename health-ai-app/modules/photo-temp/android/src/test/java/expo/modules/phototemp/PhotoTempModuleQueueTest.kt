package expo.modules.phototemp

import expo.modules.kotlin.functions.BaseAsyncFunctionComponent
import expo.modules.kotlin.functions.SuspendFunctionComponent
import expo.modules.kotlin.functions.UntypedAsyncFunctionComponent
import expo.modules.kotlin.modules.ModuleDefinitionBuilder
import java.io.File
import java.nio.file.Files
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PhotoTempModuleQueueTest {
  @Test
  fun initializeCompletesWhileCacheMeasurementWaitsForRecovery() {
    val cache = Files.createTempDirectory("photo-temp-module-queue").toFile()
    val store = PhotoTempStore(cache)
    val root = File(cache, ROOT_DIR_NAME)
    val oldPhoto = stalePhoto(root, byteArrayOf(1))
    val deleting = CompletableDeferred<Unit>()
    val resumeDeletion = CountDownLatch(1)
    store.deleteOverride = { file ->
      if (file == oldPhoto) {
        deleting.complete(Unit)
        check(resumeDeletion.await(15, TimeUnit.SECONDS))
      }
      file.delete()
    }
    val module = PhotoTempModule()
    val functions = ModuleDefinitionBuilder().apply {
      Name("ExpoPhotoTemp")
      with(module) { registerSessionFunctions { store } }
    }.buildModule().asyncFunctions

    try {
      Executors.newSingleThreadExecutor().asCoroutineDispatcher().use { moduleQueue ->
        runBlocking {
          try {
            val recovery = async(moduleQueue) { call(functions.getValue("recoverStaleSessions")) }
            withTimeout(5_000) { deleting.await() }

            val remainingPhoto = stalePhoto(root, byteArrayOf(2, 3, 4))
            val measurement = async(moduleQueue) { call(functions.getValue("staleCacheBytes")) }
            withTimeout(5_000) {
              while (!measurementIsWaitingForLock()) delay(1)
            }

            val initialize = async(moduleQueue) { call(functions.getValue("initialize")) }
            val result = checkNotNull(withTimeoutOrNull(3_000) { initialize.await() }) {
              "initialize stayed queued behind the cache measurement while recovery was paused"
            } as Map<*, *>
            assertEquals(true, result["created"])
            assertTrue(oldPhoto.isFile)
            assertFalse(measurement.isCompleted)
            assertFalse(recovery.isCompleted)
            val session = File(root, result["sessionId"] as String)
            val photo = File(session, "active.jpg").apply { writeBytes(byteArrayOf(5, 6)) }

            resumeDeletion.countDown()
            val stats = withTimeout(5_000) { recovery.await() } as Map<*, *>
            assertEquals(1, stats["staleSessionsRemoved"])
            assertEquals(0, stats["failures"])
            assertEquals(3L, withTimeout(5_000) { measurement.await() })
            assertFalse(oldPhoto.parentFile!!.exists())
            assertTrue(remainingPhoto.isFile)
            assertTrue(File(session, SESSION_LOCK_FILE_NAME).isFile)
            assertTrue(photo.readBytes().contentEquals(byteArrayOf(5, 6)))
          } finally {
            resumeDeletion.countDown()
          }
        }
      }
    } finally {
      store.close()
      cache.deleteRecursively()
    }
  }

  private fun stalePhoto(root: File, data: ByteArray): File {
    val session = File(root, UUID.randomUUID().toString()).apply { check(mkdirs()) }
    return File(session, "stale.jpg").canonicalFile.apply { writeBytes(data) }
  }

  private fun measurementIsWaitingForLock(): Boolean =
    Thread.getAllStackTraces().any { (thread, stack) ->
      thread.state == Thread.State.BLOCKED && stack.any {
        it.className == PhotoTempStore::class.java.name && it.methodName == "staleCacheBytes"
      }
    }

  // Use Expo's registered bodies on one queue. JNI is only needed for argument and Promise bridging.
  @Suppress("UNCHECKED_CAST")
  private suspend fun CoroutineScope.call(function: BaseAsyncFunctionComponent): Any? = when (function) {
    is SuspendFunctionComponent -> {
      val body = SuspendFunctionComponent::class.java.getDeclaredField("body").apply { isAccessible = true }
      (body.get(function) as suspend CoroutineScope.(Array<Any?>) -> Any?)(emptyArray())
    }
    is UntypedAsyncFunctionComponent<*> -> {
      val body = UntypedAsyncFunctionComponent::class.java.getDeclaredField("body").apply { isAccessible = true }
      (body.get(function) as (Array<Any?>) -> Any?)(emptyArray())
    }
    else -> error("Unexpected Expo function type: ${function.javaClass.name}")
  }
}
