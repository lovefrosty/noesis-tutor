import UIKit
import AVFoundation
import PDFKit
import WebKit
import Network
import CryptoKit
import UniformTypeIdentifiers

@MainActor final class StudyWorkspace: UIViewController, WKScriptMessageHandlerWithReply, WKNavigationDelegate, UIDocumentPickerDelegate {
    typealias Transport = @MainActor (_ body:[String:Any], _ tag:[String:Any]) async throws -> [String:Any]
    var openNotebook:((LocalBook)->Void)?
    private let sidebar=UIScrollView(), sideRows=UIStackView()
    private var overlayRequested=false
    private var sidebarVisible=UserDefaults.standard.object(forKey:"desk.sidebar") as? Bool ?? true
    private var companion:PencilBoardController?
    private var notebookTitle:String?
    private var notebooks:[LocalBook]=[]
    private var tabsKey:String {"desk.openPages"}
    let board:PencilBoardController
    typealias ReviewSave = @MainActor ([[String:Any]]) async throws -> Void
    private let localTutor:TutorConnection?
    // Keep untyped JSON inside the main actor, including across cancellation.
    @MainActor private final class TutorReply {
        let body: [String: Any]
        init(_ body: [String: Any]) { self.body = body }
    }
    private var localRequest:Task<TutorReply,Error>?
    private let packet:PagePacket, send:Transport?, saveReview:ReviewSave?, cancelTransport:()->Void
    private let initialReviewProblemID:String?
    private let source:[String:Any]?, folder:URL
    private let tabs=UISegmentedControl(items:["Reference","Learn"]), ask=UIButton(type:.system)
    enum OptionalTool: String, CaseIterable {
        case demos, voice, practice
        var title: String {
            switch self {
            case .demos: return "Animation shortcut"
            case .voice: return "Ask by voice button"
            case .practice: return "Practice buttons"
            }
        }
        var enabled: Bool { UserDefaults.standard.bool(forKey: "study.toolbar." + rawValue) }
    }
    private let toolsButton = UIButton(type: .system)
    private var compactHeader:Bool?
    private var tutorTools: [String: Bool] {
        ["demos": OptionalTool.demos.enabled, "voice": OptionalTool.voice.enabled, "practice": OptionalTool.practice.enabled]
    }
    private var demoView: WKWebView!
    private var demoURL: URL?
    private enum VisualPresentation { case hidden, inline, expanded }
    private var visual: VisualPresentation = .hidden
    private var animateNextPanelLayout = false
    private let visualBar=UIStackView(), expandVisual=UIButton(type:.system)

    private let referencePlaceholder = UILabel()
    private let wordmark = UILabel()
    private let dividerHandle = UIView()
    private let problemLabel=UILabel()
    private let header=UIStackView(), reference=PDFView(), learn=UITextView(), learnActions=UIButton(type:.system)
    private let heading=UILabel(), panel=UIView(), titleBar=UIView(), grip=UIView(), divider=UIView(), hint=UIButton(type:.system)
    private let voice:StudyVoice, network=NWPathMonitor()
    private let nav:UINavigationController
    private var tutor:WKWebView!, online=false, open=false, loaded=false, observationInFlight=false
    private var restoredInkRevision:Int?
    private var summary:[[String:Any]]=[], selected=0, activeProblem="", activeSession="", selectedRegion:CGRect?
    private var floating = UserDefaults.standard.bool(forKey:"study.tutor.floating")
    private let placementButton = UIButton(type:.system)
    private var tutorFrame:CGRect?, gestureStart=CGRect.zero, split:CGFloat=0.39
    private var observationClock:Timer?
    private let followButton=UIButton(type:.system), nudge=UIButton(type:.system)
    private var followStart:Int?, followSnapshot:(revision:Int, rect:CGRect, hash:String)?
    private var nextObservation:TimeInterval=0
    private var observingEnabled=false, localPrompts=false, hasCue=false
    private var validRequest=UUID(), studyURL:URL?
    private enum Layout: String {case split, read, paper}
    private var layout: Layout = .split
    private let rail=UIScrollView(),bar=UIStackView()
    private var currentFile:URL?, preview:HandoutPreview?, modelView:WKWebView?
    private var lectureView:WKWebView?, lectureURL:URL?
    private var modelName:String?,lastVisiblePage:Int?,openedFiles:[URL]=[]
    private var presentingNewSheet=false
    private var consent=false, shareViewport=false, capturing=false, foreground=true
    private var pendingRefresh:DispatchWorkItem?, lastStep:CGRect?, lastRevision = -1
    private var evaluation:[String:Any]?, examBoard:PencilBoardController?
    private var examPrompt=UITextView(), finishingExam=false
    private var newSample=false
    private var showingExampleReference=false
    private var initialPDFPosition=false, sessionOpen=true
    private let disk=DispatchQueue(label:"app.noesis.study-store",qos:.utility)

    init(board:PencilBoardController,packet:PagePacket,studyDirectory:URL?=nil,voice:StudyVoice?=nil,localTutor:TutorConnection?=nil,send:Transport?=nil,saveReview:ReviewSave?=nil,cancel:@escaping()->Void={},initialReviewProblemID:String?=nil) throws {
        self.initialReviewProblemID=initialReviewProblemID
        self.voice=voice ?? StudyVoice()
        self.localTutor=localTutor;self.board=board;self.packet=packet;self.send=send;self.saveReview=saveReview;cancelTransport=cancel
        if let localTutor, localTutor.supportsRemoteSpeech == true {
            self.voice.fetchSpeech = { text, voice in try await localTutor.speech(text:text,voice:voice) }
        }
        nav=UINavigationController(rootViewController:board)
        let parts=packet.key.components(separatedBy:"/")
        if localTutor != nil {
            let id=SHA256.hash(data:Data(packet.key.utf8)).map{String(format:"%02x",$0)}.joined()
            source=["id":id,"sha":id,"page":packet.page,"local":true]
        }else if send != nil,parts.count==3,parts[0].range(of:"^[0-9a-f]{64}$",options:.regularExpression) != nil,
           let page=packet.remotePage ?? (parts[1]=="r" ? Int(parts[2]):nil),page>0 {
            source=["id":parts[0],"sha":parts[0],"page":page]
        }else{source=nil}
        let key=SHA256.hash(data:Data(packet.key.utf8)).map{String(format:"%02x",$0)}.joined()
        folder=try studyDirectory ?? FileManager.default.url(for:.applicationSupportDirectory,in:.userDomainMask,appropriateFor:nil,create:true)
            .appendingPathComponent("Noesis/Study/"+key,isDirectory:true)
        try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:true)
        super.init(nibName:nil,bundle:nil)
    }
    required init?(coder:NSCoder){fatalError()}
    private func button(_ title:String,_ block:@escaping()->Void)->UIButton {
        let b=UIButton(type:.system);b.setTitle(title,for:.normal);b.addAction(UIAction{_ in block()},for:.touchUpInside);return b
    }
    override func viewDidLoad(){
        super.viewDidLoad()
        view.backgroundColor = .white
        header.tintColor = StudyAppearance.graphite
        configureFollow()
        wordmark.text = "Noesis"
        wordmark.font = UIFont(descriptor: UIFont.preferredFont(forTextStyle: .headline).fontDescriptor.withDesign(.serif) ?? UIFont.preferredFont(forTextStyle: .headline).fontDescriptor, size: 0)
        wordmark.textColor = StudyAppearance.snow
        wordmark.setContentHuggingPriority(.required, for: .horizontal)
        tabs.selectedSegmentTintColor = StudyAppearance.silver
        tabs.backgroundColor = StudyAppearance.deep
        tabs.setTitleTextAttributes([.foregroundColor: StudyAppearance.snow], for: .normal)
        tabs.setTitleTextAttributes([.foregroundColor: StudyAppearance.deep], for: .selected)
        ask.configuration = .filled()
        ask.configuration?.baseBackgroundColor = StudyAppearance.soft
        ask.configuration?.baseForegroundColor = StudyAppearance.blue
        ask.configuration?.cornerStyle = .capsule
        ask.configuration?.image = UIImage(systemName: "bubble.left")
        ask.configuration?.imagePadding = 0
        ask.configuration?.contentInsets = .zero
        ask.widthAnchor.constraint(equalToConstant:44).isActive=true
        ask.heightAnchor.constraint(greaterThanOrEqualToConstant: 44).isActive = true
        toolsButton.setImage(UIImage(systemName: "ellipsis"), for: .normal)
        toolsButton.widthAnchor.constraint(equalToConstant: 44).isActive = true
        toolsButton.heightAnchor.constraint(equalToConstant: 44).isActive = true
        hint.tintColor = .systemYellow
        hint.heightAnchor.constraint(greaterThanOrEqualToConstant:44).isActive=true
        let bulbWidth=hint.widthAnchor.constraint(equalToConstant:44);bulbWidth.priority = .defaultHigh;bulbWidth.isActive=true
        problemLabel.textColor = StudyAppearance.silver
        voice.interrupted = { [weak self] id in self?.event("learnerSpeaking",id) }
        voice.playbackError = { [weak self] id, message in self?.event("speechError",["id":id,"message":message]) }
        voice.began = { [weak self] id, route, time in
            self?.event("speechBegan",["id":id,"route":route,"startedMs":time])
        }
        voice.finished = { [weak self] id in self?.event("speechEnded",id) }
        tabs.selectedSegmentIndex=0;tabs.addTarget(self,action:#selector(changeTab),for:.valueChanged)
        ask.addAction(UIAction{[weak self] _ in self?.setOpen(!(self?.open ?? false))},for:.touchUpInside)
        hint.accessibilityLabel="Hint available";hint.isHidden=true
        hint.addAction(UIAction{[weak self] _ in self?.setOpen(true);self?.event("hint",true)},for:.touchUpInside)
        ask.accessibilityLabel="Open tutor";header.spacing=10;header.alignment = .center
        problemLabel.font = .preferredFont(forTextStyle:.subheadline)
        problemLabel.textAlignment = .center;problemLabel.lineBreakMode = .byTruncatingTail
        problemLabel.setContentCompressionResistancePriority(.defaultLow,for:.horizontal)
        toolsButton.toolTip = "Study tools"
        toolsButton.accessibilityLabel = "Customize study tools"
        toolsButton.showsMenuAsPrimaryAction = true
        refreshTools()
        [wordmark,tabs,problemLabel,UIView(),hint,toolsButton,ask].forEach{header.addArrangedSubview($0)};view.addSubview(header)
        NotificationCenter.default.addObserver(self,selector:#selector(changeTab),name:.PDFViewSelectionChanged,object:reference)
        reference.autoScales=true;reference.displayMode = .singlePageContinuous;reference.displayDirection = .vertical
        view.addSubview(reference)
        referencePlaceholder.text = "Open a handout to read beside your notes."
        referencePlaceholder.numberOfLines = 0
        referencePlaceholder.textAlignment = .center
        referencePlaceholder.textColor = StudyAppearance.graphite
        referencePlaceholder.font = .preferredFont(forTextStyle:.body)
        referencePlaceholder.adjustsFontForContentSizeCategory = true
        view.addSubview(referencePlaceholder)
        view.addSubview(learn);learn.isEditable=false;learn.font = .preferredFont(forTextStyle:.body)
        learn.textContainerInset=UIEdgeInsets(top:12,left:10,bottom:12,right:10)
        view.addSubview(learnActions);learnActions.showsMenuAsPrimaryAction=true
        addChild(nav);view.addSubview(nav.view);nav.didMove(toParent:self)
        reference.backgroundColor = StudyAppearance.snow
        learn.backgroundColor = StudyAppearance.paper
        learn.textColor = StudyAppearance.deep
        learnActions.tintColor = StudyAppearance.graphite
        learnActions.backgroundColor = StudyAppearance.snow
        divider.backgroundColor = StudyAppearance.snow
        dividerHandle.backgroundColor = StudyAppearance.silver
        dividerHandle.layer.cornerRadius = 1.5
        dividerHandle.isUserInteractionEnabled = false
        divider.addSubview(dividerHandle)
        view.addSubview(divider)
        divider.addGestureRecognizer(UIPanGestureRecognizer(target:self,action:#selector(adjustSplit)))
        panel.backgroundColor = .white;panel.tintColor = StudyAppearance.blue;titleBar.backgroundColor = .white;panel.layer.cornerRadius=14;panel.clipsToBounds=true
        panel.layer.borderWidth=1;panel.layer.borderColor=StudyAppearance.rule.cgColor;view.addSubview(panel)
        let config=WKWebViewConfiguration();config.websiteDataStore = .nonPersistent()
        config.userContentController.addScriptMessageHandler(self,contentWorld:.page,name:"study")
        tutor=WKWebView(frame:.zero,configuration:config);tutor.navigationDelegate=self;tutor.isOpaque=false
        tutor.overrideUserInterfaceStyle = .light
        tutor.accessibilityIdentifier = "study-tutor"
        panel.addSubview(tutor);panel.addSubview(titleBar);panel.addSubview(grip)
        heading.textColor=StudyAppearance.graphite;heading.text="Tutor";heading.adjustsFontForContentSizeCategory=true;heading.font = .preferredFont(forTextStyle:.headline);heading.frame=CGRect(x:12,y:0,width:85,height:44);titleBar.addSubview(heading)
        let close=button("Close"){[weak self] in self?.setOpen(false)};close.accessibilityLabel="Close tutor";close.setTitle(nil,for:.normal);close.setImage(UIImage(systemName:"xmark"),for:.normal);close.sizeToFit();close.frame=CGRect(x:0,y:0,width:64,height:44);close.autoresizingMask=[.flexibleLeftMargin];titleBar.addSubview(close)
        placementButton.accessibilityIdentifier="tutor-placement"
        placementButton.addAction(UIAction { [weak self] _ in
            guard let self else {return}
            self.setFloating(!self.floating)
        },for:.touchUpInside)
        titleBar.insertSubview(placementButton,belowSubview:close)
        titleBar.addGestureRecognizer(UIPanGestureRecognizer(target:self,action:#selector(movePanel)))
        let size=UILabel();size.textColor=StudyAppearance.silver;size.text="◢";size.textAlignment = .right;size.frame=CGRect(x:0,y:0,width:35,height:28);grip.addSubview(size)
        grip.accessibilityLabel="Resize tutor";grip.addGestureRecognizer(UIPanGestureRecognizer(target:self,action:#selector(resizePanel)))
        panel.isHidden=true
        #if SWIFT_PACKAGE
        let bundle=Bundle.module
        #else
        let bundle=Bundle.main
        #endif
        studyURL=bundle.url(forResource:"index",withExtension:"html",subdirectory:"StudyUI")
        lectureURL=bundle.url(forResource:"notebook",withExtension:"html",subdirectory:"video-creator")
        let demoConfig = WKWebViewConfiguration()
        demoConfig.websiteDataStore = .nonPersistent()
        demoConfig.allowsInlineMediaPlayback = true
        demoConfig.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "demoProgress")
        demoView = WKWebView(frame: .zero, configuration: demoConfig)
        demoView.navigationDelegate = self
        demoView.accessibilityIdentifier = "study-demos"
        demoURL = studyURL?.deletingLastPathComponent().appendingPathComponent("Demos/index.html")
        panel.addSubview(demoView)
        panel.addSubview(visualBar)
        let returnToChat=button("Hide"){[weak self] in self?.showVisual(.hidden)}
        returnToChat.accessibilityLabel="Hide animation"
        expandVisual.accessibilityIdentifier="animation-size"
        expandVisual.addAction(UIAction{[weak self] _ in
            guard let self else {return}
            self.showVisual(self.visual == .expanded ? .inline : .expanded)
        },for:.touchUpInside)
        let visualTitle=UILabel()
        visualTitle.text="Animation";visualTitle.textColor=StudyAppearance.silver
        visualTitle.font = .preferredFont(forTextStyle:.subheadline)
        visualTitle.setContentHuggingPriority(.defaultLow, for: .horizontal)
        returnToChat.setContentHuggingPriority(.required, for: .horizontal)
        visualTitle.setContentCompressionResistancePriority(.defaultLow,for:.horizontal)
        visualBar.spacing=10
        for item in [visualTitle,expandVisual,returnToChat] as [UIView] {visualBar.addArrangedSubview(item)}
        demoView.isHidden=true
        visualBar.isHidden=true
        board.flushStudyBeforeClose = {[weak self] in
            guard let self else{return}
            guard self.closeCompanion() else {throw NotebookError.invalidPage}
            if self.loaded {
                _ = try await self.tutor.callAsyncJavaScript("return await window.studyEvent('flush',true)",arguments:[:],in:nil,contentWorld:.page)
            }
            self.saveReference()
        }
        if let url=studyURL {tutor.loadFileURL(url,allowingReadAccessTo:url.deletingLastPathComponent())}
        else {board.showError("Study controls are missing from this build.")}
        let stored=folder.appendingPathComponent("reference.pdf")
        let savedDocument = FileManager.default.fileExists(atPath:stored.path) ? PDFDocument(url:stored) : nil
        showingExampleReference=savedDocument == nil && packet.key == LocalBook.pad.id
        newSample = showingExampleReference && !FileManager.default.fileExists(atPath:folder.appendingPathComponent("session.json").path)
        reference.document=savedDocument ?? (showingExampleReference ? Self.examplePDF() : nil)
        setupPilot()
        if openNotebook != nil && evaluation == nil {setupNotebook()}
        changeTab()
        network.pathUpdateHandler={ [weak self] path in Task { @MainActor in self?.online=path.status == .satisfied;self?.updateTutorButton() } }
        observationClock=Timer.scheduledTimer(withTimeInterval:1,repeats:true){[weak self] _ in
            Task { @MainActor in
                guard let self,self.view.window != nil,self.sessionOpen,UIApplication.shared.applicationState == .active else{return}
                if self.followStart != nil || self.localPrompts || self.observingEnabled || self.open {self.event("tick",true)}
            }
        }
        network.start(queue:DispatchQueue(label:"app.noesis.reachability"))
        NotificationCenter.default.addObserver(self,selector:#selector(audioInterrupted(_:)),name:AVAudioSession.interruptionNotification,object:nil)
        NotificationCenter.default.addObserver(self,selector:#selector(inactive),name:UIApplication.willResignActiveNotification,object:nil)
        NotificationCenter.default.addObserver(self,selector:#selector(background),name:UIApplication.didEnterBackgroundNotification,object:nil)
        NotificationCenter.default.addObserver(self,selector:#selector(activeAgain),name:UIApplication.didBecomeActiveNotification,object:nil)
    }
    static func examplePDF()->PDFDocument? {
        let frame=CGRect(x:0,y:0,width:480,height:620)
        let data=UIGraphicsPDFRenderer(bounds:frame).pdfData{ctx in
            let pages = [
                ("Linear equations", "Balancing an equation", "Apply the same operation to both sides of an equality.", "If two expressions are equal, changing both by the same amount keeps them equal."),
                ("Linear equations", "Algebra practice", "Solve 2x + 3 = 11.", "Which operation would you undo first?"),
                ("Geometry", "Find the closest point", "Sketch P = (3, 4).", "Which point on the horizontal axis is closest to P? Mark your prediction on the writing page.")
            ]
            for (index, page) in pages.enumerated() {
                ctx.beginPage()
                StudyAppearance.paper.setFill()
                UIRectFill(frame)
                let cg = ctx.cgContext
                StudyAppearance.royal.setFill()
                cg.fill(CGRect(x: 0, y: 0, width: frame.width, height: 8))
                func draw(_ text:String, y:CGFloat, font:UIFont, color:UIColor, height:CGFloat) {
                    (text as NSString).draw(in:CGRect(x:32,y:y,width:416,height:height), withAttributes:[.font:font,.foregroundColor:color])
                }
                draw(page.0, y:36, font:.systemFont(ofSize:14, weight:.semibold), color:StudyAppearance.graphite, height:28)
                draw(page.1, y:80, font:UIFont(name:"Georgia",size:32) ?? .systemFont(ofSize:32), color:StudyAppearance.deep, height:60)
                StudyAppearance.silver.setFill()
                cg.fill(CGRect(x:32,y:150,width:416,height:1))
                draw(page.2, y:178, font:.systemFont(ofSize:23,weight:.medium), color:StudyAppearance.deep, height:92)
                draw(page.3, y:274, font:.systemFont(ofSize:19), color:StudyAppearance.graphite, height:160)
                if index == 2 {
                    cg.saveGState()
                    let origin=CGPoint(x:105,y:515), unit:CGFloat=26
                    cg.setStrokeColor(StudyAppearance.silver.cgColor)
                    cg.setLineWidth(1)
                    for column in -2...9 {
                        let x=origin.x+CGFloat(column)*unit
                        cg.move(to:CGPoint(x:x,y:365));cg.addLine(to:CGPoint(x:x,y:535))
                    }
                    for row in 0...6 {
                        let y=origin.y-CGFloat(row)*unit
                        cg.move(to:CGPoint(x:52,y:y));cg.addLine(to:CGPoint(x:365,y:y))
                    }
                    cg.strokePath()
                    cg.setStrokeColor(StudyAppearance.graphite.cgColor);cg.setLineWidth(2)
                    cg.move(to:CGPoint(x:52,y:origin.y));cg.addLine(to:CGPoint(x:365,y:origin.y))
                    cg.move(to:CGPoint(x:origin.x,y:535));cg.addLine(to:CGPoint(x:origin.x,y:356));cg.strokePath()
                    let point=CGPoint(x:origin.x+3*unit,y:origin.y-4*unit)
                    cg.setFillColor(StudyAppearance.royal.cgColor)
                    cg.fillEllipse(in:CGRect(x:point.x-5,y:point.y-5,width:10,height:10))
                    ("P (3, 4)" as NSString).draw(at:CGPoint(x:point.x+9,y:point.y-18),withAttributes:[.font:UIFont.systemFont(ofSize:14,weight:.semibold),.foregroundColor:StudyAppearance.deep])
                    cg.restoreGState()
                }
                draw("Noesis  /  Practice notebook    ·    " + String(index + 1), y:570, font:.systemFont(ofSize:13), color:StudyAppearance.graphite, height:24)
            }
        };return PDFDocument(data:data)
    }
    override func viewDidLayoutSubviews(){
        super.viewDidLayoutSubviews()
        let area=view.bounds.inset(by:view.safeAreaInsets), top=area.minY+48, height=max(1,area.maxY-top)
        let compact = area.width < 540
        if compactHeader != compact {
            compactHeader=compact
            hint.setTitle(nil,for:.normal)
            hint.setImage(UIImage(systemName:"lightbulb.fill"),for:.normal)
            updateTutorButton()
        }
        wordmark.isHidden=true;problemLabel.isHidden=true;tabs.isHidden=true
        toolsButton.isHidden=evaluation != nil;ask.isHidden=evaluation != nil
        hint.isHidden = !hasCue || evaluation != nil
        followButton.isHidden=evaluation != nil || source==nil
        let followWidth:CGFloat=followButton.isHidden ? 0 : compact ? 46 : 126
        let extra:CGFloat = hint.isHidden ? 0:54
        followButton.frame=CGRect(x:area.maxX-112-extra-followWidth,y:area.minY+4,width:followWidth,height:40)
        header.spacing = area.width < 540 ? 4 : 10
        dividerHandle.frame = CGRect(x: 3.5, y: max(0, height * 0.44), width: 3, height: 32)
        header.frame=CGRect(x:area.maxX-106-extra,y:area.minY,width:100+extra,height:48)
        rail.frame=CGRect(x:area.minX+6,y:area.minY,width:max(1,area.width-(evaluation==nil ? 116+extra+followWidth:12)),height:48)
        bar.frame=CGRect(origin:.zero,size:CGSize(width:bar.systemLayoutSizeFitting(UIView.layoutFittingCompressedSize).width,height:46))
        rail.contentSize=bar.frame.size
        let wide=area.width >= (open && !floating ? 1180 : 900) && layout == .paper && companion==nil
        let showSidebar=sidebarVisible && openNotebook != nil && evaluation==nil && (wide || overlayRequested && !open)
        let sidebarWidth:CGFloat=showSidebar ? min(226,area.width*0.55):0
        sidebar.isHidden = !showSidebar
        sidebar.frame=CGRect(x:area.minX,y:top,width:sidebarWidth,height:height)
        if showSidebar {
            let rowWidth=max(1,sidebarWidth-24)
            let rowHeight=sideRows.systemLayoutSizeFitting(CGSize(width:rowWidth,height:0),withHorizontalFittingPriority:.required,verticalFittingPriority:.fittingSizeLevel).height
            sideRows.frame=CGRect(x:12,y:12,width:rowWidth,height:rowHeight)
            sidebar.contentSize=CGSize(width:sidebarWidth,height:rowHeight+24)
        }
        let inset=wide ? sidebarWidth:0
        let content = CGRect(x:area.minX+inset,y:top,width:area.width-inset,height:height)
        var writing = content
        var dock: CGRect?
        if open && !floating {
            if area.width >= 700 {
                let width = min(348,max(246,round(area.width*0.30)))
                (dock,writing) = content.divided(atDistance:width,from:.maxXEdge)
            } else {
                let height = min(content.height * 0.53,340)
                (dock,writing) = content.divided(atDistance:height,from:.maxYEdge)
            }
        }
        if let companion {
            let (other,main)=writing.divided(atDistance:floor(writing.width/2),from:.minXEdge)
            companion.view.frame=other.insetBy(dx:3,dy:0)
            writing=main
        }
        let paperOnly = layout == .paper
        let readOnly = layout == .read
        let width=readOnly ? writing.width : floor(writing.width*split),left=CGRect(x:writing.minX,y:top+44,width:width,height:max(1,writing.height-44))
        resizeReference(to:left)
        referencePlaceholder.frame=left.insetBy(dx:min(16,left.width/8),dy:0)
        if !initialPDFPosition && left.width>0 {initialPDFPosition=true;restoreReference()}
        learn.frame=left;learnActions.frame=CGRect(x:writing.minX,y:top,width:width,height:44)
        divider.frame=CGRect(x:writing.minX+width,y:top,width:10,height:writing.height)
        preview?.view.frame=left
        modelView?.frame=left;lectureView?.frame=left
        nav.view.isHidden=readOnly
        divider.isHidden=readOnly || paperOnly || evaluation != nil
        nav.view.frame=paperOnly ? writing : CGRect(x:divider.frame.maxX,y:top,width:max(1,writing.maxX-divider.frame.maxX),height:writing.height)
        if evaluation != nil {
            let stacked=writing.width<570
            let promptHeight=min(160,writing.height*0.28)
            let (question,paper)=writing.divided(atDistance:stacked ? promptHeight : min(360,writing.width*0.34),from:stacked ? .minYEdge:.minXEdge)
            examPrompt.frame=question;nav.view.frame=paper
        }
        if !nudge.isHidden {
            let w=min(440,max(1,nav.view.frame.width-28))
            let h=min(156,max(54,nudge.sizeThatFits(CGSize(width:w,height:156)).height))
            nudge.frame=CGRect(x:nav.view.frame.midX-w/2,y:nav.view.frame.maxY-h-16,width:w,height:h)
        }
        updateSurfaces(paperOnly)
        let animatePanel = animateNextPanelLayout
        animateNextPanelLayout = false
        guard open else { return }
        if animatePanel && !UIAccessibility.isReduceMotionEnabled {
            // Only the tutor moves. PencilKit and PDFKit already have their final coordinates.
            UIView.animate(withDuration:0.22, delay:0,
                           options:[.beginFromCurrentState, .allowUserInteraction, .curveEaseInOut]) {
                self.layoutPanel(dock:dock)
            }
        } else {
            layoutPanel(dock:dock)
        }
    }

    private func resizeReference(to frame:CGRect) {
        let anchor=CGPoint(x:12,y:12)
        guard initialPDFPosition, reference.bounds.size != frame.size,
              let page=reference.page(for:anchor,nearest:true) else {reference.frame=frame;return}
        let point=reference.convert(anchor,to:page)
        let scale=reference.scaleFactor
        let fit=reference.scaleFactorForSizeToFit
        let fitted=reference.autoScales || (fit>0 && abs(scale-fit)<0.015)
        reference.autoScales=false
        reference.frame=frame
        reference.layoutIfNeeded()
        if fitted {
            reference.autoScales=true
            if reference.scaleFactorForSizeToFit>0 {reference.scaleFactor=reference.scaleFactorForSizeToFit}
            reference.go(to:PDFDestination(page:page,at:point))
            return
        }
        if scale>0 && reference.scaleFactor != scale {reference.scaleFactor=scale}
        // Keep the same point on the PDF at the visible leading edge after reflow.
        var ancestor=reference.documentView?.superview
        while let view=ancestor, !(view is UIScrollView) {ancestor=view.superview}
        if let scroll=ancestor as? UIScrollView {
            let moved=reference.convert(point,from:page)
            let inset=scroll.adjustedContentInset, offset=scroll.contentOffset
            let maxX=max(-inset.left,scroll.contentSize.width-scroll.bounds.width+inset.right)
            let maxY=max(-inset.top,scroll.contentSize.height-scroll.bounds.height+inset.bottom)
            scroll.setContentOffset(CGPoint(x:min(maxX,max(-inset.left,offset.x+moved.x-anchor.x)),
                                            y:min(maxY,max(-inset.top,offset.y+moved.y-anchor.y))),animated:false)
        }
    }

    private func setFloating(_ value:Bool) {
        floating=value
        UserDefaults.standard.set(value,forKey:"study.tutor.floating")
        animateNextPanelLayout = open
        view.setNeedsLayout()
        view.layoutIfNeeded()
    }
    private func layoutPanel(dock:CGRect?=nil){
        let area=view.bounds.inset(by:view.safeAreaInsets).insetBy(dx:6,dy:6)
        let usable=CGRect(x:area.minX,y:area.minY+48,width:area.width,height:max(1,area.height-48))
        var frame=tutorFrame ?? CGRect(x:usable.maxX-min(340,usable.width*0.49),y:usable.maxY-min(430,usable.height*0.64),width:min(340,usable.width*0.49),height:min(430,usable.height*0.64))
        frame.size.width=min(max(210,frame.width),max(1,usable.width*0.64));frame.size.height=min(max(180,frame.height),max(1,usable.height*0.84))
        frame.origin.x=max(usable.minX,min(frame.minX,usable.maxX-frame.width));frame.origin.y=max(usable.minY,min(frame.minY,usable.maxY-frame.height))
        if let dock {frame=dock}
        if visual == .expanded {frame=view.bounds.inset(by:view.safeAreaInsets)}
        panel.accessibilityViewIsModal = visual == .expanded
        placementButton.isHidden = visual == .expanded
        panel.layer.cornerRadius = floating ? 14 : 0
        grip.isHidden = !floating || visual == .expanded
        placementButton.setTitle(floating ? "Dock" : "Float",for:.normal)
        placementButton.accessibilityLabel=floating ? "Dock tutor panel" : "Float tutor panel"
        panel.frame=frame;titleBar.frame=CGRect(x:0,y:0,width:frame.width,height:44)
        heading.frame=CGRect(x:12,y:0,width:max(1,frame.width-132),height:44)
        placementButton.frame=CGRect(x:frame.width-120,y:0,width:56,height:44)
        titleBar.subviews.last?.frame=CGRect(x:frame.width-64,y:0,width:64,height:44)
        let bottom=frame.height-(grip.isHidden ? 0 : 28)
        let showConversation = visual == .hidden || (visual == .inline && bottom >= 440)
        var chatTop: CGFloat=44
        if visual != .hidden {
            visualBar.frame=CGRect(x:12,y:44,width:max(1,frame.width-24),height:44)
            let playerBottom=showConversation ? floor(bottom*0.57) : bottom
            demoView.frame=CGRect(x:0,y:88,width:frame.width,height:max(1,playerBottom-88))
            chatTop=playerBottom
        }
        tutor.isHidden = !showConversation
        tutor.frame=CGRect(x:0,y:chatTop,width:frame.width,height:max(1,bottom-chatTop))
        grip.frame=CGRect(x:frame.width-44,y:frame.height-28,width:44,height:28)
    }
    @objc private func adjustSplit(_ g:UIPanGestureRecognizer){
        let available = nav.view.frame.maxX - reference.frame.minX
        split=max(0.25,min(0.58,(g.location(in:view).x-reference.frame.minX)/max(1,available)))
        view.setNeedsLayout()
    }
    @objc private func movePanel(_ g:UIPanGestureRecognizer){drag(g,resize:false)}
    @objc private func resizePanel(_ g:UIPanGestureRecognizer){drag(g,resize:true)}
    private func drag(_ g:UIPanGestureRecognizer,resize:Bool){
        guard floating && visual != .expanded else {return}
        if g.state == .began {gestureStart=panel.frame}
        let d=g.translation(in:view);var f=gestureStart
        if resize {f.size.width+=d.x;f.size.height+=d.y}else{f.origin.x+=d.x;f.origin.y+=d.y}
        tutorFrame=f;layoutPanel()
    }
    private func configureFollow() {
        followButton.configuration = .tinted()
        followButton.configuration?.cornerStyle = .capsule
        followButton.configuration?.imagePadding = 6
        followButton.configuration?.preferredSymbolConfigurationForImage = UIImage.SymbolConfiguration(pointSize:14)
        followButton.configuration?.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { incoming in
            var result=incoming
            result.font = .systemFont(ofSize:14,weight:.semibold)
            return result
        }
        followButton.addAction(UIAction { [weak self] _ in
            guard let self else{return}
            if self.followStart != nil {
                self.stopFollow()
                self.event("stopFollow",true)
            } else {
                self.setOpen(true)
                self.event("followSettings",true)
            }
        },for:.touchUpInside)
        view.addSubview(followButton)
        nudge.configuration = .filled()
        nudge.configuration?.baseForegroundColor=UIColor(hex:"#264097")
        nudge.configuration?.baseBackgroundColor=UIColor(hex:"#EDF2FF")
        nudge.configuration?.image=UIImage(systemName:"sparkles")
        nudge.configuration?.imagePadding=10
        nudge.configuration?.background.cornerRadius=16
        nudge.configuration?.contentInsets=NSDirectionalEdgeInsets(top:13,leading:16,bottom:13,trailing:16)
        nudge.configuration?.titleLineBreakMode = .byWordWrapping
        nudge.contentHorizontalAlignment = .leading
        nudge.layer.shadowColor=UIColor.black.cgColor
        nudge.layer.shadowOpacity=0.09;nudge.layer.shadowRadius=10
        nudge.isHidden=true
        nudge.addAction(UIAction{[weak self] _ in self?.nudge.isHidden=true;self?.setOpen(true)},for:.touchUpInside)
        view.addSubview(nudge)
    }
    private func stopFollow() {
        if observationInFlight {invalidate()}
        followStart=nil;followSnapshot=nil;nudge.isHidden=true
        observingEnabled=false;updateTutorButton()
    }
    private func canFollow(_ revision:Int)->Bool {
        guard let start=followStart, revision>start, revision==board.inkRevision,
              let edited=board.lastEdit,Date().timeIntervalSince(edited)>=4,
              !board.busy,!board.hasConflict,!board.finishing,!nav.view.isHidden,view.window != nil,
              sessionOpen,foreground,online,consent,shareViewport,observingEnabled,
              evaluation==nil,presentedViewController==nil,UIApplication.shared.applicationState == .active
        else{return false}
        return true
    }
    private func followCrop(_ revision:Int) async throws -> Any {
        guard canFollow(revision), !capturing, !observationInFlight,
              ProcessInfo.processInfo.systemUptime >= nextObservation,
              let area=board.visibleStep else{return NSNull()}
        capturing=true;defer{capturing=false}
        let crop:StudyCrop?=try await withCheckedThrowingContinuation { c in
            board.capture(area){c.resume(with:$0)}
        }
        guard let crop,canFollow(revision),area==board.visibleStep else{return NSNull()}
        let object=crop.object
        guard let hash=object["hash"] as? String else{return NSNull()}
        followSnapshot=(revision,area,hash)
        return object
    }
    private func presentNudge(_ text:String) {
        nudge.configuration?.title=text
        nudge.isHidden=false;view.bringSubviewToFront(nudge);view.setNeedsLayout()
        UIAccessibility.post(notification:.announcement,argument:text)
    }
    private func updateTutorButton() {
        let watching=followStart != nil
        followButton.configuration?.baseForegroundColor=watching ? UIColor(hex:"#117353"):UIColor(hex:"#3659CF")
        followButton.configuration?.image=UIImage(systemName:watching ? "pause.circle.fill":"sparkles")
        followButton.configuration?.title=compactHeader == true ? nil : watching ? (online ? "Following":"Offline"):"Follow"
        followButton.accessibilityLabel=watching ? "Stop following my writing":"Follow my writing"
        followButton.accessibilityValue=watching ? (online ? "On":"Offline"):nil
        let observing = observingEnabled && online
        ask.configuration?.title=nil
        ask.accessibilityLabel = open ? "Close tutor" : "Open tutor"
        ask.accessibilityValue = observing ? "Live ink checks on" : (localPrompts ? "Local prompts on" : nil)
        ask.configuration?.image = UIImage(systemName: open ? "bubble.left.fill" : "bubble.left")
    }
    private func setOpen(_ value:Bool){
        guard open != value, !value || evaluation == nil else{return}
        let wasHidden = panel.isHidden
        if value {nudge.isHidden=true;hideOverlay()}
        open=value;updateTutorButton();panel.isHidden=false
        panel.isUserInteractionEnabled=value
        view.setNeedsLayout();view.layoutIfNeeded()
        if value && wasHidden {
            panel.alpha=0
            if !UIAccessibility.isReduceMotionEnabled {
                let horizontal = view.bounds.width >= 700 || floating
                let entry = CABasicAnimation(keyPath:horizontal ? "position.x" : "position.y")
                entry.isAdditive=true; entry.fromValue=12; entry.toValue=0; entry.duration=0.2
                entry.timingFunction=CAMediaTimingFunction(name:.easeOut)
                panel.layer.add(entry,forKey:"tutorEntry")
            }
        }
        if !value {
            tutor.endEditing(true)
            stopVoice();board.cancelCircle()
            if followStart != nil {
                if !observationInFlight {invalidate()}
                event("collapseTutor",true)
            } else {invalidate();event("pauseTutor",true)}
            if visual != .hidden { demoView.pauseAllMediaPlayback() }
        }
        UIView.animate(withDuration:UIAccessibility.isReduceMotionEnabled ? 0:0.18,delay:0,options:[.beginFromCurrentState,.allowUserInteraction,.curveEaseOut],animations:{
            self.panel.alpha=value ? 1:0
        },completion:{finished in
            guard finished && !self.open else {return}
            self.panel.isHidden=true
            self.showVisual(.hidden)
            UIAccessibility.post(notification:.layoutChanged,argument:self.ask)
        })
    }
    private func showVisual(_ next:VisualPresentation) {
        guard next != visual, next == .hidden || evaluation == nil else {return}
        let previous=visual
        let wasOpen=open
        visual=next
        let hidden=next == .hidden
        if next == .expanded {tutor.endEditing(true)}
        if hidden != (previous == .hidden) {event("visualPresentation",!hidden)}
        visualBar.isHidden=hidden
        demoView.isHidden=hidden
        expandVisual.setTitle(next == .expanded ? "Collapse" : "Expand",for:.normal)
        expandVisual.accessibilityLabel=next == .expanded ? "Collapse animation" : "Expand animation"
        if hidden {demoView.pauseAllMediaPlayback()}
        else {
            setOpen(true)
            if demoView.url == nil, let url=demoURL {
                demoView.loadFileURL(url,allowingReadAccessTo:url.deletingLastPathComponent())
            } else if previous == .hidden {
                demoView.evaluateJavaScript("if(typeof reportVisualHelp==='function')reportVisualHelp('animation')")
            }
        }
        animateNextPanelLayout = wasOpen && open
        view.setNeedsLayout()
        view.layoutIfNeeded()
        if previous == .hidden && wasOpen && !hidden && !UIAccessibility.isReduceMotionEnabled {
            demoView.alpha = 0
            UIView.animate(withDuration:0.18, delay:0, options:[.beginFromCurrentState,.allowUserInteraction,.curveEaseOut]) {
                self.demoView.alpha = 1
            }
        }
        if open { UIAccessibility.post(notification:.layoutChanged,argument:hidden ? tutor : expandVisual) }
    }
    private func refreshTools() {
        let preferences = UIMenu(title:"Shortcuts",children:OptionalTool.allCases.map { tool in
            UIAction(title: tool.title, state: tool.enabled ? .on : .off) { [weak self] _ in
                self?.setTool(tool, enabled: !tool.enabled)
            }
        })
        toolsButton.menu = UIMenu(children:[
            board.paperMenu { [weak self] in self?.refreshTools() },
            UIAction(title:"Files",image:UIImage(systemName:"doc")){[weak self] _ in
                self?.tabs.selectedSegmentIndex=0;self?.chooseLayout(.split);self?.changeTab()
            },
            UIAction(title:"History",image:UIImage(systemName:"clock")){[weak self] _ in
                self?.tabs.selectedSegmentIndex=1;self?.chooseLayout(.split);self?.changeTab()
            },
            UIAction(title:"Lessons",image:UIImage(systemName:"books.vertical")){[weak self] _ in self?.setOpen(true);self?.event("openLessons",true)},
            UIAction(title:"Try alone",image:UIImage(systemName:"lock")){[weak self] _ in self?.setOpen(true);self?.event("beginEvaluation",true)},
            preferences
        ])
    }
    func setTool(_ tool: OptionalTool, enabled: Bool) {
        UserDefaults.standard.set(enabled, forKey: "study.toolbar." + tool.rawValue)
        refreshTools()
        changeTab()
        event("tools", tutorTools)
    }
    private var lastSearch = ""
    private func searchReference() {
        guard let doc = reference.document else { return }
        let alert = UIAlertController(title: "Find in document", message: nil, preferredStyle: .alert)
        alert.addTextField { [weak self] field in
            field.text = self?.lastSearch
            field.placeholder = "Word or phrase"
            field.clearButtonMode = .always
        }
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel))
        alert.addAction(UIAlertAction(title: "Find next", style: .default) { [weak self, weak alert] _ in
            guard let self, self.reference.document === doc,
                  let term = alert?.textFields?.first?.text?.trimmingCharacters(in: .whitespacesAndNewlines),
                  !term.isEmpty else { return }
            let previous = self.lastSearch == term ? self.reference.currentSelection : nil
            self.lastSearch = term
            guard let match = doc.findString(term, fromSelection: previous, withOptions: [.caseInsensitive])
                    ?? doc.findString(term, fromSelection: nil, withOptions: [.caseInsensitive]) else {
                self.board.showError("No matching text found.")
                return
            }
            self.reference.setCurrentSelection(match, animate: true)
            self.reference.go(to: match)
        })
        present(alert, animated: true)
    }
    @objc private func changeTab(){
        let reading = tabs.selectedSegmentIndex == 0
        updateSurfaces(layout == .paper)
        view.setNeedsLayout()
        let referenceTitle = modelName=="lecture" ? "Video lessons ▾" : modelName != nil ? "Model ▾" : currentFile != nil ? "Files ▾" : reference.document == nil ? "Upload ▾" : "Reference PDF ▾"
        learnActions.setTitle(reading ? referenceTitle : "Current problem ▾",for:.normal)
        if reading{
            var referenceActions: [UIAction] = [
                UIAction(title:"Import reference from Files"){[weak self] _ in self?.choosePDF()},
                UIAction(title:"Study selected PDF text",attributes:modelName != nil || reference.currentSelection?.string==nil ? [.disabled]:[]){[weak self] _ in
                    if let self,let text=self.reference.currentSelection?.string {self.event("problem",text);self.setOpen(true)}
                }
            ]
            if let url=currentFile, modelName==nil {
                referenceActions.append(UIAction(title:"Share original",image:UIImage(systemName:"square.and.arrow.up")){[weak self] _ in self?.share(url)})
            }
            if preview==nil && modelName==nil, let page=reference.currentPage, let doc=reference.document {
                let n=doc.index(for:page)
                referenceActions += [
                    UIAction(title:"Find in document",image:UIImage(systemName:"magnifyingglass")){[weak self] _ in self?.searchReference()},
                    UIAction(title:"Fit page",image:UIImage(systemName:"arrow.up.left.and.arrow.down.right")){[weak self] _ in self?.reference.autoScales=true},
                    UIAction(title:"Previous page",attributes:n<=0 ? [.disabled]:[]){[weak self] _ in self?.reference.goToPreviousPage(nil)},
                    UIAction(title:"Next page",attributes:n+1>=doc.pageCount ? [.disabled]:[]){[weak self] _ in self?.reference.goToNextPage(nil)},
                    UIAction(title:"Note on page "+String(n+1),image:UIImage(systemName:"note.text")){[weak self] _ in self?.annotate(n)}
                ]
            }
            if openNotebook != nil,modelName==nil,(preview != nil || reference.currentPage != nil) {
                referenceActions.insert(UIAction(title:"Mark up this page",image:UIImage(systemName:"pencil.tip")){[weak self] _ in self?.markUpReference()},at:0)
            }
            if showingExampleReference && packet.key == LocalBook.pad.id {
                referenceActions.append(UIAction(title:"Closest-point practice",image:UIImage(systemName:"angle")){[weak self] _ in
                    guard let self, let page=self.reference.document?.page(at:2) else{return}
                    self.reference.go(to:page)
                    self.event("geometrySample",true)
                    self.setOpen(true)
                })
            }
            learnActions.menu=UIMenu(children:referenceActions + savedReferenceActions())
        }else{
            var actions=summary.compactMap{ entry -> UIAction? in
                guard let index=entry["index"] as? Int,let label=entry["prompt"] as? String else{return nil}
                return UIAction(title:label,state:index==selected ? .on:.off){[weak self] _ in self?.event("select",index)}
            }
            for entry in summary where (entry["due"] as? Double ?? 0)>0 && (entry["completed"] as? Bool != true){
                guard let index=entry["index"] as? Int else{continue}
                let due=Date(timeIntervalSince1970:(entry["due"] as? Double ?? 0)/1000)
                let title=due>Date() ? "Review "+due.formatted(date:.abbreviated,time:.shortened) : "Review now"
                actions.append(UIAction(title:title+" · "+(entry["prompt"] as? String ?? ""),attributes:due>Date() ? [.disabled]:[]){[weak self] _ in self?.event("review",index);self?.setOpen(true)})
            }
            actions.insert(UIAction(title:"Set homework problem"){[weak self] _ in
                guard let self else{return}
                let dialog=UIAlertController(title:"Current problem",message:nil,preferredStyle:.alert)
                dialog.addTextField{$0.placeholder="Enter the problem from your homework"}
                dialog.addAction(UIAlertAction(title:"Cancel",style:.cancel))
                dialog.addAction(UIAlertAction(title:"Use problem",style:.default){[weak self,weak dialog] _ in
                    if let prompt=dialog?.textFields?.first?.text,!prompt.isEmpty{self?.event("problem",prompt)}
                });self.present(dialog,animated:true)
            },at:0)
            actions.append(UIAction(title:"Learning graph topic"){[weak self] _ in
                guard let self else{return}
                let dialog=UIAlertController(title:"Learning graph topic",message:"Use the same topic to connect problems across notebooks.",preferredStyle:.alert)
                dialog.addTextField{field in field.placeholder="Example: linear equations";field.text=self.summary.indices.contains(self.selected) ? self.summary[self.selected]["topic"] as? String:nil}
                dialog.addAction(UIAlertAction(title:"Cancel",style:.cancel))
                dialog.addAction(UIAlertAction(title:"Save",style:.default){[weak self,weak dialog] _ in self?.event("topic",dialog?.textFields?.first?.text ?? "")})
                self.present(dialog,animated:true)
            })
            learnActions.menu=UIMenu(children:actions)
        }
    }
    private var referenceFiles:URL {folder.appendingPathComponent("References",isDirectory:true)}
    private func savedReferenceActions()->[UIAction] {
        let files=(try? FileManager.default.contentsOfDirectory(at:referenceFiles,includingPropertiesForKeys:nil)) ?? []
        return files.sorted{$0.lastPathComponent<$1.lastPathComponent}.map { url in
            UIAction(title:url.lastPathComponent){[weak self] _ in
                do {try self?.displayReference(url)} catch {self?.board.showError(error.localizedDescription)}
            }
        }
    }
    private func choosePDF(){
        let picker=UIDocumentPickerViewController(forOpeningContentTypes:LocalLibrary.handoutTypes,asCopy:true)
        picker.delegate=self;present(picker,animated:true)
    }
    func documentPicker(_ controller:UIDocumentPickerViewController,didPickDocumentsAt urls:[URL]){
        guard evaluation==nil,let url=urls.first else{return}
        do {
            try FileManager.default.createDirectory(at:referenceFiles,withIntermediateDirectories:true)
            var target=referenceFiles.appendingPathComponent(url.lastPathComponent)
            if FileManager.default.fileExists(atPath:target.path){
                target=referenceFiles.appendingPathComponent(UUID().uuidString.prefix(8)+"-"+url.lastPathComponent)
            }
            try FileManager.default.copyItem(at:url,to:target)
            do {try displayReference(target)} catch {try? FileManager.default.removeItem(at:target);throw error}
            changeTab()
        }catch{board.showError(error.localizedDescription)}
    }
    private func displayReference(_ url:URL)throws {
        guard evaluation==nil else {throw NotebookError.invalidPage}
        let office=LocalLibrary.usesPreview(url)
        let doc=office ? nil : try LocalLibrary.referenceDocument(from:url)
        if let doc {
            guard let data=doc.dataRepresentation() else{throw StudyError.message("Could not read reference.")}
            try data.write(to:folder.appendingPathComponent("reference.pdf"),options:[.atomic,.completeFileProtectionUntilFirstUserAuthentication])
        }
        saveReference()
        try JSONEncoder().encode(url.lastPathComponent).write(to:folder.appendingPathComponent("initial-reference.json"),options:.atomic)
        replaceReader(url,office:office)
        showingExampleReference=false;reference.document=doc
        chooseLayout(view.bounds.width<620 ? .read:.split)
        view.layoutIfNeeded()
        if let first=doc?.page(at:0){
            reference.autoScales=true
            reference.layoutIfNeeded()
            let fit=reference.scaleFactorForSizeToFit
            if fit>0 {reference.scaleFactor=fit}
            reference.go(to:first)
        }
        if let position=try? Data(contentsOf:positionFile){restorePosition(position)}
        saveReference()
        if let target=bar.arrangedSubviews.first(where:{$0.accessibilityTraits.contains(.selected)&&$0.accessibilityLabel != "Read"&&$0.accessibilityLabel != "Split"}) {
            rail.scrollRectToVisible(target.frame,animated:false)
        }
    }
    private var positionFile:URL {
        guard let url=currentFile else {return folder.appendingPathComponent("reference-position.json")}
        let key=SHA256.hash(data:Data(url.lastPathComponent.utf8)).map{String(format:"%02x",$0)}.joined()
        return folder.appendingPathComponent("position-"+key+".json")
    }
    private func saveReference(){
        guard let d=reference.currentDestination,let page=d.page,let doc=reference.document else{return}
        let data:[String:Double]=["page":Double(doc.index(for:page)),"x":d.point.x,"y":d.point.y,"scale":reference.scaleFactor]
        do{
            let bytes=try JSONEncoder().encode(data)
            try bytes.write(to:positionFile,options:.atomic)
            try bytes.write(to:folder.appendingPathComponent("reference-position.json"),options:.atomic)
        }catch{board.showError(error.localizedDescription)}
    }
    private func restoreReference(){
        if newSample, !FileManager.default.fileExists(atPath:folder.appendingPathComponent("reference-position.json").path),
           let page=reference.document?.page(at:2) {
            reference.go(to:page)
            return
        }
        guard let data=(try? Data(contentsOf:positionFile)) ?? (try? Data(contentsOf:folder.appendingPathComponent("reference-position.json"))) else{return}
        restorePosition(data)
    }
    private func restorePosition(_ data:Data){
        guard let v=try? JSONDecoder().decode([String:Double].self,from:data),let index=v["page"], let doc=reference.document, index >= 0, index < Double(doc.pageCount), index == index.rounded(.down), let page=doc.page(at:Int(index)) else{return}
        if let scale=v["scale"],scale>0 {reference.scaleFactor=scale}
        reference.go(to:PDFDestination(page:page,at:CGPoint(x:v["x"] ?? 0,y:v["y"] ?? 0)))
    }
    private func stopVoice(){voice.stop();event("voiceStopped",true)}
    @objc private func audioInterrupted(_ note:Notification) {
        if let value=note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
           value==AVAudioSession.InterruptionType.began.rawValue { stopVoice() }
    }
    @objc private func inactive(){
        stopFollow();foreground=false;pendingRefresh?.cancel();demoView?.pauseAllMediaPlayback()
        modelView?.evaluateJavaScript("window.pauseLab?.()")
        pauseLecture()

        if voice.requestingDictationPermission && sessionOpen {event("permissionSheet",true)}
        else {stopVoice();event("active",false)}
        invalidate();saveReference()
    }
    @objc private func background(){foreground=false;invalidate();stopVoice();event("active",false)}
    @objc private func activeAgain(){foreground=true;event("active",true);changeTab()}
    private func invalidate(){validRequest=UUID();localRequest?.cancel();cancelTransport();observationInFlight=false}
    override func viewDidDisappear(_ animated:Bool){
        super.viewDidDisappear(animated)
        if isBeingDismissed || presentingViewController==nil && view.window==nil {shutdown()}
    }
    func shutdown(){
        guard sessionOpen else{return};sessionOpen=false;inactive();observationClock?.invalidate();network.cancel();board.cancelCircle()
        tutor.configuration.userContentController.removeScriptMessageHandler(forName:"study",contentWorld:.page)
        demoView?.configuration.userContentController.removeScriptMessageHandler(forName:"demoProgress",contentWorld:.page)
        modelView?.configuration.userContentController.removeScriptMessageHandler(forName:"figureChange",contentWorld:.page)
        lectureView?.configuration.userContentController.removeScriptMessageHandler(forName:"lecture",contentWorld:.page)
        NotificationCenter.default.removeObserver(self)
    }
    private func event(_ kind:String,_ value:Any){
        guard loaded else{return}
        tutor.callAsyncJavaScript("return await window.studyEvent(kind,value)",arguments:["kind":kind,"value":value],in:nil,in:.page){_ in}
    }
    func webView(_ webView:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping @MainActor @Sendable (WKNavigationActionPolicy)->Void){
        if webView === lectureView {
            decisionHandler(action.targetFrame?.isMainFrame==true && action.request.url?.isFileURL==true &&
                action.request.url?.standardizedFileURL==lectureURL?.standardizedFileURL ? .allow:.cancel)
            return
        }
        if webView === modelView {
            decisionHandler(action.targetFrame?.isMainFrame==true && action.request.url?.isFileURL==true &&
                action.request.url?.standardizedFileURL.path==studyURL?.deletingLastPathComponent().appendingPathComponent("Lab/index.html").standardizedFileURL.path ? .allow:.cancel)
            return
        }
        decisionHandler(action.targetFrame?.isMainFrame==true && action.request.url==(webView === demoView ? demoURL : studyURL) ? .allow:.cancel)
    }
    func webViewWebContentProcessDidTerminate(_ webView:WKWebView){
        if webView === modelView || webView === lectureView {
            if !webView.isHidden {contextChanged()}
            webView.reload();return
        }
        if webView === demoView {
            if !demoView.isHidden, let url = demoURL { demoView.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent()) }
            return
        }
        stopVoice();invalidate();if let url=studyURL {tutor.loadFileURL(url,allowingReadAccessTo:url.deletingLastPathComponent())}}
    func userContentController(_ controller:WKUserContentController,didReceive message:WKScriptMessage,replyHandler:@escaping @MainActor @Sendable (Any?,String?)->Void){
        if message.name == "lecture" {
            guard sessionOpen, foreground, evaluation==nil, message.webView === lectureView,
                  modelName=="lecture", lectureView?.isHidden==false, message.frameInfo.isMainFrame,
                  message.frameInfo.request.url?.standardizedFileURL==lectureURL?.standardizedFileURL,
                  let data=message.body as? [String:Any], let play=data["play"] as? Bool,
                  let old=data["old"] as? String, old.isEmpty || UUID(uuidString:old) != nil
            else {replyHandler(false,nil);return}
            // A seek invalidates spoken feedback about the old frame. Playback also
            // ends dictation before the first audio sample can reach the microphone.
            if !old.isEmpty && consent && shareViewport {event("figureChanged",old)}
            if play {contextChanged()}
            replyHandler(true,nil);return
        }
        if message.name == "figureChange" {
            guard sessionOpen, message.webView === modelView, message.frameInfo.isMainFrame,
                  message.frameInfo.request.url?.standardizedFileURL.path == studyURL?.deletingLastPathComponent().appendingPathComponent("Lab/index.html").standardizedFileURL.path,
                  let token=message.body as? String, UUID(uuidString:token) != nil else {
                replyHandler(nil,"Invalid model window.");return
            }
            if foreground, evaluation==nil, consent, shareViewport {event("figureChanged",token)}
            replyHandler(true,nil);return
        }
        if message.name == "demoProgress" {
            guard evaluation==nil, sessionOpen, message.webView === demoView, message.frameInfo.isMainFrame,
                  message.frameInfo.request.url?.standardizedFileURL == demoURL?.standardizedFileURL,
                  let args = message.body as? [String: Any] else { replyHandler(nil, "Invalid demo window."); return }
            do {
                let file = folder.appendingPathComponent("demo-progress.json")
                var saved: [String: Int] = [:]
                if FileManager.default.fileExists(atPath: file.path) {
                    saved = try JSONDecoder().decode([String: Int].self, from: Data(contentsOf: file))
                }
                if args["action"] as? String == "load" { replyHandler(saved, nil); return }
                if args["action"] as? String == "viewed" {
                    guard !demoView.isHidden, let id=args["id"] as? String, id=="closest-point.v1",
                          let mode=args["mode"] as? String, ["animation","simulation"].contains(mode),
                          (saved[id] ?? 0)>0, !activeProblem.isEmpty else {replyHandler(nil,"Invalid lesson context.");return}
                    event("visualHelp",["id":id,"mode":mode,"session":activeSession,"problem":activeProblem])
                    replyHandler(true,nil);return
                }
                guard args["action"] as? String == "save", let id = args["id"] as? String,
                      id.range(of: "^[a-z0-9][a-z0-9.-]{2,100}$", options: .regularExpression) != nil,
                      let phase = args["phase"] as? Int, (1...3).contains(phase),
                      phase <= (saved[id] ?? 0) + 1 else { replyHandler(nil, "Invalid demo progress."); return }
                saved[id] = max(saved[id] ?? 0, phase)
                try JSONEncoder().encode(saved).write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
                replyHandler(true, nil)
            } catch { replyHandler(nil, error.localizedDescription) }
            return
        }
        guard sessionOpen,message.frameInfo.isMainFrame,message.webView===tutor,message.frameInfo.request.url?.standardizedFileURL==studyURL?.standardizedFileURL,
              let args=message.body as? [String:Any],let action=args["action"] as? String else{replyHandler(nil,"Invalid study window.");return}
        Task{
            do{let reply=try await handle(action,args);replyHandler(reply,nil)}
            catch{replyHandler(nil,error.localizedDescription)}
        }
    }
    private func handle(_ action:String,_ a:[String:Any]) async throws -> Any {
        let stateFile=folder.appendingPathComponent("session.json")
        if evaluation != nil && !["load","save","metrics","summary","resetInput","stopVoice","stopPlayback","cancelRequest"].contains(action) {
            throw StudyError.message("Tutor disabled during an unaided attempt.")
        }
        switch action {
        case "pinNote":
            guard openNotebook != nil,open,foreground,sessionOpen,!nav.view.isHidden,
                  a["problem"] as? String==activeProblem,let text=a["text"] as? String,
                  !text.isEmpty,text.count<=600,let id=a["event"] as? String,
                  UUID(uuidString:id) != nil else{throw StudyError.message("Open your writing page first.")}
            try board.pinTutorNote(text,event:id)
            return true
        case "beginFollow":
            guard source != nil,open,foreground,sessionOpen,view.window != nil, presentedViewController==nil,
                  UIApplication.shared.applicationState == .active, !board.hasConflict,
                  !activeProblem.isEmpty, a["problem"] as? String==activeProblem,
                  a["session"] as? String==activeSession else{throw CancellationError()}
            invalidate()
            if layout == .read {chooseLayout(.split)}
            consent=true;shareViewport=true;selectedRegion=nil
            followStart=board.inkRevision;followSnapshot=nil;observingEnabled=true
            updateTutorButton();return board.inkRevision
        case "endFollow":stopFollow();return true
        case "followCrop":
            guard let revision=a["revision"] as? Int else{return NSNull()}
            return try await followCrop(revision)
        case "showFollowHint":
            guard let rev=a["revision"] as? Int,canFollow(rev),followSnapshot?.revision==rev,
                  followSnapshot?.rect==board.visibleStep,a["problem"] as? String==activeProblem,
                  let text=a["text"] as? String,!text.isEmpty,text.count<=280 else{return false}
            if !open || visual != .hidden {presentNudge(text)}
            return true
        case "followError":
            if !open && foreground {presentNudge("Following stopped. Open Tutor for details.")}
            return true
        case "grant":
            stopFollow()
            invalidate();voice.stop()
            consent=a["enabled"] as? Bool == true
            shareViewport=consent && a["viewport"] as? Bool == true
            refreshContext()
            return true
        case "upload":
            guard foreground,open,presentedViewController==nil else{return false}
            choosePDF();return true
        case "visibleReference":
            guard foreground,open,sessionOpen,UIApplication.shared.applicationState == .active else{return NSNull()}
            return referenceExcerpt() as Any? ?? NSNull()
        case "viewport":return try await viewport(a)
        case "sheet":return try showSheet(a)
        case "model":return try openModel(a)
        case "publicTopic":return try await publicTopic(a)
        case "beginEvaluation":
            guard let attempt=a["attempt"] as? [String:Any],attempt["problem"] as? String==activeProblem else{throw NotebookError.invalidPage}
            try enterExam(attempt);return true
        case "load":
            let state:Any=FileManager.default.fileExists(atPath:stateFile.path) ? try JSONSerialization.jsonObject(with:Data(contentsOf:stateFile)):NSNull()
            let message=send != nil && source==nil ? "This library build has no confirmed tutor page number for this page. For the live tutor, open page 1 of a synced notebook." : "For live replies, open Library actions in the library and choose Tutor connection."
            stopFollow();loaded=true;consent=false;shareViewport=false
            return ["pilot":true,"notebook":openNotebook != nil,"direct":localTutor?.direct == true,"catalog":Self.catalog,"evaluation":evaluation as Any? ?? NSNull(),"initialReviewProblemID":initialReviewProblemID as Any? ?? NSNull(),"tools":tutorTools,"speech":voice.settings,"sourceMessage":message,"state":state,"key":packet.key,"sample":showingExampleReference && openNotebook==nil ? "projection" as Any : false as Any,"source":source as Any? ?? NSNull()]
        case "save":
            guard let text=a["snapshot"] as? String else{throw NotebookError.invalidPage}
            try await withCheckedThrowingContinuation { (c:CheckedContinuation<Void,Error>) in disk.async{
                do{try Data(text.utf8).write(to:stateFile,options:[.atomic,.completeFileProtectionUntilFirstUserAuthentication]);c.resume()}
                catch{c.resume(throwing:error)}
            }};return true
        case "metrics":
            return ["active":sessionOpen && view.window != nil && UIApplication.shared.applicationState == .active && presentedViewController==nil && !board.hasConflict,
                    "online":online,"writing":board.busy,"revision":board.inkRevision,"lastEdit":board.lastEdit.map{$0.timeIntervalSince1970*1000} as Any? ?? NSNull(),"changes":board.toolEnds] as [String:Any]
        case "summary":
            summary=a["entries"] as? [[String:Any]] ?? [];selected=a["index"] as? Int ?? 0
            let next=a["problemID"] as? String ?? ""
            if next != activeProblem {
                stopFollow();showVisual(.hidden);invalidate();selectedRegion=nil;activeProblem=next
                // After an attempt the visible study board belongs to the
                // previous question. Wait for new ink or an explicit selection.
                restoredInkRevision=a["finishedAttempt"] as? Bool == true ? board.inkRevision:nil
            }
            activeSession=a["session"] as? String ?? ""
            selectedRegion=Self.rect(a["region"])
            let prompt=a["problem"] as? String ?? ""
            problemLabel.text=prompt
            let entries=summary.indices.contains(selected) ? summary[selected]["events"] as? String ?? "":""
            let note=prompt+"\n\n"+entries
            if learn.text != note { learn.text=note }
            localPrompts=a["localAgent"] as? Bool == true
            hasCue=a["hint"] as? Bool == true
            view.setNeedsLayout()
            heading.text="Tutor"
            observingEnabled=consent && shareViewport && a["observing"] as? Bool == true && a["paused"] as? Bool != true &&
                (a["followingPage"] as? Bool == true ? followStart != nil : selectedRegion != nil)
            updateTutorButton();changeTab();return true
        case "readReferenceSelection":
            guard let selection=reference.currentSelection, let text=selection.string?.trimmingCharacters(in:.whitespacesAndNewlines),
                  !text.isEmpty, let document=reference.document, let page=selection.pages.first else {return NSNull()}
            return ["text":String(text.prefix(500)), "locator":"Reference page " + String(document.index(for:page)+1)]
        case "openDemo":
            guard a["id"] as? String == "closest-point.v1" else {return false}
            showVisual(.inline)
            return true
        case "circle","capture","captureForTurn":
            let region=Self.rect(a["rect"])
            if action=="captureForTurn" && (region==nil || region != selectedRegion || !sessionOpen || board.usingTool || board.hasConflict || presentedViewController != nil){return NSNull()}
            if action=="capture" && (region==nil || region != selectedRegion || !observingEnabled || !online || UIApplication.shared.applicationState != .active || board.usingTool){return NSNull()}
            let crop:StudyCrop?=try await withCheckedThrowingContinuation{c in
                if action=="circle"{board.beginCircle{c.resume(with:$0)}}
                else if let region {board.capture(region){c.resume(with:$0)}}
                else {c.resume(returning:nil)}
            };return crop?.object as Any? ?? NSNull()
        case "cancelCircle":board.cancelCircle();return true
        case "resetInput":invalidate();board.cancelCircle();voice.stop();return true
        case "cancelRequest":invalidate();return true
        case "cancelObservation":if observationInFlight{invalidate()};return true
        case "recall":
            guard let saveReview,let records=a["records"] as? [[String:Any]],sessionOpen else{throw StudyError.message("Review saved on this iPad. Reopen the synced page to send it to Recall.")}
            try await saveReview(records);return true
        case "request":
            guard consent, foreground, sessionOpen, UIApplication.shared.applicationState == .active, let body=a["body"] as? [String:Any],let t=a["tag"] as? [String:Any],
                  t["problem"] as? String==activeProblem,t["session"] as? String==activeSession,t["page"] as? String==packet.key,
                  let context=body["context"] as? [String:Any],let source,context["documentId"] as? String==source["id"] as? String,
                  context["page"] as? Int==source["page"] as? Int,context["pageImage"] as? String=="",
                  let image=context["image"] as? String,image.utf8.count<270000 else{throw StudyError.message("Choose a synced library page.")}
            let observing=a["observation"] as? Bool == true
            if shareViewport && !observing && t["revision"] as? Int != board.inkRevision { throw CancellationError() }
            let automatic=observing && followStart != nil
            func validObservation()->Bool {
                if !observing {return true}
                if automatic {
                    guard let snapshot=followSnapshot,canFollow(snapshot.revision),
                          snapshot.revision==t["revision"] as? Int,snapshot.rect==board.visibleStep,
                          snapshot.rect==Self.rect(context["rect"]),snapshot.hash==context["contentHash"] as? String
                    else{return false}
                    return true
                }
                return open && shareViewport && observingEnabled && online && sessionOpen && UIApplication.shared.applicationState == .active && presentedViewController==nil && selectedRegion != nil && Self.rect(context["rect"])==selectedRegion && t["revision"] as? Int==board.inkRevision
            }
            guard validObservation(),evaluation==nil,observing == (body["action"] as? String == "observe") else{throw CancellationError()}
            if automatic {
                guard !observationInFlight,ProcessInfo.processInfo.systemUptime>=nextObservation,
                      let bytes=Data(base64Encoded:String(image.dropFirst("data:image/jpeg;base64,".count))),
                      SHA256.hash(data:bytes).map({String(format:"%02x",$0)}).joined()==followSnapshot?.hash
                else{throw CancellationError()}
                nextObservation=ProcessInfo.processInfo.systemUptime+20
            }
            let id=UUID();validRequest=id;observationInFlight=observing
            defer{if validRequest==id{observationInFlight=false}}
            let result:[String:Any]
            if let localTutor {
                let task=Task { @MainActor in
                    if localTutor.direct == true {
                        guard let plan = a["plan"] as? [String:Any], let policy = plan["receipt"] as? [String:Any],
                              let hash = context["contentHash"] as? String, self.validRequest == id,
                              let document = source["id"] as? String, let page = source["page"] as? Int,
                              self.consent, self.foreground, self.sessionOpen, self.evaluation == nil,
                              validObservation() else {throw CancellationError()}
                        let req = try DirectTutor.request(body, plan:plan, key:localTutor.token, shareInk:self.shareViewport)
                        try Task.checkCancellation()
                        let response = try await DirectTutor.send(req, exchanging:false)
                        let binding:[String:Any] = ["documentId":document, "page":page, "contentHash":hash]
                        return TutorReply(["source":binding,"policy":policy,"model":DirectTutor.model,
                                           "result":try DirectTutor.answer(response)])
                    }
                    return TutorReply(try await localTutor.stream(body){[weak self] text,confirmed,policy in
                    guard let self,self.validRequest==id,!observing else{return}
                    self.event("partial",["problem":self.activeProblem,"text":text,"confirmed":confirmed,"policy":policy as Any? ?? NSNull(),"turn":a["turn"] as? String ?? ""])
                }) }
                localRequest=task
                do {result=try await task.value.body}
                catch let issue as TutorAccessEnded {
                    guard sessionOpen,id==validRequest,validObservation() else{throw CancellationError()}
                    return ["accessEnded":issue.reason]
                }
            }else if let send {result=try await send(body,t)}
            else{throw StudyError.message("Set up Tutor connection on the home screen.")}

            guard sessionOpen,id==validRequest,validObservation() else{throw CancellationError()};return result
        case "interruptible":
            try await voice.setInterruptible(a["enabled"] as? Bool == true);return true
        case "speechOptions":
            guard let enabled=a["enabled"] as? Bool, let choice=a["choice"] as? String else {throw NotebookError.invalidPage}
            voice.configure(enabled:enabled,choice:choice)
            return true
        case "endIfQuiet":
            guard open,foreground,sessionOpen,UIApplication.shared.applicationState == .active,
                  let id=a["id"] as? String,let revision=a["revision"] as? Int else{return "changed"}
            return voice.endIfQuiet(id:id,revision:revision)
        case "finishDictation":voice.stop();return true
        case "stopPlayback":voice.stopPlayback();return true
        case "listen":
            guard open, sessionOpen, foreground, view.window != nil, UIApplication.shared.applicationState == .active,
                  presentedViewController==nil, let tag=a["tag"] as? [String:Any],
                  tag["problem"] as? String==activeProblem, tag["session"] as? String==activeSession,
                  tag["page"] as? String==packet.key, let id=a["id"] as? String, let text=a["text"] as? String,
                  a["automatic"] as? Bool != true || voice.automatic || a["conversation"] as? Bool == true,
                  !shareViewport || a["automatic"] as? Bool != true || tag["revision"] as? Int == board.inkRevision
                  else { return false }
            pauseLecture()
            return try voice.speak(text,id:id,after:a["after"] as? String,allowHosted:consent)
        case "stopVoice":stopVoice();return true
        case "voice":
            guard open,foreground,sessionOpen,view.window != nil,presentedViewController==nil else{throw CancellationError()}
            let id=a["id"] as? String ?? ""
            if let film=lectureView, !film.isHidden {
                _=try await film.callAsyncJavaScript("window.pauseLab?.();return true",arguments:[:],in:nil,contentWorld:.page)
                await film.pauseAllMediaPlayback()
                guard open,foreground,sessionOpen,evaluation==nil,film.isHidden==false,
                      view.window != nil,presentedViewController==nil else {throw CancellationError()}
            }
            try await voice.start(id:id,update:{[weak self] text,done,revision,end in
                var result:[String:Any]=["id":id,"text":text,"done":done,"revision":revision]
                if let end { result["wordEndMs"]=end }
                self?.event("dictation",result)
            },failed:{[weak self] message in self?.event("dictationError",["id":id,"message":message])})
            return true
        default:throw NotebookError.invalidPage
        }
    }
    private static func rect(_ value:Any?)->CGRect?{
        guard let v=value as? [String:Double],let x=v["x"],let y=v["y"],let w=v["width"],let h=v["height"] else{return nil}
        return CGRect(x:x,y:y,width:w,height:h)
    }
}

// MARK: - Local study tabs
extension StudyWorkspace {
    private func setupPilot(){
        rail.showsHorizontalScrollIndicator=false;rail.delaysContentTouches=false
        rail.backgroundColor = .white
        bar.spacing=4;bar.alignment = .center
        rail.addSubview(bar);view.insertSubview(rail,belowSubview:panel)
        examPrompt.isEditable=false;examPrompt.isSelectable=false
        examPrompt.backgroundColor=StudyAppearance.raised;examPrompt.textColor=StudyAppearance.snow
        examPrompt.font = .preferredFont(forTextStyle:.body);examPrompt.adjustsFontForContentSizeCategory=true
        examPrompt.textContainerInset=UIEdgeInsets(top:18,left:12,bottom:18,right:12)
        view.insertSubview(examPrompt,belowSubview:panel)
        tabs.addAction(UIAction{[weak self] _ in
            guard let self else{return}
            if self.layout == .paper || self.view.bounds.width<620 {self.chooseLayout(.read)}
        },for:.valueChanged)
        NotificationCenter.default.addObserver(self,selector:#selector(pageChanged),name:.PDFViewPageChanged,object:reference)
        if let url=LocalLibrary.initialReference(in:folder){
            showingExampleReference=false;newSample=false
            let office=LocalLibrary.usesPreview(url)
            if office {reference.document=nil}
            else if let doc=try? LocalLibrary.referenceDocument(from:url){reference.document=doc}
            replaceReader(url,office:office)
        }
        if reference.document==nil && preview==nil {layout = .paper}
        board.changed={ [weak self] revision in
            guard let self,self.evaluation==nil,self.foreground else{return}
            self.nudge.isHidden=true;self.followSnapshot=nil
            if self.hasCue {self.hasCue=false;self.view.setNeedsLayout()}
            if !self.shareViewport {
                if self.localPrompts {self.event("revision",revision)}
                return
            }
            self.refreshContext()
            // The request carries a frozen revision. Keep the text on its
            // original step, but never speak it over a newer line of work.
            if self.observationInFlight { self.invalidate() }
            self.event("revision",revision)
            self.voice.stopPlayback()
        }
        if FileManager.default.fileExists(atPath:examFile.path) {
            do {
                guard let record=try JSONSerialization.jsonObject(with:Data(contentsOf:examFile)) as? [String:Any] else{throw NotebookError.invalidPage}
                try enterExam(record)
            }catch{
                // Fail closed if recovery is damaged. Preserve the underlying ink.
                evaluation=[:];layout = .paper
                examPrompt.text="Unaided attempt recovery failed. Return to the library and export a backup."
                header.isHidden=true;board.showError(error.localizedDescription)
            }
        }
        rebuildRail()
    }
    private func tab(_ title:String,_ icon:String,selected:Bool=false,run:@escaping()->Void) {
        let named=evaluation != nil || !["Write","Read","Split","Video lessons","Sidebar","Close tab"].contains(title)
        let item=button(named ? title : "",run)
        item.accessibilityIdentifier="rail-"+title
        var style=UIButton.Configuration.plain()
        style.title=named ? title:nil;style.image=UIImage(systemName:icon);style.imagePadding=named ? 6:0
        style.baseForegroundColor=selected ? StudyAppearance.blue:StudyAppearance.graphite
        style.background.backgroundColor=selected ? StudyAppearance.soft:.clear
        style.background.cornerRadius=10
        style.contentInsets=NSDirectionalEdgeInsets(top:4,leading:12,bottom:4,trailing:12)
        item.configuration=style
        item.configuration?.titleLineBreakMode = .byTruncatingTail
        let limit:CGFloat=view.bounds.width<540 ? 120:205
        let fit=min(limit,max(44,item.intrinsicContentSize.width))
        item.widthAnchor.constraint(equalToConstant:fit).isActive=true
        item.accessibilityLabel=title;item.toolTip=title
        if selected {item.accessibilityTraits.insert(.selected)}
        item.heightAnchor.constraint(equalToConstant:44).isActive=true
        bar.addArrangedSubview(item)
    }
    private func rebuildRail(){
        bar.arrangedSubviews.forEach{$0.removeFromSuperview()}
        if evaluation != nil {
            tab("Submit","checkmark.circle",selected:true){[weak self] in self?.endExam(help:false)}
            tab("End & get help","lock.open"){[weak self] in self?.endExam(help:true)}
            view.setNeedsLayout();return
        }
        if openNotebook != nil { notebookTabs() }
        tab("Write","pencil",selected:layout == .paper){[weak self] in self?.chooseLayout(.paper)}
        tab("Split","rectangle.split.2x1",selected:layout == .split){[weak self] in self?.chooseLayout(.split)}
        tab("Read","doc.text",selected:layout == .read){[weak self] in self?.chooseLayout(.read)}
        let add=button(""){[weak self] in self?.choosePDF()}
        add.accessibilityLabel="Upload file";add.tintColor=StudyAppearance.blue
        add.setImage(UIImage(systemName:"plus"),for:.normal)
        add.widthAnchor.constraint(equalToConstant:44).isActive=true
        add.heightAnchor.constraint(equalToConstant:44).isActive=true
        if openNotebook==nil {bar.addArrangedSubview(add)}
        if lectureURL != nil {
            tab("Video lessons","play.rectangle",selected:modelName=="lecture"){[weak self] in self?.toggleLecture()}
        }
        if modelView != nil {
            tab("Model","chart.xyaxis.line",selected:modelName != nil && modelName != "lecture"){[weak self] in
                guard let self else{return}
                self.contextChanged()
                self.modelName=(self.modelName==nil || self.modelName=="lecture") ? "model":nil
                self.tabs.selectedSegmentIndex=0
                if self.layout == .paper {self.chooseLayout(.split)}
                self.changeTab();self.rebuildRail()
            }
        }
        for url in openedFiles {
            let title=url.deletingPathExtension().lastPathComponent
            let short=title.hasPrefix("Worksheet ") ? "Worksheet" : title.hasPrefix("Attempt ") ? "Attempt" : String(title.prefix(18))
            tab(short, "doc",selected:currentFile==url && modelName==nil){[weak self] in
                do {try self?.displayReference(url)} catch {self?.board.showError(error.localizedDescription)}
            }
        }
        view.setNeedsLayout()
    }
    private func chooseLayout(_ choice:Layout){
        guard evaluation==nil else{return}
        if choice != .paper {guard closeCompanion() else{return};hideOverlay()}
        if choice == .read && followStart != nil {stopFollow();event("stopFollow",true)}
        let wasHidden=layout == .read
        layout=choice
        if choice == .read || wasHidden {board.showPaper(choice != .read)}
        rebuildRail();view.setNeedsLayout()
    }
    private func updateSurfaces(_ paperOnly:Bool) {
        let hidden=paperOnly || evaluation != nil
        let reading=tabs.selectedSegmentIndex==0
        let pdf = reading && !hidden && preview==nil && modelName==nil
        learnActions.isHidden=hidden;learn.isHidden=reading || hidden
        reference.isHidden = !pdf
        referencePlaceholder.isHidden = !pdf || reference.document != nil
        preview?.view.isHidden=hidden || !reading || modelName != nil
        if let lab=modelView {
            let hide=hidden || !reading || modelName==nil || modelName=="lecture"
            if hide && !lab.isHidden {lab.evaluateJavaScript("window.pauseLab?.()")}
            lab.isHidden=hide
        }
        if let film=lectureView {
            let hide=hidden || !reading || modelName != "lecture"
            if hide && !film.isHidden {pauseLecture()}
            film.isHidden=hide
        }
        examPrompt.isHidden=evaluation==nil
    }
    private func replaceReader(_ url:URL,office:Bool){
        contextChanged()
        preview?.willMove(toParent:nil);preview?.view.removeFromSuperview();preview?.removeFromParent();preview=nil
        modelName=nil;currentFile=url
        if !openedFiles.contains(url){openedFiles.append(url)}
        if office {
            let reader=HandoutPreview(url:url)
            addChild(reader);view.insertSubview(reader.view,belowSubview:divider)
            reader.didMove(toParent:self);preview=reader
        }
        tabs.selectedSegmentIndex=0;changeTab();rebuildRail()
    }
    private func share(_ url:URL){
        guard evaluation==nil else{return}
        let controller=UIActivityViewController(activityItems:[url],applicationActivities:nil)
        controller.popoverPresentationController?.sourceView=learnActions
        controller.popoverPresentationController?.sourceRect=learnActions.bounds
        present(controller,animated:true)
    }
    private func annotate(_ page:Int){
        let file=positionFile.deletingPathExtension().appendingPathExtension("notes.json")
        var notes=(try? JSONDecoder().decode([String:String].self,from:Data(contentsOf:file))) ?? [:]
        let key=String(page),dialog=UIAlertController(title:"Page "+String(page+1),message:"Private page note · saved on this iPad",preferredStyle:.alert)
        dialog.addTextField{$0.text=notes[key];$0.placeholder="What would you question here?"}
        dialog.addAction(UIAlertAction(title:"Cancel",style:.cancel))
        dialog.addAction(UIAlertAction(title:"Save",style:.default){[weak self,weak dialog] _ in
            notes[key]=dialog?.textFields?.first?.text
            do {try JSONEncoder().encode(notes).write(to:file,options:[.atomic,.completeFileProtectionUntilFirstUserAuthentication])}
            catch {self?.board.showError(error.localizedDescription)}
        })
        present(dialog,animated:true)
    }
    private func showSheet(_ args:[String:Any])throws->Bool {
        guard let sheet=args["sheet"] as? [String:Any],let id=sheet["id"] as? String,let uuid=UUID(uuidString:id),
              let title=sheet["title"] as? String,title.count<=100,let items=sheet["items"] as? [String],
              (3...5).contains(items.count),items.allSatisfy({!$0.isEmpty && $0.count<=700}) else{throw NotebookError.invalidPage}
        try FileManager.default.createDirectory(at:referenceFiles,withIntermediateDirectories:true)
        let url=referenceFiles.appendingPathComponent("Worksheet "+uuid.uuidString.prefix(8)+".md")
        let questions=items.enumerated().map{String($0.offset+1)+". "+$0.element}.joined(separator:"\n\n")
        let assignment=String((sheet["context"] as? String ?? "Work on paper. Explain your reasoning.").prefix(1500))
        let bytes=Data(("# "+title+"\n\n"+assignment+"\n\n"+questions+"\n").utf8)
        if !FileManager.default.fileExists(atPath:url.path) {
            try bytes.write(to:url,options:[.withoutOverwriting,.completeFileProtectionUntilFirstUserAuthentication])
        } else if try Data(contentsOf:url) != bytes {throw StudyError.message("A different sheet already has this name.")}
        // An answer that opens its own new worksheet has finished. Suppress
        // just the synchronous PDF events from installing that document.
        // Manual navigation still invalidates speech and the pending turn.
        presentingNewSheet=args["delivered"] as? Bool == true
        defer {presentingNewSheet=false}
        try displayReference(url)
        if let doc=reference.document,let page=reference.currentPage {lastVisiblePage=doc.index(for:page)}
        return true
    }
    private func pauseLecture(){
        lectureView?.evaluateJavaScript("window.pauseLab?.()")
        lectureView?.pauseAllMediaPlayback()
    }
    private func toggleLecture(){
        guard let url=lectureURL,sessionOpen,foreground,evaluation==nil else{return}
        contextChanged()
        if modelName=="lecture" && layout != .paper && tabs.selectedSegmentIndex==0 {
            modelName=nil;changeTab();rebuildRail();return
        }
        if lectureView==nil {
            let config=WKWebViewConfiguration()
            config.websiteDataStore = .nonPersistent()
            config.allowsInlineMediaPlayback=true
            config.mediaTypesRequiringUserActionForPlayback=[]
            config.userContentController.addScriptMessageHandler(self,contentWorld:.page,name:"lecture")
            let film=WKWebView(frame:.zero,configuration:config)
            film.navigationDelegate=self;film.accessibilityIdentifier="notebook-lecture"
            view.insertSubview(film,belowSubview:divider);lectureView=film
            film.loadFileURL(url,allowingReadAccessTo:url.deletingLastPathComponent())
        }
        modelName="lecture";tabs.selectedSegmentIndex=0
        chooseLayout(view.bounds.width<620 ? .read:.split);changeTab()
    }
    private func openModel(_ args:[String:Any])throws->Bool {
        guard let id=args["id"] as? String,["sigmoid","cycles","projection"].contains(id),
              let url=studyURL?.deletingLastPathComponent().appendingPathComponent("Lab/index.html") else{throw NotebookError.invalidPage}
        // The composer has already stopped obsolete playback and will
        // return to listening after this learner-initiated command.
        if followStart != nil {stopFollow();event("stopFollow",true)}
        invalidate();lastRevision = -1;voice.stop()
        if modelView==nil {
            let config=WKWebViewConfiguration();config.websiteDataStore = .nonPersistent()
            config.userContentController.addScriptMessageHandler(self,contentWorld:.page,name:"figureChange")
            let lab=WKWebView(frame:.zero,configuration:config)
            lab.navigationDelegate=self;lab.accessibilityIdentifier="model-lab"
            view.insertSubview(lab,belowSubview:divider);modelView=lab
        }
        if modelView?.url != nil && modelView?.isLoading == false {
            // The learner can also switch plots in the lab's own picker.
            modelView?.callAsyncJavaScript("if(document.getElementById('type').value!==id)load(id)",arguments:["id":id],in:nil,in:.page){_ in}
        } else {
            var parts=URLComponents(url:url,resolvingAgainstBaseURL:false)
            parts?.fragment=id
            modelView?.loadFileURL(parts?.url ?? url,allowingReadAccessTo:url.deletingLastPathComponent())
        }
        modelName=id;tabs.selectedSegmentIndex=0
        chooseLayout(view.bounds.width<620 ? .read:.split);changeTab();return true
    }
}

// MARK: - Frozen, learner-controlled context
extension StudyWorkspace {
    private func contextChanged(){
        stopFollow();invalidate();lastRevision = -1
        if loaded {voice.stop();if !presentingNewSheet {event("pageChanged",true)}}
    }
    @objc private func pageChanged(){
        guard !reference.isHidden,layout != .paper,let doc=reference.document,let page=reference.currentPage else{return}
        let n=doc.index(for:page)
        if lastVisiblePage != n {
            lastVisiblePage=n;contextChanged();changeTab()
        }
    }
    private func refreshContext(){
        pendingRefresh?.cancel()
        guard shareViewport,foreground,evaluation==nil else{return}
        let item=DispatchWorkItem{[weak self] in
            guard let self,self.shareViewport,self.foreground,self.evaluation==nil,!self.board.usingTool else{return}
            self.lastStep=self.board.visibleStep;self.lastRevision=self.board.inkRevision
        }
        pendingRefresh=item;DispatchQueue.main.asyncAfter(deadline:.now()+0.9,execute:item)
    }
    private func referenceExcerpt()->[String:String]? {
        if !reference.isHidden,let doc=reference.document,let page=reference.currentPage {
            let box=reference.convert(reference.bounds,to:page).intersection(page.bounds(for:.cropBox))
            let selection=reference.currentSelection
            let selected=selection?.pages.count==1 && selection?.pages.first===page ? selection?.string:nil
            let raw=selected ?? page.selection(for:box)?.string ?? ""
            let text=String(raw.trimmingCharacters(in:.whitespacesAndNewlines).prefix(500))
            if !text.isEmpty {
                let name=String((currentFile?.lastPathComponent ?? "Sample").prefix(55))
                return ["text":text,"locator":name+" · p. "+String(doc.index(for:page)+1)]
            }
        }
        return nil
    }
    private func viewport(_ a:[String:Any]) async throws->[String:Any]{
        guard shareViewport,consent,foreground,sessionOpen,view.window != nil,!capturing,!board.hasConflict,!board.usingTool,
              presentedViewController==nil,UIApplication.shared.applicationState == .active,
              let rev=a["revision"] as? Int,rev==board.inkRevision else{throw StudyError.message("Finish writing, then ask again.")}
        capturing=true;defer{capturing=false}
        var result:[String:Any]=[:]
        let lecture=modelName=="lecture"
        if let lab=lecture ? lectureView:modelView, !lab.isHidden, modelName != nil {
            let labels=lecture ? ["laplace":"Laplace","sarimax":"SARIMAX"] :
                ["sigmoid":"Sigmoid and slope","cycles":"Cycles and decay","projection":"Shortest distance"]
            // A bundled lecture can become interactive before WebKit finishes loading
            // the media stream. Check the document and bridge directly.
            guard lecture ? lab.url?.standardizedFileURL==lectureURL?.standardizedFileURL : !lab.isLoading,
                  let frame=try await lab.callAsyncJavaScript("return window.readFigure?.() ?? null",arguments:[:],in:nil,contentWorld:.page) as? [String:String]
                  else {throw StudyError.message("Wait for the view to load, then ask again.")}
            guard let label=labels[frame["id"] ?? ""],let token=frame["token"],UUID(uuidString:token) != nil,
                  let text=frame["text"],!text.isEmpty,text.utf8.count<=300 else{throw StudyError.message("Could not read this step.")}
            guard !lab.isHidden,consent,shareViewport,foreground,sessionOpen,evaluation==nil,
                  rev==board.inkRevision else {throw CancellationError()}
            result["figure"]=["locator":(lecture ? "Lecture · ":"Model · ")+label,"text":text,"token":token]
        } else if let excerpt=referenceExcerpt(){result["reference"]=excerpt}
        guard a["includeInk"] as? Bool==true,!nav.view.isHidden,rev != restoredInkRevision else{return result}
        let current=board.visibleStep
        guard let rect=(lastRevision==rev && lastStep==current ? lastStep : current) else{return result}
        let crop:StudyCrop?=try await withCheckedThrowingContinuation{c in board.capture(rect){c.resume(with:$0)}}
        guard rev==board.inkRevision,foreground,consent,shareViewport,evaluation==nil else{throw CancellationError()}
        if let crop {result["crop"]=crop.object}
        return result
    }
}

// MARK: - Unaided page
extension StudyWorkspace {
    private var examFile:URL {folder.appendingPathComponent("evaluation.json")}
    private func enterExam(_ attempt:[String:Any])throws{
        guard let raw=attempt["id"] as? String,let uuid=UUID(uuidString:raw),let prompt=attempt["prompt"] as? String,
              !prompt.isEmpty,prompt.count<=1500,!board.usingTool else {throw NotebookError.invalidPage}
        var page=packet
        page.key=uuid.uuidString;page.title="Unaided attempt";page.image="data:image/png;base64,"
        page.content=PageContent(notes:"",strokes:[],bounds:BoardRect(x:0,y:0,width:800,height:1080))
        let writing=try PencilBoardController(packet:page,commit:nil,localPaper:true,
                    draftDirectory:folder.appendingPathComponent("Attempts"),close:{})
        try JSONSerialization.data(withJSONObject:attempt).write(to:examFile,options:[.atomic,.completeFileProtectionUntilFirstUserAuthentication])
        guard closeCompanion() else{throw NotebookError.invalidPage}
        stopFollow();evaluation=attempt;examBoard=writing;layout = .split
        invalidate();pendingRefresh?.cancel();voice.stop();board.cancelCircle()
        observingEnabled=false;selectedRegion=nil
        showVisual(.hidden);setOpen(false);panel.isHidden=true
        header.isHidden=true
        board.showPaper(false)
        nav.setViewControllers([writing],animated:false)
        writing.loadViewIfNeeded()
        writing.navigationItem.rightBarButtonItems=Array((writing.navigationItem.rightBarButtonItems ?? []).dropFirst())
        examPrompt.text="Unaided\n\n"+prompt
        rebuildRail();view.setNeedsLayout()
        UIAccessibility.post(notification:.screenChanged,argument:examPrompt)
    }
    private func endExam(help:Bool){
        guard !finishingExam,let exam=examBoard,let attempt=evaluation,
              let id=attempt["id"] as? String,let uuid=UUID(uuidString:id) else{return}
        finishingExam=true
        Task { @MainActor in
            defer{finishingExam=false;exam.view.isUserInteractionEnabled=true}
            do {
                try exam.checkpointNow();exam.view.isUserInteractionEnabled=false
                try FileManager.default.createDirectory(at:referenceFiles,withIntermediateDirectories:true)
                // A failed submission can be edited before retry. Keep prior
                // files intact and save the current ink under a unique name.
                let base="Attempt "+uuid.uuidString
                var file=referenceFiles.appendingPathComponent(base+".pdf")
                if FileManager.default.fileExists(atPath:file.path){
                    file=referenceFiles.appendingPathComponent(base+" "+UUID().uuidString.prefix(8)+".pdf")
                }
                try exam.pagePDF(question:attempt["prompt"] as? String).write(to:file,options:[.withoutOverwriting,.completeFileProtectionUntilFirstUserAuthentication])
                let result:[String:Any]=["id":id,"help":help,"strokes":exam.strokeCount,"file":file.lastPathComponent]
                let ok=try await tutor.callAsyncJavaScript("return await window.studyEvent('finishEvaluation',value)",arguments:["value":result],in:nil,contentWorld:.page)
                guard ok as? Bool==true else{throw StudyError.message("Attempt could not save. Try Submit again.")}
                try FileManager.default.removeItem(at:examFile)
                exam.showPaper(false);evaluation=nil;examBoard=nil
                nav.setViewControllers([board],animated:false);board.showPaper(true);header.isHidden=false
                if openNotebook != nil && sidebar.superview==nil {setupNotebook()}
                try displayReference(file);if help {setOpen(true)}
            }catch{
                #if NOESIS_UI_QA
                print("Synthetic exam completion error",error.localizedDescription)
                #endif
                exam.showError(error.localizedDescription)
            }
        }
    }
}

// Only allow known public topics across the web boundary, even for restored notebooks.
extension StudyWorkspace {
    private static let catalog:[[String:String]]=[
        ["id":"sigmoid","title":"Sigmoid function","note":"Google ML Crash Course relates a score to a probability. Compare its input symbol with your dot product.","url":"https://developers.google.com/machine-learning/crash-course/logistic-regression/sigmoid-function"],
        ["id":"cycles","title":"AR model roots and stationarity","note":"Forecasting, chapter 9. Check whether the equation uses a lag operator or a recurrence.","url":"https://otexts.com/fpp3/arima.html"],
        ["id":"philosophy","title":"Classical logic validity","note":"Stanford Encyclopedia of Philosophy. Separate a valid inference from true premises.","url":"https://plato.stanford.edu/entries/logic-classical/"],
        ["id":"biology","title":"Heart blood flow","note":"NHLBI traces the route through the heart. Check the order of chambers and vessels.","url":"https://www.nhlbi.nih.gov/health/heart/blood-flow"],
        ["id":"stats","title":"Simple linear regression slope","note":"Penn State STAT 501, lesson 1. Check the response units per unit change of predictor.","url":"https://online.stat.psu.edu/stat501/Lesson01"],
        ["id":"programming","title":"Python range","note":"Python Tutorial §4.3 covers range and the excluded endpoint.","url":"https://docs.python.org/3/tutorial/controlflow.html#the-range-function"],
        ["id":"trig","title":"Right triangle trigonometry","note":"OpenStax Precalculus §5.4 connects ratios with the chosen angle.","url":"https://openstax.org/books/precalculus-2e/pages/5-4-right-triangle-trigonometry"],
        ["id":"projection","title":"Orthogonal projection","note":"Georgia Tech Interactive Linear Algebra shows the closest point and the residual.","url":"https://textbooks.math.gatech.edu/ila/projections.html"]
    ]
    private func publicTopic(_ args:[String:Any])async throws->Bool {
        guard let id=args["topic"] as? String,let entry=Self.catalog.first(where:{$0["id"]==id}),
              let title=entry["title"],let link=entry["url"],let reading=URL(string:link),
              foreground,open,sessionOpen else {throw NotebookError.invalidPage}
        var search=URLComponents(string:"https://duckduckgo.com/")
        let focus=entry["id"]=="programming" ? "site:docs.python.org":"university course"
        search?.queryItems=[URLQueryItem(name:"q",value:title+" "+focus)]
        let url=args["search"] as? Bool == true ? search?.url : reading
        guard let url else{throw NotebookError.invalidPage}
        return await UIApplication.shared.open(url)
    }
}

// MARK: - Local notebook navigation
extension StudyWorkspace {
    private func setupNotebook() {
        nav.setNavigationBarHidden(true,animated:false)
        board.installPalette()
        sidebar.backgroundColor=StudyAppearance.snow
        sidebar.delaysContentTouches=false
        sidebar.layer.cornerRadius=16
        sideRows.axis = .vertical
        sideRows.spacing=4
        sidebar.addSubview(sideRows)
        view.insertSubview(sidebar,belowSubview:panel)
        if currentFile==nil {layout = .paper}
        else {sidebarVisible=false}
        reloadBooks()
        updateTutorButton()
        rebuildRail()
    }
    private func reloadBooks() {
        do {notebooks=try LocalLibrary.books()}
        catch {board.showError(error.localizedDescription)}
        var ids=UserDefaults.standard.stringArray(forKey:tabsKey) ?? []
        ids.removeAll{$0==packet.key}
        ids.insert(packet.key,at:0)
        UserDefaults.standard.set(Array(ids.prefix(8)),forKey:tabsKey)
        sideRows.arrangedSubviews.forEach{$0.removeFromSuperview()}
        let brand=UILabel()
        brand.text="  Noesis"
        brand.textColor=StudyAppearance.deep
        brand.font = .systemFont(ofSize:23,weight:.bold)
        brand.heightAnchor.constraint(equalToConstant:48).isActive=true
        sideRows.addArrangedSubview(brand)
        sideRow("New page","square.and.pencil",primary:true){[weak self] in self?.namePage()}
        sideRow("Search notes","magnifyingglass"){[weak self] in self?.findNotes()}
        sideRow("Library","books.vertical"){[weak self] in self?.board.leave()}
        sideRow("Learning history","clock"){[weak self] in self?.tabs.selectedSegmentIndex=1;self?.chooseLayout(.split);self?.changeTab()}
        sideRow("Import file","square.and.arrow.down"){[weak self] in self?.choosePDF()}
        sideRow("Video lessons","play.rectangle"){[weak self] in self?.toggleLecture()}
        let label=UILabel()
        label.font = .systemFont(ofSize:12,weight:.semibold)
        label.textColor=StudyAppearance.graphite
        label.text="   ON THIS IPAD"
        label.heightAnchor.constraint(equalToConstant:46).isActive=true
        sideRows.addArrangedSubview(label)
        for book in notebooks.reversed() {
            sideRow(book.title,"doc.text",active:book.id==packet.key){[weak self] in self?.selectBook(book)}
        }
    }
    private func sideRow(_ name:String,_ icon:String,primary:Bool=false,active:Bool=false,run:@escaping()->Void) {
        let row=button(name,run)
        row.accessibilityLabel=name
        var style=UIButton.Configuration.plain()
        style.image=UIImage(systemName:icon)
        style.imagePadding=10
        style.title=name
        style.titleLineBreakMode = .byTruncatingTail
        style.baseForegroundColor=primary ? .white:active ? StudyAppearance.blue:StudyAppearance.graphite
        style.background.backgroundColor=primary ? StudyAppearance.blue:active ? StudyAppearance.soft:.clear
        style.background.cornerRadius=11
        style.titleTextAttributesTransformer=UIConfigurationTextAttributesTransformer{ value in
            var a=value;a.font = .systemFont(ofSize:15,weight:active || primary ? .semibold:.medium);return a
        }
        row.configuration=style
        row.contentHorizontalAlignment = .leading
        row.heightAnchor.constraint(equalToConstant:44).isActive=true
        if active {row.accessibilityTraits.insert(.selected)}
        sideRows.addArrangedSubview(row)
    }
    private func hideOverlay(){
        overlayRequested=false
        if view.bounds.width<900 || open || layout != .paper || companion != nil {
            sidebarVisible=false;view.setNeedsLayout()
        }
    }
    private func selectBook(_ book:LocalBook) {
        guard let openNotebook,evaluation==nil else{return}
        if book.id==packet.key {chooseLayout(.paper);hideOverlay();return}
        stopFollow();event("stopFollow",true)
        board.leave {openNotebook(book)}
    }
    private func namePage(rename:Bool=false){
        let prompt=UIAlertController(title:rename ? "Rename page":"New page",message:nil,preferredStyle:.alert)
        prompt.addTextField{$0.placeholder="Page title";if rename {$0.text=self.notebookTitle ?? self.packet.title}}
        prompt.addAction(UIAlertAction(title:"Cancel",style:.cancel))
        prompt.addAction(UIAlertAction(title:rename ? "Save":"Create",style:.default){[weak self,weak prompt] _ in
            guard let self else{return}
            let value=prompt?.textFields?.first?.text?.trimmingCharacters(in:.whitespacesAndNewlines) ?? ""
            let name=value.isEmpty ? "Page \(self.notebooks.count+1)":String(value.prefix(100))
            do {
                if rename {
                    let book=try LocalLibrary.rename(self.packet.key,to:name)
                    self.notebookTitle=book.title;self.reloadBooks();self.rebuildRail()
                } else {self.selectBook(try LocalLibrary.add(name))}
            }catch{self.board.showError(error.localizedDescription)}
        })
        present(prompt,animated:true)
    }
    private func findNotes() {
        let dialog=UIAlertController(title:"Search notes",message:"Page titles and typed notes on this iPad",preferredStyle:.alert)
        dialog.addTextField{$0.placeholder="Search"}
        dialog.addAction(UIAlertAction(title:"Cancel",style:.cancel))
        dialog.addAction(UIAlertAction(title:"Search",style:.default){[weak self,weak dialog] _ in
            guard let self,let query=dialog?.textFields?.first?.text,!query.isEmpty else{return}
            let list=UIAlertController(title:"Matching pages",message:nil,preferredStyle:.alert)
            let store=try? DraftStore()
            for book in self.notebooks {
                let boxes=(try? store?.load(book.id))?.labels ?? []
                if book.title.localizedCaseInsensitiveContains(query) || boxes.contains(where:{$0.text.localizedCaseInsensitiveContains(query)}) {
                    list.addAction(UIAlertAction(title:book.title,style:.default){[weak self] _ in self?.selectBook(book)})
                }
            }
            if list.actions.isEmpty {list.message="No matching notes."}
            list.addAction(UIAlertAction(title:"Close",style:.cancel))
            self.present(list,animated:true)
        })
        present(dialog,animated:true)
    }
    private func notebookTabs() {
        tab("Sidebar","sidebar.left"){[weak self] in
            guard let self else{return}
            if self.open && self.sidebar.isHidden {self.setOpen(false);self.sidebarVisible=true}else{self.sidebarVisible=self.sidebar.isHidden}
            self.overlayRequested=self.sidebarVisible
            UserDefaults.standard.set(self.sidebarVisible,forKey:"desk.sidebar")
            self.view.setNeedsLayout()
            UIView.animate(withDuration:UIAccessibility.isReduceMotionEnabled ? 0:0.2){self.view.layoutIfNeeded()}
        }
        tab(notebookTitle ?? packet.title,"square.and.pencil",selected:layout == .paper){[weak self] in
            self?.chooseLayout(.paper);self?.hideOverlay()
        }
        let add=UIButton(type:.system)
        add.setImage(UIImage(systemName:"plus"),for:.normal)
        add.accessibilityLabel="Open a tab"
        add.tintColor=StudyAppearance.graphite
        add.showsMenuAsPrimaryAction=true
        add.widthAnchor.constraint(equalToConstant:44).isActive=true
        add.heightAnchor.constraint(equalToConstant:44).isActive=true
        let others=notebooks.filter{$0.id != packet.key}
        let choices=others.map{book in UIAction(title:book.title){[weak self] _ in self?.splitWith(book)}}
        add.menu=UIMenu(children:[
            UIAction(title:"New page",image:UIImage(systemName:"square.and.pencil")){[weak self] _ in self?.namePage()},
            UIAction(title:"Rename page",image:UIImage(systemName:"pencil")){[weak self] _ in self?.namePage(rename:true)},
            UIMenu(title:"Open beside this page",image:UIImage(systemName:"rectangle.split.2x1"),children:choices),
            UIAction(title:"Library",image:UIImage(systemName:"books.vertical")){[weak self] _ in self?.board.leave()},
            UIAction(title:"Import file",image:UIImage(systemName:"doc.badge.plus")){[weak self] _ in self?.choosePDF()},
            UIAction(title:"Video lessons",image:UIImage(systemName:"play.rectangle")){[weak self] _ in self?.toggleLecture()},
            UIAction(title:"Tutor",image:UIImage(systemName:"sparkles")){[weak self] _ in self?.setOpen(true)}
        ])
        bar.addArrangedSubview(add)
        if companion != nil {
            tab("Close split","xmark"){[weak self] in _=self?.closeCompanion();self?.rebuildRail()}
        }
        for id in UserDefaults.standard.stringArray(forKey:tabsKey) ?? [] {
            if let book=others.first(where:{$0.id==id}){
                tab(String(book.title.prefix(16)),"doc.text"){[weak self] in self?.selectBook(book)}
                tab("Close tab","xmark"){[weak self] in
                    guard let self else{return}
                    let ids=UserDefaults.standard.stringArray(forKey:self.tabsKey) ?? []
                    UserDefaults.standard.set(ids.filter{$0 != id},forKey:self.tabsKey)
                    self.rebuildRail()
                }
            }
        }
    }
    private func splitWith(_ book:LocalBook) {
        guard closeCompanion(),book.id != packet.key,evaluation==nil else{return}
        do {
            let other=try PencilBoardController(packet:book.paperPacket(),commit:nil,localPaper:true,close:{})
            guard !other.hasConflict else{throw NotebookError.invalidPage}
            companion=other
            addChild(other);view.insertSubview(other.view,belowSubview:sidebar);other.didMove(toParent:self)
            other.installPalette()
            sidebarVisible=false;chooseLayout(.paper)
            if followStart != nil {presentNudge("Following the right page only.")}
        }catch{board.showError(error.localizedDescription)}
    }
    private func closeCompanion()->Bool {
        guard let companion else{return true}
        do {try companion.checkpointNow()}
        catch {board.showError(error.localizedDescription);return false}
        companion.willMove(toParent:nil);companion.view.removeFromSuperview();companion.removeFromParent()
        self.companion=nil;view.setNeedsLayout()
        return true
    }
    // A markup page is an independent local draft. Keep imported bytes intact.
    private func markUpReference(){
        let image:UIImage, title:String
        let base=currentFile?.deletingPathExtension().lastPathComponent ?? "Reference"
        if let preview {
            let target=preview.view!
            guard target.bounds.width>1,target.bounds.height>1 else{return}
            var drawn=false
            image=UIGraphicsImageRenderer(bounds:target.bounds).image{ _ in
                drawn=target.drawHierarchy(in:target.bounds,afterScreenUpdates:true)
            }
            guard drawn else{board.showError("Open a PDF copy to mark up this slide.");return}
            title=base+" · View"
        } else if let doc=reference.document,let page=reference.currentPage {
            image=page.thumbnail(of:CGSize(width:1700,height:2100),for:.cropBox)
            title=base+" · Page \(doc.index(for:page)+1)"
        }else{return}
        guard let data=image.pngData(),data.count<24_000_000,image.size.width>0 else{return}
        do {
            let book=try LocalLibrary.add(title)
            var page=try book.paperPacket()
            let height=800*image.size.height/image.size.width
            page.source=SourceSize(width:800,height:height)
            page.content.bounds.height=height
            page.image="data:image/png;base64,"+data.base64EncodedString()
            try page.validate()
            let copy=try PencilBoardController(packet:page,commit:nil,localPaper:true,close:{})
            copy.loadViewIfNeeded();try copy.checkpointNow()
            selectBook(book)
        }catch{board.showError(error.localizedDescription)}
    }
}
