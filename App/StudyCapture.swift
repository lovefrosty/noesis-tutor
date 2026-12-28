import UIKit
import PencilKit
import CryptoKit

enum StudyError: LocalizedError {
    case message(String)
    var errorDescription: String? { if case .message(let message)=self {return message};return nil }
}

struct StudyCrop {
    let bytes: Data, world: CGRect, revision: Int
    var object: [String:Any] {
        ["image":"data:image/jpeg;base64,"+bytes.base64EncodedString(),
         "hash":SHA256.hash(data:bytes).map{String(format:"%02x",$0)}.joined(),
         "revision":revision, "rect":["x":world.minX,"y":world.minY,"width":world.width,"height":world.height]]
    }
    static func render(_ snapshot: PKDrawing, rect: CGRect, world: CGRect, revision: Int, labels:[PageLabel]=[]) throws -> StudyCrop? {
        guard labels.contains(where:{$0.frame.intersects(world)}) || snapshot.strokes.contains(where: { $0.renderBounds.intersects(rect) }) else {return nil}
        let scale=min(2,640/max(rect.width,rect.height))
        let format=UIGraphicsImageRendererFormat()
        format.scale=scale;format.opaque=true
        var output: Data?
        UITraitCollection(userInterfaceStyle:.light).performAsCurrent {
            let ink=snapshot.image(from:rect,scale:scale)
            output=UIGraphicsImageRenderer(size:rect.size,format:format).jpegData(withCompressionQuality:0.78) { context in
                UIColor.white.setFill()
                context.fill(CGRect(origin:.zero,size:rect.size))
                for label in labels where label.frame.intersects(world) {
                    label.draw(offset:CGPoint(x:-world.minX,y:-world.minY))
                }
                ink.draw(in:CGRect(origin:.zero,size:rect.size))
            }
        }
        guard let data=output, data.count<=200_000 else {throw StudyError.message("Circle a smaller step.")}
        return StudyCrop(bytes:data,world:world,revision:revision)
    }
}

// The overlay consumes one selection contact. Its owner removes it synchronously
// on lift, before rasterizing the value snapshot on a worker queue.
final class CircleOverlay: UIView {
    var finished: ((CGRect?)->Void)?
    private var contact: UITouch?
    private let outline=CAShapeLayer()
    private var line=UIBezierPath()
    override init(frame: CGRect){
        super.init(frame:frame)
        isMultipleTouchEnabled=true
        outline.strokeColor=UIColor.systemBlue.cgColor;outline.fillColor=UIColor.clear.cgColor
        outline.lineWidth=2;outline.lineDashPattern=[5,4];layer.addSublayer(outline)
    }
    required init?(coder:NSCoder){fatalError()}
    override func touchesBegan(_ touches:Set<UITouch>,with event:UIEvent?){
        guard contact==nil,let touch=touches.first(where:{$0.type == .pencil}) else{return}
        contact=touch;line=UIBezierPath();line.move(to:touch.location(in:self))
    }
    override func touchesMoved(_ touches:Set<UITouch>,with event:UIEvent?){
        guard let touch=contact,touches.contains(touch) else{return}
        line.addLine(to:touch.location(in:self));outline.path=line.cgPath
    }
    override func touchesEnded(_ touches:Set<UITouch>,with event:UIEvent?){
        guard let touch=contact,touches.contains(touch) else{return}
        line.addLine(to:touch.location(in:self));finished?(line.bounds)
    }
    override func touchesCancelled(_ touches:Set<UITouch>,with event:UIEvent?){
        if let touch=contact,touches.contains(touch){finished?(nil)}
    }
}

extension PageLabel {
    var attributes:[NSAttributedString.Key:Any] {
        let base=UIFont.systemFont(ofSize:21,weight:bold ? .bold:.regular)
        var descriptor=base.fontDescriptor
        if italic {descriptor=descriptor.withSymbolicTraits(descriptor.symbolicTraits.union(.traitItalic)) ?? descriptor}
        return [.font:UIFont(descriptor:descriptor,size:21),.foregroundColor:UIColor(hex:color)]
    }
    var frame:CGRect {
        let size=(text as NSString).boundingRect(with:CGSize(width:300,height:2000),options:[.usesLineFragmentOrigin,.usesFontLeading],attributes:attributes,context:nil).size
        return CGRect(x:x,y:y,width:min(300,max(12,ceil(size.width)+1)),height:max(26,ceil(size.height)))
    }
    func draw(offset:CGPoint) {
        (text as NSString).draw(with:frame.offsetBy(dx:offset.x,dy:offset.y),options:[.usesLineFragmentOrigin,.usesFontLeading],attributes:attributes,context:nil)
    }
}
