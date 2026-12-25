import Foundation

// Only the CI simulator target compiles this file. XCTest can reinstall the
// app into a new container, so resolve Documents inside the launched process.
func seedMixFixture() throws {
    guard ProcessInfo.processInfo.arguments.contains("-SeedMixVideo") else { return }
    let fm = FileManager.default
    let documents = try fm.url(for: .documentDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
    let home = documents.appendingPathComponent("TestMovies", isDirectory: true)
    try fm.createDirectory(at: home, withIntermediateDirectories: true)
    let asset = Bundle.main.url(forResource: "mix-check", withExtension: "mp4")!
    let movie = home.appendingPathComponent(asset.lastPathComponent)
    if !fm.fileExists(atPath: movie.path) { try fm.copyItem(at: asset, to: movie) }
    let folder: [String: Any] = ["id": home.absoluteString, "uri": home.absoluteString, "folder": true,
        "name": home.lastPathComponent, "mime": "inode/directory", "parent": NSNull(),
        "size": NSNull(), "modified": NSNull()]
    let state = documents.appendingPathComponent(".yhwh", isDirectory: true)
    try fm.createDirectory(at: state, withIntermediateDirectories: true)
    let record: [String: Any] = ["revision": 10_000, "value": ["home": folder]]
    try JSONSerialization.data(withJSONObject: record).write(to: state.appendingPathComponent("state-0.json"), options: .atomic)
}
