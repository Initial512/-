/*
 * 将本文件复制到生成的 android/app/src/androidTest/java/com/aihealth/acceptance/，
 * 并把 common.jpg 复制为 android/app/src/androidTest/assets/acceptance-common.jpg。
 * app defaultConfig 需声明 androidx.test.runner.AndroidJUnitRunner，并添加 androidTest
 * dependencies: androidx.test:runner:1.6.2、androidx.test.ext:junit:1.2.1。
 * ImageDecodeProbeActivity.kt 与 manifest 声明必须放在 debug 目标 source set，而非测试 APK；
 * 小米真机需允许目标 App 后台启动 Activity。
 * 然后运行：./gradlew :app:connectedDebugAndroidTest \
 *   -Pandroid.testInstrumentationRunnerArguments.class=com.aihealth.acceptance.ImageDecodePerformanceTest
 * 可追加 -Pandroid.testInstrumentationRunnerArguments.rounds=20 覆盖每种角色的实测轮数。
 * 设备 density 必须为 3.5；日志只采集 ACCEPT_IMAGE 行，不记录文件绝对路径。
 */
package com.aihealth.acceptance

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.drawable.Animatable
import android.net.Uri
import android.os.Debug
import android.os.SystemClock
import android.util.Log
import android.view.View
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.facebook.drawee.backends.pipeline.Fresco
import com.facebook.drawee.controller.BaseControllerListener
import com.facebook.drawee.drawable.ScalingUtils
import com.facebook.imagepipeline.core.DownsampleMode
import com.facebook.imagepipeline.core.ImagePipelineConfig
import com.facebook.imagepipeline.image.ImageInfo
import com.facebook.react.bridge.JavaOnlyArray
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.views.image.ImageResizeMethod
import com.facebook.react.views.image.ReactImageView
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference
import kotlin.math.abs
import kotlin.math.ceil
import org.json.JSONObject
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ImageDecodePerformanceTest {
  private val instrumentation = InstrumentationRegistry.getInstrumentation()
  private val targetContext: Context
    get() = instrumentation.targetContext

  private lateinit var workDir: File
  private lateinit var original: Fixture
  private lateinit var primary320: Fixture
  private lateinit var boundedPreview: Fixture
  private var deviceDensity = 0f

  @Before
  fun setUp() {
    deviceDensity = targetContext.resources.displayMetrics.density
    check(abs(deviceDensity - DENSITY) < 0.001f) { "This probe requires density 3.5" }

    workDir = File(targetContext.cacheDir, WORK_DIR_NAME)
    workDir.deleteRecursively()
    check(workDir.mkdirs()) { "Could not create image probe cache directory" }

    val originalFile = File(workDir, ORIGINAL_FILE_NAME)
    instrumentation.context.assets.open(ASSET_NAME).use { input ->
      FileOutputStream(originalFile).use { output -> input.copyTo(output) }
    }
    val originalSize = readJpegSize(originalFile)
    check(originalSize == (ORIGINAL_WIDTH to ORIGINAL_HEIGHT)) {
      "acceptance-common.jpg must be 2048x1536"
    }

    val primary320File = File(workDir, PRIMARY_320_FILE_NAME)
    val boundedPreviewFile = File(workDir, BOUNDED_PREVIEW_FILE_NAME)
    deriveJpeg(originalFile, primary320File, PRIMARY_320_WIDTH, PRIMARY_320_HEIGHT)
    deriveJpeg(
        originalFile,
        boundedPreviewFile,
        BOUNDED_PREVIEW_WIDTH,
        BOUNDED_PREVIEW_HEIGHT,
    )

    original = Fixture(ORIGINAL_FILE_NAME, originalFile, originalSize.first, originalSize.second)
    primary320 = fixtureFromFile(PRIMARY_320_FILE_NAME, primary320File)
    boundedPreview = fixtureFromFile(BOUNDED_PREVIEW_FILE_NAME, boundedPreviewFile)

    if (!Fresco.hasBeenInitialized()) {
      val config =
          ImagePipelineConfig.newBuilder(targetContext)
              .setDownsampleMode(DownsampleMode.AUTO)
              .build()
      Fresco.initialize(targetContext, config)
    }
  }

  @After
  fun tearDown() {
    if (::workDir.isInitialized) workDir.deleteRecursively()
  }

  @Test
  fun reactImageViewMeasuresRealDecodeSizesAndLatency() {
    val cases =
        listOf(
            DecodeCase("primary320/list", primary320, "list", LIST_VIEW_DP),
            DecodeCase("mainFallback/list", original, "list", LIST_VIEW_DP),
            DecodeCase("boundedPreview/camera", boundedPreview, "camera", CAMERA_VIEW_DP),
            DecodeCase("originalFallback/camera", original, "camera", CAMERA_VIEW_DP),
        )
    val configuredRounds =
        InstrumentationRegistry.getArguments().getString("rounds")?.let { value ->
          value.toInt().also { rounds -> require(rounds > 0) { "rounds must be positive" } }
        }
            ?: DEFAULT_ROUNDS
    val results = mutableListOf<RoundResult>()

    for (decodeCase in cases) {
      repeat(WARMUP_ROUNDS) { measure(decodeCase, 0) }
      for (round in 1..configuredRounds) {
        val result = measure(decodeCase, round)
        results.add(result)
        emit(result.toJson())
      }
    }

    emit(buildSummary(cases, results, configuredRounds))
  }

  private fun measure(decodeCase: DecodeCase, round: Int): RoundResult {
    val uri = Uri.fromFile(decodeCase.fixture.file)
    Fresco.getImagePipeline().evictFromCache(uri)

    val latch = CountDownLatch(1)
    val startedNanos = AtomicLong(0)
    val decoded = AtomicReference<DecodedCallback>()
    val failure = AtomicReference<Throwable>()
    val listener =
        object : BaseControllerListener<ImageInfo>() {
          override fun onSubmit(id: String, callerContext: Any?) {
            startedNanos.compareAndSet(0, SystemClock.elapsedRealtimeNanos())
          }

          override fun onFinalImageSet(
              id: String,
              imageInfo: ImageInfo?,
              animatable: Animatable?,
          ) {
            val endNanos = SystemClock.elapsedRealtimeNanos()
            val startNanos = startedNanos.get()
            when {
              imageInfo == null -> failure.set(IllegalStateException("Missing ImageInfo"))
              startNanos == 0L -> failure.set(IllegalStateException("Missing onSubmit timing"))
              else ->
                  decoded.set(
                      DecodedCallback(
                          imageInfo.width,
                          imageInfo.height,
                          (endNanos - startNanos) / NANOS_PER_MILLISECOND,
                      ),
                  )
            }
            latch.countDown()
          }

          override fun onFailure(id: String, throwable: Throwable) {
            failure.set(throwable)
            latch.countDown()
          }
        }

    val sampler = MemorySampler()
    var imageView: ReactImageView? = null
    var scenario: ActivityScenario<ImageDecodeProbeActivity>? = null
    try {
      scenario = ActivityScenario.launch(ImageDecodeProbeActivity::class.java)
      scenario?.onActivity { activity ->
        val view = ReactImageView(activity, Fresco.newDraweeControllerBuilder(), null, null)
        imageView = view
        activity.setContentView(view)
        val viewPx = decodeCase.viewPx
        val exactSize = View.MeasureSpec.makeMeasureSpec(viewPx, View.MeasureSpec.EXACTLY)
        view.measure(exactSize, exactSize)
        view.layout(0, 0, viewPx, viewPx)
        view.setScaleType(ScalingUtils.ScaleType.CENTER_CROP)
        view.setResizeMethod(ImageResizeMethod.AUTO)
        val source =
            JavaOnlyMap().apply {
              putString("uri", uri.toString())
            }
        view.setSource(JavaOnlyArray().apply { pushMap(source) })
        view.setControllerListener(listener)
      }

      if (!latch.await(ROUND_TIMEOUT_SECONDS, TimeUnit.SECONDS)) {
        throw AssertionError("Timed out waiting for onFinalImageSet: ${decodeCase.id}")
      }
      failure.get()?.let {
        throw AssertionError(
            "Fresco decode failed for ${decodeCase.id}: ${it.javaClass.simpleName}",
        )
      }
      val callback = decoded.get() ?: throw AssertionError("Missing decode result: ${decodeCase.id}")
      val memoryPeak = sampler.stop()
      return RoundResult(
          event = "onFinalImageSet",
          caseId = decodeCase.id,
          round = round,
          sourceName = decodeCase.fixture.name,
          sourceWidthPx = decodeCase.fixture.width,
          sourceHeightPx = decodeCase.fixture.height,
          viewName = decodeCase.viewName,
          viewDp = decodeCase.viewDp,
          viewWidthPx = decodeCase.viewPx,
          viewHeightPx = decodeCase.viewPx,
          decodedWidthPx = callback.width,
          decodedHeightPx = callback.height,
          elapsedMs = callback.elapsedMs,
          totalPssKbPeak = memoryPeak.totalPssKb,
          nativeHeapKbPeak = memoryPeak.nativeHeapKb,
      )
    } finally {
      sampler.stop()
      scenario?.onActivity { imageView?.controller = null }
      scenario?.close()
    }
  }

  private fun buildSummary(
      cases: List<DecodeCase>,
      results: List<RoundResult>,
      configuredRounds: Int,
  ): JSONObject {
    val caseSummaries = org.json.JSONArray()
    for (decodeCase in cases) {
      val caseResults = results.filter { it.caseId == decodeCase.id }
      val elapsed = caseResults.map { it.elapsedMs }
      caseSummaries.put(
          JSONObject()
              .put("case", decodeCase.id)
              .put("roundCount", caseResults.size)
              .put("p50ElapsedMs", nearestRank(elapsed, 0.50))
              .put("p95ElapsedMs", nearestRank(elapsed, 0.95))
              .put("totalPssKbPeak", caseResults.maxOf { it.totalPssKbPeak })
              .put("nativeHeapKbPeak", caseResults.maxOf { it.nativeHeapKbPeak }),
      )
    }
    return JSONObject()
        .put("event", "summary")
        .put("density", DENSITY.toDouble())
        .put("deviceDensity", deviceDensity.toDouble())
        .put("roundsPerCase", configuredRounds)
        .put("warmupRoundsPerCase", WARMUP_ROUNDS)
        .put("percentileMethod", "nearest-rank")
        .put("timing", "ControllerListener.onSubmit-to-onFinalImageSet")
        .put("memorySampleIntervalMs", MEMORY_SAMPLE_INTERVAL_MS)
        .put("derivedJpegQuality", DERIVED_JPEG_QUALITY)
        .put("cases", caseSummaries)
        .put("totalPssKbPeak", results.maxOf { it.totalPssKbPeak })
        .put("nativeHeapKbPeak", results.maxOf { it.nativeHeapKbPeak })
  }

  private fun deriveJpeg(source: File, destination: File, width: Int, height: Int) {
    val bitmap =
        BitmapFactory.decodeFile(source.absolutePath)
            ?: throw AssertionError("Could not decode source fixture")
    val scaled =
        try {
          Bitmap.createScaledBitmap(bitmap, width, height, true)
        } finally {
          bitmap.recycle()
        }
    try {
      FileOutputStream(destination).use { output ->
        check(scaled.compress(Bitmap.CompressFormat.JPEG, DERIVED_JPEG_QUALITY, output)) {
          "Could not encode derived fixture"
        }
      }
    } finally {
      scaled.recycle()
    }
  }

  private fun fixtureFromFile(name: String, file: File): Fixture {
    val size = readJpegSize(file)
    return Fixture(name, file, size.first, size.second)
  }

  private fun readJpegSize(file: File): Pair<Int, Int> {
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.absolutePath, options)
    check(options.outWidth > 0 && options.outHeight > 0) { "Invalid JPEG fixture" }
    return options.outWidth to options.outHeight
  }

  private fun nearestRank(values: List<Double>, percentile: Double): Double {
    require(values.isNotEmpty())
    val sorted = values.sorted()
    val rank = ceil(percentile * sorted.size).toInt().coerceIn(1, sorted.size)
    return sorted[rank - 1]
  }

  private fun emit(json: JSONObject) {
    Log.i(LOG_TAG, "$LOG_PREFIX ${json.toString()}")
  }

  private data class Fixture(
      val name: String,
      val file: File,
      val width: Int,
      val height: Int,
  )

  private data class DecodeCase(
      val id: String,
      val fixture: Fixture,
      val viewName: String,
      val viewDp: Int,
  ) {
    val viewPx: Int = (viewDp * DENSITY).toInt()
  }

  private data class DecodedCallback(
      val width: Int,
      val height: Int,
      val elapsedMs: Double,
  )

  private data class MemoryPeak(val totalPssKb: Long, val nativeHeapKb: Long)

  private data class RoundResult(
      val event: String,
      val caseId: String,
      val round: Int,
      val sourceName: String,
      val sourceWidthPx: Int,
      val sourceHeightPx: Int,
      val viewName: String,
      val viewDp: Int,
      val viewWidthPx: Int,
      val viewHeightPx: Int,
      val decodedWidthPx: Int,
      val decodedHeightPx: Int,
      val elapsedMs: Double,
      val totalPssKbPeak: Long,
      val nativeHeapKbPeak: Long,
  ) {
    fun toJson(): JSONObject =
        JSONObject()
            .put("event", event)
            .put("case", caseId)
            .put("round", round)
            .put("source", sourceName)
            .put("sourceWidthPx", sourceWidthPx)
            .put("sourceHeightPx", sourceHeightPx)
            .put("view", viewName)
            .put("viewDp", viewDp)
            .put("density", DENSITY.toDouble())
            .put("viewWidthPx", viewWidthPx)
            .put("viewHeightPx", viewHeightPx)
            .put("decodedWidthPx", decodedWidthPx)
            .put("decodedHeightPx", decodedHeightPx)
            .put("elapsedMs", elapsedMs)
            .put("totalPssKbPeak", totalPssKbPeak)
            .put("nativeHeapKbPeak", nativeHeapKbPeak)
  }

  private class MemorySampler {
    private val running = AtomicBoolean(true)
    private val lock = Any()
    private var maxTotalPssKb = 0L
    private var maxNativeHeapKb = 0L
    private val thread =
        Thread(
                {
                  while (running.get()) {
                    sample()
                    try {
                      Thread.sleep(MEMORY_SAMPLE_INTERVAL_MS)
                    } catch (_: InterruptedException) {
                      Thread.currentThread().interrupt()
                      break
                    }
                  }
                },
                "accept-image-memory",
            )
            .apply {
              isDaemon = true
              start()
            }

    fun stop(): MemoryPeak {
      if (running.compareAndSet(true, false)) {
        try {
          thread.join(1000)
        } catch (_: InterruptedException) {
          Thread.currentThread().interrupt()
        }
        sample()
      }
      synchronized(lock) { return MemoryPeak(maxTotalPssKb, maxNativeHeapKb) }
    }

    private fun sample() {
      val memoryInfo = Debug.MemoryInfo()
      Debug.getMemoryInfo(memoryInfo)
      val totalPssKb = memoryInfo.totalPss.toLong()
      val nativeHeapKb = Debug.getNativeHeapAllocatedSize() / 1024
      synchronized(lock) {
        maxTotalPssKb = maxOf(maxTotalPssKb, totalPssKb)
        maxNativeHeapKb = maxOf(maxNativeHeapKb, nativeHeapKb)
      }
    }
  }

  companion object {
    private const val LOG_TAG = "ImageDecodePerf"
    private const val LOG_PREFIX = "ACCEPT_IMAGE"
    private const val ASSET_NAME = "acceptance-common.jpg"
    private const val WORK_DIR_NAME = "acceptance-image-decode"
    private const val ORIGINAL_FILE_NAME = "acceptance-common.jpg"
    private const val PRIMARY_320_FILE_NAME = "primary-320.jpg"
    private const val BOUNDED_PREVIEW_FILE_NAME = "bounded-preview-1306.jpg"
    private const val ORIGINAL_WIDTH = 2048
    private const val ORIGINAL_HEIGHT = 1536
    private const val PRIMARY_320_WIDTH = 320
    private const val PRIMARY_320_HEIGHT = 240
    private const val BOUNDED_PREVIEW_WIDTH = 1306
    private const val BOUNDED_PREVIEW_HEIGHT = 980
    private const val DERIVED_JPEG_QUALITY = 90
    private const val DENSITY = 3.5f
    private const val LIST_VIEW_DP = 52
    private const val CAMERA_VIEW_DP = 280
    private const val DEFAULT_ROUNDS = 20
    private const val WARMUP_ROUNDS = 2
    private const val ROUND_TIMEOUT_SECONDS = 30L
    private const val MEMORY_SAMPLE_INTERVAL_MS = 5L
    private const val NANOS_PER_MILLISECOND = 1_000_000.0
  }
}
