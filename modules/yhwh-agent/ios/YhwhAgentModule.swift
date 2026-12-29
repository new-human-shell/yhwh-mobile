import ExpoModulesCore
import UIKit

public final class YhwhAgentModule: Module {
    public func definition() -> ModuleDefinition {
        Name("YhwhAgent")
        Events("onAgentDismiss")
        Function("agentSettings") {
            let data=try JSONSerialization.data(withJSONObject:WorkshopController.options)
            return String(decoding:data,as:UTF8.self)
        }
        AsyncFunction("openAgent") { (theme: String) throws -> Void in
            try MainActor.assumeIsolated {
                let built=Bundle(for:YhwhAgentModule.self)
                guard let url=(built.url(forResource:"YhwhAgentAssets",withExtension:"bundle") ?? Bundle.main.url(forResource:"YhwhAgentAssets",withExtension:"bundle")),
                      let bundle=Bundle(url:url), let page=(bundle.url(forResource:"index",withExtension:"html",subdirectory:"agent") ?? bundle.url(forResource:"index",withExtension:"html")),
                      let presenter=self.appContext?.utilities?.currentViewController() else { throw URLError(.resourceUnavailable) }
                let screen=WorkshopController(name:"YHWH Mobile",folder:page.deletingLastPathComponent(),theme:theme) { [weak self] in
                    self?.sendEvent("onAgentDismiss",[:])
                }
                presenter.present(screen,animated:true)
            }
        }.runOnQueue(.main)
    }
}
