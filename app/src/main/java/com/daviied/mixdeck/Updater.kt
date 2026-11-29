package com.daviied.mixdeck

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.widget.Toast
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

// Checks GitHub Releases at start. A newer APK downloads in the background, then Android asks to install it.
object Updater {
    private const val API = "https://api.github.com/repos/daviied/mixdeck-android/releases/latest"
    @Volatile private var busy = false

    fun check(act: Activity, manual: Boolean) {
        if (busy) return
        busy = true
        thread(isDaemon = true) {
            try {
                val j = JSONObject(get(API).use { it.bufferedReader().readText() })
                val tag = j.getString("tag_name")
                val code = tag.substringAfterLast('.').toIntOrNull() ?: 0
                if (code <= BuildConfig.VERSION_CODE) {
                    if (manual) toast(act, "MixDeck is up to date (${BuildConfig.VERSION_NAME})")
                    return@thread
                }
                val assets = j.getJSONArray("assets")
                var url: String? = null
                for (i in 0 until assets.length()) {
                    val a = assets.getJSONObject(i)
                    if (a.getString("name").endsWith(".apk")) url = a.getString("browser_download_url")
                }
                if (url == null) return@thread
                toast(act, "Downloading MixDeck $tag")
                val dir = File(act.cacheDir, "update").apply { mkdirs() }
                val f = File(dir, "mixdeck.apk")
                get(url).use { inp -> f.outputStream().use { inp.copyTo(it) } }
                act.runOnUiThread { install(act, f, tag) }
            } catch (e: Exception) {
                if (manual) toast(act, "Update check failed: ${e.message}")
            } finally {
                busy = false
            }
        }
    }

    private fun get(url: String): InputStream {
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 10000
        c.readTimeout = 30000
        c.instanceFollowRedirects = true
        c.setRequestProperty("Accept", "application/vnd.github+json")
        c.setRequestProperty("User-Agent", "MixDeck-Android")
        return c.inputStream
    }

    private fun install(act: Activity, f: File, tag: String) {
        if (act.isFinishing) return
        if (Build.VERSION.SDK_INT >= 26 && !act.packageManager.canRequestPackageInstalls()) {
            AlertDialog.Builder(act).setTitle("Update $tag ready")
                .setMessage("Allow MixDeck to install updates. The update installs the next time MixDeck starts.")
                .setPositiveButton("Allow") { _, _ ->
                    act.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${act.packageName}")))
                }.setNegativeButton("Later", null).show()
            return
        }
        val uri = FileProvider.getUriForFile(act, "${act.packageName}.files", f)
        act.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    private fun toast(act: Activity, s: String) = act.runOnUiThread { Toast.makeText(act, s, Toast.LENGTH_LONG).show() }
}
