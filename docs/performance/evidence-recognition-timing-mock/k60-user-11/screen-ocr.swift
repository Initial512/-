import Foundation
import ImageIO
import Vision

let path = URL(fileURLWithPath: CommandLine.arguments[1])
guard let src = CGImageSourceCreateWithURL(path as CFURL, nil),
      let frame = CGImageSourceCreateImageAtIndex(src, 0, nil) else {
    throw CocoaError(.fileReadCorruptFile)
}
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.recognitionLanguages = ["zh-Hans", "en-US"]
try VNImageRequestHandler(cgImage: frame).perform([request])
let output = (request.results ?? []).compactMap { row -> [String: Any]? in
    guard let text = row.topCandidates(1).first?.string else { return nil }
    return ["text": text, "x": Int(row.boundingBox.midX * CGFloat(frame.width)),
            "y": Int((1 - row.boundingBox.midY) * CGFloat(frame.height))]
}
FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: output))
