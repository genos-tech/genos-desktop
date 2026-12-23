// Lists the on-screen windows of one program, as macOS sees them, and fails when there is none.
import CoreGraphics
import Foundation

let owner = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "Genos"
let all = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? []
var found = 0
for window in all where window[kCGWindowOwnerName as String] as? String == owner {
    let bounds = window[kCGWindowBounds as String] as? [String: Any] ?? [:]
    let layer = window[kCGWindowLayer as String] as? Int ?? -1
    let width = bounds["Width"] as? Double ?? 0
    let height = bounds["Height"] as? Double ?? 0
    print("window of \(owner): layer \(layer), \(Int(width)) x \(Int(height))")
    if layer == 0 && width > 300 && height > 300 { found += 1 }
}
if found == 0 {
    print("No app window of \(owner) is on screen.")
    exit(1)
}
