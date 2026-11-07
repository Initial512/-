package expo.modules.phototemp

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.fail
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/**
 * 真实进程终止的“阶段”测试：调用原生 Process.killProcess 后 instrumentation 进程直接死亡。
 * 必须与 [PhotoTempProcessKillRecoveryTest] 分开运行，验证重启后的恢复行为。
 */
@RunWith(AndroidJUnit4::class)
class PhotoTempProcessKillWindowTest {
  private val context = InstrumentationRegistry.getInstrumentation().targetContext

  @Test
  fun terminateInWindow() {
    val window = requireNotNull(InstrumentationRegistry.getArguments().getString("window")) {
      "window argument is required"
    }
    val parent = File(context.cacheDir, "photo-temp-kill-$window").also { it.mkdirs() }
    val store = PhotoTempStore(parent)
    store.initialize()

    when (window) {
      "A" -> store.debugTerminateBeforeCreate()
      "B" -> store.debugWritePartialPartThenTerminate()
      "C" -> store.debugSaveThenTerminateAfterPublish()
      else -> fail("unknown window: $window")
    }

    fail("process termination should not return")
  }
}
