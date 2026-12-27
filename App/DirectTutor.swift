import Foundation
import CryptoKit
import Security

// One authorization attempt. Only the challenge leaves the iPad before approval.
// The verifier is never stored, and is sent only with the single-use code.
struct TutorAuthorization {
    private let verifier: String
    init() throws {
        var bytes = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else {
            throw StudyError.message("Unable to start authorization. Try again.")
        }
        verifier = Self.encode(Data(bytes))
    }
    private static func encode(_ input: Data) -> String {
        input.base64EncodedString().replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "=", with: "")
    }
    var url: URL {
        var parts = URLComponents(string: "https://openrouter.ai/auth")!
        let challenge = Self.encode(Data(SHA256.hash(data: Data(verifier.utf8))))
        parts.queryItems = [
            URLQueryItem(name: "code_challenge", value: challenge),
            URLQueryItem(name: "code_challenge_method", value: "S256"),
            URLQueryItem(name: "key_label", value: "Noesis Tutor"),
            URLQueryItem(name: "limit", value: "2"),
            URLQueryItem(name: "expiration", value: "30-days")
        ]
        return parts.url!
    }
    func exchange(_ input: String) throws -> URLRequest {
        let code = input.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !code.hasPrefix("sk-"), (8...1024).contains(code.utf8.count),
              code.utf8.allSatisfy({ (33...126).contains($0) }) else {
            throw StudyError.message("Paste the one-time authorization code from OpenRouter. Keep your API key private.")
        }
        return try DirectTutor.post("auth/keys", [
            "code": code, "code_verifier": verifier, "code_challenge_method": "S256"
        ])
    }
    @MainActor func connect(_ code: String) async throws -> TutorConnection {
        let reply = try await DirectTutor.send(exchange(code), exchanging: true)
        guard let key = reply["key"] as? String, DirectTutor.valid(key) else {
            throw StudyError.message("No key received. Start a new authorization.")
        }
        return TutorConnection(endpoint: DirectTutor.base, token: key, direct: true)
    }
}

enum DirectTutor {
    static let base = URL(string: "https://openrouter.ai/api/v1")!
    static let model = "openai/gpt-4.1-mini"
    static func valid(_ key: String) -> Bool {
        key.hasPrefix("sk-or-") && (24...512).contains(key.utf8.count) &&
            key.utf8.allSatisfy { (33...126).contains($0) }
    }
    fileprivate static func post(_ path: String, _ data: [String: Any]) throws -> URLRequest {
        var request = URLRequest(url: base.appendingPathComponent(path))
        request.httpMethod = "POST"
        request.timeoutInterval = 45
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: data)
        return request
    }
    static func check(_ status: Int, exchanging: Bool) throws {
        if status == 200 || (exchanging && status == 201) { return }
        if exchanging { throw StudyError.message("Authorization failed. Start again and use the new code within ten minutes.") }
        switch status {
        case 401, 403:
            throw TutorAccessEnded(reason: "OpenRouter declined access. Reconnect your AI account from Notebooks.")
        case 402:
            throw TutorAccessEnded(reason: "Check your OpenRouter balance or key limit. Offline study is still available.")
        case 429:
            throw StudyError.message("OpenRouter is busy. Wait before trying again.")
        default:
            throw StudyError.message("OpenRouter could not finish this turn. Your work is still here.")
        }
    }
    @MainActor static func send(_ request: URLRequest, exchanging: Bool) async throws -> [String: Any] {
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        config.urlCache = nil
        let session = URLSession(configuration: config, delegate: NoRedirect(host: base.host, pin: nil), delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        let (stream, response) = try await session.bytes(for: request)
        try check((response as? HTTPURLResponse)?.statusCode ?? 0, exchanging: exchanging)
        var data = Data()
        let limit = exchanging ? 16384 : 256000
        for try await byte in stream {
            guard data.count < limit else { throw StudyError.message("The account response was too large.") }
            data.append(byte)
        }
        try Task.checkCancellation()
        guard let object = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else {
            throw StudyError.message("The account returned an unreadable response.")
        }
        return object
    }

    // Rebuild the allowlisted fields. Never forward page IDs, coordinates, event logs or the raw bridge payload.
    static func request(_ body: [String: Any], plan: [String: Any], key: String, shareInk: Bool) throws -> URLRequest {
        let invalid = StudyError.message("Check the current problem and sharing settings, then try again.")
        guard valid(key), let system = plan["system"] as? String, system.utf8.count < 24000,
              let context = body["context"] as? [String: Any], let raw = context["text"] as? String,
              let scope = try JSONSerialization.jsonObject(with: Data(raw.utf8)) as? [String: Any],
              let study = body["study"] as? [String: Any], let goal = study["goal"] as? String,
              let question = body["question"] as? String, goal.count <= 1500, question.count <= 2000,
              scope["evaluation"] == nil, study["evaluation"] == nil, body["evaluation"] == nil,
              let history = body["history"] as? [[String: String]], history.count <= 8 else { throw invalid }
        let observing = body["action"] as? String == "observe"
        var messages: [[String: Any]] = [["role": "system", "content": system]]
        var text = "Current problem: \(goal)\n\(question)"
        if !observing {
            for item in history {
                guard let role = item["role"], role == "assistant" || role == "user",
                      let content = item["content"], content.count <= 1900 else { throw invalid }
                messages.append(["role": role, "content": content])
            }
            if let ref = study["reference"] as? [String: String], let locator = ref["locator"], let quote = ref["text"] {
                text += "\nReference (\(locator.prefix(120))): \(quote.prefix(500))"
            }
            if let notes = study["evidence"] as? [String] {
                for note in notes.prefix(2) { text += "\nStudy note: \(note.prefix(200))" }
            }
        }
        var parts: [[String: Any]] = [["type": "text", "text": text]]
        if observing || scope["captureScope"] as? String != "text" {
            let prefix = "data:image/jpeg;base64,"
            guard shareInk, let image = context["image"] as? String, image.hasPrefix(prefix),
                  let bytes = Data(base64Encoded: String(image.dropFirst(prefix.count))),
                  !bytes.isEmpty, bytes.count <= 200000,
                  SHA256.hash(data: bytes).map({ String(format: "%02x", $0) }).joined() == context["contentHash"] as? String
            else { throw invalid }
            parts.append(["type": "image_url", "image_url": ["url": image]])
        }
        messages.append(["role": "user", "content": parts])
        var payload: [String: Any] = [
            "model": model, "messages": messages, "stream": false, "max_tokens": observing ? 240 : 1800,
            "provider": ["data_collection": "deny", "allow_fallbacks": false] as [String: Any]
        ]
        if plan["structured"] as? Bool == true { payload["response_format"] = ["type": "json_object"] }
        var req = try post("chat/completions", payload)
        req.setValue("Bearer " + key, forHTTPHeaderField: "Authorization")
        return req
    }

    static func answer(_ reply: [String: Any]) throws -> String {
        guard let first = (reply["choices"] as? [[String: Any]])?.first,
              first["finish_reason"] as? String == "stop", let message = first["message"] as? [String: Any],
              message["role"] as? String == "assistant", let text = message["content"] as? String,
              !text.isEmpty, text.utf8.count <= 60000 else {
            throw StudyError.message("The tutor reply was incomplete. Try a smaller step.")
        }
        return text
    }
}
