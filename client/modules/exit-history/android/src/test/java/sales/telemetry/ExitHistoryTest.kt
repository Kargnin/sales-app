package sales.telemetry

import android.app.ApplicationExitInfo
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class ExitHistoryTest {
    @get:Rule val storage = TemporaryFolder()

    @Test fun consumesOnlyAndroidCrashReasonsFromTheLastEnabledLaunchOnce() {
        val marker = storage.root.resolve("reporting-launch")
        val exits = listOf(
            99L to ApplicationExitInfo.REASON_CRASH,
            101L to ApplicationExitInfo.REASON_CRASH,
            111L to ApplicationExitInfo.REASON_USER_REQUESTED,
            125L to ApplicationExitInfo.REASON_LOW_MEMORY,
            141L to ApplicationExitInfo.REASON_CRASH_NATIVE,
        )
        assertTrue(consumeCrashes(marker, "1.0.0", 100) { error("First launch") }.isEmpty())
        val result = consumeCrashes(marker, "1.0.0", 200) { exits }
        assertEquals(listOf("AndroidRuntimeCrash", "AndroidNativeCrash"), result)
        assertTrue(consumeCrashes(marker, "1.0.0", 300) { exits }.isEmpty())
        assertEquals("1.0.0\n300", marker.readText())
    }

    @Test fun disabledBuildsAndReleaseChangesNeverExaminePastExits() {
        val marker = storage.root.resolve("reporting-launch")
        listOf("1.0.0", null, "1.0.0", "1.1.0").forEachIndexed { i, release ->
            assertTrue(consumeCrashes(marker, release, i.toLong()) { error("No permission") }.isEmpty())
            assertEquals(release != null, marker.exists())
        }
    }
}
