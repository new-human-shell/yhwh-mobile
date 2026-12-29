package app.optagent

import android.content.Intent
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.IOException

// A deliberately narrow interface to the React Native screen. No document
// data, paths, executable text or user credentials can cross this boundary.
class YhwhAgentModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("YhwhAgent")

    Function("agentSettings") {
      appContext.reactContext?.let { SettingsAdapter.read(it) } ?: "{}"
    }

    AsyncFunction("openAgent") { theme: String ->
      val activity = appContext.currentActivity ?: throw IOException("Open YHWH before connecting an agent.")
      activity.startActivity(Intent(activity, AgentActivity::class.java).putExtra(AgentActivity.THEME, theme))
    }.runOnQueue(Queues.MAIN)
  }
}
