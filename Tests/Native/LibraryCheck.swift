import Foundation
import PDFKit
import UIKit
import UniformTypeIdentifiers
import PencilKit

@main struct LibraryCheck {
    @MainActor static func main() throws {
        let fm = FileManager.default
        let scratch = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? fm.removeItem(at: scratch) }
        let root = scratch.appendingPathComponent("Library")
        try fm.createDirectory(at: root, withIntermediateDirectories: true)
        let empty = LocalLibrary.overview(books: try LocalLibrary.books(in: root), root: root, preferredID: "")
        precondition(empty.lastBook == nil && empty.nextReview == nil)

        let file = scratch.appendingPathComponent("Practice.pdf")
        let original = UIGraphicsPDFRenderer(bounds: CGRect(x: 0, y: 0, width: 300, height: 420)).pdfData { pdf in
            for page in 1...2 {
                pdf.beginPage()
                ("Exercise \(page)" as NSString).draw(at: CGPoint(x: 24, y: 24), withAttributes: [.font: UIFont.systemFont(ofSize: 20)])
            }
        }
        try original.write(to: file)
        let book = try LocalLibrary.importHandout(from: file, into: root)
        let folder = root.appendingPathComponent("Study/" + book.digest)
        let saved = try Data(contentsOf: folder.appendingPathComponent("References/Practice.pdf"))
        precondition(saved == original)
        let pdf = PDFDocument(url: folder.appendingPathComponent("reference.pdf"))
        precondition(pdf?.pageCount == 2)

        let problems: [[String: Any]] = [
            ["id": "earlier", "prompt": "Estimate the slope.", "review": ["due": 10, "completed": false]],
            ["id": "current", "prompt": "Explain the intercept.", "review": ["due": 1, "completed": true]],
            ["id": "future", "prompt": "Read the axes.", "review": ["due": 9_999, "completed": false]]
        ]
        let evidence: [String: Any] = [
            "action": "hint", "origin": "private tutor", "assistance": "assisted", "session": "study",
            "problem": "current", "page": book.id, "documentPage": 2, "revision": 4,
            "policy": ["version": "test", "skill": "hint"],
            "crop": ["hash": "sample", "revision": 4, "rect": ["x": 2.0, "y": 4.0, "width": 8.0, "height": 6.0]]
        ]
        let graph: [String: Any] = [
            "version": 1, "nodes": [["id": "turn", "kind": "hint", "label": "Read the slope", "evidence": evidence]],
            "edges": [["from": "current", "to": "earlier", "kind": "reviewOf", "cue": "changed example"]]
        ]
        let session: [String: Any] = ["version": 1, "session": "study", "key": book.id, "index": 1, "problems": problems, "graph": graph]
        let state = try JSONSerialization.data(withJSONObject: session)
        try state.write(to: folder.appendingPathComponent("session.json"))
        try Data(#"{"page":1}"#.utf8).write(to: folder.appendingPathComponent("reference-position.json"))
        let list = try LocalLibrary.books(in: root)
        let overview = LocalLibrary.overview(books: list, root: root, preferredID: "", now: Date(timeIntervalSince1970: 1))
        precondition(overview.lastBook?.id == book.id && overview.lastProblem == "Explain the intercept.")
        precondition(overview.nextReview?.problemID == "earlier" && overview.thumbnail != nil)
        let preferred = LocalLibrary.overview(books: list, root: root, preferredID: LocalBook.pad.id)
        precondition(preferred.lastBook?.id == LocalBook.pad.id)

        let backup = try LocalLibrary.export(books: list, root: root)
        defer { try? fm.removeItem(at: backup.deletingLastPathComponent()) }
        for graphFile in [backup.appendingPathComponent("learning-graph.json"), backup.appendingPathComponent(book.id + "/learning-graph.json")] {
            let recovered = try JSONDecoder().decode(HistoryGraph.self, from: Data(contentsOf: graphFile))
            let receipt = recovered.nodes.first?.evidence
            precondition(receipt?.policy.skill == "hint" && receipt?.crop?.revision == 4 && receipt?.documentPage == 2)
            precondition(recovered.edges.first?.cue == "changed example")
        }
        let target = scratch.appendingPathComponent("Restored")
        _ = try LocalLibrary.restore(from: backup, into: target)
        let restored = try LocalLibrary.restore(from: backup, into: target)
        let restoredFolder = target.appendingPathComponent("Study/" + book.digest)
        let restoredState = try Data(contentsOf: restoredFolder.appendingPathComponent("session.json"))
        let restoredOriginal = try Data(contentsOf: restoredFolder.appendingPathComponent("References/Practice.pdf"))
        precondition(restored.count == 2 && restoredState == state && restoredOriginal == original)
        let newLocal = Data("A later annotation".utf8)
        let changed = restoredFolder.appendingPathComponent("annotated.txt")
        try newLocal.write(to: changed)
        do {
            _ = try LocalLibrary.restore(from: backup, into: target)
            preconditionFailure("Restore replaced divergent work")
        } catch {}
        let retained = try Data(contentsOf: changed)
        precondition(retained == newLocal)

        let bad = scratch.appendingPathComponent("Broken.pdf")
        try Data("This is not a PDF".utf8).write(to: bad)
        do {
            _ = try LocalLibrary.importHandout(from: bad, into: root)
            preconditionFailure("An invalid handout became a notebook")
        } catch {}
        let finalList = try LocalLibrary.books(in: root)
        let folders = try fm.contentsOfDirectory(at: root.appendingPathComponent("Study"), includingPropertiesForKeys: nil)
        precondition(finalList.count == 2 && folders.count == 1)
        try checkFormats(scratch, root)
        try checkDeletion(scratch, target, restoredFolder, book, original)
        print("Native library passed: first run, real PDF, original bytes, resume problem and thumbnail, earliest due review, backup restore twice, divergent local work and malformed import rollback.")
    }

    @MainActor private static func checkFormats(_ scratch: URL, _ root: URL) throws {
        let fm = FileManager.default
        let icon = UIGraphicsImageRenderer(size: CGSize(width: 20, height: 20)).pngData { ctx in
            UIColor.blue.setFill()
            ctx.fill(CGRect(x: 1, y: 1, width: 18, height: 18))
        }
        // Office bytes are an opaque storage fixture. Slide rendering needs
        // Quick Look on a physical iPad with an actual deck.
        let binary = Data([0x50, 0x4B, 0x03, 0x04, 0xFF, 0])
        let cases: [(String, Data)] = [
            ("Philosophy.md", Data("# Ethics\r\n- **Evidence** for [claims](https://example.invalid)\r\n".utf8)),
            ("Terms.txt", Data("**Unformatted**".utf8)),
            ("Diagram.png", icon),
            ("Lecture.PPTX", binary), ("Study.docx", binary), ("Results.xlsx", binary)
        ]
        var source: [String: Data] = [:]
        for (name, bytes) in cases {
            let file = scratch.appendingPathComponent(name)
            try bytes.write(to: file)
            let kind = UTType(filenameExtension: file.pathExtension.lowercased())!
            precondition(LocalLibrary.handoutTypes.contains { kind == $0 || kind.conforms(to: $0) }, "Unrecognized \(name) type: \(kind), supported: \(LocalLibrary.handoutTypes)")
            let book = try LocalLibrary.importHandout(from: file, into: root)
            source[book.digest] = bytes
            let folder = root.appendingPathComponent("Study/" + book.digest)
            let copy = LocalLibrary.initialReference(in: folder)!
            precondition(copy.lastPathComponent == name && copy.path != file.path)
            try fm.removeItem(at: file)
            let recovered = try Data(contentsOf: copy)
            precondition(recovered == bytes)
            let reference = folder.appendingPathComponent("reference.pdf")
            if bytes == binary {
                precondition(LocalLibrary.usesPreview(copy) && !fm.fileExists(atPath: reference.path))
            } else {
                precondition(!LocalLibrary.usesPreview(copy))
                let pdf = PDFDocument(url: reference)!
                precondition(pdf.pageCount == 1)
                if name.hasSuffix(".md") {
                    let words = pdf.string ?? ""
                    precondition(words.contains("Ethics") && words.contains("Evidence") && words.contains("claims"))
                    precondition(!words.contains("#") && !words.contains("**") && !words.contains("example.invalid"))
                }
                if name.hasSuffix(".txt") { precondition(pdf.string?.contains("**Unformatted**") == true) }
            }
        }
        let list = try LocalLibrary.books(in: root)
        let backup = try LocalLibrary.export(books: list, root: root)
        defer { try? fm.removeItem(at: backup.deletingLastPathComponent()) }
        let target = scratch.appendingPathComponent("FormatRestore")
        _ = try LocalLibrary.restore(from: backup, into: target)
        for (digest, bytes) in source {
            let folder = target.appendingPathComponent("Study/" + digest)
            let copy = LocalLibrary.initialReference(in: folder)!
            let restored = try Data(contentsOf: copy)
            precondition(restored == bytes)
            // A corrupted sidecar cannot redirect a tab to another file.
            let index = folder.appendingPathComponent("initial-reference.json")
            try JSONEncoder().encode("../initial-reference.json").write(to: index)
            precondition(LocalLibrary.initialReference(in: folder) == nil)
            try fm.removeItem(at: index)
            precondition(LocalLibrary.initialReference(in: folder) == nil)
        }
        print("Native formats passed: Markdown styling, plaintext, image, Office routing, original bytes after restore, untrusted filename, legacy missing index.")
    }

    @MainActor private static func checkDeletion(_ scratch: URL, _ root: URL, _ folder: URL, _ book: LocalBook, _ original: Data) throws {
        let fm = FileManager.default
        let paper = BoardRect(x: 0, y: 0, width: 800, height: 1080)
        let geometry = BoardGeometry(bounds: paper)
        let line = PortableStroke(id: "ink", tool: "pen", color: "#263348", width: 4, points: [[40,40,1],[40,85,1]])
        let codec = InkCodec()
        let drawing = codec.drawing([line], geometry: geometry)
        let packet = PagePacket(version: 1, session: UUID().uuidString, fingerprint: String(repeating: "0", count: 64),
                                key: book.id, title: book.title, page: 1, content: PageContent(notes: "", strokes: [line], bounds: paper),
                                source: SourceSize(width: 800, height: 1080), image: "data:image/png;base64,")
        let store = try DraftStore(directory: root.appendingPathComponent("Drafts"))
        let draft = NativeDraft(packet: packet, drawing: drawing.dataRepresentation(), geometry: BoardGeometryRecord(geometry),
                                fingerprint: packet.fingerprint, pending: true, originals: codec.originals)
        try store.save(draft)
        let sidecars = ["demo-progress.json", "metrics.json", "evaluation.json"]
        for file in sidecars { try Data("{}".utf8).write(to: folder.appendingPathComponent(file)) }
        let elsewhere = root.appendingPathComponent("Study/" + LocalBook.pad.digest)
        try fm.createDirectory(at: elsewhere, withIntermediateDirectories: true)
        let otherSession = elsewhere.appendingPathComponent("session.json")
        try Data("{}".utf8).write(to: otherSession)
        try LocalLibrary.clearStudyHistory(for: book, in: root)
        try LocalLibrary.clearStudyHistory(for: book, in: root)
        for file in sidecars + ["session.json"] { precondition(!fm.fileExists(atPath: folder.appendingPathComponent(file).path)) }
        precondition(fm.fileExists(atPath: otherSession.path))
        let ink = try store.load(book.id)
        precondition(ink?.drawing == draft.drawing)
        let data = try Data(contentsOf: LocalLibrary.initialReference(in: folder)!)
        precondition(data == original)
        for name in ["reference.pdf", "annotated.txt", "reference-position.json"] { precondition(fm.fileExists(atPath: folder.appendingPathComponent(name).path)) }
        let backup = try LocalLibrary.export(books: [book], root: root)
        defer { try? fm.removeItem(at: backup.deletingLastPathComponent()) }
        let restored = scratch.appendingPathComponent("DeletionRestore")
        _ = try LocalLibrary.restore(from: backup, into: restored)
        let restoredDraft = try DraftStore(directory: restored.appendingPathComponent("Drafts")).load(book.id)
        precondition(restoredDraft?.drawing == draft.drawing)
        precondition(!fm.fileExists(atPath: restored.appendingPathComponent("Study/" + book.digest + "/session.json").path))
        print("Native deletion passed: scoped session, demo, metrics and evaluation removal. PencilKit ink, annotations, original, reading position and other notebook recovered.")
    }
}
