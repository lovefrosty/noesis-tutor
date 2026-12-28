import SwiftUI
import PDFKit
import PencilKit
import CryptoKit
import UniformTypeIdentifiers
import QuickLook

struct LocalBook: Codable, Identifiable {
    let id: String
    let title: String
    static let pad = LocalBook(id: "local-writing-pad", title: "Writing pad")
    var digest: String { SHA256.hash(data: Data(id.utf8)).map { String(format:"%02x",$0) }.joined() }
}

extension LocalBook {
    func paperPacket() throws -> PagePacket {
        if let draft=try DraftStore().load(id),draft.packet.key==id {
            var packet=draft.packet
            packet.title=title
            return packet
        }
        let paper=BoardRect(x:0,y:0,width:800,height:1080)
        return PagePacket(version:1,session:UUID().uuidString,fingerprint:String(repeating:"0",count:64),
                          key:id,title:title,page:1,content:PageContent(notes:"",strokes:[],bounds:paper),
                          source:SourceSize(width:paper.width,height:paper.height),image:"data:image/png;base64,")
    }
}

enum LocalLibrary {
    static func root() throws -> URL {
        var url = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true).appendingPathComponent("Noesis", isDirectory: true)
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        var flags = URLResourceValues()
        flags.isExcludedFromBackup = true
        try url.setResourceValues(flags)
        return url
    }
    static func books() throws -> [LocalBook] {
        try books(in: root())
    }
    static func books(in directory: URL) throws -> [LocalBook] {
        let file = directory.appendingPathComponent("notebooks.json")
        guard FileManager.default.fileExists(atPath: file.path) else { return [.pad] }
        return try JSONDecoder().decode([LocalBook].self, from: Data(contentsOf:file))
    }
    static func add(_ title:String) throws -> LocalBook {
        let book = LocalBook(id:UUID().uuidString, title:title)
        let list = try books() + [book]
        try JSONEncoder().encode(list).write(to:root().appendingPathComponent("notebooks.json"), options:.atomic)
        return book
    }
    static func rename(_ id:String,to title:String) throws -> LocalBook {
        var list=try books()
        guard let index=list.firstIndex(where:{$0.id==id}), !title.isEmpty else{throw NotebookError.invalidPage}
        list[index]=LocalBook(id:id,title:title)
        try JSONEncoder().encode(list).write(to:root().appendingPathComponent("notebooks.json"),options:.atomic)
        return list[index]
    }
    static func importPad(from url:URL)throws -> LocalBook {
        let scoped=url.startAccessingSecurityScopedResource()
        defer{if scoped{url.stopAccessingSecurityScopedResource()}}
        var draft=try JSONDecoder().decode(NativeDraft.self,from:Data(contentsOf:url))
        try draft.packet.validate()
        _ = try PKDrawing(data:draft.drawing)
        let book=LocalBook(id:UUID().uuidString,title:draft.packet.title+" (imported)")
        guard draft.packet.key==LocalBook.pad.id || UUID(uuidString:draft.packet.key) != nil,
              draft.packet.fingerprint==String(repeating:"0",count:64),draft.fingerprint==draft.packet.fingerprint else{throw NotebookError.invalidPage}
        draft.packet.key=book.id;draft.packet.title=book.title
        let store=try DraftStore()
        try store.save(draft)
        do {
            try JSONEncoder().encode(books()+[book]).write(to:root().appendingPathComponent("notebooks.json"),options:.atomic)
        }catch{try? FileManager.default.removeItem(at:store.url(book.id));throw error}
        return book
    }
    static func study(_ book:LocalBook) throws -> URL { try root().appendingPathComponent("Study/"+book.digest) }
    static func graph(_ book:LocalBook) throws -> HistoryGraph? {
        return try readGraph(in:study(book))
    }
    private static func readGraph(in folder:URL) throws -> HistoryGraph? {
        let file = folder.appendingPathComponent("session.json")
        guard FileManager.default.fileExists(atPath:file.path) else {return nil}
        struct Record:Decodable { let graph:HistoryGraph? }
        return try JSONDecoder().decode(Record.self,from:Data(contentsOf:file)).graph
    }
    static func restore(from source:URL, into root:URL) throws -> [LocalBook] {
        let scoped=source.startAccessingSecurityScopedResource()
        defer{if scoped{source.stopAccessingSecurityScopedResource()}}
        let fm=FileManager.default
        func checked(_ url:URL) throws {
            guard url.resolvingSymlinksInPath().standardizedFileURL.path.hasPrefix(source.resolvingSymlinksInPath().standardizedFileURL.path+"/"),
                  try url.resourceValues(forKeys:[.isSymbolicLinkKey]).isSymbolicLink != true else{throw NotebookError.invalidPage}
        }
        let manifest=source.appendingPathComponent("notebooks.json");try checked(manifest)
        guard try manifest.resourceValues(forKeys:[.isRegularFileKey]).isRegularFile == true else { throw NotebookError.invalidPage }
        let incoming=try JSONDecoder().decode([LocalBook].self,from:Data(contentsOf:manifest))
        guard incoming.count<=2000,Set(incoming.map(\.id)).count==incoming.count else{throw NotebookError.invalidPage}
        try fm.createDirectory(at:root,withIntermediateDirectories:true)
        let catalog=root.appendingPathComponent("notebooks.json")
        var list=fm.fileExists(atPath:catalog.path) ? try JSONDecoder().decode([LocalBook].self,from:Data(contentsOf:catalog)):[.pad]
        let store=try DraftStore(directory:root.appendingPathComponent("Drafts"))
        var copies:[(URL,URL)]=[]
        for book in incoming {
            guard !book.title.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty, book.id==LocalBook.pad.id || UUID(uuidString:book.id) != nil else{throw NotebookError.invalidPage}
            let dir=source.appendingPathComponent(book.id);try checked(dir)
            guard try dir.resourceValues(forKeys:[.isDirectoryKey]).isDirectory==true else{throw NotebookError.invalidPage}
            let study=dir.appendingPathComponent("study"),ink=dir.appendingPathComponent("ink.json")
            if fm.fileExists(atPath:study.path) {
                try checked(study)
                guard try study.resourceValues(forKeys: [.isDirectoryKey]).isDirectory == true else { throw NotebookError.invalidPage }
                var traversalError:Error?
                guard let enumFiles=fm.enumerator(at:study,includingPropertiesForKeys:[.isSymbolicLinkKey,.isRegularFileKey,.isDirectoryKey],errorHandler:{_,e in traversalError=e;return false}) else { throw NotebookError.invalidPage }
                while let file=enumFiles.nextObject() as? URL{try checked(file)
                    let info=try file.resourceValues(forKeys:[.isRegularFileKey,.isDirectoryKey])
                    guard info.isDirectory==true || info.isRegularFile==true else{throw NotebookError.invalidPage}
                }
                if let traversalError{throw traversalError}
                let session=study.appendingPathComponent("session.json")
                if fm.fileExists(atPath:session.path) {
                    guard let record=try JSONSerialization.jsonObject(with:Data(contentsOf:session)) as? [String:Any],
                          record["key"] as? String==book.id,record["version"] as? Int==1,
                          let problems=record["problems"] as? [[String:Any]],let index=record["index"] as? Int,problems.indices.contains(index) else{throw NotebookError.invalidPage}
                }
                copies.append((study,root.appendingPathComponent("Study/"+book.digest)))
            }
            if fm.fileExists(atPath:ink.path){
                try checked(ink)
                guard try ink.resourceValues(forKeys:[.isRegularFileKey]).isRegularFile == true else { throw NotebookError.invalidPage }
                let draft=try JSONDecoder().decode(NativeDraft.self,from:Data(contentsOf:ink))
                try draft.packet.validate();_=try PKDrawing(data:draft.drawing)
                guard draft.packet.key==book.id else{throw NotebookError.invalidPage}
                copies.append((ink,store.url(book.id)))
            }
            if !list.contains(where:{$0.id==book.id}) {list.append(book)}
        }
        for (src,dst) in copies where fm.fileExists(atPath:dst.path) {
            guard fm.contentsEqual(atPath:src.path,andPath:dst.path) else{throw StudyError.message("This iPad already has different work in this notebook. Restore into an empty container to keep both versions.")}
        }
        var installed:[URL]=[]
        do{
            for (src,dst) in copies where !fm.fileExists(atPath:dst.path){
                try fm.createDirectory(at:dst.deletingLastPathComponent(),withIntermediateDirectories:true)
                let temp=dst.deletingLastPathComponent().appendingPathComponent(UUID().uuidString)
                defer{try? fm.removeItem(at:temp)}
                try fm.copyItem(at:src,to:temp);try fm.moveItem(at:temp,to:dst);installed.append(dst)
            }
            try JSONEncoder().encode(list).write(to:catalog,options:.atomic)
        }catch{for file in installed{try? fm.removeItem(at:file)};throw error}
        return list
    }
    static func export() throws -> URL {
        try export(books:books(),root:root())
    }
    static func export(books list:[LocalBook],root:URL) throws -> URL {
        let store=try DraftStore(directory:root.appendingPathComponent("Drafts"))
        var graphs:[HistoryGraph]=[]
        let files = FileManager.default
        let staging = files.temporaryDirectory.appendingPathComponent(UUID().uuidString).appendingPathComponent("Noesis export")
        try files.createDirectory(at:staging,withIntermediateDirectories:true)
        do {
            try JSONEncoder().encode(list).write(to:staging.appendingPathComponent("notebooks.json"))
            for book in list {
                guard book.id==LocalBook.pad.id || UUID(uuidString:book.id) != nil else{throw NotebookError.invalidPage}
                let target = staging.appendingPathComponent(book.id)
                try files.createDirectory(at:target,withIntermediateDirectories:true)
                let folder = root.appendingPathComponent("Study/"+book.digest)
                if files.fileExists(atPath:folder.path) {
                    try files.copyItem(at:folder,to:target.appendingPathComponent("study"))
                    if let graph = try readGraph(in:target.appendingPathComponent("study")) {
                        graphs.append(graph)
                        let encoder = JSONEncoder();encoder.outputFormatting = [.prettyPrinted,.sortedKeys]
                        try encoder.encode(graph).write(to:target.appendingPathComponent("learning-graph.json"))
                    }
                }
                let draft = store.url(book.id)
                if files.fileExists(atPath:draft.path) {
                    try files.copyItem(at:draft,to:target.appendingPathComponent("ink.json"))
                    let saved=try JSONDecoder().decode(NativeDraft.self,from:Data(contentsOf:target.appendingPathComponent("ink.json")))
                    do {
                        let drawing=try PKDrawing(data:saved.drawing)
                        if !drawing.strokes.isEmpty {
                            let bounds=drawing.bounds.insetBy(dx:-10,dy:-10)
                            let scale=min(2,2048/max(bounds.width,bounds.height))
                            if let image=drawing.image(from:bounds,scale:scale).pngData(){
                                try image.write(to:target.appendingPathComponent("handwriting.png"))
                            }
                        }
                    }
                }
            }
            let combined=HistoryGraph.combined(graphs)
            let encoder=JSONEncoder()
            encoder.outputFormatting=[.sortedKeys,.prettyPrinted]
            try encoder.encode(combined).write(to:staging.appendingPathComponent("learning-graph.json"))
            return staging
        } catch {try? files.removeItem(at:staging.deletingLastPathComponent());throw error}
    }
}

struct HistoryGraph:Codable {
    struct Evidence: Codable {
        struct Policy: Codable {
            let skill, version: String
            let session, problem, attemptID, turnID: String?
            let revision: Int?
        }
        struct Crop: Codable {
            let hash: String
            let revision: Int?
            let rect: [String: Double]?
        }
        let action, origin, assistance, session, problem, page: String
        let model, documentId, documentHash: String?
        let revision, documentPage: Int?
        let policy: Policy
        let crop: Crop?
        let started, file, reason, scope, observedAt, level, kind: String?
        let priorHelp, revealed: Bool?
        let strokes: Int?
        struct Reference:Codable {let locator, text:String}
        let reference:Reference?
    }
    struct Node: Codable, Identifiable {
        let id, kind, label: String
        let at, origin, assistance, judgment, session, problem, page, operation: String?
        let revision: Int?
        let due: Double?
        let completed: Bool?
        let evidence: Evidence?
        let outcome, attemptID:String?
    }
    struct Edge: Codable, Hashable {
        let from, to, kind: String
        let cue: String?
    }
    static func combined(_ graphs:[HistoryGraph])->HistoryGraph {
        var seen=Set<String>()
        let nodes=graphs.flatMap{$0.nodes}.filter{seen.insert($0.id).inserted}
        return HistoryGraph(version:1,nodes:nodes,edges:graphs.flatMap{$0.edges})
    }
    let version:Int
    let nodes:[Node]
    let edges:[Edge]
}

private extension HistoryGraph.Node {
    var displayTitle: String { kind == "session" ? "Study session" : label }
}

private extension HistoryGraph.Edge {
    func description(from node: HistoryGraph.Node) -> String {
        let outgoing = from == node.id
        switch kind {
        case "hasEvidence": return outgoing ? "Learning evidence" : "Evidence for this problem"
        case "studiesTopic": return outgoing ? "Topic studied" : "Problem in this topic"
        case "studied": return outgoing ? "Studied in this session" : "Study session"
        case "reviewOf": return outgoing ? "Reviews this problem" : "Reviewed later"
        case "practiceOf": return outgoing ? "Practises this problem" : "Practice problem"
        case "assesses": return outgoing ? "Assesses this attempt" : "Assessment"
        case "scheduled": return outgoing ? "Scheduled review" : "Review based on this attempt"
        default: return kind.replacingOccurrences(of: "([a-z])([A-Z])", with: "$1 $2", options: .regularExpression).capitalized
        }
    }
}

struct HistoryView:View {
    let books:[LocalBook]
    @State private var graphs:[String:HistoryGraph] = [:]
    @State private var issue:String?
    var body:some View {
        let combined = HistoryGraph.combined(books.compactMap{graphs[$0.id]})
        let topics = combined.nodes.filter{$0.kind=="topic"}
        List {
            if let issue {Text(issue)}
            if issue == nil && !combined.nodes.contains(where: {$0.kind=="problem"}) {
                ContentUnavailableView("No study history yet", systemImage:"point.3.connected.trianglepath.dotted",
                                       description:Text("Open a notebook and work on a problem. Its attempts and tutor replies will appear here."))
                    .foregroundStyle(StudyAppearance.foreground).listRowBackground(StudyAppearance.librarySurface)
            }
            if !topics.isEmpty {
                Section { ForEach(topics) { node in
                    NavigationLink { GraphNodeView(graph:combined,node:node) } label: {Label(node.displayTitle,systemImage:"tag")}
                }} header: { Text("Topics").foregroundStyle(StudyAppearance.accent) }
                .listRowBackground(StudyAppearance.librarySurface)
            }
            ForEach(books) { book in
                let problems = graphs[book.id]?.nodes.filter{$0.kind=="problem"} ?? []
                if !problems.isEmpty {
                    Section { ForEach(problems) { node in
                        NavigationLink { GraphNodeView(graph:combined,node:node) } label: {Text(node.displayTitle)}
                    }} header: {Text(book.title).foregroundStyle(StudyAppearance.accent)}
                    .listRowBackground(StudyAppearance.librarySurface)
                }
            }
        }.foregroundStyle(StudyAppearance.foreground)
            .studyListAppearance().navigationTitle("Learning graph").onAppear {
                do {for book in books {graphs[book.id]=try LocalLibrary.graph(book)}} catch {issue=error.localizedDescription}
            }
    }
}
struct GraphNodeView:View {
    let graph:HistoryGraph
    let node:HistoryGraph.Node
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var selectedNodeID: String?
    private var neighbors:[HistoryGraph.Node] {Array(edges.compactMap { neighbor($0) }.prefix(6))}
    private var edges: [HistoryGraph.Edge] { graph.edges.filter{$0.from==node.id || $0.to==node.id} }
    private func neighbor(_ edge: HistoryGraph.Edge) -> HistoryGraph.Node? {
        graph.nodes.first{$0.id == (edge.from == node.id ? edge.to : edge.from)}
    }
    var body:some View {
        List {
            Section {
                VStack(alignment:.leading, spacing:8) {
                    Text(node.displayTitle).font(.system(.title2,design:.serif,weight:.medium))
                    if let origin=node.origin {Text(origin).font(.subheadline).foregroundStyle(StudyAppearance.accent)}
                    if let assistance=node.assistance {Text(assistance.capitalized).font(.subheadline)}
                    if let at=node.at, let date=try? Date(at,strategy:.iso8601.time(includingFractionalSeconds:true)) {
                        Text(date.formatted(date:.abbreviated,time:.shortened)).font(.caption).foregroundStyle(StudyAppearance.accent)
                    }
                }.padding(.vertical,6)
                if !neighbors.isEmpty && !typeSize.isAccessibilitySize {
                    GeometryReader { geometry in
                        let width=geometry.size.width
                        let height=geometry.size.height
                        let center=CGPoint(x:width * 0.20,y:height / 2)
                        let targetX=width * 0.67
                        let rowHeight=height / CGFloat(neighbors.count)
                        ZStack(alignment:.topLeading) {
                            Canvas { context,_ in
                                for index in neighbors.indices {
                                    let y=(CGFloat(index)+0.5)*rowHeight
                                    var connector=Path()
                                    connector.move(to:center)
                                    connector.addCurve(to:CGPoint(x:targetX,y:y),
                                                       control1:CGPoint(x:width*0.40,y:center.y),
                                                       control2:CGPoint(x:width*0.42,y:y))
                                    context.stroke(connector,with:.color(StudyAppearance.accent),lineWidth:1.5)
                                }
                            }
                            .accessibilityHidden(true)
                            Text(node.kind.capitalized).font(.subheadline.weight(.semibold)).padding(.horizontal,12)
                                .frame(minHeight:40).foregroundStyle(.white)
                                .background(StudyAppearance.accent,in:Capsule()).position(center)
                            ForEach(Array(neighbors.enumerated()),id:\.offset) { index,other in
                                Button { selectedNodeID=other.id } label:{
                                    Text(other.displayTitle).font(.subheadline).lineLimit(2)
                                        .multilineTextAlignment(.center).padding(.horizontal,6)
                                        .frame(width:min(width*0.49,250),height:48)
                                        .foregroundStyle(.white)
                                        .background(Color(uiColor:StudyAppearance.deep),in:RoundedRectangle(cornerRadius:10))
                                }.buttonStyle(.plain)
                                    .position(x:targetX,y:(CGFloat(index)+0.5)*rowHeight)
                            }
                        }.frame(width:width,height:height)
                    }.frame(height:CGFloat(neighbors.count)*60)
                }
            }.listRowBackground(StudyAppearance.librarySurface)
            Section {
                ForEach(edges,id:\.self){ edge in
                    if let other=neighbor(edge) {
                        NavigationLink { GraphNodeView(graph:graph,node:other) } label:{
                            VStack(alignment:.leading, spacing:4) {
                                Text(other.displayTitle)
                                Text(edge.description(from:node)).font(.caption).foregroundStyle(StudyAppearance.accent)
                            }
                        }
                    }
                }
            } header: { Text("Connections").foregroundStyle(StudyAppearance.accent) }
            .listRowBackground(StudyAppearance.librarySurface)
        }.foregroundStyle(StudyAppearance.foreground)
            .studyListAppearance().navigationTitle("Learning evidence")
            .navigationDestination(item:$selectedNodeID){ id in
                if let next=graph.nodes.first(where:{$0.id==id}) {GraphNodeView(graph:graph,node:next)}
            }
    }
}

struct LibraryExport: UIViewControllerRepresentable {
    let folder:URL
    func makeUIViewController(context:Context)->UIDocumentPickerViewController {
        UIDocumentPickerViewController(forExporting:[folder],asCopy:true)
    }
    func updateUIViewController(_ controller:UIDocumentPickerViewController,context:Context){}
}

struct LibraryOverview {
    struct DueItem {
        let book: LocalBook
        let problemID: String
        let prompt: String
        let due: Double
    }
    var lastBook: LocalBook?
    var lastProblem: String?
    var nextReview: DueItem?
    var thumbnail: UIImage?
}

private final class HandoutTextRenderer: UIPrintPageRenderer {
    override var paperRect: CGRect { CGRect(x: 0, y: 0, width: 320, height: 750) }
    override var printableRect: CGRect { paperRect.insetBy(dx: 18, dy: 22) }
}

// Pass a read-only URL to Quick Look. Links in imported material never
// navigate out of the workspace.
@MainActor final class HandoutPreview: UIViewController, QLPreviewControllerDataSource, QLPreviewControllerDelegate {
    private let url: URL

    private func canDisplayHandout(_ url: URL) -> Bool {
        #if targetEnvironment(macCatalyst) && compiler(<6.2)
        return QLPreviewController.canPreviewItem(url as NSURL)
        #else
        return QLPreviewController.canPreview(url as NSURL)
        #endif
    }

    init(url: URL) {
        self.url = url
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { fatalError("Use init(url:)") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = StudyAppearance.raised
        guard LocalLibrary.usesPreview(url), LocalLibrary.isLocalFile(url),
              canDisplayHandout(url) else {
            let message = UILabel()
            message.font = .preferredFont(forTextStyle: .body)
            message.adjustsFontForContentSizeCategory = true
            message.textColor = StudyAppearance.snow
            message.numberOfLines = 0
            message.textAlignment = .center
            message.text = "This device can’t preview \(url.lastPathComponent). Your original is saved. Import a PDF copy to read it beside your notes."
            message.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(message)
            NSLayoutConstraint.activate([
                message.leadingAnchor.constraint(equalTo: view.layoutMarginsGuide.leadingAnchor),
                message.trailingAnchor.constraint(equalTo: view.layoutMarginsGuide.trailingAnchor),
                message.centerYAnchor.constraint(equalTo: view.centerYAnchor)
            ])
            return
        }
        let controller = QLPreviewController()
        controller.dataSource = self
        controller.delegate = self
        addChild(controller)
        controller.view.frame = view.bounds
        controller.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(controller.view)
        controller.didMove(toParent: self)
    }

    func numberOfPreviewItems(in controller: QLPreviewController) -> Int { 1 }
    func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem { url as NSURL }
    nonisolated func previewController(_ controller: QLPreviewController, shouldOpen url: URL, for item: QLPreviewItem) -> Bool { false }
    nonisolated func previewController(_ controller: QLPreviewController, editingModeFor item: QLPreviewItem) -> QLPreviewItemEditingMode { .disabled }
}

extension LocalLibrary {
    private static let officeExtensions = ["pptx", "docx", "xlsx"]
    private static let markdownExtensions = ["md", "markdown"]
    static var handoutTypes: [UTType] {
        [.pdf, .image, .plainText, .commaSeparatedText, .sourceCode] +
            (officeExtensions + markdownExtensions).compactMap { UTType(filenameExtension: $0) }
    }
    static func usesPreview(_ url: URL) -> Bool {
        officeExtensions.contains(url.pathExtension.lowercased())
    }

    fileprivate static func isLocalFile(_ url: URL) -> Bool {
        guard url.isFileURL,
              let info = try? url.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey, .fileSizeKey]),
              info.isSymbolicLink != true, info.isRegularFile == true, (info.fileSize ?? 0) > 0 else { return false }
        return true
    }

    // Store only a relative filename. Imported backup metadata must never
    // cause the reader to access a file outside this notebook.
    static func initialReference(in folder: URL) -> URL? {
        let index = folder.appendingPathComponent("initial-reference.json")
        guard isLocalFile(index), let data = try? Data(contentsOf: index),
              let name = try? JSONDecoder().decode(String.self, from: data),
              !name.isEmpty, name != ".", name != "..", !name.contains("/"), !name.contains("\0") else { return nil }
        let references = folder.appendingPathComponent("References", isDirectory: true)
        let file = references.appendingPathComponent(name)
        guard isLocalFile(file), (try? references.resourceValues(forKeys: [.isSymbolicLinkKey]))?.isSymbolicLink == false,
              file.resolvingSymlinksInPath().deletingLastPathComponent().standardizedFileURL.path ==
              references.resolvingSymlinksInPath().standardizedFileURL.path else { return nil }
        return file
    }

    // Confirm one notebook in the library. Preflight every target so an
    // unexpected directory in a restored backup can never be removed here.
    static func clearStudyHistory(for book: LocalBook, in root: URL) throws {
        let folder = root.appendingPathComponent("Study/" + book.digest, isDirectory: true)
        let files = FileManager.default
        guard files.fileExists(atPath: folder.path) else { return }
        guard folder.resolvingSymlinksInPath().standardizedFileURL.path ==
                root.resolvingSymlinksInPath().standardizedFileURL.appendingPathComponent("Study/" + book.digest).path else {
            throw NotebookError.invalidPage
        }
        let targets = ["metrics.json", "demo-progress.json", "session.json", "evaluation.json"]
            .map { folder.appendingPathComponent($0) }.filter { files.fileExists(atPath: $0.path) }
        for file in targets {
            let info = try file.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey])
            guard info.isRegularFile == true, info.isSymbolicLink != true else { throw NotebookError.invalidPage }
        }
        for file in targets { try files.removeItem(at: file) }
    }

    // Render common Markdown locally. Copy only characters and font traits
    // from parsed runs so links and media never trigger remote loads.
    @MainActor private static func renderedMarkdown(_ text: String) -> NSAttributedString {
        let output = NSMutableAttributedString(string: "")
        var code = false
        let options = AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
        for raw in text.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: .newlines) {
            if raw.hasPrefix("```") { code.toggle(); continue }
            var line = raw
            let marks = line.prefix { $0 == "#" }.count
            let heading = !code && (1...6).contains(marks) && line.dropFirst(marks).first == " "
            if heading { line = String(line.dropFirst(marks + 1)) }
            if !code, ["- ", "* ", "+ "].contains(String(line.prefix(2))) { line = "  •  " + line.dropFirst(2) }
            if !code && line.hasPrefix("> ") { line = "  │  " + line.dropFirst(2) }
            let size: CGFloat = heading ? max(17, 25 - CGFloat(marks) * 3) : 16
            func append(_ value: String, intent: InlinePresentationIntent = []) {
                let bold = heading || intent.contains(.stronglyEmphasized)
                var font = code || intent.contains(.code)
                    ? UIFont.monospacedSystemFont(ofSize: 13, weight: .regular)
                    : UIFont.systemFont(ofSize: size, weight: bold ? .semibold : .regular)
                if intent.contains(.emphasized),
                   let descriptor = font.fontDescriptor.withSymbolicTraits(font.fontDescriptor.symbolicTraits.union(.traitItalic)) {
                    font = UIFont(descriptor: descriptor, size: font.pointSize)
                }
                output.append(NSAttributedString(string: value, attributes: [.font: font, .foregroundColor: StudyAppearance.deep]))
            }
            if !code, let inline = try? AttributedString(markdown: line, options: options) {
                for run in inline.runs {
                    append(String(inline.characters[run.range]), intent: run.inlinePresentationIntent ?? [])
                }
            } else { append(line) }
            append("\n")
        }
        return output
    }

    @MainActor static func referenceDocument(from url: URL) throws -> PDFDocument {
        guard isLocalFile(url), !usesPreview(url) else { throw StudyError.message("Open a local document in its viewer.") }
        let type = UTType(filenameExtension: url.pathExtension)
        if url.pathExtension.lowercased() == "pdf" || type?.conforms(to: .pdf) == true {
            guard let pdf = PDFDocument(url: url), pdf.pageCount > 0, !pdf.isLocked else {
                throw StudyError.message("Choose an unlocked PDF with at least one page.")
            }
            return pdf
        }
        if type?.conforms(to: .plainText) != true, let image = UIImage(contentsOfFile: url.path),
           let page = PDFPage(image: image) {
            let doc = PDFDocument()
            doc.insert(page, at: 0)
            return doc
        }
        guard let text = try? String(contentsOf: url, encoding: .utf8), !text.isEmpty else {
            throw StudyError.message("Choose an unlocked PDF, image, or UTF-8 text file.")
        }
        let formatter: UISimpleTextPrintFormatter
        if markdownExtensions.contains(url.pathExtension.lowercased()) {
            formatter = UISimpleTextPrintFormatter(attributedText: renderedMarkdown(text))
        } else {
            formatter = UISimpleTextPrintFormatter(text: text)
            formatter.font = .systemFont(ofSize: 14)
        }
        let renderer = HandoutTextRenderer()
        renderer.addPrintFormatter(formatter, startingAtPageAt: 0)
        let bytes = UIGraphicsPDFRenderer(bounds: renderer.paperRect).pdfData { context in
            for page in 0..<renderer.numberOfPages {
                context.beginPage()
                renderer.drawPage(at: page, in: renderer.paperRect)
            }
        }
        guard let pdf = PDFDocument(data: bytes), pdf.pageCount > 0 else {
            throw StudyError.message("This text could not be displayed.")
        }
        return pdf
    }

    @MainActor static func importHandout(from url: URL, into directory: URL) throws -> LocalBook {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        guard isLocalFile(url) else { throw StudyError.message("Choose a nonempty document in Files.") }
        let title = url.deletingPathExtension().lastPathComponent
        let book = LocalBook(id: UUID().uuidString, title: title.isEmpty ? "Handout" : title)
        let folder = directory.appendingPathComponent("Study/" + book.digest, isDirectory: true)
        let originals = folder.appendingPathComponent("References", isDirectory: true)
        let original = originals.appendingPathComponent(url.lastPathComponent)
        let fm = FileManager.default
        do {
            try fm.createDirectory(at: originals, withIntermediateDirectories: true)
            try fm.copyItem(at: url, to: original)
            if !usesPreview(original) {
                let document = try referenceDocument(from: original)
                guard let bytes = document.dataRepresentation() else { throw NotebookError.invalidPage }
                try bytes.write(to: folder.appendingPathComponent("reference.pdf"), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            }
            try JSONEncoder().encode(original.lastPathComponent).write(
                to: folder.appendingPathComponent("initial-reference.json"), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            let updated = try books(in: directory) + [book]
            try JSONEncoder().encode(updated).write(to: directory.appendingPathComponent("notebooks.json"), options: .atomic)
            return book
        } catch {
            try? fm.removeItem(at: folder)
            throw error
        }
    }

    @MainActor static func overview(books: [LocalBook], root: URL, preferredID: String, now: Date = Date()) -> LibraryOverview {
        struct Entry: Decodable {
            struct Problem: Decodable {
                struct Review: Decodable { let due: Double; let completed: Bool }
                let id, prompt: String
                let review: Review?
            }
            let index: Int
            let problems: [Problem]
        }
        var overview = LibraryOverview()
        let preferred = books.first { $0.id == preferredID }
        var newest = Date.distantPast
        let dueBefore = now.timeIntervalSince1970 * 1000
        for book in books {
            let record = root.appendingPathComponent("Study/" + book.digest + "/session.json")
            let entry = (try? Data(contentsOf: record)).flatMap { try? JSONDecoder().decode(Entry.self, from: $0) }
            let draft = root.appendingPathComponent("Drafts/" + book.digest + ".json")
            let modified = [record, draft].compactMap {
                try? $0.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
            }.max()
            if preferred?.id == book.id || (preferred == nil && (modified ?? .distantPast) > newest) {
                newest = modified ?? .distantPast
                overview.lastBook = book
                overview.lastProblem = entry.flatMap { $0.problems.indices.contains($0.index) ? $0.problems[$0.index].prompt : nil }
            }
            for problem in entry?.problems ?? [] {
                guard let review = problem.review, !review.completed, review.due <= dueBefore,
                      review.due < (overview.nextReview?.due ?? .infinity) else { continue }
                overview.nextReview = .init(book: book, problemID: problem.id, prompt: problem.prompt, due: review.due)
            }
        }
        if let book = overview.lastBook {
            let draftURL = root.appendingPathComponent("Drafts/" + book.digest + ".json")
            if let bytes = try? Data(contentsOf: draftURL), let draft = try? JSONDecoder().decode(NativeDraft.self, from: bytes),
               let ink = try? PKDrawing(data: draft.drawing), !ink.strokes.isEmpty {
                let bounds = ink.bounds.insetBy(dx: -6, dy: -6)
                overview.thumbnail = ink.image(from: bounds, scale: min(2, 160 / max(bounds.width, bounds.height)))
            } else {
                let folder = root.appendingPathComponent("Study/" + book.digest)
                if let pdf = PDFDocument(url: folder.appendingPathComponent("reference.pdf")) {
                    let position = (try? Data(contentsOf: folder.appendingPathComponent("reference-position.json")))
                        .flatMap { try? JSONDecoder().decode([String: Double].self, from: $0) }
                    let savedPage = position?["page"] ?? 0
                    let index = savedPage >= 0 && savedPage < Double(pdf.pageCount) ? Int(savedPage) : 0
                    overview.thumbnail = pdf.page(at: index)?.thumbnail(of: CGSize(width: 100, height: 120), for: .cropBox)
                }
            }
        }
        return overview
    }
}
