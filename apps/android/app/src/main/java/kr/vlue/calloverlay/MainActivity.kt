package kr.vlue.calloverlay

import android.annotation.SuppressLint
import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.ContactsContract
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.util.ArrayDeque
import java.util.Locale
import org.json.JSONObject
import android.util.Log
import android.view.View
import android.view.WindowManager
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.ViewModelProvider
import kr.vlue.calloverlay.applock.AppLockStore
import kr.vlue.calloverlay.applock.PinLockController
import kr.vlue.calloverlay.family.FamilyPermissionHelper
import kr.vlue.calloverlay.family.FamilyProtectionPrefs
import kr.vlue.calloverlay.family.FamilyCareForegroundService
import kr.vlue.calloverlay.family.FamilyDangerousPermissionScanner
import kr.vlue.calloverlay.family.FamilyDeleteIntentHelper
import kr.vlue.calloverlay.family.FamilyRemoteAppScanner
import kr.vlue.calloverlay.family.FamilyRemoteSecurityGate
import kr.vlue.calloverlay.family.ScreenSecureHelper
import kr.vlue.calloverlay.family.VlueFamilyBridge
import kr.vlue.calloverlay.safetypatch.SafetyPatchLiveProbe
import android.view.ViewGroup

/**
 * VLUE 메인 WebView + 레터링 + 가족보호 + 앱 PIN 잠금
 */
class MainActivity : AppCompatActivity(), VlueFamilyBridge.FamilyBridgeHost {
    private data class VmapUtterance(val text: String, val id: String)

    private lateinit var webView: WebView
    private lateinit var mainRoot: FrameLayout
    private lateinit var pinLock: PinLockController
    private lateinit var rewardedAdViewModel: VlueRewardedAdViewModel
    private lateinit var nativeAdManager: VlueNativeAdManager
    private lateinit var bannerAdManager: VlueBannerAdManager

    /** AdMob 네이티브 쇼케이스용 — 띠배너 매니저 접근 */
    internal fun bannerAds(): VlueBannerAdManager = bannerAdManager
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingWebPermissionRequest: android.webkit.PermissionRequest? = null
    private var pendingWebGrantResources: Array<String>? = null
    /** PASS/포트원 본인인증 window.open 팝업 */
    private var certPopupDialog: AlertDialog? = null
    private var certPopupWebView: WebView? = null
    private var vmapOverlayPrompted = false
    private var vmapTts: TextToSpeech? = null
    private var vmapTtsReady = false
    private val vmapTtsQueue = ArrayDeque<VmapUtterance>()
    private var vmapTtsSpeaking = false
    private var vmapTtsEpoch = 0
    private var vmapActiveEngineId: String? = null
    private val vmapTtsHandler = android.os.Handler(android.os.Looper.getMainLooper())

    private val fileChooserLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val cb = filePathCallback
            filePathCallback = null
            if (cb == null) return@registerForActivityResult
            if (result.resultCode != RESULT_OK) {
                cb.onReceiveValue(null)
                return@registerForActivityResult
            }
            val data = result.data
            val uris: Array<Uri>? = when {
                data?.clipData != null -> {
                    val clip = data.clipData!!
                    Array(clip.itemCount) { i -> clip.getItemAt(i).uri }
                }
                data?.data != null -> arrayOf(data.data!!)
                else -> null
            }
            cb.onReceiveValue(uris)
        }

    private val webMediaPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { grants ->
            val req = pendingWebPermissionRequest
            val toGrant = pendingWebGrantResources
            pendingWebPermissionRequest = null
            pendingWebGrantResources = null
            if (req == null) return@registerForActivityResult
            val resources = toGrant ?: emptyArray()
            val wantsCam = resources.contains(android.webkit.PermissionRequest.RESOURCE_VIDEO_CAPTURE)
            val wantsMic = resources.contains(android.webkit.PermissionRequest.RESOURCE_AUDIO_CAPTURE)
            val camOk = !wantsCam ||
                LetteringPermissionHelper.hasCamera(this) ||
                grants[android.Manifest.permission.CAMERA] == true
            val micOk = !wantsMic ||
                LetteringPermissionHelper.hasMic(this) ||
                grants[android.Manifest.permission.RECORD_AUDIO] == true
            val allowed = resources.filter { resource ->
                when (resource) {
                    android.webkit.PermissionRequest.RESOURCE_VIDEO_CAPTURE -> camOk
                    android.webkit.PermissionRequest.RESOURCE_AUDIO_CAPTURE -> micOk
                    else -> true
                }
            }
            try {
                if (allowed.isNotEmpty()) {
                    req.grant(allowed.toTypedArray())
                } else {
                    req.deny()
                }
            } catch (e: Exception) {
                Log.e(TAG, "web permission grant failed", e)
                try {
                    req.deny()
                } catch (_: Exception) {
                }
            }
        }

    private val pushNotificationPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            Log.i(TAG, "POST_NOTIFICATIONS granted=$granted")
            if (granted) {
                kr.vlue.calloverlay.push.VlueFcmRegistrar.syncTokenAsync(this, "notif_permission")
            }
        }

    private fun ensurePushNotificationPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) ==
            android.content.pm.PackageManager.PERMISSION_GRANTED
        ) {
            return
        }
        pushNotificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        logIncomingIntent("onCreate", intent)
        rewardedAdViewModel = ViewModelProvider(this)[VlueRewardedAdViewModel::class.java]
        /* Application 에서도 초기화 — 누락 대비 MainActivity에서 재확인 */
        VlueCallOverlayApp.initMobileAds("MainActivity.onCreate")
        /* Big Push·통화 UI는 기기 방향 따름. 쇼케이스는 웹 CSS로 세로 프레임 유지 */
        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        /* Android 15+ edge-to-edge 기본값에서 WebView가 상태바 아래로 깔리면 헤더가 시계·배터리와 겹침 */
        WindowCompat.setDecorFitsSystemWindows(window, true)
        applyNotificationWakeFlags(intent)
        VlueAppUpdatePrompt.applyIntentExtras(intent, this)
        VlueBigPushTrace.bind(this)
        AppLockStore.init(this)
        PublicDirectoryPhoneCache.scheduleSyncIfStale(this)
        VlueSystemNotifier.ensureChannel(this)
        kr.vlue.calloverlay.family.FamilyProtectionNotificationHelper.ensureChannel(this)
        setContentView(R.layout.activity_main)
        mainRoot = findViewById(R.id.main_root)
        webView = findViewById(R.id.main_webview)
        nativeAdManager =
            VlueNativeAdManager(
                this,
                findViewById(R.id.native_ad_overlay),
                webView,
            )
        bannerAdManager = VlueBannerAdManager(this, mainRoot, webView)
        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.settings.setSupportZoom(false)
        webView.settings.builtInZoomControls = false
        webView.settings.displayZoomControls = false
        /* 지도·쇼케이스 웹 배포가 버전코드와 무관하게 바로 보이게 — 디스크 캐시의 옛 index 금지 */
        webView.settings.cacheMode = WebSettings.LOAD_NO_CACHE
        webView.settings.allowFileAccess = true
        webView.settings.allowContentAccess = true
        webView.settings.mediaPlaybackRequiresUserGesture = false
        webView.settings.setGeolocationEnabled(true)
        /* PASS·포트원 IMP.certification 이 window.open 사용 — 미설정 시 흰 화면 */
        webView.settings.javaScriptCanOpenWindowsAutomatically = true
        webView.settings.setSupportMultipleWindows(true)
        webView.settings.userAgentString =
            VlueLetteringConfig.withAndroidUserAgent(webView.settings.userAgentString.orEmpty())
        webView.addJavascriptInterface(MainJsBridge(this), LetteringJavascriptBridge.INTERFACE_NAME)
        webView.addJavascriptInterface(
            VlueFamilyBridge.NativeInterface(this),
            VlueFamilyBridge.INTERFACE_NAME
        )
        VlueFamilyBridge.attachWebView(webView)
        kr.vlue.calloverlay.push.VlueFcmTokenStore.attachWebView(webView)
        Thread {
            val token = kr.vlue.calloverlay.push.VlueFcmTokenStore.fetchTokenBlocking(this)
            if (token.isNotBlank()) {
                kr.vlue.calloverlay.push.VlueFcmRegistrar.syncTokenAsync(this, "app_start")
            }
        }.start()
        ensurePushNotificationPermission()

        pinLock = PinLockController(
            activity = this,
            root = mainRoot,
            onUnlockedForLaunch = {
                if (!FamilyRemoteSecurityGate.isBlocking()) {
                    webView.visibility = View.VISIBLE
                }
            },
            onNotifyWeb = { event, detail -> dispatchWebCustomEvent(event, detail) }
        )

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: android.webkit.WebResourceRequest?): Boolean {
                val url = request?.url?.toString().orEmpty()
                return handleSpecialUrl(url)
            }

            @Deprecated("Deprecated in Java")
            override fun shouldOverrideUrlLoading(view: WebView?, url: String?): Boolean {
                return handleSpecialUrl(url.orEmpty())
            }

            override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                super.onPageStarted(view, url, favicon)
                applyExternalPageStatusInset(url.orEmpty())
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                applyExternalPageStatusInset(url.orEmpty())
                injectStatusBarInsetCss()
                injectFamilyBridgeBootstrap()
                injectAppLockBridgeBootstrap()
                scanRemoteApps()
                scanDangerousApps()
                FamilyRemoteSecurityGate.restoreIfNeeded(this@MainActivity, remoteSecurityHost)
                handleFamilyInviteIntent(intent)
                handleLocationChatIntent(intent)
                handleRemoteSecurityDeepLink(intent)
                VlueAppUpdatePrompt.maybeShow(this@MainActivity)
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onCreateWindow(
                view: WebView?,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: android.os.Message?
            ): Boolean {
                return openCertPopupWindow(resultMsg)
            }

            override fun onCloseWindow(window: WebView?) {
                dismissCertPopup()
            }

            override fun onGeolocationPermissionsShowPrompt(
                origin: String?,
                callback: android.webkit.GeolocationPermissions.Callback?
            ) {
                val allow = LetteringPermissionHelper.hasLocation(this@MainActivity)
                callback?.invoke(origin, allow, false)
                if (!allow) {
                    android.app.AlertDialog.Builder(this@MainActivity)
                        .setTitle("위치 권한이 필요합니다")
                        .setMessage(
                            "가족 지도는 내 위치를 알아야 열립니다.\n\n" +
                                "1. 「허용」을 누릅니다.\n" +
                                "2. 위치 → 앱 사용 중에만 허용\n" +
                                "3. 그래도 안 되면 휴대폰 위치(GPS)를 켭니다."
                        )
                        .setPositiveButton("허용") { _, _ -> requestLocationPermission() }
                        .setNeutralButton("설정") { _, _ ->
                            LetteringPermissionHelper.openAppSettings(this@MainActivity)
                        }
                        .setNegativeButton("닫기", null)
                        .show()
                }
            }

            override fun onPermissionRequest(request: android.webkit.PermissionRequest?) {
                if (request == null) return
                runOnUiThread {
                    val grantable = mutableListOf<String>()
                    val need = mutableListOf<String>()
                    for (r in request.resources ?: emptyArray()) {
                        when (r) {
                            android.webkit.PermissionRequest.RESOURCE_VIDEO_CAPTURE -> {
                                grantable.add(r)
                                if (!LetteringPermissionHelper.hasCamera(this@MainActivity)) {
                                    need.add(android.Manifest.permission.CAMERA)
                                }
                            }
                            android.webkit.PermissionRequest.RESOURCE_AUDIO_CAPTURE -> {
                                grantable.add(r)
                                if (!LetteringPermissionHelper.hasMic(this@MainActivity)) {
                                    need.add(android.Manifest.permission.RECORD_AUDIO)
                                }
                            }
                            else -> grantable.add(r)
                        }
                    }
                    if (grantable.isEmpty()) {
                        request.deny()
                        return@runOnUiThread
                    }
                    if (need.isEmpty()) {
                        try {
                            request.grant(grantable.toTypedArray())
                        } catch (e: Exception) {
                            Log.e(TAG, "permission grant failed", e)
                            request.deny()
                        }
                        return@runOnUiThread
                    }
                    try {
                        pendingWebPermissionRequest?.deny()
                    } catch (_: Exception) {
                    }
                    pendingWebPermissionRequest = request
                    pendingWebGrantResources = grantable.toTypedArray()
                    webMediaPermissionLauncher.launch(need.distinct().toTypedArray())
                }
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                this@MainActivity.filePathCallback?.onReceiveValue(null)
                this@MainActivity.filePathCallback = filePathCallback
                return try {
                    val intent = fileChooserParams?.createIntent()
                        ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                            addCategory(Intent.CATEGORY_OPENABLE)
                            type = "image/*"
                            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                        }
                    fileChooserLauncher.launch(intent)
                    true
                } catch (e: Exception) {
                    Log.e(TAG, "file chooser failed", e)
                    this@MainActivity.filePathCallback?.onReceiveValue(null)
                    this@MainActivity.filePathCallback = null
                    Toast.makeText(this@MainActivity, "사진 선택 창을 열 수 없습니다.", Toast.LENGTH_SHORT).show()
                    false
                }
            }
        }

        onBackPressedDispatcher.addCallback(
            this,
            object : androidx.activity.OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    if (!::webView.isInitialized) {
                        moveTaskToBack(true)
                        return
                    }
                    // 1) SPA 내부 뒤로가기 우선 (시트·페이지 스택)
                    webView.evaluateJavascript(
                        """
                        (function(){
                          try{
                            if(window.VlueAndroidBack&&typeof window.VlueAndroidBack==='function'){
                              return window.VlueAndroidBack()?'1':'0';
                            }
                          }catch(e){}
                          return '0';
                        })();
                        """.trimIndent()
                    ) { result ->
                        val handled = result?.trim('"', ' ') == "1"
                        if (handled) return@evaluateJavascript
                        // 2) intent:// 실패 등 WebView 히스토리(에러 페이지)만 되돌림
                        if (webView.canGoBack()) {
                            webView.goBack()
                            return@evaluateJavascript
                        }
                        // 3) 홈에서는 앱 종료가 아니라 백그라운드
                        moveTaskToBack(true)
                    }
                }
            }
        )

        // PIN 게이트가 필요하면 WebView는 아래에서 로드하되 오버레이로 가림
        if (pinLock.shouldBlockLaunch() || AppLockStore.requiresIdentityReset()) {
            webView.visibility = View.INVISIBLE
            pinLock.showLaunchGateIfNeeded()
        } else {
            webView.visibility = View.VISIBLE
        }

        clearWebCacheIfVersionBumped()
        webView.loadUrl(VlueLetteringConfig.appShellUrl)

        try {
            LetteringIntegration.onMainActivityReady(this)
        } catch (e: Exception) {
            Log.e(TAG, "lettering init failed", e)
        }

        if (!LetteringPermissionHelper.hasPhonePermissions(this)) {
            requestLetteringOsPermissionsDirect()
        } else if (!FamilyPermissionHelper.allGranted(this)) {
            requestFamilyProtectionPermissions()
        }

        if (intent.getBooleanExtra(EXTRA_REQUEST_PERMISSIONS, false)) {
            requestLetteringOsPermissionsDirect()
        }
        if (intent.getBooleanExtra(EXTRA_OPEN_APP_SETTINGS, false)) {
            LetteringPermissionHelper.openAppSettings(this)
        }
        if (intent.getBooleanExtra(EXTRA_REQUEST_DIALER_ROLE, false)) {
            promptDefaultDialerIfNeeded()
        }
        if (intent.hasExtra(EXTRA_OPEN_CERT)) {
            val json = intent.getStringExtra(EXTRA_OPEN_CERT).orEmpty()
            webView.loadUrl(
                VlueLetteringConfig.appUrl(
                    "mypage?letteringCert=" + java.net.URLEncoder.encode(json, "UTF-8")
                )
            )
        }
        handleMemoShareIntent(intent)
        handleLocationChatIntent(intent)
        handleRemoteSecurityDeepLink(intent)
        handleVmapRestoreIntent(intent)
        handleVmapInviteDeepLink(intent)
        handleQuickActionIntent(intent)
    }

    override fun onNewIntent(intent: Intent?) {
        super.onNewIntent(intent)
        if (intent != null) {
            setIntent(intent)
            applyNotificationWakeFlags(intent)
            handleMemoShareIntent(intent)
            handleFamilyInviteIntent(intent)
            handleLocationChatIntent(intent)
            handleRemoteSecurityDeepLink(intent)
            handleVmapRestoreIntent(intent)
            handleVmapInviteDeepLink(intent)
            handleQuickActionIntent(intent)
            VlueAppUpdatePrompt.applyIntentExtras(intent, this)
            VlueAppUpdatePrompt.maybeShow(this)
        }
    }

    /** 동일 Intent 로 초대 URL을 반복 load 하지 않기 위한 가드 */
    private var lastHandledVmapInviteToken: String = ""

    private fun logIncomingIntent(tag: String, intent: Intent?) {
        if (intent == null) {
            Log.i(TAG, "$tag intent=null")
            return
        }
        val data = intent.data
        Log.i(
            TAG,
            "$tag action=${intent.action} data=$data " +
                "scheme=${data?.scheme} host=${data?.host} path=${data?.path} " +
                "query=${data?.query} extrasKeys=${intent.extras?.keySet()?.joinToString()}"
        )
    }

    /**
     * 카카오/커스텀 스킴 V-Map 초대 → WebView /app?vmapInvite=…
     * 지원: vlue://vmap|invite , https://…/app|/invite/vmap , kakao*://kakaolink
     */
    private fun handleVmapInviteDeepLink(intent: Intent?) {
        logIncomingIntent("vmapInvite", intent)
        if (intent == null || !::webView.isInitialized) {
            Log.w(TAG, "vmapInvite skip: intentNull=${intent == null} webViewReady=${::webView.isInitialized}")
            return
        }
        var token = ""
        var roomId = ""
        val data = intent.data
        if (data != null) {
            val scheme = data.scheme?.lowercase().orEmpty()
            val host = data.host?.lowercase().orEmpty()
            val path = data.path.orEmpty()
            token = data.getQueryParameter("inviteToken")
                ?.trim()
                .orEmpty()
                .ifBlank { data.getQueryParameter("vmapInvite")?.trim().orEmpty() }
            roomId = data.getQueryParameter("roomId")?.trim().orEmpty()
            /* 카카오 실행 파라미터가 fragment 또는 중첩 쿼리로 올 때 */
            if (token.isEmpty()) {
                val raw = data.toString()
                val m =
                    Regex("[?&](?:inviteToken|vmapInvite)=([^&#]+)", RegexOption.IGNORE_CASE)
                        .find(raw)
                if (m != null) {
                    token = Uri.decode(m.groupValues[1]).trim()
                }
            }
            if (token.isEmpty() && scheme == "vlue" && (host == "vmap" || host == "invite")) {
                val pathToken = data.lastPathSegment?.trim().orEmpty()
                if (pathToken.isNotEmpty() && pathToken != "vmap" && pathToken != "invite") {
                    token = pathToken
                }
            }
            if (token.isEmpty() && path.contains("invite")) {
                token = data.getQueryParameter("vmapInvite")?.trim().orEmpty()
            }
            Log.i(TAG, "vmapInvite parsed scheme=$scheme host=$host tokenLen=${token.length} roomId=$roomId")
        }
        if (token.isEmpty()) {
            token = intent.getStringExtra("inviteToken")?.trim().orEmpty()
                .ifBlank { intent.getStringExtra("vmapInvite")?.trim().orEmpty() }
        }
        if (token.isEmpty()) {
            Log.w(TAG, "vmapInvite: no token in intent — ignore")
            return
        }
        if (token == lastHandledVmapInviteToken) {
            Log.i(TAG, "vmapInvite: duplicate token ignored")
            return
        }
        lastHandledVmapInviteToken = token
        val enc = java.net.URLEncoder.encode(token, "UTF-8")
        val target = "${VlueLetteringConfig.appShellUrl}?vmapInvite=$enc"
        Log.i(TAG, "vmap invite deep link → $target roomId=$roomId")
        webView.post {
            try {
                webView.loadUrl(target)
            } catch (e: Exception) {
                Log.e(TAG, "vmap invite load failed", e)
            }
        }
        webView.postDelayed({
            try {
                val safeToken = org.json.JSONObject.quote(token)
                webView.evaluateJavascript(
                    """
                    (function(){
                      try{
                        window.dispatchEvent(new CustomEvent('vlue-vmap-invite-deep-link',{
                          detail:{ inviteToken:$safeToken }
                        }));
                      }catch(e){}
                    })();
                    """.trimIndent(),
                    null
                )
            } catch (_: Exception) {
            }
        }, 500)
    }

    private fun handleVmapRestoreIntent(intent: Intent?) {
        if (intent?.getBooleanExtra("vlue_restore_vmap", false) != true) return
        VmapMiniOverlay.hide(this)
        if (!::webView.isInitialized) return
        webView.postDelayed({
            try {
                webView.evaluateJavascript(
                    "(function(){try{window.dispatchEvent(new CustomEvent('vlue-restore-vmap'));}catch(e){}})();",
                    null
                )
            } catch (_: Exception) {
            }
        }, 350)
    }

    /** 플로팅/상태알림바 퀵액션 → WebView 이벤트 */
    private fun handleQuickActionIntent(intent: Intent?) {
        val action = intent?.getStringExtra(kr.vlue.calloverlay.quick.VlueQuickBubbleOverlay.EXTRA_QUICK_ACTION)
            ?.trim()
            .orEmpty()
        if (action.isEmpty()) return
        intent?.removeExtra(kr.vlue.calloverlay.quick.VlueQuickBubbleOverlay.EXTRA_QUICK_ACTION)
        if (!::webView.isInitialized) return
        val safe = org.json.JSONObject.quote(action)
        webView.postDelayed({
            try {
                webView.evaluateJavascript(
                    """
                    (function(){
                      try{
                        var a=$safe;
                        if(a==='home'){
                          window.dispatchEvent(new CustomEvent('vlue-open-home'));
                          if(typeof window.__vlueGoHome==='function') window.__vlueGoHome();
                        }else if(a==='dcc'){
                          /* DCC공유 = 마이페이지 카톡보내기와 동일 (설정 화면 아님) */
                          window.dispatchEvent(new Event('vlue-open-dcc-kakao-share'));
                        }else if(a==='family'){
                          window.dispatchEvent(new CustomEvent('vlue-open-location',{detail:{mode:'family'}}));
                        }else if(a==='safety_patch'||a==='today_fetch'){
                          window.dispatchEvent(new CustomEvent('vlue-open-home'));
                          window.dispatchEvent(new Event('vlue-open-safety-patch'));
                        }
                        window.dispatchEvent(new CustomEvent('vlue-quick-action',{detail:{action:a}}));
                      }catch(e){}
                    })();
                    """.trimIndent(),
                    null
                )
            } catch (_: Exception) {
            }
        }, 400)
    }

    private fun clearWebCacheIfVersionBumped() {
        val prefs = getSharedPreferences("vlue_web_shell", MODE_PRIVATE)
        val last = prefs.getInt("web_cache_version", -1)
        val lastRev = prefs.getInt("web_content_rev", 0)
        val current = BuildConfig.VERSION_CODE
        /* 5 = 안심패치 실시간 배터리. 같은 versionCode 재설치에서도 옛 웹 캐시를 버린다. */
        val contentRev = 5
        if (last == current && lastRev == contentRev) return
        webView.clearCache(true)
        prefs.edit()
            .putInt("web_cache_version", current)
            .putInt("web_content_rev", contentRev)
            .apply()
        Log.i(TAG, "webview cache cleared for version $current rev $contentRev (was $last/$lastRev)")
    }

    private fun applyNotificationWakeFlags(intent: Intent?) {
        if (intent?.getBooleanExtra("vlue_open_from_notification", false) != true) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        }
        window?.addFlags(
            WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
                WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
        )
    }

    private fun handleFamilyInviteIntent(intent: Intent?) {
        if (intent == null) return
        val linkId = intent.getStringExtra("vlue_family_link_id")?.trim().orEmpty()
        if (linkId.isEmpty()) return
        val action = intent.getStringExtra("vlue_family_invite_action")?.trim().orEmpty().ifBlank { "open" }
        if (!::webView.isInitialized) return
        val safeLink = org.json.JSONObject.quote(linkId)
        val safeAction = org.json.JSONObject.quote(action)
        webView.post {
            webView.evaluateJavascript(
                """
                (function(){
                  try{
                    window.dispatchEvent(new CustomEvent('vlue-family-invite-deep-link',{
                      detail:{ linkId:$safeLink, action:$safeAction }
                    }));
                  }catch(e){}
                })();
                """.trimIndent(),
                null
            )
        }
    }

    private fun handleLocationChatIntent(intent: Intent?) {
        if (intent == null) return
        var type = intent.getStringExtra("vlue_location_chat_type")?.trim().orEmpty()
        var mode = intent.getStringExtra("vlue_location_chat_mode")?.trim().orEmpty()
        var roomId = intent.getStringExtra("vlue_location_chat_room_id")?.trim().orEmpty()
        /* FCM notification+data 클릭 시 OS가 data 키를 extras로 전달 */
        if (type.isEmpty()) {
            type = intent.getStringExtra("type")?.trim().orEmpty()
        }
        if (mode.isEmpty()) {
            mode = intent.getStringExtra("mode")?.trim().orEmpty()
        }
        if (roomId.isEmpty()) {
            roomId = intent.getStringExtra("roomId")?.trim().orEmpty()
        }
        val isVmap = type == "vlue-vmap-message" || mode == "vmap"
        val isFamily = type == "vlue-family-location-message" || mode == "family"
        if (!isVmap && !isFamily) return
        if (!::webView.isInitialized) return
        val safeMode = org.json.JSONObject.quote(if (isFamily) "family" else "vmap")
        val safeRoom = org.json.JSONObject.quote(roomId)
        val join = isVmap && roomId.isNotEmpty()
        webView.postDelayed({
            try {
                webView.evaluateJavascript(
                    """
                    (function(){
                      try{
                        window.dispatchEvent(new CustomEvent('vlue-open-location',{
                          detail:{ mode:$safeMode, roomId:$safeRoom, join:$join, expandChat:true }
                        }));
                      }catch(e){}
                    })();
                    """.trimIndent(),
                    null
                )
            } catch (_: Exception) {
            }
        }, 450)
    }

    /** 원격 보안 1·2차 푸시 → V-MAP 마지막 확인 위치 */
    private fun handleRemoteSecurityDeepLink(intent: Intent?) {
        if (intent == null || !::webView.isInitialized) return
        val openLocation = intent.getStringExtra("openLocation")?.trim().orEmpty()
        val lastKnown = intent.getStringExtra("lastKnownLocation")?.trim().orEmpty()
        val kind = intent.getStringExtra("kind")?.trim().orEmpty()
        val focusUserId =
            intent.getStringExtra("focusUserId")?.trim().orEmpty()
                .ifBlank { intent.getStringExtra("wardUserId")?.trim().orEmpty() }
        val mode = intent.getStringExtra("mode")?.trim().orEmpty().ifBlank { "family" }
        val isRemotePush =
            kind.startsWith("remote_security") ||
                openLocation == "1" ||
                lastKnown == "1"
        if (!isRemotePush || focusUserId.isBlank()) return
        val safeMode = org.json.JSONObject.quote(mode)
        val safeFocus = org.json.JSONObject.quote(focusUserId)
        webView.postDelayed({
            try {
                webView.evaluateJavascript(
                    """
                    (function(){
                      try{
                        window.dispatchEvent(new CustomEvent('vlue-open-location',{
                          detail:{
                            mode:$safeMode,
                            focusUserId:$safeFocus,
                            lastKnownLocation:true,
                            expandChat:false
                          }
                        }));
                      }catch(e){}
                    })();
                    """.trimIndent(),
                    null
                )
            } catch (_: Exception) {
            }
        }, 500)
    }

    override fun onStart() {
        super.onStart()
        // 원격 감지 차단: 진입·터치 무반응 (본인 단말 묵음 — 토스트/알림 없음)
        if (FamilyProtectionPrefs.isRemoteBlockActive(this) || FamilyRemoteSecurityGate.isBlocking()) {
            FamilyRemoteSecurityGate.restoreIfNeeded(this, remoteSecurityHost)
            return
        }
        if (::pinLock.isInitialized) {
            if (pinLock.shouldBlockLaunch() || AppLockStore.requiresIdentityReset()) {
                webView.visibility = View.INVISIBLE
                pinLock.showLaunchGateIfNeeded()
            } else {
                VlueAppUpdatePrompt.maybeShow(this)
            }
        } else {
            VlueAppUpdatePrompt.maybeShow(this)
        }
    }

    override fun onStop() {
        // 앱 잠금 ON: 백그라운드 후 재진입 시 다시 PIN
        if (::pinLock.isInitialized && AppLockStore.isAppLockEnabled()) {
            pinLock.clearSession()
        }
        super.onStop()
    }

    /**
     * 포트원/이니시스/PASS 본인인증용 window.open → 다이얼로그 WebView.
     * 미구현이면 about:blank 흰 화면만 남음.
     */
    @SuppressLint("SetJavaScriptEnabled")
    private fun openCertPopupWindow(resultMsg: android.os.Message?): Boolean {
        if (resultMsg == null) return false
        dismissCertPopup()
        val popup = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.javaScriptCanOpenWindowsAutomatically = true
            settings.setSupportMultipleWindows(true)
            settings.userAgentString = webView.settings.userAgentString
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(
                    view: WebView?,
                    request: android.webkit.WebResourceRequest?
                ): Boolean {
                    val url = request?.url?.toString().orEmpty()
                    if (isAppShellReturnUrl(url)) {
                        webView.loadUrl(url)
                        dismissCertPopup()
                        return true
                    }
                    return handleSpecialUrl(url)
                }

                @Deprecated("Deprecated in Java")
                override fun shouldOverrideUrlLoading(view: WebView?, url: String?): Boolean {
                    val u = url.orEmpty()
                    if (isAppShellReturnUrl(u)) {
                        webView.loadUrl(u)
                        dismissCertPopup()
                        return true
                    }
                    return handleSpecialUrl(u)
                }
            }
            webChromeClient = object : WebChromeClient() {
                override fun onCloseWindow(window: WebView?) {
                    dismissCertPopup()
                }
            }
        }
        certPopupWebView = popup
        val container = FrameLayout(this).apply {
            addView(
                popup,
                FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT
                )
            )
        }
        certPopupDialog = AlertDialog.Builder(this)
            .setView(container)
            .setNegativeButton("닫기") { _, _ -> dismissCertPopup() }
            .setOnDismissListener { cleanupCertPopupViews() }
            .create()
            .also { dialog ->
                dialog.setCanceledOnTouchOutside(false)
                dialog.show()
                dialog.window?.setLayout(
                    (resources.displayMetrics.widthPixels * 0.96f).toInt(),
                    (resources.displayMetrics.heightPixels * 0.88f).toInt()
                )
            }
        val transport = resultMsg.obj as? WebView.WebViewTransport ?: return false
        transport.webView = popup
        resultMsg.sendToTarget()
        return true
    }

    private fun isVlueHostUrl(url: String): Boolean {
        return try {
            val host = Uri.parse(url).host?.lowercase().orEmpty()
            host == "www.vlue.kr" || host == "vlue.kr" || host.endsWith(".vlue.kr") ||
                host == "localhost" || host == "127.0.0.1" || host.endsWith(".up.railway.app")
        } catch (_: Exception) {
            true
        }
    }

    /**
     * targetSdk 35+ 는 edge-to-edge 강제라 setDecorFitsSystemWindows(true)가 무시된다.
     * VLUE 페이지는 CSS safe-area로 처리하지만, 외부 PG 페이지(KPN 등)는 그렇지 않아 상태바와 겹친다.
     */
    private fun applyExternalPageStatusInset(url: String) {
        if (url.isBlank() || url.startsWith("about:")) return
        val lp = webView.layoutParams as? ViewGroup.MarginLayoutParams ?: return
        val top = if (isVlueHostUrl(url)) {
            0
        } else {
            ViewCompat.getRootWindowInsets(mainRoot)
                ?.getInsets(WindowInsetsCompat.Type.statusBars())?.top ?: 0
        }
        if (lp.topMargin != top) {
            lp.topMargin = top
            webView.layoutParams = lp
        }
    }

    private fun isAppShellReturnUrl(url: String): Boolean {
        if (url.isBlank()) return false
        return try {
            val uri = Uri.parse(url)
            val host = uri.host?.lowercase().orEmpty()
            val path = uri.path.orEmpty()
            val isVlue =
                host == "www.vlue.kr" || host == "vlue.kr" || host.endsWith(".vlue.kr") ||
                    host == "localhost" || host == "127.0.0.1"
            isVlue && (path == "/app" || path.startsWith("/app/"))
        } catch (_: Exception) {
            false
        }
    }

    private fun dismissCertPopup() {
        try {
            certPopupDialog?.dismiss()
        } catch (_: Exception) {
        }
        cleanupCertPopupViews()
    }

    private fun cleanupCertPopupViews() {
        try {
            certPopupWebView?.destroy()
        } catch (_: Exception) {
        }
        certPopupWebView = null
        certPopupDialog = null
    }

    /** intent:// · PASS · kakaolink · tel 등 커스텀 스킴 → 외부 앱 */
    private fun isKakaoRelatedUrl(url: String): Boolean {
        val lower = url.lowercase()
        return lower.startsWith("kakaotalk:") ||
            lower.startsWith("kakaolink:") ||
            lower.startsWith("kakao") ||
            lower.contains("package=com.kakao.talk") ||
            lower.contains("scheme=kakaotalk")
    }

    /** 카톡 전용: friend/search 등 폐기된 딥링크 → launch / 런처로 폴백 */
    private fun openKakaoTalkApp(): Boolean {
        val candidates = listOf(
            Intent(Intent.ACTION_VIEW, Uri.parse("kakaotalk://launch")).setPackage("com.kakao.talk"),
            packageManager.getLaunchIntentForPackage("com.kakao.talk"),
            Intent(Intent.ACTION_MAIN).apply {
                addCategory(Intent.CATEGORY_LAUNCHER)
                setPackage("com.kakao.talk")
            }
        )
        for (raw in candidates) {
            if (raw == null) continue
            try {
                raw.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(raw)
                return true
            } catch (_: Exception) {
                /* try next */
            }
        }
        return false
    }

    private fun openExternalUrlInternal(u: String) {
        val lower = u.lowercase()
        // 폐기된 친구검색 딥링크는 바로 카톡 앱 실행
        if (lower.contains("friend/search") || lower.contains("kakaotalk://friend")) {
            if (openKakaoTalkApp()) return
            throw IllegalStateException("KakaoTalk not installed")
        }

        val intent = when {
            lower.startsWith("intent:") ->
                Intent.parseUri(u, Intent.URI_INTENT_SCHEME)
            else -> {
                val view = Intent(Intent.ACTION_VIEW, Uri.parse(u))
                val host = Uri.parse(u).host?.lowercase().orEmpty()
                when {
                    lower.startsWith("kakaotalk:") ||
                        (lower.startsWith("kakao") && !host.contains("kakao.com") &&
                            !lower.startsWith("kakaonavi") && !lower.startsWith("kakaomap")) ->
                        view.setPackage("com.kakao.talk")
                    lower.startsWith("kakaonavi:") || lower.startsWith("kakaonavi-sdk:") ->
                        view.setPackage("com.locnall.KimGiSa")
                    lower.startsWith("kakaomap:") ->
                        view.setPackage("net.daum.android.map")
                    lower.startsWith("tmap:") ->
                        view.setPackage("com.skt.tmap.ku")
                    lower.startsWith("nmap:") ->
                        view.setPackage("com.nhn.android.nmap")
                    lower.startsWith("google.navigation:") ->
                        view.setPackage("com.google.android.apps.maps")
                    lower.startsWith("instagram:") ||
                        host.contains("instagram.com") || host.contains("instagr.am") ->
                        view.setPackage("com.instagram.android")
                    lower.startsWith("vnd.youtube:") ||
                        host.contains("youtube.com") || host.contains("youtu.be") ->
                        view.setPackage("com.google.android.youtube")
                }
                view
            }
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            startActivity(intent)
        } catch (_: Exception) {
            intent.`package` = null
            val fallback = intent.getStringExtra("browser_fallback_url")
            try {
                if (!fallback.isNullOrBlank()) {
                    startActivity(
                        Intent(Intent.ACTION_VIEW, Uri.parse(fallback))
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    )
                } else if (isKakaoRelatedUrl(u) && openKakaoTalkApp()) {
                    return
                } else {
                    startActivity(intent)
                }
            } catch (e2: Exception) {
                if (isKakaoRelatedUrl(u) && openKakaoTalkApp()) return
                throw e2
            }
        }
    }

    private fun handleSpecialUrl(url: String): Boolean {
        if (url.isBlank()) return false
        val lower = url.lowercase()
        if (lower.startsWith("http://") || lower.startsWith("https://") || lower.startsWith("about:") ||
            lower.startsWith("data:") || lower.startsWith("blob:")
        ) {
            return false
        }
        return try {
            when {
                lower.startsWith("intent:") -> {
                    val intent = Intent.parseUri(url, Intent.URI_INTENT_SCHEME)
                    try {
                        startActivity(intent)
                    } catch (_: Exception) {
                        val fallback = intent.getStringExtra("browser_fallback_url")
                        val pkg = intent.`package`
                        when {
                            !fallback.isNullOrBlank() -> {
                                (certPopupWebView ?: webView).loadUrl(fallback)
                            }
                            !pkg.isNullOrBlank() -> {
                                startActivity(
                                    Intent(
                                        Intent.ACTION_VIEW,
                                        Uri.parse("market://details?id=$pkg")
                                    )
                                )
                            }
                            else -> Toast.makeText(this, "연결할 앱을 찾을 수 없습니다.", Toast.LENGTH_SHORT).show()
                        }
                    }
                    true
                }
                lower.startsWith("kakaolink:") || lower.startsWith("kakao") ||
                    lower.startsWith("kakaonavi:") || lower.startsWith("kakaonavi-sdk:") ||
                    lower.startsWith("kakaomap:") || lower.startsWith("tmap:") ||
                    lower.startsWith("nmap:") || lower.startsWith("google.navigation:") ||
                    lower.startsWith("instagram:") || lower.startsWith("vnd.youtube:") ||
                    lower.startsWith("tel:") || lower.startsWith("sms:") ||
                    lower.startsWith("mailto:") || lower.startsWith("market:") ||
                    lower.startsWith("ispmobile:") || lower.startsWith("tauthlink:") ||
                    lower.startsWith("kftc-bankpay:") || lower.startsWith("supertoss:") ||
                    lower.startsWith("cloudpay:") || lower.startsWith("nhappocardcert:") ||
                    lower.startsWith("lid:") || lower.startsWith("niceiphonecert:") ||
                    lower.startsWith("samsungpass:") || lower.startsWith("mbmobilebank:") -> {
                    // 실패해도 WebView에 커스텀 스킴을 넘기지 않음 (ERR_UNKNOWN_URL_SCHEME 방지)
                    try {
                        if (lower.contains("friend/search") || lower.contains("kakaotalk://friend")) {
                            if (!openKakaoTalkApp()) {
                                Toast.makeText(this, "카카오톡을 열 수 없습니다.", Toast.LENGTH_SHORT).show()
                            }
                        } else {
                            startActivity(
                                Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            )
                        }
                    } catch (e: Exception) {
                        Log.e(TAG, "special url startActivity failed: $url", e)
                        if (isKakaoRelatedUrl(url) && openKakaoTalkApp()) {
                            /* ok */
                        } else {
                            Toast.makeText(this, "연결할 앱을 찾을 수 없습니다.", Toast.LENGTH_SHORT).show()
                        }
                    }
                    true
                }
                else -> {
                    try {
                        startActivity(
                            Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        )
                        true
                    } catch (_: Exception) {
                        // 알 수 없는 스킴: WebView 로드 시도 시 에러 페이지만 나오므로 소비
                        Toast.makeText(this, "연결할 앱을 찾을 수 없습니다.", Toast.LENGTH_SHORT).show()
                        true
                    }
                }
            }
        } catch (e: Exception) {
            Log.e(TAG, "special url failed: $url", e)
            Toast.makeText(this, "연결할 앱을 찾을 수 없습니다.", Toast.LENGTH_SHORT).show()
            true
        }
    }

    private fun handleMemoShareIntent(inIntent: Intent) {
        if (inIntent.action != Intent.ACTION_SEND) return
        var text = inIntent.getStringExtra(Intent.EXTRA_TEXT).orEmpty()
        val subject = inIntent.getStringExtra(Intent.EXTRA_SUBJECT).orEmpty()
        val stream: Uri? = inIntent.getParcelableExtra(Intent.EXTRA_STREAM)
        if (text.isBlank() && subject.isNotBlank()) text = subject
        if (text.isBlank() && stream != null) text = stream.toString()
        if (text.isBlank()) return
        val source = inIntent.`package`?.let { pkg ->
            when {
                pkg.contains("chrome") -> "Chrome"
                pkg.contains("kakao") -> "KakaoTalk"
                pkg.contains("instagram") -> "Instagram"
                pkg.contains("youtube") -> "YouTube"
                else -> pkg
            }
        } ?: "Android"
        val payload = JSONObject()
        payload.put("text", text)
        payload.put("sourceApp", source)
        if (stream != null) payload.put("imageUrl", stream.toString())
        val quoted = JSONObject.quote(payload.toString())
        val script = "(function(){try{sessionStorage.setItem('vlue_pending_memo_share',$quoted);}catch(e){}})();"
        if (::webView.isInitialized) {
            webView.post { webView.evaluateJavascript(script, null) }
        }
    }

    fun warmVmapTts() {
        if (vmapTts != null) return
        vmapTts = TextToSpeech(applicationContext) { status ->
            vmapTtsReady = status == TextToSpeech.SUCCESS
            if (!vmapTtsReady) return@TextToSpeech
            val engine = vmapTts ?: return@TextToSpeech
            engine.language = Locale.KOREAN
            engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) {}

                override fun onDone(utteranceId: String?) {
                    finishVmapUtterance(utteranceId)
                }

                @Deprecated("Deprecated in Java")
                override fun onError(utteranceId: String?) {
                    finishVmapUtterance(utteranceId)
                }

                override fun onError(utteranceId: String?, errorCode: Int) {
                    finishVmapUtterance(utteranceId)
                }
            })
            runOnUiThread { pumpVmapTts() }
        }
    }

    /**
     * 한 문장만 엔진에 넣고, onDone/onError 이후에 다음 문장으로 넘긴다.
     * QUEUE_ADD 로 여러 문장을 한꺼번에 넣으면 멘트가 겹친다.
     */
    fun speakVmapTts(text: String, flush: Boolean, utteranceId: String = "") {
        val phrase = text.trim()
        runOnUiThread {
            if (flush) {
                vmapTtsEpoch += 1
                vmapTtsQueue.clear()
                vmapTtsSpeaking = false
                vmapActiveEngineId = null
                vmapTtsHandler.removeCallbacksAndMessages(null)
                try {
                    vmapTts?.stop()
                } catch (_: Exception) {
                }
            }
            if (phrase.isEmpty()) return@runOnUiThread
            val id = utteranceId.ifBlank { "auto-${System.nanoTime()}" }
            vmapTtsQueue.addLast(VmapUtterance(phrase, id))
            if (vmapTts == null) warmVmapTts()
            pumpVmapTts()
        }
    }

    private fun pumpVmapTts() {
        if (vmapTtsSpeaking) return
        val engine = vmapTts
        if (engine == null || !vmapTtsReady) return
        val next = vmapTtsQueue.pollFirst() ?: return
        vmapTtsSpeaking = true
        val engineId = "vmap-${vmapTtsEpoch}:${next.id}"
        vmapActiveEngineId = engineId
        val result = try {
            engine.speak(next.text, TextToSpeech.QUEUE_FLUSH, null, engineId)
        } catch (_: Exception) {
            TextToSpeech.ERROR
        }
        val holdMs = (2400L + next.text.length * 340L).coerceAtMost(20000L)
        vmapTtsHandler.postDelayed({ finishVmapUtterance(engineId) }, holdMs)
        if (result == TextToSpeech.ERROR) finishVmapUtterance(engineId)
    }

    private fun finishVmapUtterance(engineId: String?) {
        runOnUiThread {
            val raw = engineId.orEmpty()
            if (raw.isEmpty() || raw != vmapActiveEngineId) return@runOnUiThread
            val epoch = raw.removePrefix("vmap-").substringBefore(":").toIntOrNull()
            if (epoch == null || epoch != vmapTtsEpoch) return@runOnUiThread
            vmapTtsHandler.removeCallbacksAndMessages(null)
            vmapActiveEngineId = null
            vmapTtsSpeaking = false
            notifyVmapTtsDone(raw.substringAfter(":", ""))
            pumpVmapTts()
        }
    }

    private fun notifyVmapTtsDone(clientId: String) {
        if (clientId.isBlank()) return
        dispatchWebCustomEvent("vlue-vmap-tts-done", """{"id":${JSONObject.quote(clientId)}}""")
    }

    override fun onPause() {
        super.onPause()
        if (VmapNavOverlayService.sessionLive) {
            VmapNavOverlayService.hold(this)
        }
        dispatchWebCustomEvent("vlue-app-background", """{"reason":"pause"}""")
    }

    override fun onResume() {
        super.onResume()
        VmapNavOverlayService.release(this)
        /* 앱 복귀 시 통화 감지 자동 무장 + FGS 재동기화 */
        LetteringIntegration.ensureLetteringArmedIfReady(this)
        LetteringCallMonitorService.syncWithPrefs(this)
        val status = LetteringPermissionHelper.statusJson(this)
        dispatchWebCustomEvent("vlue-app-foreground", """{"reason":"resume","letteringStatus":$status}""")
        VlueFamilyBridge.attachWebView(webView)
        if (FamilyPermissionHelper.allGranted(this)) {
            scanRemoteApps()
            scanDangerousApps()
        }
        /* 통화 중 아닌 상태에서 TYPE_APPLICATION_OVERLAY addView 실험 — UI 변경 없음 */
        window.decorView.postDelayed({
            if (!isFinishing) {
                kr.vlue.calloverlay.diagnostics.NormalOverlayProbe.scheduleIfEligible(this)
            }
        }, 2500L)
    }

    override fun onDestroy() {
        try {
            FamilyRemoteSecurityGate.onAppForceStopping(this)
        } catch (_: Exception) {
            /* ignore */
        }
        VlueFamilyBridge.detachWebView()
        if (::nativeAdManager.isInitialized) nativeAdManager.destroy()
        if (::bannerAdManager.isInitialized) bannerAdManager.destroy()
        vmapTtsEpoch += 1
        vmapTtsQueue.clear()
        vmapTtsSpeaking = false
        vmapActiveEngineId = null
        vmapTtsHandler.removeCallbacksAndMessages(null)
        try {
            vmapTts?.stop()
            vmapTts?.shutdown()
        } catch (_: Exception) {
        }
        vmapTts = null
        vmapTtsReady = false
        super.onDestroy()
    }

    override fun runOnUi(block: () -> Unit) {
        runOnUiThread(block)
    }

    override fun appContext(): Context = applicationContext

    override fun openNotificationAccessSettings() {
        try {
            startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
        } catch (e: Exception) {
            Toast.makeText(this, "설정에서 알림 접근 권한을 허용해 주세요.", Toast.LENGTH_LONG).show()
        }
    }

    override fun setSensitiveScreenSecure(enabled: Boolean) {
        ScreenSecureHelper.setEnabled(this, enabled)
    }

    override fun scanRemoteApps() {
        if (!FamilyPermissionHelper.allGranted(this)) return
        val found = FamilyRemoteAppScanner.scanInstalled(this)
        FamilyRemoteSecurityGate.onRemotePackagesFound(this, found, remoteSecurityHost)
        val reported = FamilyProtectionPrefs.loadReportedPackages(this).toMutableSet()
        var changed = false
        for (pkg in found) {
            if (!reported.contains(pkg)) {
                reported.add(pkg)
                changed = true
                VlueFamilyBridge.dispatchRemoteAppDetected(pkg)
            }
        }
        if (changed) FamilyProtectionPrefs.saveReportedPackages(this, reported)
    }

    private val remoteSecurityHost = object : FamilyRemoteSecurityGate.Host {
        override fun runOnUi(block: () -> Unit) {
            runOnUiThread(block)
        }

        override fun rootContentView(): ViewGroup? =
            if (::mainRoot.isInitialized) mainRoot else null

        override fun hideWebContentSilently() {
            if (::webView.isInitialized) webView.visibility = View.INVISIBLE
        }

        override fun revealWebContent() {
            if (::webView.isInitialized && !FamilyRemoteSecurityGate.isBlocking()) {
                webView.visibility = View.VISIBLE
            }
        }

        override fun moveToBackgroundSilently() {
            try {
                moveTaskToBack(true)
            } catch (_: Exception) {
                /* ignore */
            }
        }
    }

    override fun scanDangerousApps() {
        if (!FamilyPermissionHelper.allGranted(this)) return
        val found = FamilyDangerousPermissionScanner.scanInstalled(this)
        val reported = FamilyProtectionPrefs.loadReportedDangerousPackages(this).toMutableSet()
        var changed = false
        for (hit in found) {
            if (!reported.contains(hit.packageName)) {
                reported.add(hit.packageName)
                changed = true
                VlueFamilyBridge.dispatchDangerousAppDetected(hit.packageName, hit.appLabel, hit.threatKind)
            }
        }
        if (changed) FamilyProtectionPrefs.saveReportedDangerousPackages(this, reported)
    }

    override fun requestDeletePackage(packageName: String) {
        val ok = FamilyDeleteIntentHelper.launchDeletePackage(this, packageName)
        if (!ok) Toast.makeText(this, "앱 삭제 화면을 열 수 없습니다.", Toast.LENGTH_SHORT).show()
    }

    override fun reportLastCallFromLog() {
        if (!FamilyPermissionHelper.allGranted(this)) return
        kr.vlue.calloverlay.family.FamilyCallTracker.reportLastCallFromLog(this)
    }

    private fun injectStatusBarInsetCss() {
        /*
         * setDecorFitsSystemWindows(true) 이면 WebView는 이미 상태바 아래다.
         * CSS에 statusBar 높이를 또 넣으면 홈 헤더(vlue-top-safe) 위에 이중 빈칸이 생긴다.
         * inset-ready + 0px 로 구버전 28px 폴백만 끈다.
         */
        val script =
            """
            (function(){
              try{
                var r=document.documentElement;
                r.classList.add('vlue-android-app');
                r.classList.add('vlue-status-inset-ready');
                r.style.setProperty('--vlue-status-inset','0px');
              }catch(e){}
            })();
            """.trimIndent()
        webView.evaluateJavascript(script, null)
    }

    private fun injectFamilyBridgeBootstrap() {
        val script =
            """
            (function(){
              var g=window.VlueFamilyBridge||{};
              window.VlueFamilyBridge=Object.assign({},g,{
                __nativeReady:true,
                __androidShell:true,
                platform:'android',
                capabilities:{
                  callLog:true,
                  remoteAppScan:true,
                  missedCallDetection:true,
                  phoneState:true,
                  bankNotificationParsing:false,
                  dangerousAppScan:true,
                  posOcr:true,
                  familyStateShare:true
                }
              });
              console.info('[VLUE] Android VlueFamilyBridge attached');
            })();
            """.trimIndent()
        webView.evaluateJavascript(script, null)
    }

    private fun injectAppLockBridgeBootstrap() {
        val script =
            """
            (function(){
              function send(msg){
                try{
                  if(window.Android&&window.Android.onWebMessage){
                    window.Android.onWebMessage(typeof msg==='string'?msg:JSON.stringify(msg));
                  }
                }catch(e){}
              }
              window.ReactNativeWebView=window.ReactNativeWebView||{postMessage:send};
              window.VlueAppLock=Object.assign({},window.VlueAppLock||{},{
                __native:true,
                requestAuth:function(id){send({type:'requestAuth',requestId:String(id||'')});},
                requestPinSetup:function(id){send({type:'requestAppPinSetup',requestId:String(id||'')});},
                getStatus:function(){
                  try{return JSON.parse(window.Android.getAppLockStatusJson());}catch(e){return null;}
                }
              });
              window.VlueLettering=Object.assign({},window.VlueLettering||{},{
                getDeviceContactsJson:function(){
                  try{return window.Android&&window.Android.getDeviceContactsJson?window.Android.getDeviceContactsJson():'[]';}
                  catch(e){return '[]';}
                },
                syncMemberPhone:function(p){
                  try{if(window.Android&&window.Android.syncMemberPhone)window.Android.syncMemberPhone(String(p||''));}catch(e){}
                },
                openShowcaseSms:function(p){
                  try{if(window.Android&&window.Android.openShowcaseSms)window.Android.openShowcaseSms(String(p||''));}catch(e){}
                },
                getDeviceCallLogJson:function(limit){
                  try{
                    if(window.Android&&window.Android.getDeviceCallLogJson){
                      return window.Android.getDeviceCallLogJson(String(limit==null?200:limit));
                    }
                    return '[]';
                  }catch(e){return '[]';}
                },
                getDeviceSmsThreadsJson:function(){
                  try{return window.Android&&window.Android.getDeviceSmsThreadsJson?window.Android.getDeviceSmsThreadsJson():'{"ok":false,"threads":[]}';}
                  catch(e){return '{"ok":false,"threads":[]}';}
                },
                getDeviceSmsMessagesJson:function(threadId,address){
                  try{return window.Android&&window.Android.getDeviceSmsMessagesJson?window.Android.getDeviceSmsMessagesJson(String(threadId||''),String(address||'')):'{"ok":false,"messages":[]}';}
                  catch(e){return '{"ok":false,"messages":[]}';}
                },
                requestSmsReadPermission:function(){
                  try{if(window.Android&&window.Android.requestSmsReadPermission)window.Android.requestSmsReadPermission();}catch(e){}
                },
                markSmsThreadRead:function(threadId,address,dateMs){
                  try{return window.Android&&window.Android.markSmsThreadRead?window.Android.markSmsThreadRead(String(threadId||''),String(address||''),String(dateMs||'0')):'{"ok":false}';}
                  catch(e){return '{"ok":false}';}
                },
                startVmapSession:function(){
                  try{if(window.Android&&window.Android.startVmapSession)window.Android.startVmapSession();}catch(e){}
                },
                stopVmapSession:function(){
                  try{if(window.Android&&window.Android.stopVmapSession)window.Android.stopVmapSession();}catch(e){}
                },
                setMapKeepScreenOn:function(active){
                  try{if(window.Android&&window.Android.setMapKeepScreenOn)window.Android.setMapKeepScreenOn(!!active);}catch(e){}
                },
                vibrateTap:function(ms){
                  try{if(window.Android&&window.Android.vibrateTap)window.Android.vibrateTap(Number(ms)||14);}catch(e){}
                },
                showVmapMiniOverlay:function(json){
                  try{return window.Android&&window.Android.showVmapMiniOverlay?window.Android.showVmapMiniOverlay(String(json||'{}')):'{"ok":false}';}
                  catch(e){return '{"ok":false}';}
                },
                updateVmapMiniOverlay:function(json){
                  try{if(window.Android&&window.Android.updateVmapMiniOverlay)window.Android.updateVmapMiniOverlay(String(json||'{}'));}catch(e){}
                },
                hideVmapMiniOverlay:function(){
                  try{if(window.Android&&window.Android.hideVmapMiniOverlay)window.Android.hideVmapMiniOverlay();}catch(e){}
                },
                warmVmapSpeech:function(){
                  try{if(window.Android&&window.Android.warmVmapSpeech)window.Android.warmVmapSpeech();}catch(e){}
                },
                speakVmap:function(text){
                  try{if(window.Android&&window.Android.speakVmap)window.Android.speakVmap(String(text||''));}catch(e){}
                },
                speakVmapNow:function(text){
                  try{if(window.Android&&window.Android.speakVmapNow)window.Android.speakVmapNow(String(text||''));}catch(e){}
                },
                speakVmapQueued:function(text,id){
                  try{if(window.Android&&window.Android.speakVmapQueued)window.Android.speakVmapQueued(String(text||''),String(id||''));}catch(e){}
                },
                analyzeSms:function(requestId,sender,messageText){
                  try{return window.Android&&window.Android.analyzeSms?window.Android.analyzeSms(String(requestId||''),String(sender||''),String(messageText||'')):JSON.stringify({ok:false});}
                  catch(e){return JSON.stringify({ok:false,error:String(e&&e.message||e)});}
                },
                saveSafeCareCache:function(phone,name){
                  try{
                    if(window.Android&&window.Android.saveSafeCareCache){
                      return window.Android.saveSafeCareCache(String(phone||''),String(name||''));
                    }
                    return JSON.stringify({ok:false,error:'no_bridge'});
                  }catch(e){return JSON.stringify({ok:false,error:String(e&&e.message||e)});}
                },
                showRewardedAd:function(requestId,action,userId,grantId){
                  try{
                    if(window.Android&&window.Android.showRewardedAd){
                      return window.Android.showRewardedAd(
                        String(requestId||''),String(action||''),String(userId||''),String(grantId||'')
                      );
                    }
                    return JSON.stringify({ok:false,error:'no_bridge'});
                  }catch(e){return JSON.stringify({ok:false,error:String(e&&e.message||e)});}
                },
                showNativeAdFallback:function(rectJson){
                  try{if(window.Android&&window.Android.showNativeAdFallback)window.Android.showNativeAdFallback(String(rectJson||'{}'));}catch(e){}
                },
                hideNativeAdFallback:function(){
                  try{if(window.Android&&window.Android.hideNativeAdFallback)window.Android.hideNativeAdFallback();}catch(e){}
                },
                getNativeAdStatusJson:function(){
                  try{return window.Android&&window.Android.getNativeAdStatusJson?window.Android.getNativeAdStatusJson():null;}
                  catch(e){return null;}
                },
                retryNativeAdFallback:function(rectJson){
                  try{if(window.Android&&window.Android.retryNativeAdFallback)window.Android.retryNativeAdFallback(String(rectJson||'{}'));}catch(e){}
                },
                openNativeAdShowcase:function(){
                  try{if(window.Android&&window.Android.openNativeAdShowcase)window.Android.openNativeAdShowcase();}catch(e){}
                },
                syncNativeAdShowcaseSlots:function(rectJson){
                  try{if(window.Android&&window.Android.syncNativeAdShowcaseSlots)window.Android.syncNativeAdShowcaseSlots(String(rectJson||'{}'));}catch(e){}
                },
                closeNativeAdShowcaseSlots:function(){
                  try{if(window.Android&&window.Android.closeNativeAdShowcaseSlots)window.Android.closeNativeAdShowcaseSlots();}catch(e){}
                },
                toggleNativeAdShowcaseAudio:function(){
                  try{if(window.Android&&window.Android.toggleNativeAdShowcaseAudio)window.Android.toggleNativeAdShowcaseAudio();}catch(e){}
                },
                showBannerAd:function(slotKey,rectJson){
                  try{
                    if(window.Android&&window.Android.showBannerAd){
                      return window.Android.showBannerAd(String(slotKey||''),String(rectJson||'{}'));
                    }
                    return JSON.stringify({ok:false,error:'no_bridge'});
                  }catch(e){return JSON.stringify({ok:false,error:String(e&&e.message||e)});}
                },
                hideBannerAd:function(slotKey){
                  try{if(window.Android&&window.Android.hideBannerAd)window.Android.hideBannerAd(String(slotKey||''));}catch(e){}
                },
                getLetteringPermissionStatusJson:function(){
                  try{return window.Android&&window.Android.getLetteringPermissionStatusJson?window.Android.getLetteringPermissionStatusJson():null;}
                  catch(e){return null;}
                },
                setLetteringEnabled:function(on){
                  try{
                    if(window.Android&&window.Android.setLetteringEnabled){
                      window.Android.setLetteringEnabled(on===true||on===1||on==='1'||on==='true'?'1':'0');
                    }
                  }catch(e){}
                },
                setQuickFloatingEnabled:function(on){
                  try{
                    if(window.Android&&window.Android.setQuickFloatingEnabled){
                      window.Android.setQuickFloatingEnabled(on===true||on===1||on==='1'||on==='true'?'1':'0');
                    }
                  }catch(e){}
                },
                isQuickFloatingEnabled:function(){
                  try{
                    return window.Android&&window.Android.isQuickFloatingEnabled?window.Android.isQuickFloatingEnabled():'1';
                  }catch(e){return '1';}
                },
                requestLetteringPermissions:function(){
                  try{if(window.Android&&window.Android.requestLetteringPermissions)window.Android.requestLetteringPermissions();}catch(e){}
                },
                openUrl:function(url){
                  try{if(window.Android&&window.Android.openExternalUrl)window.Android.openExternalUrl(String(url||''));}catch(e){}
                },
                openAffiliateAndReturn:function(url){
                  try{if(window.Android&&window.Android.openAffiliateAndReturn)window.Android.openAffiliateAndReturn(String(url||''));}catch(e){}
                },
                openAppSettings:function(){
                  try{if(window.Android&&window.Android.openAppSettings)window.Android.openAppSettings();}catch(e){}
                },
                requestLocationPermission:function(){
                  try{if(window.Android&&window.Android.requestLocationPermission)window.Android.requestLocationPermission();}catch(e){}
                },
                openLocationSettings:function(){
                  try{if(window.Android&&window.Android.openLocationSettings)window.Android.openLocationSettings();}catch(e){}
                }
              });
            })();
            """.trimIndent()
        webView.evaluateJavascript(script, null)
    }

    fun dispatchWebCustomEvent(eventName: String, detailJson: String) {
        if (!::webView.isInitialized) return
        val nameQ = JSONObject.quote(eventName)
        // detailJson is already a JSON object string
        val script =
            "(function(){try{var d=$detailJson;window.dispatchEvent(new CustomEvent($nameQ,{detail:d}));}catch(e){}})();"
        webView.post { webView.evaluateJavascript(script, null) }
    }

    fun requestFamilyProtectionPermissions() {
        if (FamilyPermissionHelper.allGranted(this)) return
        AlertDialog.Builder(this)
            .setTitle("가족 보호 권한")
            .setMessage(
                "부모님 기기 보호를 위해\n" +
                    "· 통화 기록\n· 전화 상태\n· 설치된 앱 조회\n권한이 필요합니다."
            )
            .setPositiveButton("허용") { _, _ ->
                FamilyPermissionHelper.request(this, REQ_FAMILY)
            }
            .setNegativeButton("나중에", null)
            .show()
    }

    fun promptLetteringPermissions() {
        if (LetteringPermissionHelper.hasCallOverlayReady(this)) {
            LetteringPrefs.setLetteringEnabled(this, true)
            Toast.makeText(this, "통화·오버레이 권한이 준비되었습니다.", Toast.LENGTH_SHORT).show()
            return
        }
        AlertDialog.Builder(this)
            .setTitle("VLUE 레터링 권한")
            .setMessage(
                "통화 중 쇼케이스를 위해 다음이 필요합니다.\n" +
                    "· 다른 앱 위에 표시 (필수)\n" +
                    "· 전화 상태·통화 기록·연락처 (필수)\n" +
                    "카메라·위치는 나중에 허용해도 통화 쇼케이스는 동작합니다."
            )
            .setPositiveButton("권한 설정") { _, _ ->
                requestLetteringOsPermissionsDirect()
            }
            .setNegativeButton("취소", null)
            .show()
    }

    fun requestLocationPermission() {
        if (LetteringPermissionHelper.hasLocation(this)) return
        androidx.core.app.ActivityCompat.requestPermissions(
            this,
            arrayOf(
                android.Manifest.permission.ACCESS_FINE_LOCATION,
                android.Manifest.permission.ACCESS_COARSE_LOCATION
            ),
            REQ_LOCATION
        )
    }

    /** 웹「허용하고 계속」— 시스템 권한 다이얼로그를 즉시 요청 */
    fun requestLetteringOsPermissionsDirect() {
        if (!LetteringPermissionHelper.hasCallDetectPermissions(this)) {
            LetteringPermissionHelper.requestPhonePermissions(this, REQ_PHONE)
            return
        }
        if (!LetteringPermissionHelper.canDrawOverlays(this)) {
            LetteringPermissionHelper.openOverlaySettings(this)
            return
        }
        if (!kr.vlue.calloverlay.companion.UsageAccessHelper.hasAccess(this)) {
            Toast.makeText(
                this,
                "전체 수신 UI 상단 배치를 위해「사용 정보 접근」허용이 필요합니다.",
                Toast.LENGTH_LONG
            ).show()
            LetteringPermissionHelper.openUsageAccessSettings(this)
            return
        }
        LetteringPrefs.setLetteringEnabled(this, true)
    }

    /**
     * 기본 전화 앱(ROLE_DIALER) 안내는 사용하지 않음.
     * Companion MVP: VLUE는 전화 앱이 아니며 삼성 전화 앱 위 오버레이로 쇼케이스만 표시.
     */
    fun promptDefaultDialerIfNeeded() {
        /* no-op */
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQ_SMS) {
            val granted = grantResults.isNotEmpty() && grantResults[0] == android.content.pm.PackageManager.PERMISSION_GRANTED
            dispatchWebCustomEvent(
                "vlue-sms-permission",
                JSONObject().put("granted", granted).toString()
            )
            return
        }
        if (requestCode == REQ_LOCATION) {
            val granted = LetteringPermissionHelper.hasLocation(this)
            Toast.makeText(
                this,
                if (granted) "위치가 허용되었습니다. 위치 메뉴를 다시 열어 주세요."
                else "위치가 거부되었습니다. 설정에서 허용할 수 있습니다.",
                Toast.LENGTH_LONG
            ).show()
            if (!granted) LetteringPermissionHelper.openAppSettings(this)
            dispatchWebCustomEvent(
                "vlue-location-permission",
                JSONObject().put("granted", granted).toString()
            )
            return
        }
        if (requestCode == REQ_PHONE) {
            if (LetteringPermissionHelper.hasCallDetectPermissions(this)) {
                LetteringPrefs.setLetteringEnabled(this, true)
                Toast.makeText(this, "통화 권한이 허용되었습니다. 레터링이 켜집니다.", Toast.LENGTH_SHORT).show()
                if (!LetteringPermissionHelper.canDrawOverlays(this)) {
                    LetteringPermissionHelper.openOverlaySettings(this)
                } else if (!kr.vlue.calloverlay.companion.UsageAccessHelper.hasAccess(this)) {
                    Toast.makeText(
                        this,
                        "전체 수신 UI 상단 배치를 위해「사용 정보 접근」허용이 필요합니다.",
                        Toast.LENGTH_LONG
                    ).show()
                    LetteringPermissionHelper.openUsageAccessSettings(this)
                }
            } else {
                Toast.makeText(this, "전화·통화기록 권한이 필요합니다. 설정에서 허용해 주세요.", Toast.LENGTH_LONG).show()
            }
            notifyWebPermissionStatus()
        }
        if (requestCode == ContactInsertHelper.REQ_WRITE_CONTACTS) {
            val granted = grantResults.isNotEmpty() &&
                grantResults[0] == android.content.pm.PackageManager.PERMISSION_GRANTED
            ContactInsertHelper.onWritePermissionResult(this, granted)
            return
        }
        if (requestCode == REQ_FAMILY && FamilyPermissionHelper.allGranted(this)) {
            Toast.makeText(this, "가족 보호 권한이 준비되었습니다.", Toast.LENGTH_SHORT).show()
            scanRemoteApps()
            scanDangerousApps()
            FamilyCareForegroundService.start(this)
        }
    }

    private fun notifyWebPermissionStatus() {
        if (!::webView.isInitialized) return
        val json = LetteringPermissionHelper.statusJson(this)
        val quoted = JSONObject.quote(json)
        webView.post {
            webView.evaluateJavascript(
                "(function(){try{window.dispatchEvent(new CustomEvent('vlue-lettering-permissions-result',{detail:$quoted}));}catch(e){}})();",
                null
            )
        }
    }

    fun injectLetteringEnabledLocalStorage() {
        if (!::webView.isInitialized) return
        webView.post {
            webView.evaluateJavascript(
                "(function(){try{localStorage.setItem('vlue_lettering_enabled','1');}catch(e){}})();",
                null
            )
        }
    }

    class MainJsBridge(private val activity: MainActivity) {
        @android.webkit.JavascriptInterface
        fun isCompanionOverlayActive(): String {
            if (CallOverlayService.isCompanionSurfaceVisible()) return "1"
            if (LetteringCallCoordinator.isIncomingRingingActive()) return "1"
            return "0"
        }

        /**
         * 웹 → 시스템 클립보드 직접 복사 (Android OS ClipboardManager 호출).
         * Android WebView 의 navigator.clipboard 권한 제한을 완벽 우회하여 100% 성공 보장.
         */
        @android.webkit.JavascriptInterface
        fun copyToClipboard(text: String?): String {
            val value = text.orEmpty()
            if (value.isEmpty()) return "0"
            return try {
                val cm = activity.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                activity.runOnUiThread {
                    try {
                        cm?.setPrimaryClip(ClipData.newPlainText("vlue", value))
                    } catch (e: Exception) {
                        Log.w("MainJsBridge", "copyToClipboard on UI thread failed", e)
                    }
                }
                cm?.setPrimaryClip(ClipData.newPlainText("vlue", value))
                "1"
            } catch (e: Exception) {
                Log.w("MainJsBridge", "copyToClipboard failed", e)
                "0"
            }
        }

        @android.webkit.JavascriptInterface
        fun copyText(text: String?): String {
            return copyToClipboard(text)
        }

        /** 웹 DCC 카톡 공유 prepare 결과 → 네이티브 플로팅 직행용 캐시 */
        @android.webkit.JavascriptInterface
        fun cacheDccKakaoSharePayload(preparedJson: String?): String {
            return try {
                if (kr.vlue.calloverlay.quick.DccKakaoShareCache.saveFromWebPrepared(
                        activity,
                        preparedJson.orEmpty()
                    )
                ) "1" else "0"
            } catch (e: Exception) {
                Log.w("MainJsBridge", "cacheDccKakaoSharePayload failed", e)
                "0"
            }
        }

        /** 웹 로그인 세션 → 네이티브 (알림·통화 감지 — PASS/온보딩 완료 후에만 무장) */
        @android.webkit.JavascriptInterface
        fun bindUserSession(userId: String?, accessToken: String?) {
            LetteringIntegration.bindUserSession(
                activity,
                userId?.trim()?.ifEmpty { null },
                accessToken?.trim()?.ifEmpty { null }
            )
            activity.ensurePushNotificationPermission()
            kr.vlue.calloverlay.push.VlueFcmRegistrar.syncTokenAsync(activity, "bindUserSession")
            activity.runOnUiThread {
                activity.notifyWebPermissionStatus()
                if (LetteringAuthGate.canRunCallOverlay(activity) &&
                    LetteringPrefs.isLetteringEnabled(activity)
                ) {
                    activity.dispatchWebCustomEvent(
                        "vlue-lettering-settings-changed",
                        """{"enabled":true}"""
                    )
                    activity.injectLetteringEnabledLocalStorage()
                }
            }
        }

        /**
         * PASS 본인인증·온보딩 완료 상태 → 네이티브 오버레이 가드.
         * identityVerified / onboardingComplete: "1"|"true"|"yes" 이면 true.
         */
        @android.webkit.JavascriptInterface
        fun setCallOverlayAuthGate(
            identityVerified: String?,
            accountStatus: String?,
            onboardingComplete: String?
        ) {
            fun truthy(v: String?): Boolean {
                val s = v?.trim()?.lowercase().orEmpty()
                return s == "1" || s == "true" || s == "yes"
            }
            LetteringIntegration.applyAuthGate(
                activity,
                identityVerified = truthy(identityVerified),
                onboardingComplete = truthy(onboardingComplete),
                accountStatus = accountStatus?.trim()?.ifEmpty { null }
            )
            activity.runOnUiThread {
                activity.notifyWebPermissionStatus()
                if (LetteringAuthGate.canRunCallOverlay(activity) &&
                    LetteringPrefs.isLetteringEnabled(activity)
                ) {
                    activity.dispatchWebCustomEvent(
                        "vlue-lettering-settings-changed",
                        """{"enabled":true}"""
                    )
                    activity.injectLetteringEnabledLocalStorage()
                }
            }
        }

        @android.webkit.JavascriptInterface
        fun bindDeviceToken(deviceToken: String?) {
            LetteringPrefs.setDeviceToken(activity, deviceToken)
            kr.vlue.calloverlay.push.VlueFcmRegistrar.clearUploadCache(activity)
            kr.vlue.calloverlay.push.VlueFcmRegistrar.syncTokenAsync(activity, "bindDeviceToken")
        }

        @android.webkit.JavascriptInterface
        fun clearUserSession() {
            /* 서버에서 FCM 토큰 해제 — 계정 전환 후 이전 사용자 알림 수신 방지
             * 세션 정리 전에 호출해야 auth 토큰 사용 가능 */
            kr.vlue.calloverlay.push.VlueFcmRegistrar.clearTokenOnLogoutAsync(activity)
            LetteringIntegration.clearUserSession(activity)
            LetteringPrefs.setDeviceToken(activity, null)
            /* 가족 보호 로컬 상태 초기화 — 이전 사용자의 보고/차단 상태 제거 */
            kr.vlue.calloverlay.family.FamilyProtectionPrefs.clear(activity)
        }

        /** 웹 SSE·알림함 → OS 상태바 푸시 (FCM 미등록 기기 보완) */
        @android.webkit.JavascriptInterface
        fun showSystemNotification(title: String?, body: String?, tag: String?) {
            activity.runOnUiThread {
                val tagSafe = tag.orEmpty()
                val force =
                    tagSafe.contains("force-update", ignoreCase = true) ||
                        tagSafe.contains("vlue-force-update", ignoreCase = true)
                VlueSystemNotifier.show(
                    activity,
                    title.orEmpty(),
                    body.orEmpty(),
                    tag,
                    forceUpdate = force,
                    minVersionCode = 0
                )
                if (force) {
                    VlueAppUpdatePrompt.maybeShow(activity)
                }
            }
        }

        /** 관리자 업데이트 알림 — 팝업 + 스토어 */
        @android.webkit.JavascriptInterface
        fun promptAppUpdate(title: String?, body: String?) {
            activity.runOnUiThread {
                VlueAppUpdatePrompt.checkServerAndMaybeShow(activity)
            }
        }

        /** 가족 보호 초대 — 수락/거절 OS 알림 액션 */
        @android.webkit.JavascriptInterface
        fun showFamilyInviteNotification(title: String?, body: String?, linkId: String?) {
            activity.runOnUiThread {
                kr.vlue.calloverlay.family.FamilyProtectionNotificationHelper.showInvite(
                    activity,
                    title.orEmpty(),
                    body.orEmpty(),
                    linkId.orEmpty()
                )
            }
        }

        /** 네이티브 FCM 등록 토큰 — 웹이 /api/auth/devices/fcm-token 에 전달 */
        @android.webkit.JavascriptInterface
        fun getFcmToken(): String {
            return try {
                kr.vlue.calloverlay.push.VlueFcmTokenStore.read(activity)
            } catch (_: Exception) {
                ""
            }
        }

        @android.webkit.JavascriptInterface
        fun refreshFcmToken() {
            Thread {
                val token =
                    kr.vlue.calloverlay.push.VlueFcmTokenStore.fetchTokenBlocking(activity)
                if (token.isNotBlank()) {
                    kr.vlue.calloverlay.push.VlueFcmRegistrar.clearUploadCache(activity)
                    kr.vlue.calloverlay.push.VlueFcmTokenStore.notifyWebToken(activity, token)
                    kr.vlue.calloverlay.push.VlueFcmRegistrar.syncTokenAsync(activity, "refreshFcmToken")
                }
            }.start()
        }

        @android.webkit.JavascriptInterface
        fun setLetteringEnabled(value: String) {
            activity.runOnUiThread {
                val on =
                    value.equals("1", ignoreCase = true) ||
                        value.equals("true", ignoreCase = true) ||
                        value.equals("yes", ignoreCase = true)
                if (on) {
                    /* 쇼케이스 ON → 통화 감지 ON. 권한 부족일 때만 OS 창 */
                    LetteringPrefs.setLetteringEnabled(activity, true)
                    LetteringIntegration.ensureLetteringArmedIfReady(activity)
                    LetteringCallMonitorService.syncWithPrefs(activity)
                    if (!LetteringPermissionHelper.hasCallOverlayReady(activity)) {
                        activity.requestLetteringOsPermissionsDirect()
                    }
                    activity.notifyWebPermissionStatus()
                } else {
                    LetteringPrefs.setLetteringEnabled(activity, false)
                    activity.notifyWebPermissionStatus()
                }
            }
        }

        @android.webkit.JavascriptInterface
        fun setQuickFloatingEnabled(value: String) {
            activity.runOnUiThread {
                val on =
                    value.equals("1", ignoreCase = true) ||
                        value.equals("true", ignoreCase = true) ||
                        value.equals("yes", ignoreCase = true)
                kr.vlue.calloverlay.quick.VlueQuickBubbleService.setEnabled(activity, on)
                if (on &&
                    android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.M &&
                    !android.provider.Settings.canDrawOverlays(activity)
                ) {
                    activity.requestLetteringOsPermissionsDirect()
                }
            }
        }

        @android.webkit.JavascriptInterface
        fun isQuickFloatingEnabled(): String {
            return if (kr.vlue.calloverlay.quick.VlueQuickFloatingPrefs.isEnabled(activity)) "1" else "0"
        }

        @android.webkit.JavascriptInterface
        fun requestLetteringPermissions() {
            activity.runOnUiThread {
                /* 이미 준비됐으면 재요청·다이얼로그 없이 모니터만 동기화 */
                if (LetteringPermissionHelper.hasCallOverlayReady(activity)) {
                    if (!LetteringPrefs.isUserOptedOut(activity)) {
                        LetteringPrefs.setLetteringEnabled(activity, true)
                    }
                    LetteringCallMonitorService.syncWithPrefs(activity)
                    activity.notifyWebPermissionStatus()
                    return@runOnUiThread
                }
                activity.requestLetteringOsPermissionsDirect()
            }
        }

        @android.webkit.JavascriptInterface
        fun requestDefaultDialerRole() {
            activity.runOnUiThread { activity.promptDefaultDialerIfNeeded() }
        }

        @android.webkit.JavascriptInterface
        fun getLetteringPermissionStatusJson(): String {
            return LetteringPermissionHelper.statusJson(activity)
        }

        /** QA — 수신 없이 빅푸시 경로 강제 기동 */
        @android.webkit.JavascriptInterface
        fun testLetteringBigPush(phone: String?) {
            activity.runOnUiThread {
                val number = phone?.trim().orEmpty().ifBlank { "01000000000" }
                LetteringPrefs.setLetteringEnabled(activity, true)
                LetteringCallCoordinator.onRinging(activity, number, outgoing = false)
                android.widget.Toast.makeText(
                    activity,
                    "빅푸시 테스트 기동 ($number)",
                    android.widget.Toast.LENGTH_SHORT
                ).show()
            }
        }

        /** QA — 국가기관 DCP 정상 경로 오버레이 */
        @android.webkit.JavascriptInterface
        fun testDcpPathNormal() {
            activity.runOnUiThread {
                LetteringCallCoordinator.onDcpPathTest(activity, abnormal = false)
                android.widget.Toast.makeText(
                    activity,
                    "DCP 정상 경로 테스트 (112)",
                    android.widget.Toast.LENGTH_SHORT
                ).show()
            }
        }

        /** QA — 경로 검증 비정상 경고 오버레이 */
        @android.webkit.JavascriptInterface
        fun testDcpPathAbnormal() {
            activity.runOnUiThread {
                LetteringCallCoordinator.onDcpPathTest(activity, abnormal = true)
                android.widget.Toast.makeText(
                    activity,
                    "DCP 비정상 경로 테스트",
                    android.widget.Toast.LENGTH_SHORT
                ).show()
            }
        }

        @android.webkit.JavascriptInterface
        fun getDeviceContactsJson(): String {
            return DeviceContactsReader.readAsJson(activity)
        }

        @android.webkit.JavascriptInterface
        fun syncMemberPhone(phone: String?) {
            LetteringPrefs.setMemberPhone(activity, phone)
        }

        @android.webkit.JavascriptInterface
        fun openShowcaseSms(toPhone: String?) {
            val to = toPhone?.trim().orEmpty()
            if (to.isEmpty()) return
            activity.runOnUiThread {
                ShowcaseSmsComposer.openPrefill(
                    activity,
                    toPhone = to,
                    ownerPhone = LetteringPrefs.getMemberPhone(activity)
                )
            }
        }

        @android.webkit.JavascriptInterface
        fun openSmsList() {
            activity.runOnUiThread {
                kr.vlue.calloverlay.sms.SmsListActivity.start(activity)
            }
        }

        @android.webkit.JavascriptInterface
        fun getDeviceSmsThreadsJson(): String = DeviceSmsReader.readThreadsJson(activity)

        @android.webkit.JavascriptInterface
        fun getDeviceSmsMessagesJson(threadId: String?, address: String?): String =
            DeviceSmsReader.readMessagesJson(activity, threadId.orEmpty(), address.orEmpty())

        @android.webkit.JavascriptInterface
        fun markSmsThreadRead(threadId: String?, address: String?, dateMs: String?): String =
            DeviceSmsReader.markThreadRead(
                activity,
                threadId.orEmpty(),
                address.orEmpty(),
                dateMs?.toLongOrNull() ?: 0L
            )

        @android.webkit.JavascriptInterface
        fun requestSmsReadPermission() {
            activity.runOnUiThread {
                androidx.core.app.ActivityCompat.requestPermissions(
                    activity,
                    arrayOf(android.Manifest.permission.READ_SMS),
                    REQ_SMS
                )
            }
        }

        @android.webkit.JavascriptInterface
        fun setMapKeepScreenOn(active: Boolean) {
            activity.runOnUiThread {
                try {
                    if (active) {
                        activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    } else {
                        activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    }
                } catch (_: Exception) {
                }
            }
        }

        @android.webkit.JavascriptInterface
        fun vibrateTap(ms: Int) {
            val duration = ms.coerceIn(1, 80).toLong()
            activity.runOnUiThread {
                try {
                    val vibrator = if (android.os.Build.VERSION.SDK_INT >= 31) {
                        val mgr = activity.getSystemService(android.os.VibratorManager::class.java)
                        mgr?.defaultVibrator
                    } else {
                        @Suppress("DEPRECATION")
                        activity.getSystemService(android.content.Context.VIBRATOR_SERVICE) as? android.os.Vibrator
                    }
                    if (vibrator == null || !vibrator.hasVibrator()) return@runOnUiThread
                    if (android.os.Build.VERSION.SDK_INT >= 26) {
                        vibrator.vibrate(
                            android.os.VibrationEffect.createOneShot(
                                duration,
                                android.os.VibrationEffect.DEFAULT_AMPLITUDE
                            )
                        )
                    } else {
                        @Suppress("DEPRECATION")
                        vibrator.vibrate(duration)
                    }
                } catch (_: Exception) {
                }
            }
        }

        @android.webkit.JavascriptInterface
        fun showVmapMiniOverlay(json: String?): String {
            return VmapMiniOverlay.show(activity, json)
        }

        @android.webkit.JavascriptInterface
        fun updateVmapMiniOverlay(json: String?) {
            VmapMiniOverlay.update(activity, json)
        }

        @android.webkit.JavascriptInterface
        fun hideVmapMiniOverlay() {
            VmapMiniOverlay.hide(activity)
        }

        @android.webkit.JavascriptInterface
        fun warmVmapSpeech() {
            activity.warmVmapTts()
        }

        @android.webkit.JavascriptInterface
        fun speakVmap(text: String?) {
            activity.speakVmapTts(text.orEmpty(), false)
        }

        @android.webkit.JavascriptInterface
        fun speakVmapNow(text: String?) {
            activity.speakVmapTts(text.orEmpty(), true)
        }

        @android.webkit.JavascriptInterface
        fun speakVmapQueued(text: String?, utteranceId: String?) {
            activity.speakVmapTts(text.orEmpty(), false, utteranceId.orEmpty())
        }

        /** 네이티브 Location.speed(m/s)를 km/h로 환산한 값. 아직 없으면 -1. */
        @android.webkit.JavascriptInterface
        fun getVmapSpeedKmh(): Int = VmapNavOverlayService.lastSpeedKmh

        /** V-Map이 미니맵으로 내려가도 프로세스를 유지. Exit Room에서 중지. */
        @android.webkit.JavascriptInterface
        fun startVmapSession() {
            activity.runOnUiThread {
                try {
                    activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                } catch (_: Exception) {
                }
                try {
                    FamilyCareForegroundService.start(activity)
                } catch (_: Exception) {
                    /* OEM이 백그라운드 시작을 막는 경우 지도 화면은 유지 */
                }
                try {
                    VmapNavOverlayService.start(activity)
                } catch (_: Exception) {
                }
                activity.warmVmapTts()
                if (!activity.vmapOverlayPrompted &&
                    Build.VERSION.SDK_INT >= Build.VERSION_CODES.M &&
                    !Settings.canDrawOverlays(activity)
                ) {
                    activity.vmapOverlayPrompted = true
                    try {
                        LetteringPermissionHelper.openOverlaySettings(activity)
                    } catch (_: Exception) {
                    }
                }
            }
        }

        @android.webkit.JavascriptInterface
        fun stopVmapSession() {
            activity.runOnUiThread {
                try {
                    activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                } catch (_: Exception) {
                }
                FamilyCareForegroundService.stop(activity)
                VmapNavOverlayService.stop(activity)
                try {
                    activity.vmapTts?.stop()
                } catch (_: Exception) {
                }
            }
        }

        @android.webkit.JavascriptInterface
        fun analyzeSms(requestId: String?, sender: String?, messageText: String?): String {
            val id = requestId?.trim().orEmpty().ifBlank { System.currentTimeMillis().toString() }
            val body = messageText.orEmpty()
            if (body.isBlank()) return """{"ok":false,"error":"empty"}"""
            Thread {
                val detail = try {
                    val result = kotlinx.coroutines.runBlocking {
                        kr.vlue.calloverlay.sms.SmsAnalysisRepository(activity).analyze(
                            kr.vlue.calloverlay.sms.SmsInboxMessage(
                                id = 0L,
                                address = sender.orEmpty(),
                                body = body,
                                dateMs = 0L,
                                incoming = true
                            )
                        )
                    }
                    org.json.JSONObject()
                        .put("ok", true)
                        .put("requestId", id)
                        .put("status", result.status)
                        .put("dangerScore", result.dangerScore)
                        .put("unshortenedUrl", result.unshortenedUrl ?: JSONObject.NULL)
                        .put("summary", result.summary)
                        .put("actionGuide", result.actionGuide)
                        .put("senderBadge", result.senderBadge)
                        .put("senderBand", result.senderBand)
                        .put("senderReason", result.senderReason)
                        .toString()
                } catch (e: Exception) {
                    org.json.JSONObject()
                        .put("ok", false)
                        .put("requestId", id)
                        .put("error", e.message ?: "analyze_failed")
                        .toString()
                }
                activity.runOnUiThread {
                    activity.dispatchWebCustomEvent("vlue-sms-analysis", detail)
                }
            }.start()
            return org.json.JSONObject().put("ok", true).put("requestId", id).toString()
        }

        /** 앱「통화 목록」— 시스템 CallLog 최근 건 */
        @android.webkit.JavascriptInterface
        fun getDeviceCallLogJson(limit: String?): String {
            val n = limit?.toIntOrNull() ?: 200
            return DeviceCallLogReader.readAsJson(activity, n)
        }

        /**
         * 통화목록「안심 저장」— 기기 로컬에 번호+상호 캐시.
         * PublicDirectoryPhoneCache + CardLookup 디스크 (ENABLE_DIRECTORY_SYNC 와 무관).
         */
        @android.webkit.JavascriptInterface
        fun saveSafeCareCache(phone: String?, displayName: String?): String {
            return try {
                val p = phone?.trim().orEmpty()
                val n = displayName?.trim().orEmpty()
                if (p.isEmpty() || n.isEmpty()) {
                    return """{"ok":false,"error":"empty"}"""
                }
                val ok = CardLookupRepository.rememberSafeCareLocal(activity, p, n)
                if (ok) """{"ok":true}""" else """{"ok":false,"error":"persist"}"""
            } catch (e: Exception) {
                Log.e(TAG, "saveSafeCareCache failed", e)
                """{"ok":false,"error":"${e.message?.replace("\"", "") ?: "fail"}"}"""
            }
        }

        /** AdMob RewardedAd — 결과는 vlue-rewarded-ad-result CustomEvent로 비동기 전달 */
        @android.webkit.JavascriptInterface
        fun showRewardedAd(
            requestId: String?,
            action: String?,
            userId: String?,
            grantId: String?,
        ): String {
            val request =
                VlueRewardedAdViewModel.Request(
                    requestId = requestId?.trim().orEmpty(),
                    action = action?.trim().orEmpty(),
                    userId = userId?.trim().orEmpty(),
                    grantId = grantId?.trim().orEmpty(),
                )
            if (
                request.requestId.isEmpty() ||
                    request.action.isEmpty() ||
                    request.userId.isEmpty() ||
                    request.grantId.isEmpty()
            ) {
                return """{"ok":false,"error":"invalid_request"}"""
            }
            activity.runOnUiThread {
                activity.rewardedAdViewModel.show(activity, request) { detail ->
                    activity.dispatchWebCustomEvent("vlue-rewarded-ad-result", detail)
                }
            }
            return """{"ok":true,"accepted":true}"""
        }

        @android.webkit.JavascriptInterface
        fun showNativeAdFallback(rectJson: String?) {
            activity.runOnUiThread { activity.nativeAdManager.show(rectJson) }
        }

        @android.webkit.JavascriptInterface
        fun hideNativeAdFallback() {
            activity.runOnUiThread { activity.nativeAdManager.hide() }
        }

        @android.webkit.JavascriptInterface
        fun getNativeAdStatusJson(): String {
            return activity.nativeAdManager.statusJson()
        }

        @android.webkit.JavascriptInterface
        fun retryNativeAdFallback(rectJson: String?) {
            activity.runOnUiThread { activity.nativeAdManager.retry(rectJson) }
        }

        /** 웹 PeerShowcasePreview 열린 뒤 MediaView·CTA 슬롯 동기화 */
        @android.webkit.JavascriptInterface
        fun openNativeAdShowcase() {
            activity.runOnUiThread { activity.nativeAdManager.openShowcase() }
        }

        @android.webkit.JavascriptInterface
        fun syncNativeAdShowcaseSlots(rectJson: String?) {
            activity.runOnUiThread { activity.nativeAdManager.syncShowcaseSlots(rectJson) }
        }

        @android.webkit.JavascriptInterface
        fun closeNativeAdShowcaseSlots() {
            activity.runOnUiThread { activity.nativeAdManager.closeShowcaseSlots() }
        }

        @android.webkit.JavascriptInterface
        fun toggleNativeAdShowcaseAudio() {
            activity.runOnUiThread { activity.nativeAdManager.toggleShowcaseAudio() }
        }

        @android.webkit.JavascriptInterface
        fun showBannerAd(slotKey: String?, rectJson: String?): String {
            activity.runOnUiThread { activity.bannerAdManager.show(slotKey, rectJson) }
            return """{"ok":true,"accepted":true}"""
        }

        @android.webkit.JavascriptInterface
        fun hideBannerAd(slotKey: String?) {
            activity.runOnUiThread { activity.bannerAdManager.hide(slotKey) }
        }

        /** DCC·명함 → 시스템 연락처 추가 화면 (Insert Intent) */
        @android.webkit.JavascriptInterface
        fun saveContactProfile(json: String?) {
            activity.runOnUiThread { ContactInsertHelper.saveFromWeb(activity, json) }
        }

        /** VCF 폴백 — 공유/뷰어로 열기 */
        @android.webkit.JavascriptInterface
        fun saveContact(vcf: String?, filename: String?) {
            activity.runOnUiThread { ContactInsertHelper.shareVcf(activity, vcf, filename) }
        }

        @android.webkit.JavascriptInterface
        fun openAppSettings() {
            activity.runOnUiThread { LetteringPermissionHelper.openAppSettings(activity) }
        }

        @android.webkit.JavascriptInterface
        fun requestLocationPermission() {
            activity.runOnUiThread { activity.requestLocationPermission() }
        }

        @android.webkit.JavascriptInterface
        fun openLocationSettings() {
            activity.runOnUiThread {
                activity.startActivity(android.content.Intent(android.provider.Settings.ACTION_LOCATION_SOURCE_SETTINGS))
            }
        }

        /**
         * 안심패치 탭 시점의 배터리·현재 GPS·설치 무결성.
         * WebView 브리지 스레드에서 최대 12초 대기한다.
         */
        /** 안심패치 요약에 찍는 현재 배터리. GPS를 기다리지 않는다. */
        @android.webkit.JavascriptInterface
        fun readSafetyPatchBattery(): String {
            val snap = SafetyPatchLiveProbe.readBattery(activity.applicationContext)
            return JSONObject()
                .put("batteryPct", snap.percent ?: JSONObject.NULL)
                .put("isCharging", snap.charging)
                .toString()
        }

        @android.webkit.JavascriptInterface
        fun collectSafetyPatchSnapshot(): String {
            return try {
                kotlinx.coroutines.runBlocking {
                    kotlinx.coroutines.withTimeout(12_000) {
                        SafetyPatchLiveProbe.collect(activity.applicationContext)
                    }
                }
            } catch (t: Throwable) {
                Log.e(TAG, "collectSafetyPatchSnapshot failed", t)
                """{"batteryPct":null,"isCharging":false,"lat":null,"lng":null,"locationStatus":"location_unavailable"}"""
            }
        }

        /**
         * 쿠팡 제휴 딥링크를 연 뒤 VLUE로 복귀해 24시간 정산 세션만 남긴다.
         * host 는 link.coupang.com / coupang.com 만 허용한다.
         */
        @android.webkit.JavascriptInterface
        fun openAffiliateAndReturn(url: String?) {
            val u = url?.trim().orEmpty()
            val host = try {
                Uri.parse(u).host?.lowercase().orEmpty()
            } catch (_: Exception) {
                ""
            }
            val allowed = host == "link.coupang.com" || host == "coupang.com" || host == "www.coupang.com"
            if (!u.startsWith("https://") || !allowed) return
            activity.runOnUiThread {
                try {
                    val view = Intent(Intent.ACTION_VIEW, Uri.parse(u)).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    val coupangInstalled = activity.packageManager.getLaunchIntentForPackage("com.coupang.mobile") != null
                    if (coupangInstalled) view.setPackage("com.coupang.mobile")
                    try {
                        activity.startActivity(view)
                    } catch (_: Exception) {
                        view.`package` = null
                        activity.startActivity(view)
                    }
                    activity.window.decorView.postDelayed({
                        val back = Intent(activity, MainActivity::class.java).apply {
                            addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                        }
                        activity.startActivity(back)
                    }, 1100)
                } catch (e: Exception) {
                    Log.e(TAG, "openAffiliateAndReturn failed", e)
                }
            }
        }

        /** https·앱스킴 — WebView 내 로드 대신 외부 브라우저/네이티브 앱으로 열어 /app 셸 유지 */
        @android.webkit.JavascriptInterface
        fun openExternalUrl(url: String?) {
            val u = url?.trim().orEmpty()
            if (u.isEmpty()) return
            activity.runOnUiThread {
                try {
                    activity.openExternalUrlInternal(u)
                } catch (e: Exception) {
                    Log.e(TAG, "openExternalUrl failed: $u", e)
                    Toast.makeText(activity, "페이지를 열 수 없습니다.", Toast.LENGTH_SHORT).show()
                }
            }
        }

        /** 네이버지도 appname 등 — flavor별 applicationId */
        @android.webkit.JavascriptInterface
        fun getApplicationId(): String = activity.packageName

        /**
         * 외부 내비/지도 스킴 실행. 실패 시 fallbackUrl 또는 Play Store(packageName).
         */
        @android.webkit.JavascriptInterface
        fun openExternalNav(
            appId: String?,
            url: String?,
            fallbackUrl: String?,
            packageName: String?
        ) {
            val primary = url?.trim().orEmpty()
            val fallback = fallbackUrl?.trim().orEmpty()
            val pkg = packageName?.trim().orEmpty()
            activity.runOnUiThread {
                try {
                    if (primary.isNotEmpty()) {
                        val view = Intent(Intent.ACTION_VIEW, Uri.parse(primary)).apply {
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            if (pkg.isNotEmpty()) setPackage(pkg)
                        }
                        try {
                            activity.startActivity(view)
                            return@runOnUiThread
                        } catch (_: Exception) {
                            if (pkg.isNotEmpty()) {
                                try {
                                    view.`package` = null
                                    activity.startActivity(view)
                                    return@runOnUiThread
                                } catch (_: Exception) {
                                    /* fallback below */
                                }
                            }
                        }
                    }
                    val storeOrWeb =
                        fallback.ifBlank {
                            if (pkg.isNotEmpty()) "market://details?id=$pkg" else ""
                        }
                    if (storeOrWeb.isNotEmpty()) {
                        activity.openExternalUrlInternal(storeOrWeb)
                    } else {
                        Toast.makeText(activity, "연결할 앱을 찾을 수 없습니다.", Toast.LENGTH_SHORT).show()
                    }
                } catch (e: Exception) {
                    Log.e(TAG, "openExternalNav failed appId=$appId url=$primary", e)
                    try {
                        if (pkg.isNotEmpty()) {
                            activity.startActivity(
                                Intent(
                                    Intent.ACTION_VIEW,
                                    Uri.parse("market://details?id=$pkg")
                                ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            )
                        }
                    } catch (e2: Exception) {
                        Toast.makeText(activity, "앱을 열 수 없습니다.", Toast.LENGTH_SHORT).show()
                        Log.e(TAG, "openExternalNav store fallback failed", e2)
                    }
                }
            }
        }

        /**
         * 카카오내비 — Navi SDK navigateIntent (WGS84). 미설치 시 Play Store.
         * @param name 목적지 표시명
         * @param lng 경도(x)
         * @param lat 위도(y)
         */
        @android.webkit.JavascriptInterface
        fun openKakaoNavi(name: String?, lng: String?, lat: String?) {
            val destName = name?.trim().orEmpty().ifBlank { "목적지" }
            val x = lng?.trim().orEmpty()
            val y = lat?.trim().orEmpty()
            activity.runOnUiThread {
                try {
                    if (x.isEmpty() || y.isEmpty()) {
                        Toast.makeText(activity, "목적지 좌표가 없습니다.", Toast.LENGTH_SHORT).show()
                        return@runOnUiThread
                    }
                    val navi = com.kakao.sdk.navi.NaviClient.instance
                    if (!navi.isKakaoNaviInstalled(activity)) {
                        activity.startActivity(
                            Intent(
                                Intent.ACTION_VIEW,
                                Uri.parse(com.kakao.sdk.navi.Constants.WEB_NAVI_INSTALL)
                            ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                        )
                        return@runOnUiThread
                    }
                    val intent =
                        navi.navigateIntent(
                            com.kakao.sdk.navi.model.Location(destName, x, y),
                            com.kakao.sdk.navi.model.NaviOption(
                                coordType = com.kakao.sdk.navi.model.CoordType.WGS84
                            )
                        )
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                    activity.startActivity(intent)
                } catch (e: Exception) {
                    Log.e(TAG, "openKakaoNavi failed", e)
                    try {
                        activity.openExternalUrlInternal("market://details?id=com.locnall.KimGiSa")
                    } catch (e2: Exception) {
                        Toast.makeText(activity, "카카오내비를 열 수 없습니다.", Toast.LENGTH_SHORT).show()
                        Log.e(TAG, "openKakaoNavi store fallback failed", e2)
                    }
                }
            }
        }

        @android.webkit.JavascriptInterface
        fun getAppLockStatusJson(): String {
            AppLockStore.init(activity)
            return AppLockStore.statusJson()
        }

        @android.webkit.JavascriptInterface
        fun setAppLockEnabled(value: String) {
            activity.runOnUiThread {
                AppLockStore.init(activity)
                val on = value == "1" || value.equals("true", ignoreCase = true)
                if (on && !AppLockStore.hasPin()) {
                    activity.pinLock.showSetup()
                    return@runOnUiThread
                }
                AppLockStore.setAppLockEnabled(on)
                activity.dispatchWebCustomEvent(
                    "vlue-app-lock-status",
                    AppLockStore.statusJson()
                )
            }
        }

        @android.webkit.JavascriptInterface
        fun requestAppPinSetup(requestId: String?) {
            activity.runOnUiThread {
                activity.pinLock.showSetup(requestId.orEmpty())
            }
        }

        @android.webkit.JavascriptInterface
        fun requestAuth(requestId: String?) {
            activity.runOnUiThread {
                activity.webView.visibility = View.VISIBLE
                activity.pinLock.showAuthRequest(requestId.orEmpty())
            }
        }

        /** ReactNativeWebView.postMessage / VlueAppLock 공통 진입 */
        @android.webkit.JavascriptInterface
        fun onWebMessage(raw: String?) {
            val msg = raw.orEmpty().trim()
            if (msg.isEmpty()) return
            activity.runOnUiThread {
                try {
                    if (msg == "requestAuth") {
                        activity.pinLock.showAuthRequest("")
                        return@runOnUiThread
                    }
                    val o = JSONObject(msg)
                    when (o.optString("type", o.optString("action", ""))) {
                        "requestAuth" -> activity.pinLock.showAuthRequest(o.optString("requestId", ""))
                        "requestAppPinSetup", "setupPin" ->
                            activity.pinLock.showSetup(o.optString("requestId", ""))
                        "confirmPinResetIdentity" -> {
                            if (o.optBoolean("ok", true)) activity.pinLock.allowResetAfterIdentity()
                        }
                    }
                } catch (_: Exception) {
                    if (msg.contains("requestAuth", ignoreCase = true)) {
                        activity.pinLock.showAuthRequest("")
                    }
                }
            }
        }

        @android.webkit.JavascriptInterface
        fun confirmPinResetIdentity(ok: String?) {
            activity.runOnUiThread {
                if (ok == "1" || ok.equals("true", ignoreCase = true)) {
                    activity.pinLock.allowResetAfterIdentity()
                }
            }
        }

        @android.webkit.JavascriptInterface
        fun requestFamilyProtectionPermissions() {
            activity.runOnUiThread { activity.requestFamilyProtectionPermissions() }
        }
    }

    companion object {
        const val EXTRA_REQUEST_PERMISSIONS = "request_permissions"
        const val EXTRA_REQUEST_DIALER_ROLE = "request_dialer_role"
        const val EXTRA_OPEN_APP_SETTINGS = "open_app_settings"
        const val EXTRA_OPEN_CERT = "open_cert"
        private const val REQ_PHONE = 4102
        private const val REQ_SMS = 4104
        private const val REQ_FAMILY = 4103
        private const val REQ_LOCATION = 4105
        private const val TAG = "VlueMainActivity"
    }
}
