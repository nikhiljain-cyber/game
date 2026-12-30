import AppKit
import CoreImage
import ImageIO
import Vision

guard CommandLine.arguments.count == 3 else {
    fatalError("usage: cutoutPerson.swift input.png output.png")
}
let inputURL = URL(fileURLWithPath: CommandLine.arguments[1])
let outputURL = URL(fileURLWithPath: CommandLine.arguments[2])
guard let source = NSImage(contentsOf: inputURL),
      let cgSource = source.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
    fatalError("could not open input image")
}

let request = VNGeneratePersonSegmentationRequest()
request.qualityLevel = .accurate
request.outputPixelFormat = kCVPixelFormatType_OneComponent8
try VNImageRequestHandler(cgImage: cgSource).perform([request])
guard let observation = request.results?.first else {
    fatalError("Vision found no person")
}

let sourceCI = CIImage(cgImage: cgSource)
let rawMask = CIImage(cvPixelBuffer: observation.pixelBuffer)
let sx = sourceCI.extent.width / rawMask.extent.width
let sy = sourceCI.extent.height / rawMask.extent.height
let mask = rawMask.transformed(by: CGAffineTransform(scaleX: sx, y: sy))
let clear = CIImage(color: CIColor.clear).cropped(to: sourceCI.extent)
let composite = sourceCI.applyingFilter("CIBlendWithMask", parameters: [
    kCIInputBackgroundImageKey: clear,
    kCIInputMaskImageKey: mask
]).cropped(to: sourceCI.extent)
let context = CIContext(options: [.useSoftwareRenderer: false])
guard let output = context.createCGImage(composite, from: sourceCI.extent),
      let destination = CGImageDestinationCreateWithURL(outputURL as CFURL, "public.png" as CFString, 1, nil) else {
    fatalError("could not write output")
}
CGImageDestinationAddImage(destination, output, nil)
guard CGImageDestinationFinalize(destination) else { fatalError("PNG write failed") }
print("Saved foreground cutout: \(outputURL.path) (\(output.width)x\(output.height))")
