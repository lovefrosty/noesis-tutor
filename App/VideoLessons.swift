import SwiftUI
import WebKit
import CryptoKit

struct VideoLessons: UIViewRepresentable {
    func makeCoordinator() -> Bridge { Bridge() }
    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.addScriptMessageHandler(context.coordinator, contentWorld: .page, name: "videoLesson")
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = context.coordinator
        view.accessibilityIdentifier = "video-lessons"
        if let url = context.coordinator.url {
            view.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
        }
        return view
    }
    func updateUIView(_ view: WKWebView, context: Context) {}
    static func dismantleUIView(_ view: WKWebView, coordinator: Bridge) {
        view.pauseAllMediaPlayback(completionHandler: nil)
        view.configuration.userContentController.removeScriptMessageHandler(forName: "videoLesson", contentWorld: .page)
    }
    @MainActor final class Bridge: NSObject, WKScriptMessageHandlerWithReply, WKNavigationDelegate {
        #if SWIFT_PACKAGE
        let bundle = Bundle.module
        #else
        let bundle = Bundle.main
        #endif
        var url: URL? { bundle.url(forResource:"index", withExtension:"html", subdirectory:"video-creator") }
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
            decisionHandler(action.request.url?.isFileURL == true && action.request.url?.path == url?.path ? .allow : .cancel)
        }
        private func digest(_ data: Data) -> String {
            SHA256.hash(data: data).map { String(format:"%02x", $0) }.joined()
        }
        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                                   replyHandler: @escaping @MainActor @Sendable (Any?,String?) -> Void) {
            guard message.frameInfo.isMainFrame, message.webView?.url?.isFileURL == true,
                  message.webView?.url?.path == url?.path, let body = message.body as? [String:Any],
                  let action = body["action"] as? String, ["voice","generate","ask"].contains(action)
            else { replyHandler(nil,"Invalid lesson window."); return }
            Task { @MainActor in
                do {
                    guard let mac = try TutorConnection.load(), mac.certificateSHA256 != nil else {
                        throw StudyError.message("Pair this iPad with your Mac in Tutor connection.")
                    }
                    if action != "ask" {
                        let data = try await mac.videoLesson(body)
                        replyHandler(try JSONSerialization.jsonObject(with: data), nil)
                        return
                    }
                    guard let frame = body["frame"] as? String, frame.hasPrefix("data:image/jpeg;base64,"),
                          let bytes = Data(base64Encoded: String(frame.dropFirst(23))), bytes.count <= 200000,
                          let step = body["page"] as? Int, let goal = body["context"] as? String,
                          let question = body["question"] as? String
                    else { throw StudyError.message("Pause on a lesson frame first.") }
                    let source:[String:Any] = ["documentId":digest(Data(goal.utf8)), "page":step,
                        "contentHash":digest(bytes), "image":frame, "text":"{}", "pageImage":""]
                    let study:[String:Any] = ["goal":goal,"evidence":[String]()]
                    let turn:[String:Any] = ["action":"ask","task":"question","history":[[String:String]](),
                                             "study":study,"context":source,"question":question]
                    let result = try await mac.stream(turn) { _,_,_ in }
                    guard let answer = (result["result"] as? [String:Any])?["body"] as? String else {
                        throw StudyError.message("The tutor didn't return an explanation.")
                    }
                    replyHandler(["answer":answer],nil)
                } catch { replyHandler(nil,error.localizedDescription) }
            }
        }
    }
}
