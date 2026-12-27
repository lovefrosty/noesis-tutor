import WebKit
import PencilKit

// Synthetic QA runner only. No user pages, recordings or credentials in the
// packet. Every independent example starts a new problem in the test notebook.
// C2 intentionally answers C1. At most nine requests, with no automatic retry.
@MainActor enum CoachReview {
    typealias Lines = [[[Double]]]
    struct Case {
        let code:String
        let prompt:String
        let words:String
        let ink:Lines
        init(_ code:String,_ prompt:String,_ words:String,_ ink:Lines=[]){
            self.code=code;self.prompt=prompt;self.words=words;self.ink=ink
        }
    }
    static func exercises()->[Case] {
        // Original pen paths, never printed substitutes for ambiguous ink.
        let p:Lines=[[[0,11],[0,47]],[[0,16],[7,10],[15,12],[18,19],[16,25],[11,29],[2,27]]]
        let x:Lines=[[[0,10],[21,31]],[[20,10],[0,32]]]
        func move(_ shape:Lines,_ dx:Double,_ dy:Double=0)->Lines {
            shape.map{line in line.map{point in [point[0]+dx,point[1]+dy]}}
        }
        let factor=p+[
            [[35,0],[28,9],[25,22],[28,36],[35,45]],
            [[42,11],[50,4],[50,31]],[[59,20],[78,20]],
            [[111,0],[117,9],[120,22],[117,36],[111,45]]
        ]+move(p,85)
        let ref="Differentiate p = σ(wᵀx + b) with respect to the column vector w. Hold x and b fixed."
        let roots="An AR(2) has complex roots of modulus 1.25 and angles ±π/3. Does a disturbance grow or decay, and how long is a cycle? Identify the root convention first."
        let radius:Lines=[
            [[1,8],[10,1],[10,33]],[[21,31],[22,32]],
            [[33,7],[40,1],[50,5],[51,12],[33,32],[52,32]],
            [[78,2],[62,2],[61,16],[70,13],[78,17],[78,27],[71,32],[60,30]]]
        let subscriptJ:Lines=[[[31,30],[30,46],[25,50],[22,47]],[[32,22],[33,23]]]
        let obscured:Lines=[[[23,31],[35,40],[25,39],[34,30],[26,38],[29,31],[25,35],[33,36],[23,34],[35,32],[29,41],[29,29]]]
        let parens:Lines=[[[11,0],[5,8],[2,20],[5,36],[11,45]],[[42,20],[60,20]],
                         [[95,0],[101,10],[104,23],[100,36],[95,45]]]
        let power:Lines=[[[81,3],[85,0],[89,2],[89,6],[81,13],[91,13]]]
        let difference=parens+move(p,17)+move(p,66)+power
        let component=x+subscriptJ+move(difference,41)
        let unclear=x+obscured+move(difference,41)
        let minus:Lines=[[[0,20],[20,20]]]
        let nabla:Lines=[[[0,0],[27,0],[13,31],[0,0]],[[22,31],[26,44],[31,35],[36,45],[40,30]]]
        let equals:Lines=[[[70,15],[90,15]],[[70,24],[90,24]]]
        let gradient=nabla+move(p,46)+equals+move(factor,100)+move(x,230)
        return [
            Case("S1",ref,"Check this step.",factor),
            Case("S2",ref,"Check this step. This is the jth component.",component),
            Case("S3",ref,"Check this step. This is my outer derivative.",minus+move(factor,29)),
            Case("S4",ref,"Check this step. Does the index on my component match j?",unclear),
            Case("S5",ref,"",factor),
            Case("S6",ref,"Check this step. This is my gradient.",gradient),
            Case("C1",roots,"Check this step. I got complex roots.",radius),
            Case("C2",roots,"I used the lag polynomial. Does it decay?",radius),
            Case("C4","Consider a pure MA(2) model with both lag coefficients nonzero.",
                 "Do I need roots outside the unit circle for stationarity? How long does a shock last?"),
            Case("C5",roots,"Check this step against my slide. The slide is missing.")
        ]
    }

    static func run(web:WKWebView,voice:StudyVoice,canvas:PKCanvasView,board:PencilBoardController,
                    live:Bool,output:String,wait:(String)async throws->Void) async throws {
        let dir=URL(fileURLWithPath:output,isDirectory:true)
        guard output.hasPrefix("/"),!FileManager.default.fileExists(atPath:dir.path) else{
            throw StudyError.message("Set NOESIS_REVIEW_DIR to a new absolute output directory.")
        }
        try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
        func js(_ code:String,_ args:[String:Any]=[:])async throws->Any?{
            try await web.callAsyncJavaScript(code,arguments:args,in:nil,contentWorld:.page)
        }
        let ink=InkCodec()
        for item in exercises(){
            if item.code != "C2" {
                _=try await js("await studyEvent('problem',prompt);return true",["prompt":item.prompt])
                try await wait("!dictation && !request && !p().events.length")
                let strokes=item.ink.enumerated().map {i,line in
                    PortableStroke(id:item.code+"-"+String(i),tool:"pen",color:"#17284b",width:3.9,
                                   points:line.map{[$0[0]+48,$0[1]+60,1]})
                }
                canvas.drawing=ink.drawing(strokes,geometry:board.testGeometry)
                try await Task.sleep(nanoseconds:300_000_000)
                _=try await js("$('talk').click()")
                if item.code=="S1" {
                    try await wait("!$('consent').hidden")
                    _=try await js("$('connect').click()")
                }
            }
            try await wait("Pilot.following && !!dictation && !playing && !request")
            guard voice.awaitingTestTranscript else{throw StudyError.message("Missing simulated speech input.")}
            let count=item.code=="C2" ? 2:1
            var row:[String:Any]=["case":item.code,"prompt":item.prompt,"words":item.words,
                                  "service":live ? "owner":"fixture"]
            if item.code=="S5" {
                try await Task.sleep(nanoseconds:3_000_000_000)
                guard try await js("return Pilot.following && !!dictation && !request && !playing && !p().events.length") as? Bool==true
                    else{throw StudyError.message("Interruption during a pause.")}
                row["silenceSeconds"]=3
            }else{
                voice.testTranscript(item.words)
                try await wait("!request && ((!!dictation && p().events.filter(speakable).length===\(count)) || !$('retry').hidden) && !playing")
                if try await js("return !$('retry').hidden") as? Bool==true {
                    if !live {print("Fixture retry",try await js("return $('status').textContent") as? String ?? "")}
                    row["error"]="Retry shown"
                }else{
                    let result=try await js("""
                        const hits=p().events.filter(speakable),e=hits.at(-1),v=e?.evidence;
                        if(hits.length!==count || !v?.policy || v.policy.turnID!==e.operation ||
                           v.policy.revision!==e.revision || v.policy.problem!==p().id) return null;
                        const row={reply:e.text,kind:v.kind,skill:v.policy.skill,version:v.policy.version,model:v.model,revision:e.revision};
                        const work=p().events.find(a=>a.operation===(e.submission||e.operation)&&a.work?.image)?.work;
                        if(work && work.hash===v.crop?.hash){row.image=work.image;row.hash=work.hash;}
                        return row;
                    """,["count":count]) as? [String:Any]
                    guard let result, result["model"] as? String=="fixture-native",
                          item.ink.isEmpty == (result["image"]==nil) else{
                        if !live {
                            print("Fixture linkage",try await js("return p().events.map(e=>[e.kind,e.evidence?.policy?.skill||'',!!e.work?.image,!!e.evidence?.crop,e.evidence?.model||''].join(' ')).join(' / ')") as? String ?? "")
                        }
                        throw StudyError.message("Review turn lost its source or image.")
                    }
                    row.merge(result){old,_ in old}
                }
            }
            let file=dir.appendingPathComponent(item.code+".json")
            try JSONSerialization.data(withJSONObject:row,options:[.sortedKeys]).write(to:file,options:.withoutOverwriting)
            print("Review",item.code,row["error"]==nil ? "captured":"retry shown")
            if item.code != "C1" || row["error"] != nil {
                _=try await js("Pilot.halt();return true")
                if item.code=="C1" {throw StudyError.message("C2 needs C1 for context.")}
            }
        }
    }
}
