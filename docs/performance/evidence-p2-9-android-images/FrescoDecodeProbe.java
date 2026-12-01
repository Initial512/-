import com.facebook.common.internal.Supplier;
import com.facebook.imageformat.DefaultImageFormats;
import com.facebook.imagepipeline.common.ResizeOptions;
import com.facebook.imagepipeline.common.RotationOptions;
import com.facebook.imagepipeline.image.EncodedImage;
import com.facebook.imagepipeline.transcoder.DownsampleUtil;
import com.facebook.imagepipeline.transcoder.JpegTranscoderUtils;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.ImageOutputStream;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;

/**
 * Reproducible P2-9 Android image evidence probe.
 *
 * Uses the exact Fresco 3.7.0 runtime JARs bundled by React Native 0.88.1 to compute:
 *  1) Artifact dimensions (verified from real synthetic JPEG files on disk)
 *  2) ReactImageView requested ResizeOptions (exact RN 0.88.1 ReactImageView.kt logic)
 *  3) Fresco 3.7.0 NativeJpegTranscoder numerator (JpegTranscoderUtils.getSoftwareNumerator)
 *     and DownsampleUtil inSampleSize (DownsampleUtil.determineSampleSize)
 *  4) Synthetic high-resolution camera preview dimensions, JPEG byte sizes, and JVM proxy encode timings.
 *
 * Actual on-device decoded Bitmap dimensions (Skia BitmapFactory / libjpeg-turbo) remain marked as
 * "pending_real_device_verification" until verified on Android hardware.
 */
public final class FrescoDecodeProbe {
  private static final int FRESCO_MAX_BITMAP_DIMENSION = 2048;

  private record SampleSpec(String id, String aspect, int width, int height) {}

  private record PreviewSpec(int maxShortEdgePx, int maxLongEdgePx, float quality) {}

  private record ListCandidate(String id, String label, String resizeMethod, float resizeMultiplier, int artifactMaxEdge) {}

  private static PreviewSpec deriveCameraPreviewSpec(int frameDp, double density) {
    int safeFrame = Math.min(frameDp, 280);
    int shortEdge = Math.max(256, Math.min(1280, (int) Math.ceil(safeFrame * density)));
    int longEdge = Math.max(shortEdge, Math.min(1600, (int) Math.ceil(shortEdge * 1.8)));
    return new PreviewSpec(shortEdge, longEdge, 0.8f);
  }

  private static int[] computePreviewDimensions(int width, int height, PreviewSpec spec) {
    if (width <= 0 || height <= 0 || spec.maxShortEdgePx <= 0 || spec.maxLongEdgePx <= 0) return null;
    int shortEdge = Math.min(width, height);
    int longEdge = Math.max(width, height);
    int effectiveLong = Math.max(spec.maxLongEdgePx, spec.maxShortEdgePx);
    double scale = Math.min(1.0, Math.min((double) spec.maxShortEdgePx / shortEdge, (double) effectiveLong / longEdge));
    if (scale >= 1.0) return null;
    int tw = Math.max(1, (int) Math.round(width * scale));
    int th = Math.max(1, (int) Math.round(height * scale));
    if (tw >= width && th >= height) return null;
    return new int[]{tw, th};
  }

  private static int[] boundedMaxEdge(int width, int height, int maxEdge) {
    int longEdge = Math.max(width, height);
    if (longEdge <= maxEdge) return new int[]{width, height};
    double scale = (double) maxEdge / longEdge;
    return new int[]{Math.max(1, (int) Math.round(width * scale)), Math.max(1, (int) Math.round(height * scale))};
  }

  private static BufferedImage createSyntheticPhoto(int width, int height) {
    BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
    Graphics2D g = image.createGraphics();
    // Deterministic food-like color blocks + high-frequency texture so JPEG sizes are realistic.
    g.setColor(new Color(235, 224, 210));
    g.fillRect(0, 0, width, height);
    int cell = Math.max(16, Math.min(width, height) / 48);
    for (int y = 0; y < height; y += cell) {
      for (int x = 0; x < width; x += cell) {
        int r = 120 + ((x * 17 + y * 31) % 120);
        int gr = 90 + ((x * 23 + y * 13) % 120);
        int b = 70 + ((x * 7 + y * 29) % 110);
        g.setColor(new Color(r, gr, b));
        g.fillRect(x, y, cell, cell);
      }
    }
    g.setColor(new Color(45, 92, 60));
    g.fillOval(width / 6, height / 6, width * 2 / 3, height * 2 / 3);
    g.dispose();
    return image;
  }

  private static BufferedImage scaleImage(BufferedImage source, int targetW, int targetH) {
    BufferedImage scaled = new BufferedImage(targetW, targetH, BufferedImage.TYPE_INT_RGB);
    Graphics2D g = scaled.createGraphics();
    g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
    g.drawImage(source, 0, 0, targetW, targetH, null);
    g.dispose();
    return scaled;
  }

  private static void writeJpeg(BufferedImage image, File file, float quality) throws IOException {
    Iterator<ImageWriter> writers = ImageIO.getImageWritersByFormatName("jpeg");
    if (!writers.hasNext()) throw new IllegalStateException("No JPEG ImageWriter available");
    ImageWriter writer = writers.next();
    try (FileOutputStream fos = new FileOutputStream(file);
         ImageOutputStream ios = ImageIO.createImageOutputStream(fos)) {
      writer.setOutput(ios);
      ImageWriteParam param = writer.getDefaultWriteParam();
      param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
      param.setCompressionQuality(quality);
      writer.write(null, new IIOImage(image, null, null), param);
    } finally {
      writer.dispose();
    }
  }

  private static int[] readJpegDimensions(File file) throws IOException {
    try (ImageInputStream iis = ImageIO.createImageInputStream(file)) {
      Iterator<ImageReader> readers = ImageIO.getImageReaders(iis);
      if (!readers.hasNext()) throw new IOException("No ImageReader for " + file);
      ImageReader reader = readers.next();
      try {
        reader.setInput(iis, true, true);
        return new int[]{reader.getWidth(0), reader.getHeight(0)};
      } finally {
        reader.dispose();
      }
    }
  }

  private static EncodedImage makeEncodedImage(File jpegFile, int width, int height) {
    Supplier<FileInputStream> supplier = () -> {
      try {
        return new FileInputStream(jpegFile);
      } catch (IOException e) {
        throw new RuntimeException(e);
      }
    };
    EncodedImage encoded = new EncodedImage(supplier, (int) jpegFile.length());
    encoded.setImageFormat(DefaultImageFormats.JPEG);
    encoded.setWidth(width);
    encoded.setHeight(height);
    encoded.setRotationAngle(0);
    encoded.setExifOrientation(1);
    return encoded;
  }

  private static boolean rnShouldResizeLocalFile(String resizeMethod) {
    // Exact ReactImageView.kt:569-579 for local file:// URI
    return "auto".equals(resizeMethod) || "resize".equals(resizeMethod);
  }

  private static double percentile(double[] sorted, double p) {
    if (sorted.length == 0) return 0;
    int idx = (int) Math.ceil(p * sorted.length) - 1;
    idx = Math.max(0, Math.min(sorted.length - 1, idx));
    return sorted[idx];
  }

  private static String fmt(double v) {
    return String.format(Locale.US, "%.3f", v);
  }

  private static String esc(String s) {
    return s.replace("\\", "\\\\").replace("\"", "\\\"");
  }

  public static void main(String[] args) throws Exception {
    int rounds = args.length > 0 ? Integer.parseInt(args[0]) : 5;
    File workDir = Files.createTempDirectory("p2-9-fresco-probe-").toFile();
    try {
      List<SampleSpec> cameraSamples = List.of(
        new SampleSpec("landscape_4_3_12mp", "4:3", 4000, 3000),
        new SampleSpec("portrait_3_4_12mp", "3:4", 3000, 4000),
        new SampleSpec("landscape_4_3_12_5mp", "4:3", 4080, 3072),
        new SampleSpec("landscape_16_9_9mp", "16:9", 4000, 2250),
        new SampleSpec("portrait_9_16_9mp", "9:16", 2250, 4000),
        new SampleSpec("square_1_1_9mp", "1:1", 3000, 3000),
        new SampleSpec("panorama_4_1_4mp", "4:1", 4000, 1000),
        new SampleSpec("small_4_3", "4:3", 600, 450)
      );

      double[] densities = new double[]{2.0, 2.75, 3.0, 3.5, 4.0};

      StringBuilder json = new StringBuilder();
      json.append("{\n");
      json.append("  \"probeVersion\": \"p2-9-android-images-v1\",\n");
      json.append("  \"frescoVersion\": \"3.7.0\",\n");
      json.append("  \"reactNativeVersion\": \"0.88.1\",\n");
      json.append("  \"timingRounds\": ").append(rounds).append(",\n");
      json.append("  \"timingNote\": \"Desktop JVM BufferedImage/ImageIO proxy timing; Android Bitmap.createScaledBitmap + Bitmap.compress timing requires real-device verification.\",\n");
      json.append("  \"actualDeviceDecodeNote\": \"Actual Skia/libjpeg-turbo Bitmap dimensions require Android real-device verification; Fresco scale factors below are computed directly by Fresco 3.7.0 JpegTranscoderUtils and DownsampleUtil.\",\n");

      // 1. Camera preview matrix
      json.append("  \"cameraPreview\": [\n");
      for (int si = 0; si < cameraSamples.size(); si++) {
        SampleSpec sample = cameraSamples.get(si);
        BufferedImage orig = createSyntheticPhoto(sample.width, sample.height);
        File origFile = new File(workDir, sample.id + ".orig.jpg");

        // Warmup + measure original quality=1.0 encode
        writeJpeg(orig, origFile, 1.0f);
        double[] origMs = new double[rounds];
        for (int r = 0; r < rounds; r++) {
          long t0 = System.nanoTime();
          writeJpeg(orig, origFile, 1.0f);
          origMs[r] = (System.nanoTime() - t0) / 1_000_000.0;
        }
        Arrays.sort(origMs);
        int[] origHeader = readJpegDimensions(origFile);
        long origBytes = origFile.length();
        long origArgbBytes = (long) sample.width * sample.height * 4L;

        // Primary 3.0x density (280dp -> 840px) timing & preview artifact verification
        PreviewSpec spec3x = deriveCameraPreviewSpec(280, 3.0);
        int[] prevDims3x = computePreviewDimensions(sample.width, sample.height, spec3x);
        File prevFile3x = null;
        int prevW3x = sample.width;
        int prevH3x = sample.height;
        long prevBytes3x = origBytes;
        double[] prevAddMs = new double[rounds];
        boolean previewGenerated3x = prevDims3x != null;
        if (previewGenerated3x) {
          prevFile3x = new File(workDir, sample.id + ".preview.3x.jpg");
          // Warmup
          BufferedImage warmScaled = scaleImage(orig, prevDims3x[0], prevDims3x[1]);
          writeJpeg(warmScaled, prevFile3x, spec3x.quality);
          for (int r = 0; r < rounds; r++) {
            long t0 = System.nanoTime();
            BufferedImage scaled = scaleImage(orig, prevDims3x[0], prevDims3x[1]);
            writeJpeg(scaled, prevFile3x, spec3x.quality);
            prevAddMs[r] = (System.nanoTime() - t0) / 1_000_000.0;
          }
          Arrays.sort(prevAddMs);
          int[] prevHeader = readJpegDimensions(prevFile3x);
          prevW3x = prevHeader[0];
          prevH3x = prevHeader[1];
          prevBytes3x = prevFile3x.length();
        }

        // Compare Fresco 3.7.0 handling in CameraPresentation (280dp x 280dp @ 3.0x = 840x840)
        ResizeOptions camResizeOpts = new ResizeOptions(840, 840);
        EncodedImage encOrig = makeEncodedImage(origFile, origHeader[0], origHeader[1]);
        int origNum = JpegTranscoderUtils.getSoftwareNumerator(RotationOptions.autoRotate(), camResizeOpts, encOrig, true);
        int origSample = DownsampleUtil.determineSampleSize(RotationOptions.autoRotate(), camResizeOpts, encOrig, FRESCO_MAX_BITMAP_DIMENSION);
        encOrig.close();

        File displayFile = previewGenerated3x ? prevFile3x : origFile;
        EncodedImage encPrev = makeEncodedImage(displayFile, prevW3x, prevH3x);
        int prevNum = JpegTranscoderUtils.getSoftwareNumerator(RotationOptions.autoRotate(), camResizeOpts, encPrev, true);
        int prevSample = DownsampleUtil.determineSampleSize(RotationOptions.autoRotate(), camResizeOpts, encPrev, FRESCO_MAX_BITMAP_DIMENSION);
        encPrev.close();

        json.append("    {\n");
        json.append("      \"id\": \"").append(sample.id).append("\",\n");
        json.append("      \"aspect\": \"").append(sample.aspect).append("\",\n");
        json.append("      \"original\": { \"width\": ").append(origHeader[0])
            .append(", \"height\": ").append(origHeader[1])
            .append(", \"jpegBytes\": ").append(origBytes)
            .append(", \"argb8888Bytes\": ").append(origArgbBytes)
            .append(", \"jvmEncodeMsP50\": ").append(fmt(percentile(origMs, 0.5)))
            .append(", \"jvmEncodeMsP95\": ").append(fmt(percentile(origMs, 0.95))).append(" },\n");
        json.append("      \"preview3x\": {\n");
        json.append("        \"generated\": ").append(previewGenerated3x).append(",\n");
        json.append("        \"specShortEdge\": ").append(spec3x.maxShortEdgePx).append(", \"specLongEdge\": ").append(spec3x.maxLongEdgePx).append(",\n");
        json.append("        \"artifactWidth\": ").append(prevW3x).append(", \"artifactHeight\": ").append(prevH3x).append(",\n");
        json.append("        \"jpegBytes\": ").append(prevBytes3x).append(", \"argb8888Bytes\": ").append((long) prevW3x * prevH3x * 4L).append(",\n");
        json.append("        \"jvmAddedPreviewMsP50\": ").append(fmt(percentile(prevAddMs, 0.5)))
            .append(", \"jvmAddedPreviewMsP95\": ").append(fmt(percentile(prevAddMs, 0.95))).append(",\n");
        json.append("        \"cameraFrame280dp3xRequestedResize\": \"840x840\",\n");
        json.append("        \"baselineOriginalFresco\": { \"nativeTranscoderNumerator\": ").append(origNum)
            .append(", \"transcodesJpeg\": ").append(origNum < 8)
            .append(", \"estimatedTranscodedOutput\": \"").append((int) Math.ceil(origHeader[0] * origNum / 8.0)).append("x").append((int) Math.ceil(origHeader[1] * origNum / 8.0)).append("\"")
            .append(", \"downsampleSampleSize\": ").append(origSample)
            .append(", \"estimatedDownsampleOutput\": \"").append(origHeader[0] / origSample).append("x").append(origHeader[1] / origSample).append("\"")
            .append(", \"actualDeviceDecodedSize\": \"pending_real_device_verification\" },\n");
        json.append("        \"candidatePreviewFresco\": { \"nativeTranscoderNumerator\": ").append(prevNum)
            .append(", \"transcodesJpeg\": ").append(prevNum < 8)
            .append(", \"estimatedTranscodedOutput\": \"").append((int) Math.ceil(prevW3x * prevNum / 8.0)).append("x").append((int) Math.ceil(prevH3x * prevNum / 8.0)).append("\"")
            .append(", \"downsampleSampleSize\": ").append(prevSample)
            .append(", \"estimatedDownsampleOutput\": \"").append(prevW3x / prevSample).append("x").append(prevH3x / prevSample).append("\"")
            .append(", \"actualDeviceDecodedSize\": \"pending_real_device_verification\" }\n");
        json.append("      },\n");

        // All density dimensions
        json.append("      \"previewDimensionsByDensity\": [");
        for (int di = 0; di < densities.length; di++) {
          PreviewSpec sp = deriveCameraPreviewSpec(280, densities[di]);
          int[] d = computePreviewDimensions(sample.width, sample.height, sp);
          int dw = d != null ? d[0] : sample.width;
          int dh = d != null ? d[1] : sample.height;
          if (di > 0) json.append(", ");
          json.append("{\"density\": ").append(densities[di])
              .append(", \"framePx\": ").append((int) Math.ceil(280 * densities[di]))
              .append(", \"generated\": ").append(d != null)
              .append(", \"width\": ").append(dw)
              .append(", \"height\": ").append(dh).append("}");
        }
        json.append("]\n");
        json.append("    }").append(si < cameraSamples.size() - 1 ? "," : "").append("\n");
      }
      json.append("  ],\n");

      // 2. List thumbnail decode comparison matrix (Home & Records: 52dp x 52dp)
      List<SampleSpec> listSources = List.of(
        new SampleSpec("aspect_4_3", "4:3", 4000, 3000),
        new SampleSpec("aspect_3_4", "3:4", 3000, 4000),
        new SampleSpec("aspect_16_9", "16:9", 4000, 2250),
        new SampleSpec("aspect_1_1", "1:1", 3000, 3000)
      );
      List<ListCandidate> candidates = List.of(
        new ListCandidate("baseline_auto_320", "Baseline: auto + 320px thumb", "auto", 1.0f, 320),
        new ListCandidate("cand_resize_320", "Candidate C1: resizeMethod=resize + 320px thumb", "resize", 1.0f, 320),
        new ListCandidate("cand_scale_320", "Control: resizeMethod=scale + 320px thumb", "scale", 1.0f, 320),
        new ListCandidate("cand_mult075_320", "Candidate C2: resizeMultiplier=0.75 + 320px thumb", "auto", 0.75f, 320),
        new ListCandidate("cand_tier240_auto", "Candidate C3a: 240px thumb tier + auto", "auto", 1.0f, 240),
        new ListCandidate("cand_tier192_auto", "Candidate C3b: 192px thumb tier + auto", "auto", 1.0f, 192),
        new ListCandidate("cand_tier128_auto", "Candidate C3c: 128px thumb tier + auto", "auto", 1.0f, 128),
        new ListCandidate("legacy_fallback_auto_2048", "Legacy fallback: auto + 2048px main", "auto", 1.0f, 2048),
        new ListCandidate("legacy_fallback_resize_2048", "Legacy fallback: resizeMethod=resize + 2048px main", "resize", 1.0f, 2048),
        new ListCandidate("legacy_fallback_scale_2048", "Legacy fallback control: resizeMethod=scale + 2048px main", "scale", 1.0f, 2048)
      );

      // Pre-generate real synthetic JPEGs for each (aspect, artifactMaxEdge)
      int[] edges = new int[]{320, 240, 192, 128, 2048};
      json.append("  \"listThumbnailMatrix\": [\n");
      List<String> entries = new ArrayList<>();
      for (SampleSpec src : listSources) {
        BufferedImage full = createSyntheticPhoto(src.width, src.height);
        for (ListCandidate cand : candidates) {
          int[] artDims = boundedMaxEdge(src.width, src.height, cand.artifactMaxEdge);
          File jpeg = new File(workDir, src.id + "." + cand.artifactMaxEdge + ".jpg");
          if (!jpeg.exists()) {
            BufferedImage scaled = scaleImage(full, artDims[0], artDims[1]);
            writeJpeg(scaled, jpeg, cand.artifactMaxEdge == 2048 ? 0.85f : 0.80f);
          }
          int[] verifiedDims = readJpegDimensions(jpeg);
          long jpegBytes = jpeg.length();

          for (double density : densities) {
            int viewPx = (int) Math.round(52.0 * density);
            boolean shouldResize = rnShouldResizeLocalFile(cand.resizeMethod);
            ResizeOptions resizeOpts = shouldResize
              ? new ResizeOptions(Math.round(viewPx * cand.resizeMultiplier), Math.round(viewPx * cand.resizeMultiplier))
              : null;

            EncodedImage encoded = makeEncodedImage(jpeg, verifiedDims[0], verifiedDims[1]);
            int numerator = JpegTranscoderUtils.getSoftwareNumerator(RotationOptions.autoRotate(), resizeOpts, encoded, true);
            int sampleSize = DownsampleUtil.determineSampleSize(RotationOptions.autoRotate(), resizeOpts, encoded, FRESCO_MAX_BITMAP_DIMENSION);
            encoded.close();

            int nativeOutW = numerator < 8 ? (int) Math.ceil(verifiedDims[0] * numerator / 8.0) : verifiedDims[0];
            int nativeOutH = numerator < 8 ? (int) Math.ceil(verifiedDims[1] * numerator / 8.0) : verifiedDims[1];
            int dsOutW = Math.max(1, verifiedDims[0] / sampleSize);
            int dsOutH = Math.max(1, verifiedDims[1] / sampleSize);

            double nativeUpscale = (double) viewPx / Math.min(nativeOutW, nativeOutH);
            double dsUpscale = (double) viewPx / Math.min(dsOutW, dsOutH);

            StringBuilder row = new StringBuilder();
            row.append("    { ")
              .append("\"aspect\": \"").append(src.aspect).append("\", ")
              .append("\"candidateId\": \"").append(cand.id).append("\", ")
              .append("\"candidateLabel\": \"").append(esc(cand.label)).append("\", ")
              .append("\"viewDp\": 52, ")
              .append("\"density\": ").append(density).append(", ")
              .append("\"viewPx\": ").append(viewPx).append(", ")
              .append("\"resizeMethod\": \"").append(cand.resizeMethod).append("\", ")
              .append("\"resizeMultiplier\": ").append(cand.resizeMultiplier).append(", ")
              .append("\"shouldResize\": ").append(shouldResize).append(", ")
              .append("\"artifactWidth\": ").append(verifiedDims[0]).append(", ")
              .append("\"artifactHeight\": ").append(verifiedDims[1]).append(", ")
              .append("\"artifactJpegBytes\": ").append(jpegBytes).append(", ")
              .append("\"requestedResizeWidth\": ").append(resizeOpts != null ? resizeOpts.width : "null").append(", ")
              .append("\"requestedResizeHeight\": ").append(resizeOpts != null ? resizeOpts.height : "null").append(", ")
              .append("\"frescoNativeTranscoderNumerator\": ").append(numerator).append(", ")
              .append("\"frescoNativeTranscoderCanResize\": ").append(numerator < 8).append(", ")
              .append("\"frescoNativeEstimatedWidth\": ").append(nativeOutW).append(", ")
              .append("\"frescoNativeEstimatedHeight\": ").append(nativeOutH).append(", ")
              .append("\"frescoNativeEstimatedArgbBytes\": ").append((long) nativeOutW * nativeOutH * 4L).append(", ")
              .append("\"frescoNativeCoverUpscaleRatio\": ").append(fmt(nativeUpscale)).append(", ")
              .append("\"frescoDownsampleSampleSize\": ").append(sampleSize).append(", ")
              .append("\"frescoDownsampleEstimatedWidth\": ").append(dsOutW).append(", ")
              .append("\"frescoDownsampleEstimatedHeight\": ").append(dsOutH).append(", ")
              .append("\"frescoDownsampleEstimatedArgbBytes\": ").append((long) dsOutW * dsOutH * 4L).append(", ")
              .append("\"frescoDownsampleCoverUpscaleRatio\": ").append(fmt(dsUpscale)).append(", ")
              .append("\"actualDeviceDecodedSize\": \"pending_real_device_verification\"")
              .append(" }");
            entries.add(row.toString());
          }
        }
      }
      for (int i = 0; i < entries.size(); i++) {
        json.append(entries.get(i)).append(i < entries.size() - 1 ? "," : "").append("\n");
      }
      json.append("  ]\n");
      json.append("}\n");
      System.out.print(json);
    } finally {
      File[] files = workDir.listFiles();
      if (files != null) {
        for (File f : files) f.delete();
      }
      workDir.delete();
    }
  }
}
