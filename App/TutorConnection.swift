import SwiftUI
import Security
import CryptoKit
import UniformTypeIdentifiers

// The tutor cannot resume by resending the same request. Keep these errors
// distinct from a temporary outage, including across the WebKit bridge.
struct TutorAccessEnded:LocalizedError {
    let reason:String
    var errorDescription:String? {reason}
}

struct TutorConnection:Codable {
    let endpoint:URL
    let token:String
    var certificateSHA256:String?=nil
    var supportsRemoteSpeech:Bool?=nil
    var direct: Bool? = nil
    var name: String { direct == true ? "OpenRouter" : "Private relay" }
    private static var item:[String:Any] { [kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:"app.noesis.tutor.connection",kSecAttrAccount as String:"connection"] }
    static func load() throws -> Self? {
        var query=item
        query[kSecReturnData as String]=true
        var result:CFTypeRef?
        let status=SecItemCopyMatching(query as CFDictionary,&result)
        if status==errSecItemNotFound{return nil}
        guard status==errSecSuccess,let bytes=result as? Data else {throw StudyError.message("Unlock the iPad to read the tutor connection.")}
        return try JSONDecoder().decode(Self.self,from:bytes)
    }
    static func disconnect() throws {
        let status=SecItemDelete(item as CFDictionary)
        guard status==errSecSuccess || status==errSecItemNotFound else {
            throw StudyError.message("Unlock the iPad to remove this connection.")
        }
    }
    func save() throws {
        try validate()
        let fields:[String:Any]=[kSecValueData as String:try JSONEncoder().encode(self),kSecAttrAccessible as String:kSecAttrAccessibleWhenUnlockedThisDeviceOnly]
        var status=SecItemUpdate(Self.item as CFDictionary,fields as CFDictionary)
        if status==errSecItemNotFound {status=SecItemAdd(Self.item.merging(fields){_,v in v} as CFDictionary,nil)}
        guard status==errSecSuccess else{throw StudyError.message("The tutor connection could not be saved in Keychain.")}
    }
    private func validate() throws {
        if direct == true {
            guard endpoint == DirectTutor.base, certificateSHA256 == nil, supportsRemoteSpeech != true,
                  DirectTutor.valid(token) else {throw StudyError.message("Reconnect OpenRouter.")}
            return
        }
        guard !token.hasPrefix("sk-"), endpoint.host?.lowercased() != DirectTutor.base.host,
              endpoint.scheme?.lowercased()=="https", let host=endpoint.host, !host.isEmpty,
              endpoint.user==nil,endpoint.password==nil,endpoint.query==nil,endpoint.fragment==nil,
              token.range(of:"^[A-Za-z0-9_-]{32,160}$",options:.regularExpression) != nil else {
            throw StudyError.message("Enter the HTTPS service address and private tester code from your invite.")
        }
        if let pin=certificateSHA256 {
            var privateHost=host.lowercased().hasSuffix(".local")
            #if NOESIS_UI_QA
            // The synthetic runner binds to the loopback interface only. It
            // still requires both the expected pin and normal trust evaluation.
            if host=="localhost" { privateHost=true }
            #endif
            guard privateHost, pin.range(of:"^[0-9a-f]{64}$",options:.regularExpression) != nil else {
                throw StudyError.message("Choose the pairing file provided by your Mac.")
            }
        }
    }
    private func request(_ path:String,_ body:[String:Any]) throws -> URLRequest {
        guard direct != true else {throw StudyError.message("A private relay is required for this feature.")}
        try validate()
        var request=URLRequest(url:endpoint.appendingPathComponent(path))
        request.httpMethod="POST"
        request.timeoutInterval=90
        request.setValue("Bearer "+token,forHTTPHeaderField:"Authorization")
        request.setValue("application/json",forHTTPHeaderField:"Content-Type")
        request.httpBody=try JSONSerialization.data(withJSONObject:body)
        return request
    }
    private func session() -> URLSession {
        let config=URLSessionConfiguration.ephemeral
        config.httpCookieStorage=nil
        config.urlCache=nil
        return URLSession(configuration:config,delegate:NoRedirect(host:endpoint.host,pin:certificateSHA256),delegateQueue:nil)
    }
    private func check(_ response:URLResponse) throws {
        let status=(response as? HTTPURLResponse)?.statusCode ?? 0
        switch status {
        case 200: return
        case 401,403: throw TutorAccessEnded(reason:"This invite was already used or is no longer active. Open a new invite.")
        case 402: throw TutorAccessEnded(reason:"The tutor allowance is used up. You can keep writing.")
        case 410: throw TutorAccessEnded(reason:"Tutor access has expired. Ask your host for a new invite.")
        case 409: throw StudyError.message("Another reply is in progress. Wait a moment, then retry.")
        case 502: throw StudyError.message("The tutor could not finish the reply. Try again when ready.")
        case 413: throw StudyError.message("This turn is too large. Shorten the question or select a smaller step.")
        case 503: throw StudyError.message("The host has paused tutoring. You can keep working offline.")
        case 429: throw StudyError.message("Tutor limit reached. You can keep writing and try again later.")
        default: throw StudyError.message("The tutor service returned HTTP "+String(status)+". Check the service address or try again.")
        }
    }
    func verified() async throws -> Self {
        let client=session()
        defer {client.invalidateAndCancel()}
        var probe=try request("v1/pair",["exchange":true])
        probe.timeoutInterval=15
        let bytes:URLSession.AsyncBytes, response:URLResponse
        do { (bytes,response)=try await client.bytes(for:probe) }
        catch let error as URLError where certificateSHA256 != nil && [.timedOut,.cannotFindHost,.cannotConnectToHost,.notConnectedToInternet,.dnsLookupFailed].contains(error.code) {
            throw StudyError.message("Couldn’t reach the paired Mac. Keep the Mac relay open on the same Wi-Fi, allow Noesis under Local Network in Settings, then tap Connect tutor again.")
        }
        try check(response)
        var data=Data()
        for try await byte in bytes {
            guard data.count<4096 else {throw StudyError.message("Invalid pairing response.")}
            data.append(byte)
        }
        guard let result=try JSONSerialization.jsonObject(with:data) as? [String:Any],result["paired"] as? Bool==true else {
            throw StudyError.message("The service could not confirm this invite.")
        }
        // The one-time code never enters Keychain. A pre-existing private relay can
        // still verify a directly issued credential without rotating it.
        let exchanged=result["token"] as? String
        if token.hasPrefix("study_") && (exchanged==nil || exchanged==token) {
            throw StudyError.message("This service did not redeem the one-time invite. Check the address with your host.")
        }
        let verified=Self(endpoint:endpoint,token:exchanged ?? token,certificateSHA256:certificateSHA256,supportsRemoteSpeech:result["speech"] as? Bool ?? false)
        try verified.validate()
        return verified
    }
    @MainActor func videoLesson(_ body:[String:Any]) async throws -> Data {
        let client=session()
        defer { client.invalidateAndCancel() }
        let (data,response)=try await client.data(for:request("v1/video-creator",body))
        if (response as? HTTPURLResponse)?.statusCode == 400,
           let error = try? JSONDecoder().decode([String:String].self,from:data)["error"] {
            throw StudyError.message(error)
        }
        try check(response)
        return data
    }
    func speech(text:String,voice:String) async throws -> Data {
        let client=session()
        defer {client.invalidateAndCancel()}
        let (bytes,response)=try await client.bytes(for:request("v1/speech",["text":text,"voice":voice]))
        try check(response)
        guard response.mimeType=="audio/mpeg",response.expectedContentLength<=4194304 else {throw StudyError.message("Invalid tutor audio.")}
        var data=Data()
        for try await byte in bytes {
            guard data.count<4194304 else {throw StudyError.message("Tutor audio is too large.")}
            data.append(byte)
        }
        guard !data.isEmpty else {throw StudyError.message("The tutor returned empty audio.")}
        return data
    }
    @MainActor func stream(_ body:[String:Any],partial:(String,Bool,[String:Any]?)->Void) async throws -> [String:Any] {
        let client=session()
        defer {client.invalidateAndCancel()}
        let (bytes,response)=try await client.bytes(for:request("v1/tutor",body))
        try check(response)
        let expected=body["context"] as? [String:Any]
        var text="",last=Date.distantPast,sourceConfirmed=false
        for try await line in bytes.lines {
            try Task.checkCancellation()
            guard let frame=try JSONSerialization.jsonObject(with:Data(line.utf8)) as? [String:Any] else{throw StudyError.message("Invalid tutor response.")}
            if let result=frame["final"] as? [String:Any]{return result}
            if let error=frame["error"] as? String{throw StudyError.message(error)}
            if let part=frame["delta"] as? String{
                if let source=frame["source"] as? [String:Any] {
                    guard let expected, let hash=expected["contentHash"] as? String, let page=expected["page"] as? Int,
                          let id=expected["documentId"] as? String, source["documentId"] as? String==id,
                          source["contentHash"] as? String==hash, source["page"] as? Int==page else {
                        throw StudyError.message("The tutor stream belongs to a different page.")
                    }
                    sourceConfirmed=true
                }
                text+=part
                guard text.utf8.count<100000 else{throw StudyError.message("Tutor response too large.")}
                if Date().timeIntervalSince(last)>0.1 {partial(text,sourceConfirmed,frame["policy"] as? [String:Any]);last=Date()}
            }
        }
        throw StudyError.message("Tutor connection interrupted.")
    }
}
final class NoRedirect:NSObject,URLSessionTaskDelegate {
    let host:String?,pin:String?
    init(host:String?,pin:String?){self.host=host;self.pin=pin}
    // AsyncBytes may deliver the challenge to the task delegate. Both paths
    // must enforce exactly the same host, leaf pin and certificate checks.
    typealias ChallengeResult = (URLSession.AuthChallengeDisposition, URLCredential?)

    func urlSession(_ session: URLSession, task: URLSessionTask,
                    didReceive challenge: URLAuthenticationChallenge) async -> ChallengeResult {
        evaluate(challenge)
    }
    func urlSession(_ session: URLSession, didReceive challenge: URLAuthenticationChallenge) async -> ChallengeResult {
        evaluate(challenge)
    }
    private func evaluate(_ challenge: URLAuthenticationChallenge) -> ChallengeResult {
        guard let pin else { return (.performDefaultHandling, nil) }
        guard challenge.protectionSpace.authenticationMethod==NSURLAuthenticationMethodServerTrust,
              challenge.protectionSpace.host.lowercased()==host?.lowercased(),let trust=challenge.protectionSpace.serverTrust,
              let chain=SecTrustCopyCertificateChain(trust) as? [SecCertificate],let cert=chain.first,
              SHA256.hash(data:SecCertificateCopyData(cert) as Data).map({String(format:"%02x",$0)}).joined()==pin,
              SecTrustSetAnchorCertificates(trust,[cert] as CFArray)==errSecSuccess,
              SecTrustSetAnchorCertificatesOnly(trust,true)==errSecSuccess,
              SecTrustEvaluateWithError(trust,nil) else { return (.cancelAuthenticationChallenge, nil) }
        return (.useCredential, URLCredential(trust: trust))
    }
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest) async -> URLRequest? { nil }
}
struct TutorConnectionView:View {
    @Environment(\.dismiss) var dismiss
    @Environment(\.openURL) private var openURL
    @State private var authorization: TutorAuthorization?
    @State private var code = ""
    @State private var account = ""
    @State private var relay = false
    @State private var address=""
    @State private var pin:String?
    @State private var token=""
    @State private var issue=""
    @State private var importing=false
    @State private var connecting=false
    @State private var connected=false
    @State private var consent=false
    @State private var confirmingRemoval=false
    var body:some View {
        NavigationStack {
            Form {
                if connected {
                    Section("Saved on this iPad") {
                        Label(account, systemImage: "checkmark.circle.fill")
                        Text("Tap Follow in a notebook and choose Follow my writing. You can close chat and keep writing. Tap Following to stop automatic checks.")
                            .font(.footnote)
                        if account == "OpenRouter" {
                            Link("Manage or revoke access on OpenRouter", destination: URL(string:"https://openrouter.ai/settings/keys")!)
                        }
                    }
                }
                if !relay {
                    Section {
                        Text("Use your own OpenRouter account for questions and optional handwriting checks. No server setup.")
                        Text("OpenRouter and its model provider receive shared work. Usage costs credits. Review the proposed $2 key limit and 30-day expiry before approving. You can change both there.")
                            .font(.footnote)
                        Button(authorization == nil ? "Continue with OpenRouter" : "Restart authorization", systemImage:"arrow.up.right.square") {
                            do {
                                let attempt = try TutorAuthorization()
                                authorization = attempt
                                issue = ""
                                code = ""
                                openURL(attempt.url)
                            } catch { issue = error.localizedDescription }
                        }
                        if let attempt = authorization {
                            Text("Return here and paste the one-time code within 10 minutes. Keep this sheet open.")
                            SecureField("Authorization code",text:$code)
                                .textInputAutocapitalization(.never).autocorrectionDisabled()
                            Button(connecting ? "Connecting…" : connected ? "Replace saved connection" : "Connect account") {
                                connecting = true
                                issue = ""
                                Task { @MainActor in
                                    defer { connecting = false }
                                    do {
                                        let connection = try await attempt.connect(code)
                                        try connection.save()
                                        account = connection.name
                                        connected = true
                                        authorization = nil
                                        code = ""
                                        issue = "Connected. Open a notebook to choose what to share."
                                    } catch { issue = error.localizedDescription }
                                }
                            }.disabled(code.isEmpty)
                        }
                    } header: { Text("OpenRouter · GPT-4.1 mini") }
                    footer: {
                        Text("Your credential stays in this iPad’s Keychain and goes only to OpenRouter. Sharing is off until you allow it in a notebook. Offline prompts remain free.")
                    }
                    Button("Use a private relay instead") { relay = true; authorization = nil; code = ""; issue = "" }
                } else {
                Button("Back to OpenRouter") { relay = false; issue = ""; token = ""; consent = false }
                Section {
                    Button("Open private invite", systemImage: "envelope.open"){importing=true}
                } header: { Text("Pair with your tutor").foregroundStyle(StudyAppearance.accent) }
                Section {
                    TextField("HTTPS service address",text:Binding(get:{address},set:{address=$0;token="";pin=nil;consent=false}))
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                    SecureField("One-time access code",text:$token)
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                } header: { Text("Connection details").foregroundStyle(StudyAppearance.accent) }
                Section {
                    Text("The relay and its AI provider receive each question, a short history and learning context. Shared work can include a handwriting image and a reference excerpt. Quiet observation can send changed selections when enabled. Hosted voices send reply text for speech. The host records allowance use and timings.")
                    Toggle("Allow this tutor connection",isOn:$consent)
                    Text("Keep studying offline by closing this screen. The tutor never needs your provider key.")
                        .font(.footnote)
                } header: { Text("What you share").foregroundStyle(StudyAppearance.accent) }

                Button(connecting ? "Connecting…" : "Connect tutor") {
                    connecting=true
                    issue=""
                    Task { @MainActor in
                        defer {connecting=false}
                        do {
                            guard let url=URL(string:address.trimmingCharacters(in:.whitespacesAndNewlines)) else {throw StudyError.message("Enter the service address.")}
                            let draft=TutorConnection(endpoint:url,token:token.trimmingCharacters(in:.whitespacesAndNewlines),certificateSHA256:pin)
                            let saved=try await draft.verified()
                            try saved.save()
                            dismiss()
                        } catch {issue=error.localizedDescription}
                    }
                }.disabled(connecting || !consent || address.isEmpty || token.isEmpty)
                }
                if !issue.isEmpty {Text(issue)}
                if connected {
                    Button("Disconnect tutor",role:.destructive){confirmingRemoval=true}
                        .confirmationDialog("Remove the saved connection from this iPad?",isPresented:$confirmingRemoval,titleVisibility:.visible) {
                            Button("Disconnect",role:.destructive) {
                                do {try TutorConnection.disconnect();dismiss()}
                                catch {issue=error.localizedDescription}
                            }
                        } message: {
                            Text("Your notebooks stay here. This removes the local credential. Revoke it separately in your provider account or with your relay host.")
                        }
                }
            }.disabled(connecting)
             .studyListAppearance()
             .interactiveDismissDisabled(connecting)
             .navigationTitle("Tutor connection")
             .toolbar {Button("Close"){dismiss()}.disabled(connecting)}
        }.onAppear {
            do {
                if let saved=try TutorConnection.load() {
                    account=saved.name
                    connected=true
                    if saved.direct != true { address=saved.endpoint.absoluteString }
                }
            }
            catch {issue=error.localizedDescription}
        }.fileImporter(isPresented:$importing,allowedContentTypes:[.json]) { result in
            do {
                let url=try result.get()
                let scoped=url.startAccessingSecurityScopedResource()
                defer {if scoped {url.stopAccessingSecurityScopedResource()}}
                let file=try FileHandle(forReadingFrom:url)
                defer {try? file.close()}
                guard let bytes=try file.read(upToCount:8193),bytes.count<=8192 else {throw StudyError.message("Select the JSON invite supplied by the tutor host.")}
                let invite=try JSONDecoder().decode(TutorConnection.self,from:bytes)
                consent=false
                address=invite.endpoint.absoluteString
                token=invite.token
                pin=invite.certificateSHA256
                issue="Check the service address, review sharing and tap Connect tutor."
            } catch {issue="Select the private JSON invite supplied by the tutor host."}
        }
    }
}
