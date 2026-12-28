import SwiftUI
import UIKit

/// Shared notebook colors. Document ink stays legible on white paper.
enum StudyAppearance {
    static let royal = UIColor(hex: "#0D182E")
    static let deep = UIColor(hex: "#080D1B")
    static let raised = UIColor(hex: "#182742")
    static let silver = UIColor(hex: "#C6CFDF")
    static let snow = UIColor(hex: "#F5F7FC")
    static let paper = UIColor(hex: "#FFFFFF")
    static let graphite = UIColor(hex: "#33415F")
    static let edge = UIColor(hex: "#8799BD")
    static let blue = UIColor(hex: "#3A60E9")
    static let soft = UIColor(hex: "#EDF2FF")
    static let rule = UIColor(hex: "#E6E9F0")
    static let libraryBackground = Color(uiColor: snow)
    static let librarySurface = Color.white
    static let accent = Color(uiColor: blue)
    static let foreground = Color(uiColor: graphite)
}

extension View {
    func studyListAppearance() -> some View {
        scrollContentBackground(.hidden)
            .background(StudyAppearance.libraryBackground)
            .toolbarBackground(StudyAppearance.libraryBackground, for: .navigationBar)
            .toolbarBackground(.visible, for: .navigationBar)
            .toolbarColorScheme(.light, for: .navigationBar)
    }
}
