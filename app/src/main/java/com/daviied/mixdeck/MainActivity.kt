package com.daviied.mixdeck

import android.Manifest
import android.annotation.SuppressLint
import android.content.pm.PackageManager
import android.webkit.PermissionRequest
import android.app.Activity
import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.Bundle
import android.os.Environment
import android.util.Log
import android.view.View
import android.webkit.ConsoleMessage
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import com.chaquo.python.Python
import com.chaquo.python.android.AndroidPlatform
import java.io.File
import java.net.InetSocketAddress
import java.net.Socket
import kotlin.concurrent.thread
import kotlin.system.exitProcess

class MainActivity : Activity() {
    private lateinit var web: WebView
    private var fileCb: ValueCallback<Array<Uri>>? = null
    private var micReq: PermissionRequest? = null
    private val prefs by lazy { getSharedPreferences("mixdeck", Context.MODE_PRIVATE) }
    private val kind get() = prefs.getString("kind", "x32") ?: "x32"

    companion object {
        const val PORT = 18080
        @Volatile var started = false
        @Volatile var error: String? = null
        var lock: WifiManager.MulticastLock? = null
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        web = WebView(this)
        setContentView(web)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.addJavascriptInterface(Bridge(), "MixDeckApp")
        web.webViewClient = object : WebViewClient() {
            @Deprecated("Deprecated in Java")
            override fun shouldOverrideUrlLoading(v: WebView, url: String): Boolean {
                if (url.startsWith("http://127.0.0.1")) return false
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                return true
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(m: ConsoleMessage): Boolean {
                Log.println(if (m.messageLevel() == ConsoleMessage.MessageLevel.ERROR) Log.ERROR else Log.INFO,
                    "MixDeckWeb", "${m.message()} (${m.sourceId()}:${m.lineNumber()})")
                if (m.messageLevel() == ConsoleMessage.MessageLevel.ERROR)
                    Toast.makeText(this@MainActivity, m.message(), Toast.LENGTH_LONG).show()
                return true
            }

            // Microphone for the mic RTA: ask Android first, then let the page use it.
            override fun onPermissionRequest(r: PermissionRequest) {
                val want = r.resources.filter { it == PermissionRequest.RESOURCE_AUDIO_CAPTURE }.toTypedArray()
                if (want.isEmpty()) { r.deny(); return }
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) { r.grant(want); return }
                micReq?.deny()
                micReq = r
                requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 8)
            }

            override fun onShowFileChooser(v: WebView, cb: ValueCallback<Array<Uri>>, p: FileChooserParams): Boolean {
                fileCb?.onReceiveValue(null)
                fileCb = cb
                return try {
                    @Suppress("DEPRECATION") startActivityForResult(p.createIntent(), 7); true
                } catch (e: Exception) { fileCb = null; false }
            }
        }
        web.setDownloadListener { url, _, cd, mime, _ ->
            val name = URLUtil.guessFileName(url, cd, mime)
            val req = DownloadManager.Request(Uri.parse(url))
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name)
            (getSystemService(DOWNLOAD_SERVICE) as DownloadManager).enqueue(req)
            Toast.makeText(this, "Saving $name to Downloads", Toast.LENGTH_SHORT).show()
        }
        page("#ccc", "Starting MixDeck…")
        startServer()
        Updater.check(this, manual = false)
    }

    private fun page(color: String, msg: String) {
        val m = msg.replace("&", "&amp;").replace("<", "&lt;")
        // loadData() cuts the page at '#', so use a base URL.
        web.loadDataWithBaseURL(null, "<body style='background:#111418;color:$color;font-family:sans-serif;padding:2em;white-space:pre-wrap'>$m</body>", "text/html", "utf-8", null)
    }

    private fun startServer() {
        if (lock == null) {
            val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
            lock = wm.createMulticastLock("mixdeck").apply { setReferenceCounted(false); acquire() }
        }
        if (!started) {
            started = true
            if (!Python.isStarted()) Python.start(AndroidPlatform(this))
            val k = kind
            thread(name = "server", isDaemon = true) {
                try {
                    val root = copyWeb()
                    Python.getInstance().getModule("launcher").callAttr("run",
                        File(root, k).absolutePath, File(filesDir, "data/$k").absolutePath, PORT)
                }
                catch (e: Throwable) { error = e.toString(); Log.e("MixDeck", "server failed", e) }
            }
        }
        thread(isDaemon = true) {
            val t0 = System.currentTimeMillis()
            while (System.currentTimeMillis() - t0 < 30000 && error == null) {
                try {
                    Socket().use { it.connect(InetSocketAddress("127.0.0.1", PORT), 300) }
                    runOnUiThread { web.loadUrl("http://127.0.0.1:$PORT/") }
                    return@thread
                } catch (_: Exception) { Thread.sleep(200) }
            }
            val msg = error ?: "The server did not start."
            runOnUiThread { page("#f88", msg) }
        }
    }

    // The servers read their web files from disk: copy them out of the APK once per app version.
    private fun copyWeb(): File {
        val dst = File(filesDir, "web")
        val stamp = File(dst, ".version")
        if (stamp.isFile && stamp.readText() == BuildConfig.VERSION_CODE.toString()) return dst
        dst.deleteRecursively()
        fun copy(path: String, to: File) {
            val kids = assets.list(path) ?: emptyArray()
            if (kids.isEmpty()) {
                to.parentFile?.mkdirs()
                assets.open(path).use { i -> to.outputStream().use { i.copyTo(it) } }
            } else kids.forEach { copy("$path/$it", File(to, it)) }
        }
        copy("web", dst)
        stamp.writeText(BuildConfig.VERSION_CODE.toString())
        return dst
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = (View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or View.SYSTEM_UI_FLAG_FULLSCREEN
                or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION)
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<String>, results: IntArray) {
        if (requestCode != 8) return super.onRequestPermissionsResult(requestCode, permissions, results)
        val r = micReq ?: return
        micReq = null
        if (results.firstOrNull() == PackageManager.PERMISSION_GRANTED) r.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) else r.deny()
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == 7) {
            fileCb?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data))
            fileCb = null
        } else {
            @Suppress("DEPRECATION") super.onActivityResult(requestCode, resultCode, data)
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (web.canGoBack()) web.goBack() else @Suppress("DEPRECATION") super.onBackPressed()
    }

    inner class Bridge {
        @JavascriptInterface fun current(): String = kind
        @JavascriptInterface fun version(): String = BuildConfig.VERSION_NAME
        @JavascriptInterface fun checkUpdate() { runOnUiThread { Updater.check(this@MainActivity, manual = true) } }
        @JavascriptInterface fun switchTo(k: String) {
            if (k != "x32" && k != "sq") return
            prefs.edit().putString("kind", k).commit()
            runOnUiThread {
                // Python runs one server per process, so restart the process.
                startActivity(Intent(this@MainActivity, MainActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK))
                finish()
                exitProcess(0)
            }
        }
    }
}
