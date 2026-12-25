#if os(iOS)
import Foundation
import ImageIO
import UniformTypeIdentifiers

private struct RotationError: LocalizedError {
    let errorDescription: String?
    init(_ message: String) { errorDescription=message }
}

func rotatePhoto(_ file: URL, turns: Int, size: Int?, modified: Double?) throws -> [String:Any] {
    guard file.isFileURL, (1...3).contains(turns) else { throw RotationError("Choose a quarter turn.") }
    let fm=FileManager.default
    func stamp(_ target: URL) throws -> (Int,Double) {
        let v=try target.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey,.fileSizeKey,.contentModificationDateKey])
        guard v.isRegularFile==true,v.isSymbolicLink != true,let bytes=v.fileSize,let date=v.contentModificationDate else { throw RotationError("Choose a regular image file.") }
        return (bytes,date.timeIntervalSince1970*1000)
    }
    let changed=RotationError("This image changed on disk. Reopen it before rotating.")
    let before=try stamp(file)
    if let size,size != before.0 { throw changed }
    if let modified,abs(modified-before.1)>=1 { throw changed }
    let stage=file.deletingLastPathComponent().appendingPathComponent("."+UUID().uuidString)
    defer { try? fm.removeItem(at:stage) }
    guard let source=CGImageSourceCreateWithURL(file as CFURL,nil),let type=CGImageSourceGetType(source),
          [UTType.jpeg.identifier,UTType.png.identifier].contains(type as String), CGImageSourceGetCount(source)==1 else {
        throw RotationError("Choose a static JPEG or PNG.")
    }
    let metadata=CGImageSourceCopyPropertiesAtIndex(source,0,nil) as? [CFString:Any]
    let previous=metadata?[kCGImagePropertyOrientation] as? Int ?? 1
    guard (1...8).contains(previous) else { throw RotationError("Unknown image orientation.") }
    let clockwise=[0,6,7,8,5,2,3,4,1]
    var next=previous
    for _ in 0..<turns { next=clockwise[next] }
    guard let writer=CGImageDestinationCreateWithURL(stage as CFURL,type,1,nil),
          CGImageDestinationCopyImageSource(writer,source,[kCGImageDestinationOrientation:next] as CFDictionary,nil),
          let saved=CGImageSourceCreateWithURL(stage as CFURL,nil),
          let info=CGImageSourceCopyPropertiesAtIndex(saved,0,nil) as? [CFString:Any],
          (info[kCGImagePropertyOrientation] as? Int ?? 1)==next else {
        throw RotationError("ImageIO could not save this orientation without changing the original pixels.")
    }
    let coordinator=NSFileCoordinator(filePresenter:nil)
    var coordination:NSError?,failure:Error?
    coordinator.coordinate(writingItemAt:file,options:.forReplacing,error:&coordination) { dest in
        do {
            let latest=try stamp(dest)
            guard latest.0==before.0,latest.1==before.1 else { throw changed }
            _=try fm.replaceItemAt(dest,withItemAt:stage)
        } catch { failure=error }
    }
    if let coordination { throw coordination }
    if let failure { throw failure }
    let after=try stamp(file)
    return ["uri":file.absoluteString,"name":file.lastPathComponent,"folder":false,"size":after.0,"modified":after.1]
}
#endif
