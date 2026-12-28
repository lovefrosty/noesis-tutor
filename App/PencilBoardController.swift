import UIKit
import PencilKit
import PDFKit

@MainActor final class PencilBoardController: UIViewController, PKCanvasViewDelegate {
    var changed:((Int)->Void)?
    var flushStudyBeforeClose:(() async throws -> Void)?
    private let packet: PagePacket, commit: ((NativeCommit) async throws -> String)?, localPaper: Bool, close: () -> Void
    private let canvas=TraceCanvas(), background=UIView(), pageImage=UIImageView(), status=UILabel()
    private let picker: PKToolPicker = {
        #if compiler(>=6.0)
        if #available(iOS 18.0, macCatalyst 18.0, *) {
            return PKToolPicker(toolItems: [
                PKToolPickerInkingItem(type: .pen, color: UIColor(hex: "#263348"), width: 2.5),
                PKToolPickerInkingItem(type: .marker, color: .systemYellow, width: 16),
                PKToolPickerEraserItem(type: .vector), PKToolPickerLassoItem(), PKToolPickerRulerItem()
            ])
        }
        #endif
        return PKToolPicker()
    }()
    private let codec=InkCodec(), store: DraftStore
    private var geometry: BoardGeometry, fingerprint: String, sequence=0, revision=0, checkpointRevision=0, savedRevision=0
    private(set) var lastEdit: Date?
    private(set) var toolStarts=0, toolEnds=0, recoveredStrokes=0, renders=0
    private let sessionStart = ProcessInfo.processInfo.systemUptime
    private var toolTimes:[Double]=[]
    private(set) var usingTool=false, restoring=false, saving=false, finishing=false, initialLayout=false, toolsVisible=true
    private var scheduled: DispatchWorkItem?, recovered: NativeDraft?
    var busy:Bool {usingTool || canvas.isDragging || canvas.isZooming || canvas.isDecelerating || circleOverlay != nil}
    var inkRevision: Int { revision }
    var strokeCount: Int { canvas.drawing.strokes.count }
    private var recoveryIssue:String?
    #if NOESIS_UI_QA
    var testGeometry: BoardGeometry { geometry }
    #endif
    var hasConflict: Bool { recoveryIssue != nil || (recovered?.pending == true && recovered?.fingerprint != packet.fingerprint) }
    private let palette=UIScrollView(), strip=UIStackView(), shapeLayer=CAShapeLayer()
    private var mode="pen", penColor=UIColor(hex:"#20304C"), width:CGFloat=2.5
    private var labels:[PageLabel]=[], labelImages:[UIImageView]=[], lastLabel:Int?
    private var dragOrigin=CGPoint.zero, movingLabel:Int?
    private var savedColor=UIColor(hex:"#20304C")
    private let input=UIView()
    private var didOpen=false
    private var destination:(()->Void)?
    private var circleOverlay: CircleOverlay?
    private let doneButton=UIBarButtonItem(title:"Done",style:.done,target:nil,action:nil)
    init(packet: PagePacket,commit: ((NativeCommit) async throws -> String)?,localPaper: Bool=false,draftDirectory: URL?=nil,close: @escaping ()->Void) throws {
        self.packet=packet;self.commit=commit;self.localPaper=localPaper;self.close=close;geometry=BoardGeometry(bounds:packet.content.bounds);fingerprint=packet.fingerprint;store=try DraftStore(directory:draftDirectory)
        super.init(nibName:nil,bundle:nil)
        recovered=try store.load(packet.key)
    }
    required init?(coder: NSCoder) {fatalError("Use init(packet:commit:close:)")}
    override func viewDidLoad() {
        super.viewDidLoad();title=localPaper ? packet.title:"Page \(packet.page)";view.backgroundColor=StudyAppearance.snow
        navigationItem.leftBarButtonItem=UIBarButtonItem(image:UIImage(systemName:"pencil.tip.crop.circle"),style:.plain,target:self,action:#selector(toggleTools))
        navigationItem.leftBarButtonItem?.accessibilityLabel="Pen tools"
        doneButton.title = localPaper ? "Library" : "Save & close"
        doneButton.target=self;doneButton.action=#selector(done)
        let more=UIBarButtonItem(image:UIImage(systemName:"ellipsis.circle"), menu: UIMenu(children:[
            UIAction(title:"Share this page", image:UIImage(systemName:"square.and.arrow.up")){[weak self] _ in self?.previewPage()},
            UIAction(title:"Ink check counts"){[weak self] _ in self?.showCounts()},
            UIAction(title:"Fit page"){[weak self] _ in self?.fitPage()},
            UIAction(title:"Undo stroke"){[weak self] _ in self?.undoStroke()},
            UIAction(title:"Redo stroke"){[weak self] _ in self?.redoStroke()},
            UIAction(title:"Export recovery copy"){[weak self] _ in self?.exportDraft()}
        ]))
        navigationItem.rightBarButtonItems=[doneButton,more]
        background.isUserInteractionEnabled=false;background.clipsToBounds=true;view.addSubview(background);background.addSubview(pageImage)
        pageImage.backgroundColor=StudyAppearance.paper
        pageImage.layer.borderWidth=0.5
        pageImage.layer.borderColor=StudyAppearance.silver.cgColor
        if let bytes=Data(base64Encoded:String(packet.image.dropFirst("data:image/png;base64,".count))) {pageImage.image=UIImage(data:bytes)}
        if localPaper { applyPaper() }
        canvas.delegate=self;canvas.backgroundColor = .clear;canvas.isOpaque=false;canvas.drawingPolicy = .pencilOnly
        canvas.overrideUserInterfaceStyle = .light
        canvas.minimumZoomScale=0.03;canvas.maximumZoomScale=6;canvas.bounces=true;canvas.bouncesZoom=true;canvas.decelerationRate = .normal
        canvas.panGestureRecognizer.minimumNumberOfTouches=2
        canvas.panGestureRecognizer.allowedTouchTypes=[NSNumber(value:UITouch.TouchType.direct.rawValue)]
        canvas.pinchGestureRecognizer?.allowedTouchTypes=[NSNumber(value:UITouch.TouchType.direct.rawValue)]
        canvas.showsHorizontalScrollIndicator=false;canvas.showsVerticalScrollIndicator=false;canvas.contentInsetAdjustmentBehavior = .never
        view.addSubview(canvas);restoring=true
        canvas.drawing=codec.drawing(packet.content.strokes,geometry:geometry)
        if let draft=recovered,draft.fingerprint==packet.fingerprint {
            do {
                let restored=try PKDrawing(data:draft.drawing)
                geometry=draft.geometry.geometry;canvas.drawing=restored
                labels=(draft.labels ?? []).filter{abs($0.x)<=1_000_000 && abs($0.y)<=1_000_000 && $0.text.count<=2000}
                refreshLabels()
                codec.originals=draft.originals;recoveredStrokes=restored.strokes.count
                if draft.pending {revision=1;checkpointRevision=1}
            } catch {
                recoveryIssue="The native drawing could not be decoded. Export its recovery copy before returning to the library."
            }
        }
        canvas.contentSize=CGSize(width:geometry.width,height:geometry.height);restoring=false
        picker.showsDrawingPolicyControls=false
        picker.colorUserInterfaceStyle = .light
        if localPaper {picker.stateAutosaveName=nil}
        let appearance = UINavigationBarAppearance()
        appearance.configureWithOpaqueBackground()
        appearance.backgroundColor = StudyAppearance.deep
        appearance.shadowColor = StudyAppearance.raised
        appearance.titleTextAttributes = [.foregroundColor: StudyAppearance.snow]
        navigationItem.standardAppearance = appearance
        navigationItem.scrollEdgeAppearance = appearance
        navigationItem.compactAppearance = appearance
        navigationController?.navigationBar.tintColor = StudyAppearance.silver
        navigationController?.navigationBar.overrideUserInterfaceStyle = .dark
        picker.addObserver(canvas)
        status.font = .preferredFont(forTextStyle:.caption1);status.textColor = .secondaryLabel;status.textAlignment = .center
        status.backgroundColor = .secondarySystemBackground;status.layer.cornerRadius=10;status.clipsToBounds=true;view.addSubview(status)
        status.isHidden=localPaper || revision==0
        status.text=revision>0 ? "Recovered on this iPad":nil
        NotificationCenter.default.addObserver(self,selector:#selector(backgrounded),name:UIApplication.didEnterBackgroundNotification,object:nil)
    }
    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated);guard !didOpen else{return};didOpen=true;canvas.becomeFirstResponder();picker.setVisible(toolsVisible,forFirstResponder:canvas)
        if let old=recovered,hasConflict {
            // Never replace a newer cloud page with an older native draft.
            canvas.isUserInteractionEnabled=false;doneButton.isEnabled=false
            let alert=UIAlertController(title:"A recovery copy needs review",message:recoveryIssue ?? "This page changed since the native copy was saved. Export that copy before returning to the library.",preferredStyle:.alert)
            alert.addAction(UIAlertAction(title:"Export recovery copy",style:.default){[weak self] _ in self?.shareOldDraft(old)})
            alert.addAction(UIAlertAction(title:"Return to library",style:.cancel){[weak self] _ in self?.close()})
            present(alert,animated:true)
        }else if revision>0 {scheduleSave()}
        else if !localPaper {Task{do{_ = try await store.saveAsync(draft(pending:false))}catch{showError(error.localizedDescription)}}}
    }
    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        var frame=view.bounds.inset(by:view.safeAreaInsets)
        if palette.superview != nil {
            let available=frame.width
            let total=strip.systemLayoutSizeFitting(UIView.layoutFittingCompressedSize).width
            let w=max(1,min(total,available-20))
            palette.frame=CGRect(x:frame.midX-w/2,y:frame.minY+6,width:w,height:50)
            strip.frame=CGRect(x:0,y:0,width:total,height:50)
            palette.contentSize=strip.frame.size
            frame=frame.divided(atDistance:62,from:.minYEdge).remainder
        }
        let oldWidth=canvas.frame.width
        background.frame=frame;canvas.frame=frame;input.frame=frame
        if palette.superview != nil,initialLayout,oldWidth>0,abs(oldWidth-frame.width)>2,!usingTool {
            let scale=canvas.zoomScale, position=canvas.contentOffset
            restoring=true
            canvas.setZoomScale(min(6,max(0.03,scale*frame.width/oldWidth)),animated:false)
            canvas.contentOffset=CGPoint(x:position.x*canvas.zoomScale/scale,y:position.y*canvas.zoomScale/scale)
            restoring=false
        }
        status.frame=CGRect(x:max(12,(view.bounds.width-310)/2),y:view.bounds.height-view.safeAreaInsets.bottom-42,width:min(310,view.bounds.width-24),height:30)
        if !initialLayout && frame.width>0 {initialLayout=true;fitPage()};placeBackground()
    }
    private var paperKey: String { "study.paper." + packet.key }
    private var paperStyle: String { UserDefaults.standard.string(forKey: paperKey) ?? "Dots" }
    func paperMenu(onChange: @escaping () -> Void) -> UIMenu {
        let selected = paperStyle
        return UIMenu(title: "Paper", image: UIImage(systemName: "square.grid.3x3"), children:
            ["Plain", "Dots", "Lines", "Grid"].map { style in
                UIAction(title: style, state: style == selected ? .on : .off) { [weak self] _ in
                    guard let self else { return }
                    UserDefaults.standard.set(style, forKey: self.paperKey)
                    self.applyPaper()
                    onChange()
                }
            })
    }
    // Guides scale with the page underneath PencilKit. Never replace an imported scan.
    private func applyPaper() {
        guard localPaper, packet.image == "data:image/png;base64," else { return }
        let size = CGSize(width: packet.source.width, height: packet.source.height)
        guard size.width > 0, size.height > 0, size.width <= 2048, size.height <= 2048 else { return }
        let style = paperStyle
        if style == "Plain" { pageImage.image = nil; return }
        let format = UIGraphicsImageRendererFormat()
        format.scale = 2
        pageImage.image = UIGraphicsImageRenderer(size: size, format: format).image { ctx in
            let cg = ctx.cgContext
            cg.setFillColor(StudyAppearance.silver.cgColor)
            cg.setStrokeColor(StudyAppearance.silver.withAlphaComponent(0.7).cgColor)
            cg.setLineWidth(0.6)
            for y in stride(from: CGFloat(24), to: size.height, by: style == "Lines" ? 32 : 24) {
                if style == "Dots" {
                    for x in stride(from: CGFloat(24), to: size.width, by: 24) {
                        cg.fillEllipse(in: CGRect(x: x-1, y: y-1, width: 2, height: 2))
                    }
                } else {
                    cg.move(to: CGPoint(x: 0, y: y))
                    cg.addLine(to: CGPoint(x: size.width, y: y))
                }
            }
            if style == "Grid" {
                for x in stride(from: CGFloat(24), to: size.width, by: 24) {
                    cg.move(to: CGPoint(x: x, y: 0))
                    cg.addLine(to: CGPoint(x: x, y: size.height))
                }
            }
            cg.strokePath()
        }
    }
    private func placeBackground() {
        let s=canvas.zoomScale,offset=canvas.contentOffset
        CATransaction.begin();CATransaction.setDisableActions(true)
        pageImage.frame=CGRect(x:CGFloat(geometry.originX)*s-offset.x,y:CGFloat(geometry.originY)*s-offset.y,width:CGFloat(packet.source.width)*s,height:CGFloat(packet.source.height)*s)
        for (label,image) in zip(labels,labelImages) {
            let box=label.frame
            image.frame=CGRect(x:(box.minX+geometry.originX)*s-offset.x,y:(box.minY+geometry.originY)*s-offset.y,width:box.width*s,height:box.height*s)
        }
        CATransaction.commit()
    }
    func scrollViewDidScroll(_ scrollView: UIScrollView) {placeBackground();growBoardIfNeeded()}
    func scrollViewDidZoom(_ scrollView: UIScrollView) {placeBackground()}
    func scrollViewDidEndZooming(_ scrollView: UIScrollView,with view: UIView?,atScale scale: CGFloat) {growBoardIfNeeded()}
    private func growBoardIfNeeded() {
        guard initialLayout,!restoring,!usingTool,!finishing,!canvas.isZooming,!canvas.isTracking,!canvas.isDragging,!canvas.isDecelerating else {return}
        let s=Double(canvas.zoomScale),x=Double(canvas.contentOffset.x)/s,y=Double(canvas.contentOffset.y)/s
        let left=x<512 ? 2048.0:0,top=y<512 ? 2048.0:0
        let right=x+Double(canvas.bounds.width)/s>geometry.width-512 ? 2048.0:0,bottom=y+Double(canvas.bounds.height)/s>geometry.height-512 ? 2048.0:0
        guard left+top+right+bottom>0,geometry.width+left+right<2_000_000,geometry.height+top+bottom<2_000_000 else {return}
        restoring=true
        geometry.grow(left:left,top:top,right:right,bottom:bottom)
        if left+top>0 {canvas.drawing.transform(using:CGAffineTransform(translationX:left,y:top));canvas.undoManager?.removeAllActions()}
        canvas.contentSize=CGSize(width:geometry.width*Double(canvas.zoomScale),height:geometry.height*Double(canvas.zoomScale))
        canvas.contentOffset=CGPoint(x:(x+left)*s,y:(y+top)*s);restoring=false;placeBackground()
    }
    func scrollViewDidEndDecelerating(_ scrollView: UIScrollView) {growBoardIfNeeded()}
    func scrollViewDidEndDragging(_ scrollView: UIScrollView,willDecelerate decelerate: Bool) {if !decelerate {growBoardIfNeeded()}}
    @objc private func fitPage() {
        let wasRestoring=restoring;restoring=true
        canvas.setZoomScale(min(2,max(0.03,(canvas.bounds.width-96)/CGFloat(packet.source.width))),animated:false)
        canvas.contentOffset=CGPoint(x:CGFloat(geometry.originX)*canvas.zoomScale-48,y:CGFloat(geometry.originY)*canvas.zoomScale-48)
        restoring=wasRestoring;placeBackground()
    }
    @objc private func toggleTools() {toolsVisible.toggle();picker.setVisible(toolsVisible,forFirstResponder:canvas)}
    @objc private func undoStroke() {canvas.undoManager?.undo()}
    @objc private func redoStroke() {canvas.undoManager?.redo()}
    func canvasViewDrawingDidChange(_ canvasView: PKCanvasView) {
        guard !restoring,!hasConflict else {return}
        lastLabel=nil;revision += 1; lastEdit=Date(); changed?(revision);status.isHidden=localPaper
        if status.text != "Saving on iPad…" {status.text="Saving on iPad…"}
        if !usingTool {scheduleSave()}
    }
    func canvasViewDidFinishRendering(_ canvasView: PKCanvasView) {
        renders += 1
    }
    private func showCounts(){
        let timing=toolTimes.suffix(12).map{String(format:"%.0f",$0)}.joined(separator:", ")
        let text="Pencil touch starts delivered to the canvas: "+String(canvas.received)+"\nTool starts / ends: "+String(toolStarts)+" / "+String(toolEnds)+"\nDrawing strokes now: "+String(strokeCount)+"\nRender callbacks: "+String(renders)+"\nRecovered draft strokes: "+String(recoveredStrokes)+"\nRecent tool starts, ms since opening: "+timing
        let dialog=UIAlertController(title:"Ink check counts",message:text,preferredStyle:.alert)
        dialog.addAction(UIAlertAction(title:"Close",style:.default));present(dialog,animated:true)
    }
    func canvasViewDidBeginUsingTool(_ canvasView: PKCanvasView) {
        toolTimes.append((ProcessInfo.processInfo.systemUptime - sessionStart)*1000)
        if toolTimes.count>12 {toolTimes.removeFirst()}
        toolStarts += 1;usingTool=true;scheduled?.cancel()}
    func canvasViewDidEndUsingTool(_ canvasView: PKCanvasView) {
        toolEnds += 1;usingTool=false
        if finishing {scheduled?.cancel();Task {await save()}}
        else {scheduleSave()}
    }
    private func scheduleSave() {scheduled?.cancel();let work=DispatchWorkItem{[weak self] in Task{await self?.save()}};scheduled=work;DispatchQueue.main.asyncAfter(deadline:.now()+0.35,execute:work)}
    private func draft(pending: Bool) -> NativeDraft {NativeDraft(packet:packet,drawing:canvas.drawing.dataRepresentation(),geometry:BoardGeometryRecord(geometry),fingerprint:fingerprint,pending:!localPaper && (pending || (commit == nil && revision>0)),originals:codec.originals,labels:labels)}
    @objc private func backgrounded() {
        guard !hasConflict else {return}
        // An atomic local checkpoint is made before iPadOS suspends the app.
        do {_ = try store.save(draft(pending:revision != savedRevision))}catch{showError(error.localizedDescription)}
    }
    private func save() async {
        guard !saving,!usingTool,!hasConflict else {return}
        if finishing {
            canvas.isUserInteractionEnabled=false
            if revision==savedRevision {await finishClose();return}
        }else if revision==checkpointRevision {return}
        let closing=finishing
        saving=true;let target=revision,drawing=canvas.drawing,coordinates=geometry
        do {
            // Recovery data is durable before any request crosses into the web view.
            let snapshotPacket=packet, snapshotFingerprint=fingerprint, local=localPaper
            let originals=codec.originals
            var checkpoint=try await store.checkpoint {
                NativeDraft(packet:snapshotPacket,drawing:drawing.dataRepresentation(),geometry:BoardGeometryRecord(coordinates),
                            fingerprint:snapshotFingerprint,pending:!local,originals:originals,labels:labels)
            }
            checkpointRevision=target
            if commit == nil {savedRevision=target}
            // Keep portable ink conversion and library traffic out of the writing session.
            guard closing,let commit else {
                if revision==target {status.text="Saved on this iPad"}
                await continueSaving();return
            }
            let strokes=try codec.portable(drawing,geometry:coordinates)
            let bounds=packet.content.bounds.including(strokes.flatMap{$0.points})
            _ = try PageContent(notes:packet.content.notes,strokes:strokes,bounds:bounds).validated()
            fingerprint=try await commit(NativeCommit(session:packet.session,sequence:sequence+1,strokes:strokes,bounds:bounds))
            sequence += 1;savedRevision=target
            checkpoint.fingerprint=fingerprint;checkpoint.pending=false;checkpoint.originals=codec.originals
            _ = try await store.saveAsync(checkpoint)
            await continueSaving()
        }catch{saving=false;finishing=false;canvas.isUserInteractionEnabled=true;doneButton.isEnabled=true;status.text=localPaper ? "Could not save · tap Close to retry":"Recovery copy kept · tap Done to retry";showError(error.localizedDescription)}
    }
    private func finishClose() async {
        do {try await flushStudyBeforeClose?();(destination ?? close)()}
        catch {
            finishing=false;canvas.isUserInteractionEnabled=true;doneButton.isEnabled=true
            showError("Your study history could not finish saving. "+error.localizedDescription)
        }
    }
    private func continueSaving() async {
        saving=false
        guard !usingTool else {return}
        if finishing {
            if revision==savedRevision {await finishClose()}else {await save()}
        }else if revision != checkpointRevision {scheduleSave()}
    }
    // Only compute geometry here. No rendering or upload occurs during writing.
    var visibleStep: CGRect? {
        guard canvas.zoomScale>0,!hasConflict,!usingTool else{return nil}
        let z=canvas.zoomScale
        let viewport=CGRect(x:canvas.contentOffset.x/z,y:canvas.contentOffset.y/z,
                            width:canvas.bounds.width/z,height:canvas.bounds.height/z)
        let latest=canvas.drawing.strokes.reversed().first(where:{$0.renderBounds.intersects(viewport)})?.renderBounds
        let typing=labels.enumerated().reversed().compactMap{ item -> CGRect? in
            if item.element.tutorEvent != nil {return nil}
            if let lastLabel,item.offset != lastLabel {return nil}
            let area=item.element.frame.offsetBy(dx:geometry.originX,dy:geometry.originY)
            return area.intersects(viewport) ? area:nil
        }.first
        guard let target=lastLabel==nil ? latest ?? typing : typing ?? latest else{return nil}
        let focus=target.intersection(viewport)
        let w=min(760,viewport.width), h=min(280,viewport.height,packet.source.width*packet.source.height*0.44/max(1,w))
        guard w>=4,h>=4 else{return nil}
        let x=min(viewport.maxX-w,max(viewport.minX,focus.midX-w*0.65))
        let y=min(viewport.maxY-h,max(viewport.minY,focus.midY-h*0.72))
        return CGRect(x:x-geometry.originX,y:y-geometry.originY,width:w,height:h)
    }
    func showPaper(_ show:Bool) {
        if show {canvas.becomeFirstResponder()}
        picker.setVisible(show && toolsVisible,forFirstResponder:canvas)
        if !show {canvas.resignFirstResponder()}
    }
    func checkpointNow() throws {
        guard !usingTool,!hasConflict else {throw StudyError.message("Finish the stroke before submitting.")}
        try store.save(draft(pending:false))
    }
    func beginCircle(completion: @escaping @MainActor @Sendable (Result<StudyCrop?, Error>)->Void) {
        guard !hasConflict, circleOverlay == nil else { completion(.failure(NotebookError.invalidPage)); return }
        let overlay=CircleOverlay(frame:canvas.frame)
        overlay.autoresizingMask=[.flexibleWidth,.flexibleHeight]
        circleOverlay=overlay
        view.addSubview(overlay)
        overlay.finished={ [weak self, weak overlay] rect in
            guard let self, let overlay else { return }
            overlay.removeFromSuperview()
            self.circleOverlay=nil
            guard let rect else { completion(.success(nil)); return }
            let scale=self.canvas.zoomScale, offset=self.canvas.contentOffset
            let region=CGRect(x:(rect.minX+offset.x)/scale-self.geometry.originX,
                              y:(rect.minY+offset.y)/scale-self.geometry.originY,
                              width:rect.width/scale,height:rect.height/scale)
            self.capture(region, completion:completion)
        }
    }
    func cancelCircle(){ circleOverlay?.finished?(nil) }
    func capture(_ world: CGRect, completion: @escaping @MainActor @Sendable (Result<StudyCrop?,Error>)->Void) {
        guard !hasConflict, world.width >= 4, world.height >= 4, world.width <= 900, world.height <= 600,
              world.width*world.height <= min(240000,packet.source.width*packet.source.height*0.45) else {
            completion(.failure(StudyError.message("Circle just the current step."))); return
        }
        let capturedLabels=labels.filter{$0.tutorEvent==nil}
        let snapshot=canvas.drawing.dataRepresentation(), rect=world.offsetBy(dx:geometry.originX,dy:geometry.originY), version=revision
        DispatchQueue.global(qos:.utility).async {
            let result=Result { try StudyCrop.render(PKDrawing(data:snapshot), rect:rect, world:world, revision:version,labels:capturedLabels) }
            DispatchQueue.main.async { completion(result) }
        }
    }
    func leave(then next:(()->Void)?=nil) {
        guard !finishing,!hasConflict else{return}
        destination=next
        done()
    }
    @objc private func done() {finishing=true;doneButton.isEnabled=false;scheduled?.cancel();Task{await save()}}
    func pagePDF(question:String?=nil) -> Data {
        let paper = CGRect(x: geometry.originX, y: geometry.originY, width: packet.source.width, height: packet.source.height)
        let drawing = canvas.drawing
        var area = drawing.strokes.isEmpty ? paper : paper.union(drawing.bounds).integral
        for label in labels {area=area.union(label.frame.offsetBy(dx:geometry.originX,dy:geometry.originY))}
        let scale = min(1, 1200 / max(area.width, area.height))
        let prompt=(question ?? "").split(whereSeparator: { $0.isWhitespace }).joined(separator:" ") as NSString
        let width=area.width*scale
        let attributes:[NSAttributedString.Key:Any]=[.font:UIFont.systemFont(ofSize:18,weight:.medium),.foregroundColor:UIColor.black]
        let column=max(240,width)-40
        let header=prompt.length==0 ? 0 : ceil(prompt.boundingRect(with:CGSize(width:column,height:CGFloat.greatestFiniteMagnitude),options:[.usesLineFragmentOrigin,.usesFontLeading],attributes:attributes,context:nil).height)+40
        let page=CGRect(x:0,y:0,width:header>0 ? column+40:width,height:area.height*scale+header)
        return UIGraphicsPDFRenderer(bounds: page).pdfData { renderer in
            renderer.beginPage()
            UIColor.white.setFill()
            UIRectFill(page)
            let context = renderer.cgContext
            if header>0 {
                prompt.draw(in:CGRect(x:20,y:20,width:column,height:header-30),withAttributes:attributes)
                context.translateBy(x:0,y:header)
            }
            context.scaleBy(x: scale, y: scale)
            context.translateBy(x: -area.minX, y: -area.minY)
            pageImage.image?.draw(in: paper)
            for label in labels {label.draw(offset:CGPoint(x:geometry.originX,y:geometry.originY))}
            if !drawing.strokes.isEmpty {
                UITraitCollection(userInterfaceStyle: .light).performAsCurrent {
                    drawing.image(from: area, scale: 2 * scale).draw(in: area)
                }
            }
        }
    }
    private func previewPage() {
        let preview = PageSharePreview(data: pagePDF())
        present(UINavigationController(rootViewController: preview), animated: true)
    }
    @objc private func exportDraft() {
        do {let file=try store.save(draft(pending:revision != savedRevision));share(file)}catch{showError(error.localizedDescription)}
    }
    private func shareOldDraft(_ old: NativeDraft) {do{share(try store.save(old))}catch{showError(error.localizedDescription)}}
    private func share(_ file: URL) {
        let activity=UIActivityViewController(activityItems:[file],applicationActivities:nil)
        if palette.superview != nil {activity.popoverPresentationController?.sourceView=palette}
        else {activity.popoverPresentationController?.barButtonItem=navigationItem.rightBarButtonItems?.dropFirst().first}
        present(activity,animated:true)
    }
    func showError(_ message: String) {
        guard presentedViewController == nil else {return}
        let alert=UIAlertController(title:"Your drawing is kept on this iPad",message:message,preferredStyle:.alert)
        alert.addAction(UIAlertAction(title:"OK",style:.default));present(alert,animated:true)
    }
    deinit {NotificationCenter.default.removeObserver(self)}
}


@MainActor private final class PageSharePreview: UIViewController {
    private let data: Data
    init(data: Data) {
        self.data = data
        super.init(nibName: nil, bundle: nil)
    }
    required init?(coder: NSCoder) { fatalError() }
    override func loadView() {
        let pdf = PDFView()
        pdf.document = PDFDocument(data: data)
        pdf.autoScales = true
        view = pdf
        title = "Page preview"
        navigationItem.leftBarButtonItem = UIBarButtonItem(systemItem: .cancel, primaryAction: UIAction { [weak self] _ in
            self?.dismiss(animated: true)
        })
        navigationItem.rightBarButtonItem = UIBarButtonItem(title: "Share PDF", primaryAction: UIAction { [weak self] _ in
            self?.sharePDF()
        })
    }
    private func sharePDF() {
        let manager = FileManager.default
        let folder = manager.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        do {
            try manager.createDirectory(at: folder, withIntermediateDirectories: true)
            let file = folder.appendingPathComponent("Noesis page.pdf")
            try data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
            sheet.popoverPresentationController?.barButtonItem = navigationItem.rightBarButtonItem
            sheet.completionWithItemsHandler = { _, _, _, _ in try? manager.removeItem(at: folder) }
            present(sheet, animated: true)
        } catch {
            try? manager.removeItem(at: folder)
            let alert = UIAlertController(title: "Couldn’t share this page", message: error.localizedDescription, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "OK", style: .default))
            present(alert, animated: true)
        }
    }
}

private final class TraceCanvas: PKCanvasView {
    private(set) var received=0
    override func touchesBegan(_ touches:Set<UITouch>,with event:UIEvent?){
        super.touchesBegan(touches,with:event)
        received += touches.filter{$0.type == .pencil}.count
    }
}

// MARK: - In-page tools
extension PencilBoardController: UIColorPickerViewControllerDelegate {
    func installPalette() {
        guard palette.superview==nil else{return}
        loadViewIfNeeded()
        toolsVisible=false
        picker.setVisible(false,forFirstResponder:canvas)
        picker.removeObserver(canvas)
        view.backgroundColor = .white
        palette.backgroundColor = .white
        palette.layer.cornerRadius=16
        palette.layer.borderColor=StudyAppearance.rule.cgColor
        palette.layer.borderWidth=1
        palette.showsHorizontalScrollIndicator=false
        palette.delaysContentTouches=false
        strip.spacing=1;strip.alignment = .center
        palette.addSubview(strip)
        input.isHidden=true
        input.clipsToBounds=true
        input.layer.addSublayer(shapeLayer)
        let drag=UIPanGestureRecognizer(target:self,action:#selector(drawShape(_:)))
        drag.maximumNumberOfTouches=1
        input.addGestureRecognizer(drag)
        let tap=UITapGestureRecognizer(target:self,action:#selector(placeText(_:)))
        tap.require(toFail:drag)
        input.addGestureRecognizer(tap)
        view.addSubview(input)
        view.addSubview(palette)
        selectMode("pen")
        view.setNeedsLayout()
    }
    private func paletteItem(_ name:String,_ icon:String,active:Bool=false,run:@escaping()->Void={}) -> UIButton {
        let item=UIButton(type:.system)
        item.accessibilityLabel=name
        item.toolTip=name
        var style=UIButton.Configuration.plain()
        style.image=UIImage(systemName:icon)
        style.preferredSymbolConfigurationForImage=UIImage.SymbolConfiguration(pointSize:17,weight:.medium)
        style.baseForegroundColor=active ? StudyAppearance.blue:StudyAppearance.graphite
        style.background.backgroundColor=active ? StudyAppearance.soft:.clear
        style.background.cornerRadius=12
        style.contentInsets = .zero
        item.configuration=style
        if active {item.accessibilityTraits.insert(.selected)}
        item.widthAnchor.constraint(equalToConstant:44).isActive=true
        item.heightAnchor.constraint(equalToConstant:44).isActive=true
        item.addAction(UIAction{_ in run()},for:.touchUpInside)
        strip.addArrangedSubview(item)
        return item
    }
    private func selectMode(_ choice:String){
        mode=choice
        let shape=["line","rectangle","oval"].contains(choice)
        input.isHidden = !shape && choice != "text"
        canvas.isRulerActive=false
        switch choice {
        case "eraser":canvas.tool=PKEraserTool(.vector)
        case "lasso":canvas.tool=PKLassoTool()
        case "marker":canvas.tool=PKInkingTool(.marker,color:penColor,width:max(10,width*5))
        case "brush":canvas.tool=PKInkingTool(.watercolor,color:penColor,width:max(8,width*4))
        default:canvas.tool=PKInkingTool(.pen,color:penColor,width:width)
        }
        strip.arrangedSubviews.forEach{$0.removeFromSuperview()}
        _=paletteItem("Undo","arrow.uturn.backward"){[weak self] in self?.undoStroke()}
        _=paletteItem("Redo","arrow.uturn.forward"){[weak self] in self?.redoStroke()}
        for (id,name,symbol) in [("pen","Pen","pencil.tip"),("marker","Highlighter","highlighter"),("brush","Paint","paintbrush"),("eraser","Eraser","eraser"),("lasso","Select ink","lasso"),("text","Text box","textformat")] {
            _=paletteItem(name,symbol,active:id==choice){[weak self] in
                guard let self else{return}
                if id=="marker" && self.mode != id {self.savedColor=self.penColor;self.penColor=UIColor(hex:"#FFCC36")}
                if id != "marker" && self.mode=="marker" {self.penColor=self.savedColor}
                self.selectMode(id)
            }
        }
        let shapes=paletteItem("Shapes",shape ? (choice=="oval" ? "circle":choice=="line" ? "line.diagonal":"rectangle"):"square.on.circle",active:shape)
        shapes.showsMenuAsPrimaryAction=true
        shapes.menu=UIMenu(children:[("line","Straight line"),("rectangle","Rectangle"),("oval","Ellipse")].map{ id,name in
            UIAction(title:name,state:choice==id ? .on:.off){[weak self] _ in self?.selectMode(id)}
        })
        let color=paletteItem("Ink color","circle.fill"){[weak self] in
            guard let self else{return}
            let chooser=UIColorPickerViewController()
            chooser.selectedColor=self.penColor;chooser.supportsAlpha=false;chooser.delegate=self
            self.present(chooser,animated:true)
        }
        color.configuration?.baseForegroundColor=penColor
        let size=paletteItem("Stroke width","lineweight")
        size.showsMenuAsPrimaryAction=true
        size.menu=UIMenu(children:[CGFloat(1.5),2.5,4,7].map{ value in
            UIAction(title:"\(value) pt",state:value==width ? .on:.off){[weak self] _ in
                guard let self else{return};self.width=value;self.selectMode(self.mode)
            }
        })
        let settings=paletteItem("Page options","slider.horizontal.3")
        settings.showsMenuAsPrimaryAction=true
        var options:[UIMenuElement]=[
            UIAction(title:"Fit page",image:UIImage(systemName:"arrow.up.left.and.arrow.down.right")){[weak self] _ in self?.fitPage()},
            UIAction(title:"Share as PDF",image:UIImage(systemName:"square.and.arrow.up")){[weak self] _ in self?.previewPage()},
            UIAction(title:"Export recovery copy"){[weak self] _ in self?.exportDraft()},
            UIAction(title:"Ink check counts"){[weak self] _ in self?.showCounts()}
        ]
        if packet.image=="data:image/png;base64," {
            options.insert(paperMenu{[weak self] in if let self {self.selectMode(self.mode)}},at:0)
        }
        settings.menu=UIMenu(children:options)
        view.setNeedsLayout()
    }
    func colorPickerViewControllerDidSelectColor(_ viewController:UIColorPickerViewController) {
        penColor=viewController.selectedColor
        selectMode(mode)
    }
    private func world(_ point:CGPoint)->CGPoint {
        CGPoint(x:(point.x+canvas.contentOffset.x)/canvas.zoomScale-geometry.originX,
                y:(point.y+canvas.contentOffset.y)/canvas.zoomScale-geometry.originY)
    }
    private func labelAt(_ point:CGPoint)->Int? {
        labels.indices.reversed().first{labels[$0].frame.insetBy(dx:-6,dy:-6).contains(point)}
    }
    private func refreshLabels(){
        labelImages.forEach{$0.removeFromSuperview()}
        labelImages=labels.map{ label in
            let image=UIGraphicsImageRenderer(size:label.frame.size).image{ _ in
                label.draw(offset:CGPoint(x:-label.x,y:-label.y))
            }
            let item=UIImageView(image:image)
            item.isAccessibilityElement=true;item.accessibilityLabel=label.text
            background.addSubview(item)
            return item
        }
        placeBackground()
    }
    func pinTutorNote(_ text:String,event:String) throws {
        guard localPaper,!busy,!hasConflict,!finishing,canvas.zoomScale>0 else{throw NotebookError.invalidPage}
        if labels.contains(where:{$0.tutorEvent==event}) {return}
        let z=canvas.zoomScale,top=world(.zero)
        let viewport=CGRect(origin:top,size:CGSize(width:canvas.bounds.width/z,height:canvas.bounds.height/z))
        let inset=min(32,viewport.width*0.06)
        let paper=CGRect(x:0,y:0,width:packet.source.width,height:packet.source.height)
        let intersection=viewport.intersection(paper)
        let writingArea=intersection.width>=350 && intersection.height>=160 ? intersection:viewport
        let strokes=canvas.drawing.strokes.map{$0.renderBounds.offsetBy(dx:-geometry.originX,dy:-geometry.originY)}
        let occupied=(strokes+labels.map{$0.frame}).filter{$0.intersects(writingArea)}
        let startY=occupied.last?.maxY ?? writingArea.minY
        var note=PageLabel(text:"Tutor · "+text,x:writingArea.minX+inset,y:startY+inset,
                           color:"#385AC7",tutorEvent:event)
        if note.frame.maxY>writingArea.maxY {note.y=writingArea.minY+inset}
        for box in occupied.sorted(by:{$0.maxY<$1.maxY}) {
            if box.intersects(note.frame.insetBy(dx:-12,dy:-18)) {note.y=box.maxY+24}
        }
        if !writingArea.contains(note.frame) {
            throw StudyError.message("Zoom out or move to a clear space to add this note.")
        }
        setLabels(labels+[note])
        lastEdit=nil
    }
    private func setLabels(_ next:[PageLabel],focus:Int?=nil) {
        let old=labels
        guard old != next else{return}
        canvas.undoManager?.registerUndo(withTarget:self){ target in MainActor.assumeIsolated { target.setLabels(old) } }
        labels=next;refreshLabels()
        canvasViewDrawingDidChange(canvas)
        lastLabel=focus
        if let focus,labels.indices.contains(focus),labels[focus].tutorEvent != nil {lastEdit=nil}
    }
    @objc private func placeText(_ tap:UITapGestureRecognizer) {
        guard mode=="text" else{return}
        let point=world(tap.location(in:input))
        let index=labelAt(point)
        let original=index.map{labels[$0]} ?? PageLabel(text:"",x:point.x,y:point.y,color:penColor.hex)
        let editor=LabelEditor(value:original){[weak self] label in
            guard let self else{return}
            var next=self.labels
            if let index {
                if label.text.isEmpty {next.remove(at:index)}else{next[index]=label}
            }else if !label.text.isEmpty {next.append(label)}
            self.setLabels(next,focus:label.text.isEmpty ? nil:index ?? next.count-1)
        }
        editor.modalPresentationStyle = .popover
        editor.popoverPresentationController?.sourceView=input
        editor.popoverPresentationController?.sourceRect=CGRect(origin:tap.location(in:input),size:CGSize(width:1,height:1))
        present(editor,animated:true)
    }
    @objc private func drawShape(_ pan:UIPanGestureRecognizer) {
        let point=pan.location(in:input)
        if pan.state == .began {
            dragOrigin=CGPoint(x:point.x-pan.translation(in:input).x,y:point.y-pan.translation(in:input).y)
            movingLabel=labelAt(world(dragOrigin))
            usingTool=true
        }
        let finished=pan.state == .ended || pan.state == .cancelled || pan.state == .failed
        if finished {usingTool=false;shapeLayer.path=nil;scheduleSave()}
        if mode=="text" {
            guard let movingLabel else{return}
            let delta=pan.translation(in:input)
            labelImages[movingLabel].transform=finished ? .identity:CGAffineTransform(translationX:delta.x,y:delta.y)
            if pan.state == .ended {
                var next=labels
                next[movingLabel].x+=delta.x/canvas.zoomScale;next[movingLabel].y+=delta.y/canvas.zoomScale
                setLabels(next,focus:movingLabel)
            }
            return
        }
        let box=CGRect(x:min(dragOrigin.x,point.x),y:min(dragOrigin.y,point.y),width:abs(point.x-dragOrigin.x),height:abs(point.y-dragOrigin.y))
        var points=[dragOrigin,point]
        if mode=="rectangle" {
            let corners=[dragOrigin,CGPoint(x:point.x,y:dragOrigin.y),point,CGPoint(x:dragOrigin.x,y:point.y),dragOrigin]
            points=corners.flatMap{[$0,$0,$0]}
        } else if mode=="oval" {
            points=(0...96).map{ i -> CGPoint in
                let angle=CGFloat(i)*CGFloat.pi/48
                return CGPoint(x:box.midX+cos(angle)*box.width/2,y:box.midY+sin(angle)*box.height/2)
            }
        }
        if !finished {
            let path=UIBezierPath()
            path.move(to:points[0])
            for item in points.dropFirst(){path.addLine(to:item)}
            shapeLayer.fillColor=nil;shapeLayer.strokeColor=penColor.cgColor
            shapeLayer.lineWidth=width*canvas.zoomScale;shapeLayer.path=path.cgPath
        } else if pan.state == .ended {
            let controls=points.enumerated().map{ idx,position -> PKStrokePoint in
                let p=world(position)
                return PKStrokePoint(location:CGPoint(x:p.x+geometry.originX,y:p.y+geometry.originY),
                    timeOffset:Double(idx)*0.01,size:CGSize(width:width,height:width),opacity:1,force:1,azimuth:0,altitude:.pi/2)
            }
            let path=PKStrokePath(controlPoints:controls,creationDate:Date())
            let line=PKStroke(ink:PKInk(.pen,color:penColor),path:path)
            replaceDrawing(PKDrawing(strokes:canvas.drawing.strokes+[line]))
        }
    }
    private func replaceDrawing(_ drawing:PKDrawing) {
        let old=canvas.drawing.dataRepresentation()
        canvas.undoManager?.registerUndo(withTarget:self){target in
            MainActor.assumeIsolated {
                if let previous=try? PKDrawing(data:old){target.replaceDrawing(previous)}
            }
        }
        canvas.drawing=drawing
        canvasViewDrawingDidChange(canvas)
    }
}

@MainActor private final class LabelEditor:UIViewController {
    private var value:PageLabel
    private let commit:(PageLabel)->Void
    private let field=UITextView()
    init(value:PageLabel,commit:@escaping(PageLabel)->Void){
        self.value=value;self.commit=commit
        super.init(nibName:nil,bundle:nil)
        preferredContentSize=CGSize(width:340,height:215)
    }
    required init?(coder:NSCoder){fatalError()}
    override func viewDidLoad(){
        super.viewDidLoad()
        view.backgroundColor = .white
        let row=UIStackView()
        row.distribution = .fillEqually
        row.frame=CGRect(x:10,y:8,width:320,height:44)
        row.autoresizingMask=[.flexibleWidth]
        view.addSubview(row)
        for (icon,label) in [("bold","Bold"),("italic","Italic"),("trash","Delete"),("xmark","Cancel"),("checkmark","Save")] {
            let item=UIButton(type:.system)
            item.accessibilityLabel=label
            item.setImage(UIImage(systemName:icon),for:.normal)
            item.addAction(UIAction{[weak self] _ in
                guard let self else{return}
                switch icon {
                case "bold":self.value.bold.toggle()
                case "italic":self.value.italic.toggle()
                case "xmark":self.dismiss(animated:true);return
                default:
                    self.value.text=icon=="trash" ? "":String(self.field.text.prefix(2000))
                    self.commit(self.value);self.dismiss(animated:true);return
                }
                self.updateFont()
            },for:.touchUpInside)
            row.addArrangedSubview(item)
        }
        field.frame=CGRect(x:14,y:56,width:312,height:145)
        field.autoresizingMask=[.flexibleWidth,.flexibleHeight]
        field.backgroundColor=StudyAppearance.snow;field.layer.cornerRadius=12
        field.text=value.text;updateFont();view.addSubview(field)
    }
    private func updateFont() {
        field.font=value.attributes[.font] as? UIFont
        field.textColor=UIColor(hex:value.color)
    }
    override func viewDidAppear(_ animated:Bool){super.viewDidAppear(animated);field.becomeFirstResponder()}
}
