import Foundation
import CryptoKit

enum DirectAccountCheck {
    static func run() throws {
        func require(_ value: Bool) throws {
            if !value { throw StudyError.message("Direct account fixture mismatch") }
        }
        func rejects(_ operation: () throws -> Void) throws {
            do { try operation() } catch { return }
            throw StudyError.message("Expected the direct account to refuse the operation")
        }
        let auth = try TutorAuthorization()
        let second = try TutorAuthorization()
        try require(auth.url.host == "openrouter.ai" && auth.url != second.url)
        let exchange = try auth.exchange("example-code")
        let data = try JSONSerialization.jsonObject(with: exchange.httpBody!) as! [String:String]
        let verifier = data["code_verifier"]!
        let challenge = Data(SHA256.hash(data: Data(verifier.utf8))).base64EncodedString()
            .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
        try require(auth.url.absoluteString.contains(challenge) && !auth.url.absoluteString.contains(verifier))
        try require(exchange.url?.absoluteString == "https://openrouter.ai/api/v1/auth/keys" && data["code"] == "example-code")
        try require(data["code_challenge_method"] == "S256")
        try rejects { _ = try auth.exchange("sk-personal") }
        let key = "sk-or-" + String(repeating: "x", count: 32)
        let plan: [String:Any] = ["system":"Use this lesson.", "structured":true]
        let pixels = Data("synthetic ink".utf8)
        let context: [String:Any] = ["text":"{}", "image":"data:image/jpeg;base64,"+pixels.base64EncodedString(),
            "contentHash":SHA256.hash(data:pixels).map{String(format:"%02x",$0)}.joined(),"documentId":"never-share"]
        var body: [String:Any] = ["action":"observe","context":context, "question":"Check one step.",
            "history":[["role":"user","content":"never-share"]],"study":["goal":"Differentiate",
                "reference":["text":"never-share","locator":"never-share"],"evidence":["never-share"]] as [String:Any]]
        func request(_ share: Bool) throws -> String {
            let sent = try DirectTutor.request(body, plan:plan, key:key, shareInk:share)
            try require(sent.url?.absoluteString == "https://openrouter.ai/api/v1/chat/completions")
            try require(sent.value(forHTTPHeaderField:"Authorization") == "Bearer "+key)
            return String(decoding:sent.httpBody!,as:UTF8.self)
        }
        try rejects { _ = try request(false) }
        let observed = try request(true)
        try require(!observed.contains("never-share") && !observed.contains(key) && observed.contains("image_url") && observed.contains("json_object"))
        var bad = context
        bad["contentHash"] = "stale"
        body["context"] = bad
        try rejects { _ = try request(true) }
        body["action"] = "ask"
        body["context"] = ["text":"{\"captureScope\":\"text\"}"]
        let text = try request(false)
        try require(!text.contains("image_url") && text.contains("Differentiate"))
        body["evaluation"] = true
        try rejects { _ = try request(true) }
        for status in [302,401,402,403,429,502] {
            try rejects { try DirectTutor.check(status, exchanging:false) }
        }
        let reply = ["role":"assistant","content":"Which term changes?"]
        try rejects { _ = try DirectTutor.answer(["choices":[["finish_reason":"length","message":reply] as [String:Any]]]) }
        let answer = try DirectTutor.answer(["choices":[["finish_reason":"stop","message":reply] as [String:Any]]])
        try require(answer == reply["content"])
        print("Direct account passed: authorization, scoped ink, text only, evaluation lock, provider failures and incomplete replies. No network.")
    }
}
