#if os(iOS)
import CryptoKit
import Foundation
import Darwin

// The caller restores a user-selected iOS grant before every pass. Keep the
// listing, content revisions and replacements on the folder queue.
struct CloudFiles {
  let root: URL
  let fm = FileManager.default
  private static let hashes: NSCache<NSString, NSString> = {
    let cache = NSCache<NSString, NSString>()
    cache.countLimit = 20000
    return cache
  }()

  init(_ root: URL) throws {
    self.root = root
    guard root.isFileURL, try kind(root) == .typeDirectory else { throw CocoaError(.fileReadNoSuchFile) }
  }

  private func kind(_ url: URL) throws -> FileAttributeType? {
    do { return try fm.attributesOfItem(atPath: url.path)[.type] as? FileAttributeType }
    catch let error as CocoaError where error.code == .fileReadNoSuchFile { return nil }
  }

  private func target(_ path: String, create: Bool = false) throws -> URL {
    let parts = path.components(separatedBy: "/")
    guard parts.allSatisfy({ !$0.isEmpty && !$0.hasPrefix(".") && !$0.contains("\\") && !$0.contains("\0") })
      else { throw CocoaError(.fileReadInvalidFileName) }
    var dir = root
    for part in parts.dropLast() {
      dir = dir.appendingPathComponent(part, isDirectory: true)
      if create, try kind(dir) == nil { try fm.createDirectory(at: dir, withIntermediateDirectories: false) }
      guard try kind(dir) == .typeDirectory else { throw CocoaError(.fileReadNoSuchFile) }
    }
    return dir.appendingPathComponent(parts.last!, isDirectory: false)
  }

  private func hex(_ hash: SHA256.Digest) -> String {
    "sha256:" + hash.map { String(format: "%02x", $0) }.joined()
  }

  private func revision(_ file: URL) throws -> String? {
    guard let type = try kind(file) else { return nil }
    guard type == .typeRegular else { throw CocoaError(.fileReadUnsupportedScheme) }
    let input = try FileHandle(forReadingFrom: file)
    defer { try? input.close() }
    var digest = SHA256()
    while let data = try input.read(upToCount: 65536), !data.isEmpty { digest.update(data: data) }
    return hex(digest.finalize())
  }

  // Cache directory scans only. Edits and deletes always check the bytes.
  private func scanRevision(_ file: URL) throws -> String {
    func stamp() -> NSString? {
      var info = stat()
      guard lstat(file.path, &info) == 0,
            max(info.st_mtimespec.tv_sec, info.st_ctimespec.tv_sec) + 2 < Int(Date().timeIntervalSince1970) else { return nil }
      let m = info.st_mtimespec, c = info.st_ctimespec
      return "\(info.st_dev):\(info.st_ino):\(info.st_size):\(m.tv_sec):\(m.tv_nsec):\(c.tv_sec):\(c.tv_nsec):\(file.path)" as NSString
    }
    let key = stamp()
    if let key, let value = Self.hashes.object(forKey: key) { return value as String }
    guard let rev = try revision(file) else { throw CocoaError(.fileReadNoSuchFile) }
    if let key, key == stamp() { Self.hashes.setObject(rev as NSString, forKey: key) }
    return rev
  }

  func list() throws -> [[String: String]] {
    var files = [[String: String]]()
    func visit(_ dir: URL, _ prefix: String) throws {
      for child in try fm.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil) {
        let name = child.lastPathComponent
        if name.hasPrefix(".") { continue }
        if try kind(child) == .typeDirectory {
          try visit(child, prefix + name + "/")
        } else {
          let rev = try scanRevision(child)
          files.append(["path": prefix + name, "rev": rev])
        }
      }
    }
    try visit(root, "")
    return files
  }

  func read(_ path: String, expected: String) throws -> Data {
    let file = try target(path)
    guard try kind(file) == .typeRegular,
          let size = try fm.attributesOfItem(atPath: file.path)[.size] as? NSNumber,
          size.int64Value <= 64 * 1024 * 1024 else { throw CocoaError(.fileReadTooLarge) }
    let data = try Data(contentsOf: file)
    guard hex(SHA256.hash(data: data)) == expected else { throw CocoaError(.fileReadUnknown) }
    return data
  }

  func write(_ path: String, expected: String?, data: Data) throws -> String {
    let file = try target(path, create: true)
    let rev = hex(SHA256.hash(data: data))
    let tmp = file.deletingLastPathComponent().appendingPathComponent(".yhwh-" + UUID().uuidString + ".part")
    try data.write(to: tmp, options: .withoutOverwriting)
    defer { try? fm.removeItem(at: tmp) }
    guard try revision(file) == expected else { throw CocoaError(.fileWriteFileExists) }
    if expected == nil { try fm.moveItem(at: tmp, to: file) }
    else { _ = try fm.replaceItemAt(file, withItemAt: tmp) }
    return rev
  }

  func trash(_ path: String, expected: String) throws {
    let file = try target(path)
    let trash = root.appendingPathComponent(".yhwh-trash", isDirectory: true)
    if try kind(trash) == nil { try fm.createDirectory(at: trash, withIntermediateDirectories: false) }
    guard try kind(trash) == .typeDirectory else { throw CocoaError(.fileWriteFileExists) }
    let slot = trash.appendingPathComponent(UUID().uuidString, isDirectory: true)
    try fm.createDirectory(at: slot, withIntermediateDirectories: false)
    guard try revision(file) == expected else { throw CocoaError(.fileWriteFileExists) }
    try fm.moveItem(at: file, to: slot.appendingPathComponent(file.lastPathComponent))
  }
}
#endif
