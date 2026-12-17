package telemetry

import android.app.Application
import com.facebook.react.common.JavascriptException
import com.posthog.PersonProfiles
import com.posthog.PostHogEvent
import com.posthog.android.PostHogAndroid
import com.posthog.android.PostHogAndroidConfig
import java.util.UUID

fun startCrashReports(application: Application, token: String, host: String) {
    // Never put startup, login or an API call behind a reporting request.
    runCatching { PostHogAndroid.setup(application, crashConfig(token, host)) }
}

internal fun crashConfig(token: String, host: String) =
    PostHogAndroidConfig(token, host).apply {
        captureScreenViews = false
        captureApplicationLifecycleEvents = false
        captureDeepLinks = false
        capturePushNotificationSubscriptions = false
        capturePushNotificationOpened = false
        sessionReplay = false
        surveys = false
        preloadFeatureFlags = false
        setDefaultPersonProperties = false
        personProfiles = PersonProfiles.NEVER
        disableGeoIp = true
        errorTrackingConfig.autoCapture = true
        errorTrackingConfig.captureNativeCrashes = true
        errorTrackingConfig.exceptionSteps.enabled = false
        // The React Native SDK has already reported fatal JS exceptions.
        errorTrackingConfig.ignoredExceptionTypes.add(JavascriptException::class.java)
        addBeforeSend(::safeCrash)
    }

// The native SDK queues fatal events without passing through JS. Each crash
// gets its own unrelated ID. Never forward a throwable, message, thread name,
// memory dump, abort text, stack path or the native SDK's device context.
private fun safeCrash(event: PostHogEvent): PostHogEvent? {
    if (!event.isFatalExceptionEvent()) return null
    val entries = event.properties?.get("\$exception_list") as? List<*> ?: return null
    val first = entries.firstOrNull() as? Map<*, *> ?: return null
    val signal = (first["mechanism"] as? Map<*, *>)?.get("type") == "signal"
    val type = when {
        signal -> "AndroidNativeCrash"
        first["type"] in knownExceptions -> first["type"] as String
        else -> "AndroidRuntimeCrash"
    }
    val exception = mutableMapOf<String, Any>(
        "type" to type,
        "value" to "app_error",
        "mechanism" to mapOf("handled" to false, "type" to if (signal) "signal" else "generic"),
    )
    val properties = mutableMapOf<String, Any>(
        "component" to "app",
        "category" to "unexpected",
        "\$geoip_disable" to true,
        "\$exception_level" to "fatal",
        "\$exception_list" to listOf(exception),
    )
    if (signal) {
        // The symbol server needs only machine addresses and matching build
        // IDs. Drop code_file, module names, and all OS-supplied descriptions.
        val trace = first["stacktrace"] as? Map<*, *>
        val frames = (trace?.get("frames") as? List<*>).orEmpty().takeLast(24).mapNotNull {
            val frame = it as? Map<*, *> ?: return@mapNotNull null
            mapOf(
                "platform" to "native",
                "image_addr" to (address.match(frame["image_addr"]) ?: return@mapNotNull null),
                "instruction_addr" to (address.match(frame["instruction_addr"]) ?: return@mapNotNull null),
            )
        }
        val images = (event.properties?.get("\$debug_images") as? List<*>).orEmpty().mapNotNull {
            val image = it as? Map<*, *> ?: return@mapNotNull null
            if (frames.none { it["image_addr"] == image["image_addr"] }) return@mapNotNull null
            mapOf(
                "type" to "elf",
                "image_addr" to image["image_addr"],
                "debug_id" to (debugId.match(image["debug_id"]) ?: return@mapNotNull null),
            )
        }
        if (images.isNotEmpty()) {
            exception["stacktrace"] = mapOf("type" to "raw", "frames" to frames)
            properties["\$debug_images"] = images
        }
    }
    return PostHogEvent(
        event = "\$exception",
        distinctId = UUID.randomUUID().toString(),
        timestamp = event.timestamp,
        properties = properties,
    ).also { it.options = mutableMapOf("process_person_profile" to false) }
}

private val knownExceptions = setOf(
    "IllegalStateException", "IllegalArgumentException", "NullPointerException",
    "IndexOutOfBoundsException", "ClassCastException", "OutOfMemoryError", "StackOverflowError",
)
private val address = Regex("0x[0-9a-f]{1,16}")
private val debugId = Regex("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")
private fun Regex.match(value: Any?) = (value as? String)?.takeIf { matches(it) }
