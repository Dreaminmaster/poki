// swift-tools-version: 5.10
import PackageDescription
let package = Package(
    name: "AdaptiveShadowResearch",
    platforms: [.iOS(.v17), .macOS(.v14)],
    dependencies: [.package(path: "../../../native/ios/PokiCore")],
    targets: [
        .target(name: "AdaptiveShadowResearch", dependencies: [.product(name: "PokiCore", package: "PokiCore")]),
        .testTarget(name: "AdaptiveShadowResearchTests", dependencies: ["AdaptiveShadowResearch", .product(name: "PokiCore", package: "PokiCore")])
    ]
)
