import SwiftUI
import UIKit
import UniformTypeIdentifiers

#if !NOESIS_UI_QA
@main struct NoesisApp: App {
    var body: some Scene {
        WindowGroup { NoesisHome() }
    }
}
#endif

struct NoesisHome: View {
    private enum ImportKind {
        case handout, backup, pad
        var types: [UTType] {
            switch self {
            case .handout: return LocalLibrary.handoutTypes
            case .backup: return [.folder]
            case .pad: return [.json]
            }
        }
    }

    @State private var books: [LocalBook]
    @State private var overview: LibraryOverview
    @State private var didResume = false
    @State private var selected: LocalBook?
    @State private var reviewProblemID: String?
    @State private var importing = false
    @State private var importKind = ImportKind.handout
    @State private var naming = false
    @State private var title = ""
    @State private var notice: String?
    @State private var exported: URL?
    @State private var exporting = false
    @State private var connecting = false
    @State private var accountName: String?
    @State private var showingHistory = false
    @State private var historyToDelete: LocalBook?
    private let preview: Bool
    private let lastBookKey = "study.lastNotebookID"

    init() {
        preview = false
        _books = State(initialValue: [])
        _overview = State(initialValue: LibraryOverview())
    }

    #if NOESIS_UI_QA
    init(previewBooks: [LocalBook], previewOverview: LibraryOverview) {
        preview = true
        _books = State(initialValue: previewBooks)
        _overview = State(initialValue: previewOverview)
    }
    #endif

    private var otherBooks: [LocalBook] {
        books.filter { $0.id != overview.lastBook?.id && $0.id != LocalBook.pad.id }
    }

    private var featuredBook: LocalBook { overview.lastBook ?? .pad }

    private var featuredNotebook:some View {
        libraryRow(overview.lastBook == nil ? "Try a sample" : featuredBook.title,
                   symbol:overview.lastBook == nil ? "book" : "clock.arrow.circlepath") { open(featuredBook) }
            .background(StudyAppearance.librarySurface,in:RoundedRectangle(cornerRadius:12))
    }

    @ViewBuilder private var startActions: some View {
        Button { choose(.handout) } label: {
            Label("Upload", systemImage: "doc.badge.plus")
                .font(.headline).padding(.horizontal, 18).frame(minHeight: 46)
        }.buttonStyle(.plain)
            .foregroundStyle(.white)
            .background(StudyAppearance.accent, in: Capsule())
            .accessibilityHint("Choose a PDF, image, text, Markdown, PowerPoint, Word or Excel file.")
        Button {
            do { open(try LocalLibrary.add("Notebook \(max(1, books.count))")) }
            catch { notice = error.localizedDescription }
        } label: {
            Label("New notebook", systemImage: "square.and.pencil")
                .font(.headline).padding(.horizontal, 18).frame(minHeight: 46)
        }.buttonStyle(.plain)
            .background(StudyAppearance.librarySurface, in: Capsule())
            .accessibilityHint("Create a blank notebook on this iPad.")
    }

    private func libraryRow(_ title: String, symbol: String, detail: String? = nil, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 14) {
                Image(systemName: symbol).foregroundStyle(StudyAppearance.accent).frame(width: 26)
                VStack(alignment: .leading, spacing: 3) {
                    Text(title).font(.headline)
                    if let detail {Text(detail).font(.subheadline).foregroundStyle(StudyAppearance.accent)}
                }
                Spacer()
                Image(systemName: "chevron.right").font(.caption.weight(.semibold))
            }
            .frame(minHeight: 48).padding(.horizontal, 14).padding(.vertical, 6).contentShape(Rectangle())
        }.buttonStyle(.plain)
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Notebooks").font(.system(.largeTitle, design: .serif, weight: .semibold))
                            .accessibilityAddTraits(.isHeader)
                    }
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 12) { startActions }
                        VStack(alignment: .leading, spacing: 10) { startActions }
                    }
                    NavigationLink {
                        VideoLessons().navigationTitle("Video lessons").navigationBarTitleDisplayMode(.inline)
                    } label: {
                        Label("Video lessons", systemImage:"play.rectangle")
                            .font(.headline).frame(maxWidth:.infinity, alignment:.leading)
                            .padding(.horizontal,14).frame(minHeight:52)
                            .background(StudyAppearance.librarySurface,in:RoundedRectangle(cornerRadius:12))
                    }.buttonStyle(.plain)
                    libraryRow(accountName == nil ? "Connect your AI account" : "Tutor · " + (accountName ?? ""), symbol: "sparkles",
                               detail: accountName == nil ? "Optional · Keep working offline or enable live ink checks" : "Manage your connection and sharing") {
                        connecting = true
                    }
                    featuredNotebook
                    if let review = overview.nextReview {
                        libraryRow("Retry a problem", symbol: "arrow.counterclockwise", detail: review.prompt) {
                            open(review.book, reviewing: review.problemID)
                        }.background(StudyAppearance.librarySurface, in: RoundedRectangle(cornerRadius: 12))
                    }
                    if !otherBooks.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            ForEach(otherBooks) { book in
                                libraryRow(book.title, symbol: "book.closed") { open(book) }
                                Divider().overlay(StudyAppearance.accent.opacity(0.35))
                            }
                        }
                    }
                }
                .padding(.horizontal, 22).padding(.vertical, 24)
                .frame(maxWidth: 740).frame(maxWidth: .infinity)
            }
            .foregroundStyle(StudyAppearance.foreground)
            .background(StudyAppearance.libraryBackground)
            .navigationTitle("Noesis")
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(Color.white, for: .navigationBar)
            .toolbarBackground(.visible, for: .navigationBar)
            .toolbarColorScheme(.light, for: .navigationBar)
            .navigationDestination(isPresented: $showingHistory) { HistoryView(books: books) }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        Button("New blank notebook", systemImage: "square.and.pencil") { title = ""; naming = true }
                        if overview.lastBook != nil && overview.lastBook?.id != LocalBook.pad.id {
                            Button("Open writing pad", systemImage: "pencil.and.outline") { open(.pad) }
                        }
                        Button("Learning graph", systemImage:"point.3.connected.trianglepath.dotted") { showingHistory=true }
                        Button("Tutor connection", systemImage: "link") { connecting = true }
                        Divider()
                        ShareLink(item: Self.inviteURL) { Label("Invite someone to Noesis", systemImage: "person.badge.plus") }
                        Button("Back up notebooks", systemImage: "square.and.arrow.up") { backUp() }
                        Button("Restore a backup", systemImage: "square.and.arrow.down") { choose(.backup) }
                        Button("Import saved writing pad", systemImage: "doc") { choose(.pad) }
                        Divider()
                        Menu("Delete study history…", systemImage: "trash") {
                            ForEach(books) { book in
                                Button(book.title, role: .destructive) { historyToDelete = book }
                            }
                        }
                    } label: {
                        Label("Library actions", systemImage: "ellipsis.circle").foregroundStyle(StudyAppearance.accent)
                    }
                }
            }
        }
        .onAppear {
            refresh()
            guard !preview, !didResume, notice == nil else { return }
            didResume = true
            let lastID = UserDefaults.standard.string(forKey: lastBookKey)
            open(books.first { $0.id == lastID } ?? featuredBook)
        }
        .fullScreenCover(item: $selected, onDismiss: refresh) { book in
            NotebookWindow(active: book, review: reviewProblemID) { selected = nil }.ignoresSafeArea()
        }
        .alert("New notebook", isPresented: $naming) {
            TextField("Notebook name", text: $title)
            Button("Create") {
                do { open(try LocalLibrary.add(title.trimmingCharacters(in: .whitespacesAndNewlines))) }
                catch { notice = error.localizedDescription }
            }.disabled(title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            Button("Cancel", role: .cancel) {}
        }
        .alert("Delete study history?", isPresented: Binding(
            get: { historyToDelete != nil },
            set: { if !$0 { historyToDelete = nil } }
        ), presenting: historyToDelete) { book in
            Button("Delete history", role: .destructive) {
                do {
                    try LocalLibrary.clearStudyHistory(for: book, in: LocalLibrary.root())
                    refresh()
                } catch { notice = error.localizedDescription }
            }
            Button("Cancel", role: .cancel) {}
        } message: { book in
            Text("This removes conversations, attempts, reviews, local metrics and any active evaluation for “\(book.title)” on this iPad. Your ink, files and previous backups stay intact. You can’t undo this.")
        }
        .alert("Noesis", isPresented: Binding(get: { notice != nil }, set: { if !$0 { notice = nil } })) {
            Button("OK") { notice = nil }
        } message: { Text(notice ?? "") }
        .fileImporter(isPresented: $importing, allowedContentTypes: importKind.types) { result in
            do {
                let url = try result.get()
                switch importKind {
                case .handout: open(try LocalLibrary.importHandout(from: url, into: LocalLibrary.root()))
                case .pad: open(try LocalLibrary.importPad(from: url))
                case .backup:
                    _ = try LocalLibrary.restore(from: url, into: LocalLibrary.root())
                    refresh()
                    notice = "Your backup has been restored."
                }
            } catch {
                if (error as NSError).code != NSUserCancelledError { notice = error.localizedDescription }
            }
        }
        .sheet(isPresented: $connecting, onDismiss: { accountName = (try? TutorConnection.load())?.name }) { TutorConnectionView() }
        .sheet(isPresented: $exporting, onDismiss: {
            if let exported { try? FileManager.default.removeItem(at: exported.deletingLastPathComponent()) }
            exported = nil
        }) { if let exported { LibraryExport(folder: exported) } }
    }

    private func open(_ book: LocalBook, reviewing problemID: String? = nil) {
        reviewProblemID = problemID
        if !preview { UserDefaults.standard.set(book.id, forKey: lastBookKey) }
        selected = book
    }

    private func choose(_ kind: ImportKind) {
        importKind = kind
        importing = true
    }

    private func backUp() {
        do { exported = try LocalLibrary.export(); exporting = true }
        catch { notice = error.localizedDescription }
    }

    private func refresh() {
        guard !preview else { return }
        accountName = (try? TutorConnection.load())?.name
        do {
            books = try LocalLibrary.books()
            overview = try LocalLibrary.overview(books: books, root: LocalLibrary.root(), preferredID: UserDefaults.standard.string(forKey: lastBookKey) ?? "")
        } catch { notice = error.localizedDescription }
    }

    private static var inviteURL: URL {
        if let configured = Bundle.main.object(forInfoDictionaryKey: "NoesisTestFlightInviteURL") as? String,
           configured.range(of: #"^https://testflight\.apple\.com/join/[A-Za-z0-9]+$"#, options: .regularExpression) != nil,
           let url = URL(string: configured) {
            return url
        }
        return URL(string: "https://github.com/lovefrosty/noesis-tutor/releases/latest")!
    }
}

private struct NotebookWindow: View {
    @State var active: LocalBook
    @State var review: String?
    let close: () -> Void

    var body: some View {
        LocalPaperHost(book:active, initialReviewProblemID:review, change:{ next in
            UserDefaults.standard.set(next.id, forKey:"study.lastNotebookID")
            review=nil
            active=next
        },close:close).id(active.id)
    }
}

private struct LocalPaperHost: UIViewControllerRepresentable {
    let book: LocalBook
    let initialReviewProblemID: String?
    let change:(LocalBook)->Void
    let close: () -> Void

    func makeUIViewController(context: Context) -> UIViewController {
        do {
            let packet=try book.paperPacket()
            let board = try PencilBoardController(packet: packet, commit: nil, localPaper: true, close: close)
            let workspace=try StudyWorkspace(board:board, packet:packet, localTutor:try? TutorConnection.load(), initialReviewProblemID:initialReviewProblemID)
            workspace.openNotebook=change
            return workspace
        } catch {
            let fallback = UIHostingController(rootView: VStack(spacing: 16) {
                Text("The writing pad could not open").font(.headline)
                Text(error.localizedDescription).foregroundStyle(.secondary)
                Button("Back to Noesis", action: close)
            }.padding())
            return UINavigationController(rootViewController: fallback)
        }
    }

    func updateUIViewController(_ controller: UIViewController, context: Context) {}
    static func dismantleUIViewController(_ controller:UIViewController,coordinator:()) {
        (controller as? StudyWorkspace)?.shutdown()
    }
}
