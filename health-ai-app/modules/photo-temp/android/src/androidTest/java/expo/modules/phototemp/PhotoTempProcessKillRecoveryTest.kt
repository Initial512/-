package expo.modules.phototemp

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/**
 * 进程重启后的恢复验证。必须单独执行（不能与终止阶段共用同一个 instrumentation 进程）。
 */
@RunWith(AndroidJUnit4::class)
class PhotoTempProcessKillRecoveryTest {
  private val context = InstrumentationRegistry.getInstrumentation().targetContext

  @Test
  fun verifyRecoveryAfterTermination() {
    val window = requireNotNull(InstrumentationRegistry.getArguments().getString("window")) {
      "window argument is required"
    }
    val parent = File(context.cacheDir, "photo-temp-kill-$window").also { it.mkdirs() }
    val store = PhotoTempStore(parent)
    val init = store.initialize()
    try {
      assertEquals(PhotoTempRecoveryStats(), init.recovery)
      val recovered = store.recoverStaleSessions()
      println("[photo-temp-test] window=$window recovery=$recovered")
      assertTrue("重启后必须新建 session", init.created)
      assertTrue(
        "重启后必须发现并清理旧 session，实际 $recovered",
        recovered.staleSessionsRemoved >= 1
      )
      assertTrue(recovered.failures == 0)

      when (window) {
        "A" -> {
          assertEquals(0, recovered.partFilesRemoved)
          assertEquals(0, recovered.completeFilesRemoved)
        }
        "B" -> {
          assertTrue("窗口 B 必须清理不完整 .part", recovered.partFilesRemoved >= 1)
        }
        "C" -> {
          assertTrue("窗口 C 必须清理完整的未交付文件", recovered.completeFilesRemoved >= 1)
          assertTrue("窗口 C 必须统计清理字节", recovered.bytesRemoved > 0)
        }
        else -> throw AssertionError("unknown window: $window")
      }

      val root = File(parent, ROOT_DIR_NAME)
      val remainingSessions = root.listFiles()?.filter { it.isDirectory } ?: emptyList()
      assertEquals("恢复后只应保留当前活动 session", 1, remainingSessions.size)
      val current = File(root, init.sessionId)
      assertTrue(current.isDirectory)
      val currentFiles = current.listFiles()?.map { it.name } ?: emptyList()
      assertFalse("当前 session 不应残留 .part", currentFiles.any { it.endsWith(PART_SUFFIX) })
    } finally {
      store.shutdownForTests()
    }
  }
}
