package kr.vlue.calloverlay.quick

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.util.Log
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import com.kakao.sdk.common.KakaoSdk
import com.kakao.sdk.common.util.Utility
import com.kakao.sdk.share.ShareClient
import com.kakao.sdk.share.WebSharerClient
import com.kakao.sdk.template.model.Button
import com.kakao.sdk.template.model.Content
import com.kakao.sdk.template.model.FeedTemplate
import com.kakao.sdk.template.model.Link
import kr.vlue.calloverlay.BuildConfig
import kr.vlue.calloverlay.MainActivity
import org.json.JSONObject

/**
 * 플로팅/알림 DCC공유 — 본 앱 UI 없이 카톡 공유.
 * 1) 네이티브 ShareClient
 * 2) WebSharer URL
 * 3) 숨은 WebView + JS SDK (웹과 동일 경로)
 * 4) MainActivity 웹 폴백
 */
class DccKakaoShareActivity : Activity() {
    private var finished = false
    private var webView: WebView? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        ensureKakaoSdk()
        try {
            Log.i(TAG, "keyHash=${Utility.getKeyHash(this)}")
        } catch (e: Exception) {
            Log.w(TAG, "keyHash read failed", e)
        }

        val cached = DccKakaoShareCache.read(this)
        if (cached == null) {
            Toast.makeText(this, "공유 준비 중… 앱을 연 뒤 다시 눌러 주세요.", Toast.LENGTH_SHORT).show()
            fallbackToMainApp()
            return
        }
        shareFeed(cached)
    }

    private fun ensureKakaoSdk() {
        val key = BuildConfig.KAKAO_NATIVE_APP_KEY.trim()
        if (key.isEmpty()) {
            Log.e(TAG, "KAKAO_NATIVE_APP_KEY empty")
            return
        }
        try {
            KakaoSdk.init(applicationContext, key)
        } catch (_: Exception) {
            /* already initialized */
        }
    }

    /**
     * R2/스토리지 직링크는 카카오 스크래퍼가 자주 거절함.
     * 웹과 같이 m.vlue.kr cover 프록시·카카오 CDN만 우선.
     */
    private fun resolveShareImageUrl(feed: DccKakaoShareCache.FeedPayload): String {
        val img = feed.imageUrl.trim()
        val trusted =
            img.contains("kakaocdn.net", ignoreCase = true) ||
                img.contains("kakao.co.kr", ignoreCase = true) ||
                img.contains("daumcdn.net", ignoreCase = true) ||
                img.contains("m.vlue.kr", ignoreCase = true) ||
                img.contains("/cover.jpg", ignoreCase = true) ||
                img.contains("share-button.png", ignoreCase = true)
        if (trusted && img.startsWith("https://", ignoreCase = true)) return img

        val phone =
            Regex("""(?:showcase|s)/(\d{10,11})""")
                .find(feed.viewUrl)
                ?.groupValues
                ?.getOrNull(1)
                ?: Regex("""(0\d{9,10})""")
                    .find(feed.viewUrl)
                    ?.groupValues
                    ?.getOrNull(1)
        if (!phone.isNullOrBlank()) {
            return "https://m.vlue.kr/showcase/$phone/cover.jpg"
        }
        return if (img.startsWith("https://", ignoreCase = true)) {
            img
        } else {
            "https://api.vlue.kr/api/v1/card/share-button.png"
        }
    }

    private fun buildTemplate(feed: DccKakaoShareCache.FeedPayload): FeedTemplate {
        val imageUrl = resolveShareImageUrl(feed)
        Log.i(TAG, "share image=$imageUrl view=${feed.viewUrl}")
        return FeedTemplate(
            content = Content(
                title = feed.title.take(40),
                description = feed.description.take(80),
                imageUrl = imageUrl,
                link = Link(
                    webUrl = feed.viewUrl,
                    mobileWebUrl = feed.viewUrl
                )
            ),
            buttons = listOf(
                Button(
                    "쇼케이스 열기",
                    Link(webUrl = feed.viewUrl, mobileWebUrl = feed.viewUrl)
                ),
                Button(
                    "나도 VLUE 만들기",
                    Link(webUrl = feed.createUrl, mobileWebUrl = feed.createUrl)
                )
            )
        )
    }

    private fun shareFeed(feed: DccKakaoShareCache.FeedPayload) {
        val template = buildTemplate(feed)
        val available = try {
            ShareClient.instance.isKakaoTalkSharingAvailable(this)
        } catch (e: Exception) {
            Log.e(TAG, "isKakaoTalkSharingAvailable failed", e)
            false
        }

        if (available) {
            try {
                ShareClient.instance.shareDefault(this, template) { result, error ->
                    runOnUiThread {
                        if (error != null) {
                            Log.e(TAG, "shareDefault failed: ${error.message}", error)
                            openWebSharerOrJs(feed, template, error.message)
                            return@runOnUiThread
                        }
                        if (result != null) {
                            try {
                                startActivity(result.intent)
                                done()
                                return@runOnUiThread
                            } catch (e: Exception) {
                                Log.e(TAG, "start share intent failed", e)
                            }
                        }
                        openWebSharerOrJs(feed, template, "empty result")
                    }
                }
                return
            } catch (e: Exception) {
                Log.e(TAG, "shareDefault threw", e)
            }
        }
        openWebSharerOrJs(feed, template, "kakao unavailable")
    }

    private fun openWebSharerOrJs(
        feed: DccKakaoShareCache.FeedPayload,
        template: FeedTemplate,
        reason: String?
    ) {
        Log.w(TAG, "fallback web/js sharer reason=$reason")
        try {
            val url = WebSharerClient.instance.makeDefaultUrl(template)
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url.toString())).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
            done()
            return
        } catch (e: Exception) {
            Log.e(TAG, "WebSharerClient failed", e)
        }
        openViaHiddenWebView(feed)
    }

    /** 웹과 동일한 Kakao JS SDK 경로 — 디버그 키해시 이슈를 우회 */
    private fun openViaHiddenWebView(feed: DccKakaoShareCache.FeedPayload) {
        val jsKey = BuildConfig.KAKAO_JAVASCRIPT_KEY.trim()
        if (jsKey.isEmpty()) {
            Log.e(TAG, "KAKAO_JAVASCRIPT_KEY empty — MainActivity fallback")
            Toast.makeText(this, "카톡 공유를 열지 못해 앱으로 이동합니다.", Toast.LENGTH_SHORT).show()
            fallbackToMainApp()
            return
        }
        val root = FrameLayout(this)
        setContentView(root)
        val wv = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(1, 1)
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
        }
        webView = wv
        root.addView(wv)

        val imageUrl = resolveShareImageUrl(feed)
        val payload = JSONObject()
            .put("objectType", "feed")
            .put(
                "content",
                JSONObject()
                    .put("title", feed.title)
                    .put("description", feed.description)
                    .put("imageUrl", imageUrl)
                    .put("imageWidth", 800)
                    .put("imageHeight", 520)
                    .put(
                        "link",
                        JSONObject()
                            .put("mobileWebUrl", feed.viewUrl)
                            .put("webUrl", feed.viewUrl)
                    )
            )
            .put(
                "buttons",
                org.json.JSONArray()
                    .put(
                        JSONObject()
                            .put("title", "쇼케이스 열기")
                            .put(
                                "link",
                                JSONObject()
                                    .put("mobileWebUrl", feed.viewUrl)
                                    .put("webUrl", feed.viewUrl)
                            )
                    )
                    .put(
                        JSONObject()
                            .put("title", "나도 VLUE 만들기")
                            .put(
                                "link",
                                JSONObject()
                                    .put("mobileWebUrl", feed.createUrl)
                                    .put("webUrl", feed.createUrl)
                            )
                    )
            )

        val html = """
            <!DOCTYPE html><html><head><meta charset="utf-8"/>
            <script src="https://t1.kakaocdn.net/kakao_js_sdk/2.7.4/kakao.min.js"></script>
            </head><body>
            <script>
            (function(){
              function fail(m){ try{ AndroidBridge.onFail(String(m||'fail')); }catch(e){} }
              function ok(){ try{ AndroidBridge.onOk(); }catch(e){} }
              try{
                if(!window.Kakao){ fail('no_sdk'); return; }
                if(!Kakao.isInitialized()) Kakao.init(${JSONObject.quote(jsKey)});
                var payload = ${payload.toString()};
                Kakao.Share.sendDefault(payload);
                ok();
              }catch(e){ fail(e && e.message ? e.message : e); }
            })();
            </script></body></html>
        """.trimIndent()

        wv.addJavascriptInterface(object {
            @android.webkit.JavascriptInterface
            fun onOk() {
                runOnUiThread {
                    // Kakao JS usually redirects to intent/kakaolink — give it a moment
                    wv.postDelayed({ done() }, 800)
                }
            }

            @android.webkit.JavascriptInterface
            fun onFail(msg: String?) {
                Log.e(TAG, "JS share fail: $msg")
                runOnUiThread {
                    Toast.makeText(
                        this@DccKakaoShareActivity,
                        "카톡 공유 실패: ${msg ?: "unknown"}",
                        Toast.LENGTH_SHORT
                    ).show()
                    fallbackToMainApp()
                }
            }
        }, "AndroidBridge")

        wv.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, url: String?): Boolean {
                val u = url.orEmpty()
                if (u.startsWith("intent:") || u.startsWith("kakaolink:") || u.startsWith("kakao")) {
                    try {
                        val intent = if (u.startsWith("intent:")) {
                            Intent.parseUri(u, Intent.URI_INTENT_SCHEME)
                        } else {
                            Intent(Intent.ACTION_VIEW, Uri.parse(u))
                        }
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        startActivity(intent)
                        done()
                        return true
                    } catch (e: ActivityNotFoundException) {
                        Log.e(TAG, "kakao intent not found", e)
                    } catch (e: Exception) {
                        Log.e(TAG, "kakao intent failed", e)
                    }
                }
                return false
            }
        }

        wv.loadDataWithBaseURL(
            "https://www.vlue.kr/",
            html,
            "text/html",
            "UTF-8",
            null
        )
    }

    private fun fallbackToMainApp() {
        try {
            startActivity(
                Intent(this, MainActivity::class.java).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                    putExtra(VlueQuickBubbleOverlay.EXTRA_QUICK_ACTION, VlueQuickBubbleOverlay.ACTION_DCC)
                    putExtra("vlue_open_from_notification", true)
                }
            )
        } catch (_: Exception) {
        }
        done()
    }

    private fun done() {
        if (finished) return
        finished = true
        try {
            webView?.destroy()
        } catch (_: Exception) {
        }
        webView = null
        finish()
    }

    override fun onDestroy() {
        try {
            webView?.destroy()
        } catch (_: Exception) {
        }
        webView = null
        super.onDestroy()
    }

    companion object {
        private const val TAG = "DccKakaoShare"

        fun launch(context: Context) {
            val i = Intent(context, DccKakaoShareActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            }
            context.startActivity(i)
        }
    }
}
