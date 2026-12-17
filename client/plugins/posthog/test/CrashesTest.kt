package telemetry

import com.posthog.PostHog
import com.facebook.react.common.JavascriptException
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.junit.Assert.*
import org.junit.Test
import org.junit.Rule
import org.junit.rules.TemporaryFolder

class CrashesTest {
    @get:Rule val storage = TemporaryFolder()

    @Test fun androidSdkSendsOnlyAnonymousFatalDiagnostics() {
        val sent = LinkedBlockingQueue<String>()
        val config = crashConfig("phc_test", "http://127.0.0.1")
        config.storagePrefix = storage.root.absolutePath
        // Intercept the SDK's serialized request, including all enrichment.
        // No traffic can leave the test process.
        config.httpClient = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            request.body?.let { body ->
                val buffer = Buffer()
                body.writeTo(buffer)
                sent.offer(buffer.readUtf8())
            }
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1)
                .code(200).message("OK")
                .body("""{"results":{},"hasFeatureFlags":true,"errorTracking":{"autocaptureExceptions":true}}""".toResponseBody())
                .build()
        }.build()
        val sdk = PostHog.with(config)
        try {
            val secret = "private@example.org https://private.invalid/sign/secret"
            sdk.capture("unapproved", properties = mapOf("payload" to secret))
            sdk.captureException(JavascriptException(secret), mapOf("\$exception_level" to "fatal"))
            sdk.captureException(IllegalStateException(secret), mapOf("\$exception_level" to "fatal"))
            sdk.flush()
            val wire = requireNotNull(sent.poll(10, TimeUnit.SECONDS))
            assertTrue(wire.contains("IllegalStateException"))
            assertTrue(wire.contains("process_person_profile\":false"))
            assertTrue(wire.contains("\$geoip_disable\":true"))
            assertFalse(wire.contains("private"))
            assertFalse(wire.contains("unapproved"))
            assertFalse(wire.contains("AndroidRuntimeCrash"))
            assertFalse(wire.contains(sdk.distinctId()))

            val id = "a2497420-d854-43f9-91ba-fcc1e6459c87"
            val frame = mapOf("module" to secret, "image_addr" to "0x10", "instruction_addr" to "0x12")
            val signal = mapOf(
                "value" to secret,
                "mechanism" to mapOf("type" to "signal"),
                "stacktrace" to mapOf("frames" to listOf(frame, frame + ("instruction_addr" to secret))),
            )
            sdk.capture("\$exception", properties = mapOf(
                "\$exception_level" to "fatal",
                "\$exception_list" to listOf(signal),
                "\$debug_images" to listOf(mapOf("debug_id" to id, "image_addr" to "0x10", "code_file" to secret)),
            ))
            sdk.flush()
            val ndk = requireNotNull(sent.poll(10, TimeUnit.SECONDS))
            assertTrue(ndk.contains("AndroidNativeCrash"))
            assertTrue(ndk.contains("0x12"))
            assertTrue(ndk.contains(id))
            assertFalse(ndk.contains("private"))
            assertFalse(ndk.contains(sdk.distinctId()))
        } finally {
            sdk.close()
        }
    }
}
