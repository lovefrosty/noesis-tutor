import SwiftUI
import WebKit
import PDFKit
import PencilKit

// Use only the pinned synthetic HTTPS service.
@main struct TutorLoopCheck: App {
    var body: some Scene { WindowGroup { LoopRunner() } }
}

private struct LoopRunner: UIViewControllerRepresentable {
    func updateUIViewController(_ controller: UIViewController,context:Context){}
    func makeUIViewController(context:Context) -> UIViewController {
        let controller=UIViewController()
        Task { @MainActor in
            do { try await Self.run(controller); exit(0) }
            catch { print("Native loop failed: "+error.localizedDescription,(error as NSError).code);exit(1) }
        }
        return controller
    }
    @MainActor static func run(_ container:UIViewController) async throws {
        let env=ProcessInfo.processInfo.environment
        let service:TutorConnection
        let hosted=false
        let sheet=env["NOESIS_QA_TOPIC"]=="worksheet"
        let cycles = !sheet && env["NOESIS_QA_TOPIC"]=="cycles"
        let live=false
        do {
            guard let pin=env["NOESIS_QA_PIN"],let token=env["NOESIS_QA_BEARER"],
                  let rawPort=env["NOESIS_QA_PORT"],let port=UInt16(rawPort),
                  let url=URL(string:"https://localhost:"+String(port)) else{throw NotebookError.invalidPage}
            let wrongPin=(pin.hasPrefix("a") ? "b" : "a")+pin.dropFirst()
            do {
                _=try await TutorConnection(endpoint:url,token:token,certificateSHA256:wrongPin).verified()
                throw StudyError.message("Wrong certificate was accepted")
            } catch is URLError {
                // The HTTPS fixture also checks that no request reached its handler.
                print("Wrong certificate pin rejected.")
            }
            var invitation=TutorConnection(endpoint:url,token:token,certificateSHA256:pin)
            if hosted {
                guard let path=env["NOESIS_QA_DOWNLOAD"] else {throw NotebookError.invalidPage}
                let file=try JSONDecoder().decode(TutorConnection.self,from:Data(contentsOf:URL(fileURLWithPath:path)))
                guard file.endpoint.absoluteString=="https://study.example.org", file.token==token,
                      file.token.hasPrefix("study_"), file.certificateSHA256==nil else{throw NotebookError.invalidPage}
                // Preserve the downloaded code but use only the pinned loopback transport.
                invitation=TutorConnection(endpoint:url,token:file.token,certificateSHA256:pin)
            }
            service=try await invitation.verified()
            if hosted {
                guard service.token != token,service.supportsRemoteSpeech==false else{throw NotebookError.invalidPage}
                do {
                    _=try await invitation.verified()
                    throw NotebookError.invalidPage
                } catch let issue as TutorAccessEnded where issue.reason.contains("already used") {}
                let again=try await service.verified()
                guard again.token==service.token else{throw NotebookError.invalidPage}
                print("Browser download decoded, used once and refused on replay. Device reconnected with system speech.")
            }
            print("Native pairing passed with a pinned synthetic HTTPS endpoint.")
        }
        let root=FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer{try? FileManager.default.removeItem(at:root)}
        let limits = hosted && env["NOESIS_QA_TOPIC"]=="limits"
        let handout = limits || (!live && env["NOESIS_QA_TOPIC"]=="handout")
        var study=root.appendingPathComponent("study")
        if handout {
            let url=URL(fileURLWithPath:"web/public/Noesis-Practice.pdf")
            let book=try LocalLibrary.importHandout(from:url,into:root)
            study=root.appendingPathComponent("Study/"+book.digest)
            guard let original=LocalLibrary.initialReference(in:study),
                  try Data(contentsOf:original)==Data(contentsOf:url) else{throw StudyError.message("Lost PDF original")}
        }
        let packet=PagePacket(version:1,session:UUID().uuidString,fingerprint:String(repeating:"2",count:64),
            key:UUID().uuidString,title:"Calculus",page:1,
            content:PageContent(notes:"EXCLUDED PRIVATE NOTE",strokes:[],bounds:BoardRect(x:0,y:0,width:800,height:1080)),
            source:SourceSize(width:800,height:1080),image:"data:image/png;base64,")
        let meter=DictationActivity()
        meter.note(start:10,end:10.3,rms:0.15)
        meter.note(start:10.3,end:10.45,rms:0.001)
        guard !meter.quiet(at:10.65),meter.quiet(at:11.1),meter.estimatedEnd(0.24,at:11)==10240,
              meter.estimatedEnd(5,at:11)==nil else{throw StudyError.message("Voice activity time mismatch")}
        let voice=StudyVoice(renderToBuffer:true)
        voice.configure(enabled:false,choice:"default")
        let board=try PencilBoardController(packet:packet,commit:nil,localPaper:true,draftDirectory:root.appendingPathComponent("drafts"),close:{})
        let host=try StudyWorkspace(board:board,packet:packet,studyDirectory:study,voice:voice,localTutor:service)
        container.addChild(host)
        host.view.frame=CGRect(x:0,y:0,width:1024,height:768)
        container.view.addSubview(host.view)
        host.didMove(toParent:container)
        host.view.layoutIfNeeded()
        func all(_ v:UIView)->[UIView] { [v]+v.subviews.flatMap(all) }
        guard let web=all(host.view).compactMap({$0 as? WKWebView}).first(where:{$0.accessibilityIdentifier=="study-tutor"}),
              let canvas=all(board.view).compactMap({$0 as? PKCanvasView}).first,
              let chat=all(host.view).compactMap({$0 as? UIButton}).first(where:{$0.accessibilityLabel=="Open tutor"}) else{throw StudyError.message("Workspace not mounted")}
        func js(_ code:String)async throws->Any? {
            try await web.callAsyncJavaScript(code,arguments:[:],in:nil,contentWorld:.page)
        }
        func wait(_ expression:String)async throws{
            for _ in 0..<(live ? 820:180){
                if (try? await js("return Boolean("+expression+")")) as? Bool==true{return}
                if live,(try? await js("return typeof Pilot!=='undefined' && !document.getElementById('retry').hidden")) as? Bool==true{break}
                try await Task.sleep(nanoseconds:50_000_000)
            }
            let message=(try? await js("return document.getElementById('status').textContent")) as? String ?? ""
            throw StudyError.message(expression+" "+message)
        }
        try await wait("state && state.key")
        if (!live && env["NOESIS_QA_TOPIC"]=="review") {
            chat.sendActions(for:.touchUpInside)
            try await Task.sleep(nanoseconds:450_000_000)
            try await CoachReview.run(web:web,voice:voice,canvas:canvas,board:board,live:live,
                                      output:env["NOESIS_REVIEW_DIR"] ?? "",wait:wait)
            return
        }
        let subject=handout ? "Noesis-Practice" : cycles ? "Synthetic time series":"Synthetic calculus"
        if !handout {
            let file=root.appendingPathComponent(subject+".pdf")
            let prompt=cycles ? "An AR(2) has complex roots of modulus 1.25 and angles ±π/3. Does it grow or decay? Find the cycle length." : "Differentiate the sigmoid with x fixed."
            try UIGraphicsPDFRenderer(bounds:CGRect(x:0,y:0,width:430,height:530)).writePDF(to:file){c in
                c.beginPage()
                ((subject+" · "+prompt) as NSString).draw(in:CGRect(x:15,y:20,width:395,height:160),withAttributes:[.font:UIFont.systemFont(ofSize:22)])
            }
            host.documentPicker(UIDocumentPickerViewController(forOpeningContentTypes:[.pdf]),didPickDocumentsAt:[file])
        }
        chat.sendActions(for:.touchUpInside)
        try await Task.sleep(nanoseconds:450_000_000)
        if handout {
            guard let pdf=all(host.view).compactMap({$0 as? PDFView}).first(where:{!$0.isHidden}),
                  let doc=pdf.document, doc.pageCount==6 else {throw StudyError.message("Missing split-view handout")}
            let signals=[["Move one weight","sigmoid","w₁x₁","first feature"],
                         ["How long is a cycle?","1.25","π/3","convention"],
                         ["A useful belief","trail ends","validity"],
                         ["Change the input","−2","increase q"],
                         ["A different rhythm","π/4","one full cycle"],
                         ["The popular rule","curfew","soundness"]]
            for i in [0,1,2,3,4,5,0] {
                pdf.go(to:doc.page(at:i)!)
                try await Task.sleep(nanoseconds:300_000_000)
                // Never read or retry a handout while the app is in the background.
                // Allow a short layout delay, but fail immediately on wrong-page text.
                var excerpt: [String:String]?
                for _ in 0..<20 {
                    guard UIApplication.shared.applicationState == .active else {
                        throw StudyError.message("Handout test interrupted. Keep the Catalyst window visible on the active desktop.")
                    }
                    excerpt=try await js("return await native('visibleReference')") as? [String:String]
                    if !(excerpt?["text"] ?? "").isEmpty { break }
                    try await Task.sleep(nanoseconds:100_000_000)
                }
                if excerpt == nil {
                    let state = UIApplication.shared.applicationState.rawValue
                    let page = pdf.currentPage.map { doc.index(for: $0) + 1 } ?? 0
                    throw StudyError.message("No visible PDF text, expected page \(i+1), current page \(page), application state \(state), key window \(pdf.window?.isKeyWindow == true)")
                }
                let text=excerpt?["text"] ?? ""
                let flat=text.split(whereSeparator:{$0.isWhitespace}).joined(separator:" ")
                guard excerpt?["locator"]=="Noesis-Practice.pdf · p. "+String(i+1),
                      signals[i].allSatisfy({flat.contains($0)}),
                      !signals.indices.contains(where:{$0 != i && flat.contains(signals[$0][0])}) else{
                    throw StudyError.message("Wrong practice page "+String(i+1)+" "+flat)
                }
                print("Practice PDF page",i+1,"passed in split view.",text.count,"characters.")
            }
        }
        _=try await js("""
            document.getElementById('measure').checked=true;
            if(!\(sheet || handout))document.querySelectorAll('#topics button')[\(cycles ? 1:0)].click();
            document.getElementById('talk').click()
        """)
        try await wait("!$('consent').hidden")
        _=try await js("$('connect').click()")
        let words=cycles ?
            ["Check this step. I found complex roots.", "I solved the lag polynomial. Should I use the reciprocal?", "Is zero point eight the multiplier? What controls the cycle length?"]:
            ["Check this step","Which term changes if only weight j changes? I wrote w sub j times x sub j.","Is the inner factor x sub j? Why?"]
        let ink=InkCodec()
        let outer:[[[Double]]] = [
            [[44,54],[43,93]],[[44,63],[52,53],[62,54],[65,63],[60,72],[51,74],[44,69]],
            [[89,40],[81,49],[77,64],[79,79],[86,90]],
            [[99,54],[109,45],[108,75]],[[128,62],[148,62]],
            [[167,54],[166,93]],[[167,63],[175,53],[185,54],[187,63],[183,72],[174,74],[167,69]],
            [[197,40],[204,49],[209,64],[207,79],[200,90]]
        ]
        let term:[[[Double]]] = [
            [[45,127],[48,150],[53,150],[60,135],[64,151],[68,151],[75,127]],
            [[83,150],[80,169],[73,167]],[[84,141],[85,140]],
            [[97,128],[119,150]],[[118,127],[96,151]],
            [[128,150],[125,169],[118,167]],[[129,141],[130,140]]
        ]
        let feature:[[[Double]]] = [
            [[45,199],[67,221]],[[66,198],[44,222]],[[76,221],[73,240],[66,238]],[[77,212],[78,211]]
        ]
        // Separate authored lines for 1.25, its reciprocal and 0.8.
        let radius:[[[Double]]]=[
            [[47,58],[55,50],[55,82]],[[68,80],[70,81]],
            [[80,56],[88,50],[97,54],[97,61],[80,81],[99,81]],
            [[125,51],[109,51],[108,65],[117,62],[125,66],[125,76],[118,81],[107,79]]]
        let reciprocal:[[[Double]]]=[
            [[82,105],[90,98],[90,119]],[[44,125],[135,125]]
        ]+radius.map{$0.map{[$0[0],$0[1]+86]}}
        let multiplier:[[[Double]]]=[
            [[58,194],[50,198],[47,209],[50,219],[58,223],[65,219],[67,207],[64,197],[58,194]],
            [[74,222],[76,223]],[[93,208],[86,201],[90,194],[99,194],[102,201],[93,208],[86,215],[88,222],[99,222],[103,216],[93,208]]]
        if sheet {
            try await wait("!!dictation && Pilot.following && p().prompt==='Current homework problem'")
            voice.testTranscript("Make a worksheet with three questions about the sigmoid derivative on this page.")
            try await wait("!request && p().events.some(e=>e.sheet)")
            try await Task.sleep(nanoseconds:600_000_000)
            let items=try await js("return p().events.find(e=>e.sheet).sheet.items") as? [String] ?? []
            let files=try FileManager.default.contentsOfDirectory(at:study.appendingPathComponent("References"),includingPropertiesForKeys:nil)
            guard (3...5).contains(items.count),
                  let url=files.first(where:{$0.lastPathComponent.hasPrefix("Worksheet ") && $0.pathExtension=="md"}),
                  all(host.view).contains(where:{$0.accessibilityIdentifier=="rail-Worksheet"}),
                  let pdf=all(host.view).compactMap({$0 as? PDFView}).first(where:{!$0.isHidden}),
                  (pdf.document?.pageCount ?? 0)>0 else {throw StudyError.message("Missing worksheet tab")}
            let source=try String(contentsOf:url,encoding:.utf8)
            guard items.allSatisfy({source.contains($0)}) else {throw StudyError.message("Worksheet lost a question")}
            if hosted {
                let stored=PDFDocument(url:study.appendingPathComponent("reference.pdf"))
                for document in [pdf.document,stored] {
                    let visible=(document?.string ?? "").split(whereSeparator:{$0.isWhitespace}).joined(separator:" ")
                    guard items.allSatisfy({visible.contains($0)}) else {throw StudyError.message("Missing question text in the displayed or saved worksheet PDF")}
                }
                print("All questions present in the visible and reopened worksheet PDFs.")
            }
            if env["NOESIS_INSPECT_SYNTHETIC"]=="1"{print("Synthetic first question",String(items[0].prefix(250)))}
            print("Worksheet passed: PDF without a selected lesson, voice request, local Markdown and rendered tab.",items.count,"questions.")
            try await wait("!!dictation && Pilot.following && !request")
            _=try await js("document.querySelector('#history article details button').click()")
            try await wait("p().sheetIndex===0")
            guard try await js("return p().prompt") as? String==items[0] else {throw StudyError.message("Wrong worksheet question")}
            try await wait("!!dictation && Pilot.following && p().sheetIndex===0")
            voice.testTranscript("Plot the sigmoid")
            try await wait("!!dictation && Pilot.following && p().events.at(-1)?.kind==='visualHelp'")
            guard let lab=all(host.view).compactMap({$0 as? WKWebView}).first(where:{$0.accessibilityIdentifier=="model-lab"}),!lab.isHidden else{throw StudyError.message("Missing graph")}
            for _ in 0..<80 where lab.isLoading {try await Task.sleep(nanoseconds:50_000_000)}
            _=try await lab.callAsyncJavaScript("const x=document.getElementById('variable1');x.value='-2';x.dispatchEvent(new Event('input'));return true",arguments:[:],in:nil,contentWorld:.page)
            let strokes=outer.enumerated().map {i,path in PortableStroke(id:"worksheet-"+String(i),tool:"pen",
                color:"#263348",width:3.4,points:path.map{$0+[1]})}
            let rev=board.inkRevision
            canvas.drawing=ink.drawing(strokes,geometry:board.testGeometry)
            for _ in 0..<60 where rev==board.inkRevision {try await Task.sleep(nanoseconds:20_000_000)}
            guard rev<board.inkRevision,voice.awaitingTestTranscript else{throw StudyError.message("Ink or voice missing")}
            voice.testTranscript("What is the input x on the graph and why is the slope negative if my handwritten factor is positive?")
            try await wait("!request && !!dictation && Pilot.following && p().events.some(speakable)")
            guard try await js("""
                const e=p().events.filter(speakable).at(-1);
                return e.evidence.scope==='visible step' && e.evidence.reference.locator.includes('Sigmoid') &&
                  e.evidence.reference.text.includes('Input x = -2') && !!e.evidence.crop.hash;
                """) as? Bool==true else {throw StudyError.message("Missing figure or ink receipt")}
            if env["NOESIS_INSPECT_SYNTHETIC"]=="1" {
                let answer=try await js("return p().events.filter(speakable).at(-1).text") as? String ?? ""
                print("Synthetic graph reply",String(answer.prefix(350)))
            }
            _=try await js("$('stop').click()")
            try await wait("!dictation && !Pilot.following && !playing")
            guard canvas.drawing.strokes.count==strokes.count else {throw StudyError.message("Lost worksheet ink")}
            print("Worksheet to model passed: selected prompt, fresh handwriting and changed graph in the same turn, voice resumed.")
            return
        }
        let lines=cycles ? [radius,reciprocal,multiplier]:[outer,term,feature]
        var strokes:[PortableStroke]=[]
        for (i,text) in words.enumerated(){
            try await wait("!!dictation && Pilot.following")
            for path in lines[i] {
                strokes.append(PortableStroke(id:"fixture-"+String(strokes.count),tool:"pen",
                    color:"#263348",width:3.4,points:path.map{$0+[1]}))
            }
            let rev=board.inkRevision
            canvas.drawing=ink.drawing(strokes,geometry:board.testGeometry)
            for _ in 0..<60 where rev==board.inkRevision || !voice.awaitingTestTranscript {
                try await Task.sleep(nanoseconds:20_000_000)
            }
            guard voice.awaitingTestTranscript,rev<board.inkRevision else{throw StudyError.message("Pencil revision or next turn unavailable")}
            if limits {
                voice.testTranscript(text)
                try await wait("!request && !$('retry').hidden && $('status').textContent.includes('paused')")
                guard try await js("return $('retry').textContent==='Retry' && p().draft==='Check this step' && !dictation && !playing") as? Bool==true
                else{throw StudyError.message("A paused tutor lost the draft or left audio active")}
                _=try await js("$('retry').click()")
                try await wait("!request && !$('retry').hidden && $('status').textContent.includes('allowance')")
                guard try await js("return $('retry').textContent==='Stay local' && !Pilot.following && !dictation && !playing && p().draft==='Check this step'") as? Bool==true
                else{throw StudyError.message("Capped tutor failed to stop or offer offline work")}
                _=try await js("$('retry').click()")
                try await wait("!Pilot.available() && !Pilot.scope() && $('retry').hidden")
                guard let pdf=all(host.view).compactMap({$0 as? PDFView}).first(where:{!$0.isHidden}),
                      let doc=pdf.document, let next=doc.page(at:1),canvas.drawing.strokes.count==strokes.count
                else{throw StudyError.message("Lost the PDF or ink after the cap")}
                pdf.go(to:next)
                let before=board.inkRevision
                strokes.append(PortableStroke(id:"after-cap",tool:"pen",color:"#263348",width:3,points:[[24,240,1],[93,241,1]]))
                canvas.drawing=ink.drawing(strokes,geometry:board.testGeometry)
                try await Task.sleep(nanoseconds:650_000_000)
                _=try await js("await window.studyEvent('flush',true)")
                let snapshot=try Data(contentsOf:study.appendingPathComponent("session.json"))
                let saved=try JSONSerialization.jsonObject(with:snapshot) as? [String:Any]
                let problems=saved?["problems"] as? [[String:Any]]
                guard before<board.inkRevision, canvas.drawing.strokes.count==strokes.count,
                      pdf.currentPage===next, !voice.awaitingTestTranscript,
                      problems?.contains(where:{$0["draft"] as? String==text})==true,
                      try await js("return !request && !playing && !dictation && !p().events.some(speakable) && p().events.filter(e=>e.kind==='attempt').length===1 && $('draft').value==='Check this step'") as? Bool==true
                else{throw StudyError.message("Offline continuation or attempt accounting failed")}
                print("Hosted limits passed. One attempt and saved draft, stopped speech, new ink and the next PDF page after choosing Stay local.")
                return
            }
            if i==0 {
                voice.testTranscript("Check the wrong partial",final:false)
                for _ in 0..<120 where !voice.finalizing { try await Task.sleep(nanoseconds:25_000_000) }
                guard voice.finalizing,try await js("return !request && !!dictation && !p().events.some(speakable)") as? Bool==true
                    else{throw StudyError.message("Partial speech submitted early")}
            }
            voice.testTranscript(text)
            try await wait("p().events.filter(speakable).length==="+String(i+1)+" && !request")
            try await wait("!!dictation && !playing && Pilot.following")
            let correct=try await js("""
                const e=p().events.filter(speakable).at(-1);
                return e.evidence.model==='fixture-native' && e.evidence.scope==='visible step' &&
                   e.evidence.reference.locator.includes('\(subject)') && !p().attachment;
            """) as? Bool
            if live {
                let count=try await js("return new Set(p().events.filter(speakable).map(e=>e.evidence.crop.hash)).size") as? Int
                guard count==i+1 else{throw StudyError.message("Stale ink revision")}
                let answer=try await js("return p().events.filter(speakable).at(-1).text") as? String ?? ""
                guard !answer.isEmpty,answer.count<=1100 else{throw StudyError.message("No usable reply")}
                print("Live turn",i+1,"received a verified response for fresh ink.")
                // This explicit harness constructs a new synthetic notebook. The
                // production app never prints conversation text.
                if env["NOESIS_INSPECT_SYNTHETIC"]=="1"{print("Synthetic reply",i+1,String(answer.prefix(360)))}
            }
            guard correct==true else{throw StudyError.message("Reply lost its evidence")}
        }
        try await wait("state.timings?.length===3 && state.timings.every(row=>row.outcome==='buffer' && row.msToOutput>=0)")
        if handout {
            voice.testTranscript("Let me try alone.")
            try await wait("!$('goalEditor').hidden && $('goalInput').value.includes('Move one weight')")
            _=try await js("$('applyGoal').click()")
            try await wait("Pilot.locked() && state.evaluation.priorHelp && !!state.evaluation.helpEventID")
            try await Task.sleep(nanoseconds:350_000_000)
            guard let page=all(host.view).compactMap({$0 as? PKCanvasView}).first(where:{$0 !== canvas}),
                  page.drawing.strokes.isEmpty, !voice.awaitingTestTranscript,
                  let submit=all(host.view).compactMap({$0 as? UIButton}).first(where:{$0.accessibilityIdentifier=="rail-Submit"})
            else{throw StudyError.message("Attempt did not isolate paper and speech")}
            page.drawing=ink.drawing(Array(strokes.prefix(2)),geometry:board.testGeometry)
            submit.sendActions(for:.touchUpInside)
            try await wait("!Pilot.locked() && p().events.some(e=>e.kind==='evaluation' && e.assistance==='assisted' && e.evidence.strokes===2)")
            print("Native practice PDF passed: 3 connected turns, no preset lesson, 2 new strokes on fresh paper, prior assistance retained.")
        } else if !live {
            // A local voice command should open the chart and resume listening
            // without a fourth HTTP request. Only the subsequent question is sent.
            let id=cycles ? "cycles":"sigmoid"
            voice.testTranscript(cycles ? "Show me the cycle envelope" : "Plot the sigmoid")
            try await wait("!!dictation && Pilot.following && p().events.at(-1)?.kind==='visualHelp'")
            guard let lab=all(host.view).compactMap({$0 as? WKWebView}).first(where:{$0.accessibilityIdentifier=="model-lab"}),
                  !lab.isHidden,voice.awaitingTestTranscript else {throw StudyError.message("Voice model handoff failed")}
            for _ in 0..<80 where lab.isLoading {try await Task.sleep(nanoseconds:50_000_000)}
            let selected=try await lab.callAsyncJavaScript("""
              const input=document.getElementById('variable1');
              input.value=chosen;input.dispatchEvent(new Event('input'));
              return document.getElementById('type').value;
            """,arguments:["chosen":cycles ? "0.75":"-2"],in:nil,contentWorld:.page)
            guard selected as? String==id else {throw StudyError.message("Wrong model")}
            voice.testTranscript("What changed in this graph?")
            try await wait("p().events.filter(speakable).length===4 && !!dictation && Pilot.following && !playing")
            try await wait("p().events.at(-1).evidence.figure.startsWith('Model')")
            try await wait("state.timings?.length===4 && state.timings.every(row=>row.outcome==='buffer')")
            // Verify that a slider change sends only the invalidation token
            // through the isolated, file-origin-checked native message channel.
            let token=try await lab.callAsyncJavaScript("const old=window.readFigure().token;document.getElementById('step').click();return old",arguments:[:],in:nil,contentWorld:.page)
            guard let raw=token as? String,UUID(uuidString:raw) != nil else {throw NotebookError.invalidPage}
            try await wait("!Pilot.figureCurrent('"+raw+"')")
            print("Voice model passed: local open, changed control, one follow-up, invalidation and listening restored.")
            voice.testTranscript("Why is the derivative different?",final:false)
            try await wait("!dictation && !Pilot.following && !request")
            guard !voice.awaitingTestTranscript,try await js("return p().draft==='Why is the derivative different?' && state.timings.length===4") as? Bool==true else{
                throw StudyError.message("Missing recognizer final lost the draft")
            }
            print("Native speech guard passed: corrected final, timeout recovered draft, four buffer timestamps excluded from real timing.")
        }
        _=try await js("$('stop').click()")
        try await wait("!dictation && !Pilot.following && !playing")
        try await Task.sleep(nanoseconds:500_000_000)
        guard !voice.awaitingTestTranscript,!voice.automatic,canvas.drawing.strokes.count==strokes.count else{throw StudyError.message("Stop or ink failure")}
        print("Native conversation passed: three simulated recognition events, real PDF import and local voice completion, no lasso, stop retained ink.")
    }
}
