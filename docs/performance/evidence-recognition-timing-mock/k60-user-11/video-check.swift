import AVFoundation
import Foundation
import ImageIO
import UniformTypeIdentifiers
import Vision

let media = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
let output = media.appendingPathComponent("verified-frames", isDirectory: true)
try FileManager.default.createDirectory(at: output, withIntermediateDirectories: true)
let clips = try FileManager.default.contentsOfDirectory(at: media, includingPropertiesForKeys: nil)
    .filter { $0.pathExtension == "mp4" }.sorted { $0.lastPathComponent < $1.lastPathComponent }
guard !clips.isEmpty else { throw CocoaError(.fileNoSuchFile) }
var reports: [[String: Any]] = []

for video in clips {
    let asset = AVURLAsset(url: video)
    let duration = try await asset.load(.duration).seconds
    guard duration.isFinite && duration > 0 else { throw CocoaError(.fileReadCorruptFile) }
    let generator = AVAssetImageGenerator(asset: asset)
    generator.appliesPreferredTrackTransform = true
    generator.requestedTimeToleranceBefore = CMTime(value: 1, timescale: 20)
    generator.requestedTimeToleranceAfter = CMTime(value: 1, timescale: 20)
    let label = video.deletingPathExtension().lastPathComponent
    var sequence: [[String: Any]] = []
    var page = ""
    for seconds in stride(from: 0.0, to: duration, by: 0.2) {
        guard let sample = try? await generator.image(at: CMTime(seconds: seconds, preferredTimescale: 600)) else { continue }
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.recognitionLanguages = ["zh-Hans", "en-US"]
        request.regionOfInterest = CGRect(x: 0, y: 0.52, width: 1, height: 0.46)
        try VNImageRequestHandler(cgImage: sample.image).perform([request])
        let observed = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }
        let normalized = observed.map { $0.replacingOccurrences(of: " ", with: "") }
        let symbols: [(String, [String])] = [
            ("progress", ["正在识别", "AI正在识别这张照片"]),
            ("result", ["识别结果"]),
            ("reopened", ["食详情"]),
            ("failure", ["识别照片"]),
            ("records", ["从相册补记", "饮食"]),
        ]
        guard let (found, _) = symbols.first(where: { item in
            normalized.contains(where: { line in item.1.contains(where: { line.contains($0) }) })
        }), found != page else { continue }
        page = found
        let filename = "\(label)-\(found)-\(Int(sample.actualTime.seconds * 1000)).jpg"
        let file = output.appendingPathComponent(filename)
        let destination = CGImageDestinationCreateWithURL(file as CFURL, UTType.jpeg.identifier as CFString, 1, nil)!
        CGImageDestinationAddImage(destination, sample.image, nil)
        guard CGImageDestinationFinalize(destination) else { throw CocoaError(.fileWriteUnknown) }
        sequence.append(["state": found, "video_ms": sample.actualTime.seconds * 1000,
                         "frame": "verified-frames/" + filename])
    }
    reports.append(["label": label, "recording": video.lastPathComponent,
                    "duration_s": duration, "observed_pages": sequence])
}
let data = try JSONSerialization.data(withJSONObject: reports, options: [.prettyPrinted, .sortedKeys])
FileHandle.standardOutput.write(data)
FileHandle.standardOutput.write(Data("\n".utf8))
