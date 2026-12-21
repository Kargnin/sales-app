package sales.telemetry

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

class ExitHistoryModule : Module() {
    override fun definition() = ModuleDefinition {
        Name("SalesExitHistory")

        AsyncFunction("consume") { release: String? ->
            if (Build.VERSION.SDK_INT < 30) return@AsyncFunction emptyList<String>()
            val context = requireNotNull(appContext.reactContext)
            val marker = File(context.noBackupFilesDir, "reporting-launch")
            consumeCrashes(marker, release, System.currentTimeMillis()) {
                val manager = context.getSystemService(ActivityManager::class.java)
                manager.getHistoricalProcessExitReasons(context.packageName, 0, 8)
                    .map { it.timestamp to it.reason }
            }
        }
    }
}

// The private launch marker contains only a release number and a time.
// Never open Android's trace stream or read an exit description.
internal fun consumeCrashes(
    marker: File,
    release: String?,
    now: Long,
    exits: () -> List<Pair<Long, Int>>,
): List<String> {
    if (release == null) {
        marker.delete()
        return emptyList()
    }
    val last = if (marker.exists()) marker.readLines() else emptyList()
    marker.writeText("$release\n$now")
    if (last.firstOrNull() != release) return emptyList()
    val since = last[1].toLong()
    return exits().mapNotNull { (time, reason) ->
        if (time !in since until now) return@mapNotNull null
        when (reason) {
            ApplicationExitInfo.REASON_CRASH -> "AndroidRuntimeCrash"
            ApplicationExitInfo.REASON_CRASH_NATIVE -> "AndroidNativeCrash"
            else -> null
        }
    }
}
