package kr.vlue.calloverlay

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.graphics.Color
import android.graphics.Outline
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.TypedValue
import android.media.AudioManager
import android.telecom.TelecomManager
import android.telephony.TelephonyCallback
import android.telephony.TelephonyManager
import java.util.concurrent.Executor
import androidx.core.content.ContextCompat
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.view.ViewOutlineProvider
import android.view.WindowManager
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.view.animation.DecelerateInterpolator
import kotlin.math.abs
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.app.NotificationCompat
import kr.vlue.calloverlay.companion.CompanionOverlayController
import kr.vlue.calloverlay.companion.CompanionOverlaySession
import kr.vlue.calloverlay.companion.MiniCaseVisibility
import kr.vlue.calloverlay.companion.BigPushShowcaseBar
import kr.vlue.calloverlay.companion.OutgoingShowcaseGate
import kr.vlue.calloverlay.companion.ForegroundPackageProbe
import kr.vlue.calloverlay.companion.CompactIncomingMetrics
import kr.vlue.calloverlay.companion.OverlayContext
import kr.vlue.calloverlay.companion.OverlayContextDetector
import kr.vlue.calloverlay.companion.OverlayPosition
import kr.vlue.calloverlay.companion.OverlayPositionManager
import kr.vlue.calloverlay.companion.OverlayState
import kr.vlue.calloverlay.companion.OverlayTriggerEvent
import kr.vlue.calloverlay.companion.ScreenState
import kr.vlue.calloverlay.companion.ScreenStateDetector
import kr.vlue.calloverlay.companion.UsageAccessHelper
import kr.vlue.calloverlay.dcp.CallPathLookupMerge
import kr.vlue.calloverlay.dcp.CallPathReasonCopy
import kr.vlue.calloverlay.dcp.CallPathSession
import kr.vlue.calloverlay.dcp.ContactSafeCarePayload
import kr.vlue.calloverlay.dcp.ContactSafeCarePolicy
import kr.vlue.calloverlay.dcp.PublicDirectorySafePayload
import kr.vlue.calloverlay.dcp.VlueAuthMemberPopupPolicy
import kr.vlue.calloverlay.dcp.DcpAbnormalWarningView
import kr.vlue.calloverlay.dcp.DcpPopupPolicy
import kr.vlue.calloverlay.dcp.NationalAgencyWhitelist
import kr.vlue.calloverlay.dcp.UnregisteredNumberPopup
import kr.vlue.calloverlay.diagnostics.CompanionBigPushDiag
import kr.vlue.calloverlay.incall.VlueInCallController
import kr.vlue.calloverlay.diagnostics.CompanionRuntimeStabilityDiag
import kr.vlue.calloverlay.diagnostics.DiagnosticsFeature
import kr.vlue.calloverlay.diagnostics.DiagnosticsSessionStore
import kr.vlue.calloverlay.diagnostics.NormalOverlayProbe
import kr.vlue.calloverlay.diagnostics.OemDeviceProbe
import kr.vlue.calloverlay.diagnostics.OverlayDiagTracker
import kr.vlue.calloverlay.diagnostics.OverlayFailureReason
import kr.vlue.calloverlay.diagnostics.ReleaseDebugGate
import kr.vlue.calloverlay.diagnostics.perf.CompanionPerfTracker
import kr.vlue.calloverlay.diagnostics.recovery.CompanionRecoveryTracker
import kr.vlue.calloverlay.showcase.ShowcaseProximitySensor
import android.content.ComponentCallbacks2
import android.content.res.Configuration

/**
 * Companion Overlay FGS — docs/architecture/companion-overlay.md
 * 상태: BIG_PUSH | SHOWCASE | MINI_CASE (단일). 기본 전화앱을 대체하지 않는다.
 */
class CallOverlayService : Service() {
    private var windowManager: WindowManager? = null
    private var rootContainer: FrameLayout? = null
    private var nativeBanner: LinearLayout? = null
    /** 오버레이 웹 문서 로드 실패(404/5xx/네트워크) 시 네이티브 폴백 뷰 (BigPush 바 / 발신 로고) */
    private var overlayFallbackView: android.view.View? = null
    private var overlayLoadFailed: Boolean = false
    private var overlayLoadFailCount: Int = 0
    private var webView: WebView? = null
    private var overlayBannerAds: VlueBannerAdManager? = null
    private var layoutParams: WindowManager.LayoutParams? = null
    private var dismissing = false
    private val companion = CompanionOverlayController()
    private val mainHandler = Handler(Looper.getMainLooper())
    private var pendingCardJson: String? = null
    private var pendingVerified: Boolean = false
    private var currentPhone: String = ""
    private var currentOutgoing: Boolean = false
    /** 직전에 load 한 오버레이 발신 여부 — 방향 바뀌면 문서 강제 리로드 */
    private var lastLoadedOutgoing: Boolean? = null
    /**
     * 이 WebView 에 이미 올라간 통화 문서 키(번호+방향).
     * 같은 통화의 카드 갱신·connected·restore 에서 loadUrl 하면
     * React 트리가 죽고 DCC 가 빈 화면으로 다시 부팅된다.
     */
    private var liveOverlayDocumentKey: String? = null
    /** 문서 로드 / 데이터 갱신 / 렌더러 복구를 한 통화 기준으로 가른다. */
    private val overlaySession = CompanionOverlaySession()
    /** 마지막으로 웹에 넣은 카드 JSON — 동일 페이로드 재주입으로 enrich 를 다시 열지 않음 */
    private var lastInjectedCardJson: String? = null
    private var currentDcpRoute: String = ""
    private var keypadOpen = false
    private var userMinimized = false
    /**
     * 인증 팝업 「확인」→ MiniCase 이후.
     * 웹 connected 가 notifyVlueAuthMemberReady 를 다시 보내 팝업/SHOWCASE 로
     * 되돌리면 Mini 창이 사라지고 BigPush 가 재부착된다 (이상춘 등 auth-only).
     */
    private var authPopupConfirmedToMini = false
    /**
     * MiniCase「쇼케이스 돌아가기」→ 중앙 인증/비정상 팝업만 표시 중.
     * MiniCase 창은 숨기고 ContextWatch 가 BigPush 로 접지 못하게 한다.
     * Mini 탭은 직전 쇼케이스 또는 팝업으로 복원한다.
     */
    private var authPopupOnlyMode = false
    /**
     * dismiss 중 들어온 다음 수신 — drop 하면 잔존 Mini/바 와 다음 콜이 어긋난다.
     * removeOverlayImmediate 직후 재실행.
     */
    private var pendingShowAfterDismiss: PendingShowOverlay? = null
    private data class PendingShowOverlay(
        val phone: String,
        val verified: Boolean,
        val outgoing: Boolean,
        val cardJson: String?,
        val dcpRoute: String
    )
    /** Call End 누락 시 홈에 오버레이 고착 방지 — 서비스 자체 IDLE 감시 */
    private var idleTelephonyCallback: TelephonyCallback? = null
    @Suppress("DEPRECATION")
    private var idlePhoneStateListener: android.telephony.PhoneStateListener? = null
    private var lastTelephonyStateForDismiss: Int = TelephonyManager.CALL_STATE_IDLE
    /** OFFHOOK·통화 오디오를 본 뒤에만 조용한 틱으로 종료를 확정한다. */
    private var sawLiveCallForEndWatch: Boolean = false
    private var idleConfirmStreak: Int = 0
    private var overlayShownAtElapsed: Long = 0L
    private val bigPushSettle400 = Runnable {
        if (!dismissing && companion.state == OverlayState.BIG_PUSH) {
            reevaluateForegroundContext("bigPush_settle_400")
        }
    }
    private val bigPushSettle1200 = Runnable {
        if (!dismissing && companion.state == OverlayState.BIG_PUSH) {
            reevaluateForegroundContext("bigPush_settle_1200")
        }
    }
    private val bigPushSettle2500 = Runnable {
        if (!dismissing && companion.state == OverlayState.BIG_PUSH) {
            reevaluateForegroundContext("bigPush_settle_2500")
        }
    }

    private fun cancelBigPushSettle() {
        mainHandler.removeCallbacks(bigPushSettle400)
        mainHandler.removeCallbacks(bigPushSettle1200)
        mainHandler.removeCallbacks(bigPushSettle2500)
    }

    private fun scheduleBigPushSettle() {
        cancelBigPushSettle()
        mainHandler.postDelayed(bigPushSettle400, 400L)
        mainHandler.postDelayed(bigPushSettle1200, 1_200L)
        mainHandler.postDelayed(bigPushSettle2500, 2_500L)
    }
    private var screenStateDetector: ScreenStateDetector? = null
    /** Answer 직후 ContextWatch 가 OTHER_APP 로 쇼케이스를 깨지 않게 */
    private var showcaseHoldUntilElapsed: Long = 0L
    /** Mini→풀 직후 고스트 click 용 짧은 가드 (의도적 통화화면 보기는 막지 않음) */
    private var restoreGhostGuardUntilElapsed: Long = 0L
    /** 풀스크린 레이아웃이 커밋된 뒤에만 웹 쇼케이스를 연다. 작은 창에서 먼저 펼치면 잘린 먹통이 된다. */
    private var showcaseWebExpandPending: Boolean = false
    /**
     * MATCH_PARENT 를 넣어도 측정 높이는 한 프레임 동안 로고(409)·미니(293)로 남는다.
     * 이 잠금 동안 --vlue-overlay-h / resize / 미니 좌표 반영을 하지 않는다.
     */
    private var fullscreenHeightLock: Boolean = false
    private var fullscreenHeightLockAttempts: Int = 0
    private var fullscreenSettleGen: Int = 0
    private var fullscreenChromePublished: Boolean = false
    private var lastChromeSignature: String = ""
    private var lastDeliveredWebCallState: String = ""
    private val pendingFullscreenCallStates = mutableListOf<String>()
    /**
     * Mini 탭 복원 중. enterShowcaseLayout → applyLayout → commitFullscreen 이
     * allowFromMiniRestore 없이 mayCommit 을 다시 타면, 이미 연 쇼케이스도 거부되고
     * 창은 미니 높이로 남는다. 그 사이 웹이 펼치면 사진처럼 미니 틀 안에 쇼케이스 크롬이 끼인다.
     */
    private var fullscreenRestoreBypass: Boolean = false
    /**
     * 이 통화에서 자동으로 고른 화면. 늦은 조회가 더 낮은 화면으로 바꾸지 못한다.
     * 규격 §3 commit once / [CallUiPhasePolicy.mayReplaceCommittedPhase].
     */
    private var committedAnswerPhase: CallUiPhasePolicy.Phase = CallUiPhasePolicy.Phase.BIG_PUSH
    /** 이 통화에서 풀 쇼케이스를 한 번 연 뒤, 미니 탭은 다시 그 쇼케이스로 돌아간다. */
    private var showcaseOpenedThisCall: Boolean = false
    /** 발신: 상대 응답(STATE_ACTIVE / notifyConnected) 후에만 true — 다이얼 OFFHOOK 만으로는 Showcase 금지 */
    private var remoteConnected: Boolean = false
    /**
     * 발신: 중앙 VLUÉ 로고 탭 후에만 팝업/쇼케이스 자동 경로 허용 (규격 §3b).
     * 수신은 항상 무시(정책이 incoming 을 즉시 허용).
     */
    private var outgoingExpandRequestedByUser: Boolean = false
    /** 현재 중앙 팝업이 「미등록 번호 안심팝업」인가 — 더 높은 티어 결과가 늦게 오면 제자리 업그레이드 */
    private var unregisteredPopupShown: Boolean = false
    /** 현재 수신 링잉 시작(wall ms, -3s 여유). 0 = 미기록 */
    private var ringingSinceWallMs: Long = 0L
    /**
     * 미등록 팝업의 「스팸/피싱 제보 및 신고하기」를 사용자가 눌렀다.
     * 이때만 미인증 번호가 신고 패널(FULL_SHOWCASE)로 열린다 (계약 §3a rule 6).
     */
    private var unregisteredReportRequested: Boolean = false
    /** 발신 중앙 로고 오버레이 창 한 변 (dp) — 전체화면 금지 */
    private val outgoingLogoWindowDp: Int = 156
    /** 사용자가 드래그한 발신 로고 창 좌표(TOP|START). null이면 중앙. */
    private var outgoingLogoDragX: Int? = null
    private var outgoingLogoDragY: Int? = null
    /** BigPush 가장자리 피크 (MiniCase 패리티) — OverlayState 는 BIG_PUSH 유지 */
    private var bigPushPeeking: Boolean = false
    private var overlayModal: Boolean = false
    /** 피크 시 WebView 대신 동일한 좌/우 엣지 탭 */
    private var bigPushPeekTab: FrameLayout? = null
    private var bigPushPeekOnRight: Boolean = false
    /** BIG_PUSH/Mini → FULLSCREEN 부드러운 전환 (웹 0.42s 와 동기) */
    private var fullscreenExpandAnimator: ValueAnimator? = null
    /** DCP 정상/비정상 팝업 — BigPush 창과 분리(WRAP_CONTENT) */
    private var dcpPopupView: android.view.View? = null
    private var dcpPopupParams: WindowManager.LayoutParams? = null
    private var dcpPopupDestroyAds: (() -> Unit)? = null
    /** 설정 DCP 테스트 — 전체 오버레이 없이 팝업만 */
    private var dcpPopupOnly = false
    /** Phase 5-C — Memory callback 관찰만 (동작 변경 없음) */
    private var memoryCallbacks: ComponentCallbacks2? = null

    /**
     * 중앙 팝업 표시 게이트용 「수화됨」.
     * 발신: 실제 연결(remoteConnected) 또는 사용자가 미니버블을 탭(원터치) — 탭이 unlock.
     * 수신: remoteConnected 또는 통화 이미 수화.
     */
    private fun isCallAnsweredForPopup(): Boolean =
        if (currentOutgoing) remoteConnected || outgoingExpandRequestedByUser
        else remoteConnected || isCallAlreadyAnswered()

    /**
     * 탭/수화 시점에 카드가 비었거나 조회 대기면 메모리 프리패치 결과로 즉시 채운다.
     * 프리패치에도 없으면 미등록 확정 — 「검색 중」 상태를 사용자에게 절대 보이지 않는다.
     * 나중에 더 높은 티어가 도착하면 [applyCallInfoUpdate] 가 제자리 업그레이드한다.
     */
    private fun adoptPrefetchedCardIfPending(source: String, allowUnregisteredFallback: Boolean) {
        val json = pendingCardJson
        if (!json.isNullOrBlank() && !isLookupPendingCard(json)) return
        val entry = CallPrefetchCache.peek(currentPhone)
        val adopted =
            when {
                entry != null -> entry.rawJson ?: UnregisteredNumberPopup.json(currentPhone)
                allowUnregisteredFallback -> UnregisteredNumberPopup.json(currentPhone)
                else -> return
            }
        pendingCardJson = adopted
        pendingVerified = entry?.result?.verified ?: false
        bindDcpRoute(currentPhone, currentDcpRoute, adopted)
        webView?.let { wv ->
            if (!wv.url.isNullOrBlank()) injectCardLookupJson(wv, adopted)
        }
        VlueBigPushTrace.lifecycle(
            "PREFETCH_ADOPT",
            "source=$source tier=${entry?.tier?.name ?: "UNREGISTERED(none)"}"
        )
    }

    /** Derived — OverlayState SoT. 저장 flag 아님. */
    private fun isInCallOverlayState(): Boolean =
        companion.state == OverlayState.SHOWCASE || companion.state == OverlayState.MINI_CASE

    /**
     * Showcase 즉시 진입 여부.
     * 발신 다이얼(OFFHOOK)은 false → BigPush. 수신 Answer(OFFHOOK) 또는 remoteConnected 만 true.
     */
    private fun shouldEnterShowcaseNow(outgoing: Boolean): Boolean =
        OutgoingShowcaseGate.shouldEnterShowcaseNow(
            outgoing = outgoing,
            remoteConnected = remoteConnected,
            inCallOverlayState = isInCallOverlayState(),
            telephonyOffhook = telephonyCallState() == TelephonyManager.CALL_STATE_OFFHOOK
        )

    /** Diagnostics 관찰만 — Controller 상태는 이미 반영된 snapshot을 기록 */
    private fun publishCompanion(
        trigger: OverlayTriggerEvent,
        userAction: Boolean = false
    ) {
        OverlayDiagTracker.publishCompanion(companion.snapshot(), trigger, userAction)
    }

    override fun onBind(intent: Intent?): IBinder? {
        CompanionRecoveryTracker.recordServiceLifecycle("ON_BIND")
        return null
    }

    override fun onUnbind(intent: Intent?): Boolean {
        CompanionRecoveryTracker.recordServiceLifecycle("ON_UNBIND")
        return super.onUnbind(intent)
    }

    override fun onRebind(intent: Intent?) {
        CompanionRecoveryTracker.recordServiceLifecycle("ON_REBIND")
        super.onRebind(intent)
    }

    override fun onCreate() {
        super.onCreate()
        OverlayAssetServer.init(this)
        CompanionRuntimeStabilityDiag.mark("SERVICE_ON_CREATE", "CallOverlayService.onCreate")
        CompanionRecoveryTracker.recordServiceLifecycle("ON_CREATE")
        VlueBigPushTrace.bind(this)
        val instanceId = OverlayDiagTracker.onServiceCreated()
        OverlayDiagTracker.onForegroundStarted()
        VlueBigPushTrace.step(
            4,
            "CallOverlayService.onCreate()",
            "overlayInstanceId=$instanceId fgsStartAt=${OverlayDiagTracker.foregroundStartedAtMs}"
        )
        createNotificationChannel()
        if (!VlueForegroundHelper.start(this, NOTIFICATION_ID, buildNotification())) {
            android.util.Log.e(
                "CallOverlayService",
                "foreground start denied — stop without killing the process"
            )
            stopSelf()
            return
        }
        activeInstance = this
        OverlayDiagTracker.setOemDeviceInfo(OemDeviceProbe.collect(this))
        OverlayDiagTracker.refreshSecurityAuditReport()
        startScreenStateDetector()
        startContextWatch()
        registerMemoryCallbackObserver()
        registerIdleTelephonyWatch()
        /* 콜백 기준 상태만 동기화 — getCallState() IDLE 로 발신 직후 BigPush 를 죽이지 않음 */
        lastTelephonyStateForDismiss = telephonyCallState()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        CompanionRecoveryTracker.recordServiceLifecycle(
            "ON_START_COMMAND",
            "action=${intent?.action ?: "(null)"}"
        )
        val action = intent?.action
        /* DISMISS / probe 는 인증과 무관. 그 외 BigPush·Showcase 진입은 인증 필수. */
        if (action != ACTION_DISMISS &&
            action != ACTION_NORMAL_OVERLAY_PROBE &&
            !LetteringAuthGate.canRunCallOverlay(this)
        ) {
            val reason = LetteringAuthGate.denyReason(this)
            VlueBigPushTrace.skip(5, "auth_gate=$reason — CallOverlayService blocked")
            android.util.Log.w("CallOverlayService", "blocked overlay: auth_gate=$reason action=$action")
            dismissOverlay()
            stopSelfTraced("auth_gate_$reason")
            return START_NOT_STICKY
        }
        when (intent?.action) {
            ACTION_NORMAL_OVERLAY_PROBE -> {
                if (!ReleaseDebugGate.allowDiagProbe()) {
                    CompanionRecoveryTracker.recordServiceLifecycle(
                        "ON_START_COMMAND",
                        "NORMAL_OVERLAY_PROBE blocked on release"
                    )
                    stopSelfTraced("normalProbeReleaseBlocked")
                    return START_NOT_STICKY
                }
                runNormalOverlayProbe()
                return START_NOT_STICKY
            }
            ACTION_DISMISS -> {
                dismissOverlay()
                return START_NOT_STICKY
            }
            ACTION_CONNECTED -> {
                val trusted = intent.getBooleanExtra(EXTRA_TRUSTED_PEER_CONNECTED, false)
                enterShowcaseFromAnswer(
                    source = if (trusted) "ACTION_CONNECTED_trusted" else "ACTION_CONNECTED",
                    trustedPeerConnected = trusted
                )
                return START_NOT_STICKY
            }
            ACTION_ENDED_KEEP -> {
                /* Companion MVP: Call End = 전 Overlay 즉시 제거. keep 경로 비활성 */
                if (CompanionMvpConfig.DELEGATE_CALL_UI) {
                    dismissOverlay()
                } else {
                    companion.onRestoreShowcase(OverlayContext.IN_CALL)
                    publishCompanion(OverlayTriggerEvent.USER_RESTORE)
                    applyLayoutFromController(source = "ACTION_ENDED_KEEP")
                notifyWebCallState("ended_keep_overlay")
                }
                return START_NOT_STICKY
            }
            ACTION_UPDATE_CALL_INFO -> {
                val phone = intent.getStringExtra(EXTRA_PHONE).orEmpty()
                val verified = intent.getBooleanExtra(EXTRA_VERIFIED, false)
                val outgoing = intent.getBooleanExtra(EXTRA_OUTGOING, false)
                val cardJson = intent.getStringExtra(EXTRA_CARD_JSON)
                val dcpRoute = intent.getStringExtra(EXTRA_DCP_ROUTE).orEmpty()
                applyCallInfoUpdate(phone, verified, outgoing, cardJson, dcpRoute)
                return START_NOT_STICKY
            }
            ACTION_DCP_TEST_POPUP -> {
                showDcpTestPopupOnly(
                    phone = intent.getStringExtra(EXTRA_PHONE).orEmpty().ifBlank { "112" },
                    cardJson = intent.getStringExtra(EXTRA_CARD_JSON),
                    dcpRoute = intent.getStringExtra(EXTRA_DCP_ROUTE).orEmpty()
                )
                return START_NOT_STICKY
            }
        }
        val phone = intent?.getStringExtra(EXTRA_PHONE).orEmpty()
        val verified = intent?.getBooleanExtra(EXTRA_VERIFIED, false) ?: false
        val outgoing = intent?.getBooleanExtra(EXTRA_OUTGOING, false) ?: false
        val cardJson = intent?.getStringExtra(EXTRA_CARD_JSON)
        val dcpRoute = intent?.getStringExtra(EXTRA_DCP_ROUTE).orEmpty()
        VlueBigPushTrace.step(
            5,
            "CallOverlayService.onStartCommand()",
            "phone=${ReleaseDebugGate.maskPhoneForLog(phone)} verified=$verified outgoing=$outgoing action=${intent?.action} " +
                "alreadyAttached=${rootContainer?.isAttachedToWindow == true} dcpRoute=$dcpRoute"
        )
        showOverlay(phone, verified, outgoing, cardJson, dcpRoute)
        return START_NOT_STICKY
    }

    private fun showOverlay(
        phone: String,
        verified: Boolean,
        outgoing: Boolean,
        cardJson: String? = null,
        dcpRoute: String = ""
    ) {
        if (overlayShownAtElapsed == 0L) {
            overlayShownAtElapsed = android.os.SystemClock.elapsedRealtime()
        }
        if (dismissing) {
            pendingShowAfterDismiss =
                PendingShowOverlay(phone, verified, outgoing, cardJson, dcpRoute)
            CompanionRuntimeStabilityDiag.noteStaleEvent(
                "SHOW_OVERLAY",
                "showOverlay",
                detail = "dismissing→queued"
            )
            return
        }
        cancelBigPushSettle()
        val alreadyAttached = rootContainer?.isAttachedToWindow == true
        val answered = shouldEnterShowcaseNow(outgoing)
        /*
         * 팝업 확인 후 MiniCase 유지 중 — 카드 갱신/재진입이 BigPush·SHOWCASE 로 되돌리지 않음.
         * answered(remoteConnected) 여부와 무관 — 인증 확인 직후 connected 알림이 와도 Mini 유지.
         */
        if (userMinimized &&
            companion.state == OverlayState.MINI_CASE &&
            CompanionRuntimeStabilityDiag.isCallSessionActive()
        ) {
            currentOutgoing = outgoing
            pendingCardJson = cardJson ?: pendingCardJson
            pendingVerified = verified || pendingVerified
            bindDcpRoute(phone, dcpRoute, cardJson)
            currentPhone = phone
            if (!alreadyAttached) {
                attachOverlayWindow(
                    phone = phone,
                    verified = pendingVerified,
                    outgoing = outgoing,
                    cardJson = pendingCardJson,
                    asBigPush = false
                )
            } else if (webView != null && !cardJson.isNullOrBlank()) {
                injectCardLookupJson(webView, cardJson)
            }
            applyLayoutFromController(source = "showOverlay_keep_mini")
            notifyWebCallState("connected")
            notifyWebCallState("minimize_showcase")
            VlueBigPushTrace.lifecycle("SHOW_OVERLAY_KEEP_MINI", "phone=${ReleaseDebugGate.maskPhoneForLog(phone)}")
            return
        }
        val callState = telephonyCallState()
        currentOutgoing = outgoing
        if (outgoing && !answered) {
            outgoingExpandRequestedByUser = false
            outgoingLogoDragX = null
            outgoingLogoDragY = null
        }
        dcpPopupOnly = false
        bindDcpRoute(phone, dcpRoute, cardJson)
        /*
         * Call End 이후 enrich/queued FGS 가 세션 없이 IDLE 에서 showOverlay 를 다시 열면
         * 홈에 BigPush 가 고착된다.
         * 단, 발신 NEW_OUTGOING_CALL 직후는 세션은 살아 있는데 getCallState() 가 잠깐 IDLE —
         * 그 경우 BigPush 를 막으면 안 된다.
         */
        if (callState == TelephonyManager.CALL_STATE_IDLE &&
            !CompanionRuntimeStabilityDiag.isCallSessionActive()
        ) {
            CompanionRuntimeStabilityDiag.noteStaleEvent(
                "SHOW_OVERLAY_WHILE_IDLE",
                "showOverlay",
                detail = "alreadyAttached=$alreadyAttached state=${companion.state.name}"
            )
            if (alreadyAttached ||
                companion.state != OverlayState.IDLE ||
                dcpPopupView?.isAttachedToWindow == true
            ) {
                dismissOverlay()
            } else {
                stopSelfTraced("staleShowOverlayAfterCallEnd")
            }
            return
        }
        if (!CompanionRuntimeStabilityDiag.isCallSessionActive()) {
            overlayShownAtElapsed = android.os.SystemClock.elapsedRealtime()
            sawLiveCallForEndWatch = false
            idleConfirmStreak = 0
            CompanionRuntimeStabilityDiag.beginCallSession(
                if (answered) "showOverlay_answered" else "showOverlay_ringing"
            )
        }
        CompanionRuntimeStabilityDiag.mark("SHOW_OVERLAY_ENTER", "showOverlay")
        wakeScreenForCallOverlay()
        val canDraw = LetteringPermissionHelper.canDrawOverlays(this)
        CompanionRuntimeStabilityDiag.mark(
            "PERMISSION_GATE",
            "SHOW_OVERLAY_GATE",
            org.json.JSONObject().put("canDrawOverlays", canDraw)
        )
        val ctx = detectOverlayContext(forceRinging = !answered)
        companion.onIncoming(ctx)
        CompanionBigPushDiag.noteOnIncoming(companion.snapshot())
        CompanionBigPushDiag.noteOverlayPermissionCheck(
            context = this,
            source = CompanionBigPushDiag.SOURCE_SHOW_OVERLAY_GATE,
            canDrawOverlays = canDraw,
            callPhase = if (answered) "OFFHOOK" else "RINGING",
            screenState = companion.screenState.name,
            overlayState = companion.state.name,
            requestedWindowType = WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        )
        CompanionBigPushDiag.noteShowOverlayEnter(
            answered = answered,
            canDrawOverlays = canDraw,
            attached = alreadyAttached,
            snap = companion.snapshot()
        )
        OverlayDiagTracker.onShowOverlay()
        publishCompanion(OverlayTriggerEvent.INCOMING)
        VlueBigPushTrace.step(
            6,
            "showOverlay()",
            "file=CallOverlayService.kt phone=${ReleaseDebugGate.maskPhoneForLog(phone)} verified=$verified outgoing=$outgoing " +
                "answered=$answered alreadyAttached=$alreadyAttached " +
                companion.snapshot().toJson().toString() + " " +
                OverlayDiagTracker.detailSuffix()
        )

        /* Answer-before-BigPush: 수신 Answer 또는 발신 상대응답 후에만 SHOWCASE */
        if (answered) {
            if (userMinimized || authPopupConfirmedToMini || companion.state == OverlayState.MINI_CASE) {
                userMinimized = true
                if (companion.state != OverlayState.MINI_CASE) {
                    companion.onMinimize(
                        if (keypadOpen) OverlayContext.KEYPAD else OverlayContext.MINIMIZED
                    )
                }
                currentPhone = phone
                pendingCardJson = cardJson ?: pendingCardJson
                pendingVerified = verified || pendingVerified
                if (!alreadyAttached) {
                    attachOverlayWindow(
                        phone = phone,
                        verified = pendingVerified,
                        outgoing = outgoing,
                        cardJson = pendingCardJson,
                        asBigPush = false
                    )
                } else if (webView != null && !cardJson.isNullOrBlank()) {
                    injectCardLookupJson(webView, cardJson)
                }
                applyLayoutFromController(source = "answerBeforeBigPush_keep_mini")
                notifyWebCallState("connected")
                notifyWebCallState("minimize_showcase")
                VlueBigPushTrace.lifecycle(
                    "ANSWER_KEEP_MINI",
                    "phone=${ReleaseDebugGate.maskPhoneForLog(phone)} state=${companion.state.name}"
                )
                return
            }
            CompanionBigPushDiag.noteShowOverlayEarlyExit(
                reason = "ALREADY_ANSWERED",
                snap = companion.snapshot(),
                attached = alreadyAttached
            )
            CompanionBigPushDiag.noteBigPushSkipped("ALREADY_ANSWERED", companion.snapshot())
            VlueBigPushTrace.milestone(
                "ANSWER_DETECTED",
                "Answer Detected",
                seq = 6,
                detail = "answerBeforeBigPush outgoing=$outgoing remoteConnected=$remoteConnected"
            )
            /*
             * 인증-only·안심케어는 풀 SHOWCASE 금지 — enterShowcaseFromAnswer 와 동일 게이트.
             * (이전: onAnswer+fullscreen 만 호출 → 송출 OFF 회원도 빈 쇼케이스로 열림)
             */
            remoteConnected = true
            enterShowcaseFromAnswer("answerBeforeBigPush")
            return
        }

        if (!canDraw) {
            CompanionBigPushDiag.noteShowOverlayEarlyExit(
                reason = "NO_OVERLAY_PERMISSION",
                snap = companion.snapshot(),
                attached = alreadyAttached
            )
            OverlayDiagTracker.recordOverlayFailure(
                OverlayFailureReason.PERMISSION_DENIED,
                phase = "BIG_PUSH",
                detail = "SYSTEM_ALERT_WINDOW missing at showOverlay"
            )
            VlueBigPushTrace.skip(6, "NO_OVERLAY_PERMISSION at showOverlay")
            stopSelfTraced("noOverlayPermission")
            return
        }

        CompanionBigPushDiag.noteBigPushRequestBegin(companion.snapshot())
        CompanionRuntimeStabilityDiag.mark("BIG_PUSH_REQUEST_BEGIN", "showOverlay")
        val allowBigPush = companion.requestBigPush(ctx, callAlreadyAnswered = false)
        CompanionBigPushDiag.noteBigPushRequestResult(
            accepted = allowBigPush,
            snap = companion.snapshot(),
            rejectReason = companion.rejectedTransition
        )
        if (allowBigPush) {
            CompanionRuntimeStabilityDiag.mark("BIG_PUSH_ACCEPTED", "showOverlay")
        }
        publishCompanion(OverlayTriggerEvent.INCOMING)
        if (!allowBigPush) {
            val screenOff =
                companion.screenState == ScreenState.SCREEN_OFF ||
                    companion.screenState == ScreenState.AOD
            val reason =
                if (screenOff) OverlayFailureReason.SCREEN_OFF_POLICY
                else OverlayFailureReason.UNKNOWN
            CompanionBigPushDiag.noteShowOverlayEarlyExit(
                reason = "BIG_PUSH_REJECTED",
                snap = companion.snapshot(),
                attached = alreadyAttached
            )
            OverlayDiagTracker.recordOverlayFailure(
                reason = reason,
                phase = "BIG_PUSH",
                detail = companion.rejectedTransition ?: "requestBigPush rejected"
            )
            VlueBigPushTrace.skip(6, "requestBigPush rejected: ${companion.rejectedTransition}")
            stopSelfTraced("bigPushRejected")
            return
        }

        VlueBigPushTrace.milestone(
            "BIG_PUSH_REQUESTED",
            "BigPush Requested",
            seq = 6,
            detail = "pos=${companion.position.name} context=${companion.context.name}"
        )
        /* 기존 Window 재사용 — remove+add 는 BadToken/흰화면 유발 */
        if (alreadyAttached) {
            /*
             * 연속 수신: 직전 MiniCase/CONNECTED DOM 이 남으면 삼성 미니 UI 와 겹친다.
             * 번호 동일 여부와 관계없이 문서·미니 세션을 강제 리셋하고 BigPush 바로 복귀.
             */
            userMinimized = false
            authPopupConfirmedToMini = false
            authPopupOnlyMode = false
            bigPushPeeking = false
            applyLayoutFromController(source = "bigPush_reuseWindow")
            val phoneChanged = overlayPhoneChanged(phone)
            currentPhone = phone
            pendingCardJson = cardJson
            pendingVerified = verified
            val wv = webView
            if (wv != null && !IncomingNumberResolver.isUnknown(phone)) {
                /* 번호 동일 재사용은 URL 리로드 금지 — pending 투명→페인트 깜박임 */
                loadOverlayDocument(
                    wv,
                    phone,
                    verified,
                    outgoing,
                    cardJson,
                    forceNewDocument = phoneChanged
                )
            }
            syncDcpRoutePopup(cardJson, currentDcpRoute)
            syncOverlayChromeForState(source = "bigPush_reuseWindow")
            /* sync 전에 웹이 restoreHold 로 big_push 를 무시해도 idle→bar 로 MiniCase 해제 */
            notifyCompactCallChrome()
            /* 재사용 경로에서도 발신 상대응답 프로브 유지 (addView 때만 start 하면 누락) */
            if (outgoing && !remoteConnected) {
                OutgoingPeerConnectProbe.start(this)
            }
        } else {
            attachOverlayWindow(
                phone = phone,
                verified = verified,
                outgoing = outgoing,
                cardJson = cardJson,
                asBigPush = true
            )
        }
        /*
         * InCallActivity ACTIVITY_RESUMED 가 FGS/알림보다 늦을 수 있음 (DUT usagestats).
         * 재평가로 전체 UI→TOP / 다른앱→BOTTOM 분리 보정.
         */
        scheduleBigPushSettle()
    }

    /**
     * Window + WebView 부착. asBigPush=true 이면 PositionManager TOP/BOTTOM compact.
     */
    private fun attachOverlayWindow(
        phone: String,
        verified: Boolean,
        outgoing: Boolean,
        cardJson: String?,
        asBigPush: Boolean
    ) {
        val canDrawAttach = LetteringPermissionHelper.canDrawOverlays(this)
        CompanionBigPushDiag.noteOverlayPermissionCheck(
            context = this,
            source = CompanionBigPushDiag.SOURCE_ATTACH_GATE,
            canDrawOverlays = canDrawAttach,
            callPhase = if (asBigPush) "RINGING" else "OFFHOOK",
            screenState = companion.screenState.name,
            overlayState = companion.state.name,
            requestedWindowType = WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        )
        /*
         * Phase 6-I: Permission false 인데 addView 를 호출하면
         * BadToken/PERMISSION_DENIED 가 나고 Diagnostics 가 ATTACH 와 PERMISSION 을 혼동한다.
         * Samsung 사이드로드는 통화 중 canDraw=false — 무리한 addView 금지.
         */
        if (!LetteringPermissionHelper.mayAttachOverlay(this)) {
            val detail =
                if (LetteringPermissionHelper.isLikelySamsungCallOverlayRestricted(this)) {
                    "SAMSUNG_SIDELOAD_CALL_RESTRICT installer=${LetteringPermissionHelper.installerPackage(this)} " +
                        "appOps=${LetteringPermissionHelper.overlayAppOpsModeName(this)}"
                } else {
                    "NO_OVERLAY_PERMISSION appOps=${LetteringPermissionHelper.overlayAppOpsModeName(this)}"
                }
            OverlayDiagTracker.recordOverlayFailure(
                OverlayFailureReason.PERMISSION_DENIED,
                phase = if (asBigPush) "BIG_PUSH" else "SHOWCASE",
                detail = detail
            )
            LetteringPrefs.setLastOverlayError(this, detail)
            VlueBigPushTrace.skip(7, "ATTACH blocked: $detail")
            LetteringIncomingNotifier.post(this, phone, outgoing, forceFallback = true)
            /* addView 미호출 — onCallEnd 금지 */
            return
        }
        if (asBigPush) {
            CompanionBigPushDiag.noteAttachRequest(
                companion.snapshot(),
                attached = rootContainer?.isAttachedToWindow == true
            )
        }
        windowManager = getSystemService(WINDOW_SERVICE) as WindowManager
        if (asBigPush) {
            wakeScreenForCallOverlay()
        }
        val container = FrameLayout(this).apply {
            /*
             * BIG_PUSH: 투명 — 웹 LetteringIncomingNotification(home-glass) 바만 표시.
             * SHOWCASE/FULLSCREEN: 다크 베이스(WebView 흰 깜빡임 방지).
             */
            setBackgroundColor(
                if (asBigPush) Color.TRANSPARENT else Color.parseColor("#0B101B")
            )
        }

        /*
         * BigPush SoT = Web LetteringIncomingNotification(home-glass) — 앱 홈 쇼케이스바와 동일.
         * Native BigPushShowcaseBar 는 생성만 하고 항상 GONE (임의 UI 송출 금지).
         */
        val banner = BigPushShowcaseBar.create(
            context = this,
            phone = phone,
            verified = verified,
            outgoing = outgoing,
            cardJson = cardJson
        )
        nativeBanner = banner
        val bannerLp = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.WRAP_CONTENT,
            Gravity.TOP
        ).apply {
            marginStart = dp(10)
            marginEnd = dp(10)
            topMargin = dp(0)
            bottomMargin = dp(4)
        }
        banner.visibility = android.view.View.GONE
        container.addView(banner, bannerLp)

        val wv = WebView(this)
        LetteringJavascriptBridge.attach(wv, this)
        wv.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            /* 오버레이 CSS/JS 캐시로 미니케이스·바가 옛 스타일로 남는 것 방지 */
            cacheMode = WebSettings.LOAD_NO_CACHE
            userAgentString = VlueLetteringConfig.withAndroidUserAgent(userAgentString.orEmpty())
        }
        wv.setBackgroundColor(Color.TRANSPARENT)
        /*
         * HARDWARE 레이어는 반투명 라운드 보더를 좌측에서 잘라 먹는 경우가 많음 (MiniCase 증상).
         * NONE 이면 테두리 유지.
         */
        wv.setLayerType(android.view.View.LAYER_TYPE_NONE, null)
        /* BigPush도 앱 쇼케이스바(Web) — Native 바 숨김.
         * 발신 로고: 웹 pointer 좌표가 OEM WebView에서 깨져 네이티브 rawXY 드래그를 붙인다. */
        wv.visibility = android.view.View.VISIBLE
        if (asBigPush && outgoing) {
            attachOutgoingLogoDragGestures(wv)
        } else if (asBigPush) {
            attachBigPushDragGestures(wv)
        }
        wv.webChromeClient = overlayChromeClient()
        OverlayDebugLog.auditBundledAssets(this)
        wv.webViewClient = overlayWebViewClient()
        container.addView(
            wv,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        val peekTab = buildBigPushPeekTab()
        peekTab.visibility = android.view.View.GONE
        container.addView(
            peekTab,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        bigPushPeekTab = peekTab
        if (asBigPush && !outgoing) {
            attachBigPushDragGestures(peekTab)
        }

        val params = if (asBigPush && outgoing) {
            buildOutgoingLogoLayoutParams()
        } else if (asBigPush) {
            buildBigPushLayoutParams(companion.position)
        } else if (
            authPopupConfirmedToMini ||
            userMinimized ||
            companion.state == OverlayState.MINI_CASE
        ) {
            buildMiniCaseLayoutParams()
        } else {
            buildShowcaseLayoutParams()
        }

        VlueBigPushTrace.dumpOverlayPermissionProbe(
            context = this,
            params = params,
            phase = "pre-addView"
        )
        VlueBigPushTrace.dumpLayoutParams(params, "showOverlay LayoutParams pre-addView")

        val fromBottom = asBigPush && companion.position == OverlayPosition.BOTTOM
        /* BigPush: 즉시 표시 — alpha/slide 애니면 pending 투명 프레임과 겹쳐 한 번 깜박임 */
        if (asBigPush) {
            container.alpha = 1f
            container.translationY = 0f
        } else {
        container.alpha = 0f
            container.translationY = if (fromBottom) 120f else -120f
        }
        val attachPhase = if (asBigPush) "BIG_PUSH" else "SHOWCASE"
        OverlayDiagTracker.beginAttach(attachPhase)
        try {
            VlueBigPushTrace.addViewCall(
                "phone=${ReleaseDebugGate.maskPhoneForLog(phone)} type=${params.type} w=${params.width} h=${params.height} " +
                    "pos=${companion.position.name} state=${companion.state.name} " +
                    "canDrawOverlays=${LetteringPermissionHelper.canDrawOverlays(this)} " +
                    OverlayDiagTracker.detailSuffix()
            )
            OverlayDiagTracker.markAddViewBegin()
            if (asBigPush) {
                CompanionBigPushDiag.noteAddViewBegin(
                    snap = companion.snapshot(),
                    windowType = params.type,
                    flags = params.flags,
                    canDrawOverlays = LetteringPermissionHelper.canDrawOverlays(this)
                )
            }
            CompanionRuntimeStabilityDiag.mark("ADD_VIEW_BEGIN", if (asBigPush) "bigPush" else "showcase")
            val wm = windowManager
            wm?.addView(container, params)
            if (wm != null) OverlayWindowRegistry.hold(wm, container)
            OverlayDiagTracker.onAddView()
            OverlayDiagTracker.markAddViewSuccess()
            CompanionRuntimeStabilityDiag.mark("ADD_VIEW_SUCCESS", if (asBigPush) "bigPush" else "showcase")
            VlueBigPushTrace.addViewSuccess(container, params, "phone=${ReleaseDebugGate.maskPhoneForLog(phone)}")
            if (asBigPush) {
                CompanionBigPushDiag.noteAddViewSuccess(companion.snapshot())
                CompanionBigPushDiag.noteLayoutRequest(companion.snapshot(), source = "addView_initialParams")
                CompanionBigPushDiag.noteLayoutApplied(companion.snapshot(), source = "addView_initialParams")
                VlueBigPushTrace.milestone(
                    "BIG_PUSH_VISIBLE",
                    "BigPush Visible",
                    seq = 8,
                    detail = "addView SUCCESS pos=${companion.position.name}"
                )
                OverlayDiagTracker.markBigPushVisibleCommit()
                CompanionRuntimeStabilityDiag.mark("BIG_PUSH_VISIBLE", "addView_success")
                if (outgoing) {
                    OutgoingPeerConnectProbe.start(this)
                }
            }
            VlueBigPushTrace.recordOverlayAddViewProbe(
                context = this,
                probeKind = "CALL_OVERLAY_PROBE",
                result = "SUCCESS",
                params = params,
                extra = org.json.JSONObject()
                    .put("phone", ReleaseDebugGate.maskPhoneForLog(phone))
                    .put("phase", if (asBigPush) "big_push" else "showcase")
                    .put("overlayState", companion.state.name)
                    .put("overlayContext", companion.context.name)
                    .put("overlayPosition", companion.position.name)
            )
            VlueBigPushTrace.dumpOverlayVisibility(
                container,
                params,
                reactHint = "WebView not loaded yet (pre-loadUrl)"
            )
            LetteringPrefs.setLastCallEvent(this, "overlay_shown:$phone")
            if (asBigPush) {
                LetteringRingingActivity.requestFinish(this)
            }
            syncOverlayChromeForState(source = if (asBigPush) "attach_bigPush" else "attach_showcase")
        } catch (e: Exception) {
            val canDraw = LetteringPermissionHelper.canDrawOverlays(this)
            val reason = OemDeviceProbe.classifyFailure(e, canDrawOverlays = canDraw)
            OverlayDiagTracker.markAddViewFailed(reason, e, phase = attachPhase)
            if (asBigPush) {
                CompanionBigPushDiag.noteAddViewFailed(
                    snap = companion.snapshot(),
                    reason = reason,
                    error = e,
                    windowType = params.type,
                    layoutFlags = params.flags,
                    canDrawOverlays = canDraw,
                    oemInfo = OverlayDiagTracker.snapshotJson().optJSONObject("oemDeviceInfo")
                )
            }
            VlueBigPushTrace.dumpOverlayPermissionProbe(
                context = this,
                params = params,
                phase = "BadTokenException-or-addView-fail",
                error = e
            )
            VlueBigPushTrace.dumpLayoutParams(params, "LayoutParams AFTER addView FAIL")
            VlueBigPushTrace.addViewException(e)
            VlueBigPushTrace.recordOverlayAddViewProbe(
                context = this,
                probeKind = "CALL_OVERLAY_PROBE",
                result = "EXCEPTION",
                params = params,
                error = e,
                extra = org.json.JSONObject()
                    .put("phone", ReleaseDebugGate.maskPhoneForLog(phone))
                    .put("overlayState", companion.state.name)
                    .put("overlayPosition", companion.position.name)
                    .put("failureReason", reason.name)
            )
            android.util.Log.e("CallOverlay", "addView failed", e)
            LetteringPrefs.setLastOverlayError(
                this,
                "addView:${e.javaClass.simpleName}:${e.message}"
            )
            /*
             * Phase 6-H: addView 실패 시 onCallEnd/stopSelf 로 Showcase 를 죽이지 않는다.
             * 세션·Controller 유지. HUN 폴백만 (Companion Window 추가 금지).
             */
            LetteringIncomingNotifier.post(this, phone, outgoing, forceFallback = true)
            /* Activity 폴백 금지 — 홈/뒤로가기 가로챔 */
            return
        }
        rootContainer = container
        webView = wv
        overlayBannerAds?.destroy()
        overlayBannerAds = VlueBannerAdManager(this, container, wv)
        layoutParams = params
        ShowcaseProximitySensor.attach(this, wv)
        publishCompanion(
            if (asBigPush) OverlayTriggerEvent.INCOMING else OverlayTriggerEvent.ANSWER
        )
        /* 오버레이 BigPush 가 보이면 HUN 중복(깜빡임) 제거 — 실패 시에만 Notifier 폴백 */
        if (asBigPush) {
            LetteringIncomingNotifier.cancel(this)
        }

        currentPhone = phone
        currentOutgoing = outgoing
        if (asBigPush && System.currentTimeMillis() - ringingSinceWallMs > 45_000L) {
            /* 새 수신 시작 시각 (워치독 재기동으로 같은 링잉 중 갱신되지 않도록 45s 가드) — — 이후 InCallActivity resume 만 「풀 전화 UI」 증거로 인정 (직전 통화 stale 제외) */
            ringingSinceWallMs = System.currentTimeMillis() - 3_000L
        }
        pendingCardJson = cardJson
        pendingVerified = verified
        val forMiniCase =
            !asBigPush &&
                (userMinimized ||
                    authPopupConfirmedToMini ||
                    companion.state == OverlayState.MINI_CASE)
        wv.loadUrl(
            VlueLetteringConfig.overlayUrl(
                phone,
                verified,
                outgoing,
                currentDcpRoute,
                miniCase = forMiniCase
            )
        )
        CompanionPerfTracker.noteWebViewLoadStart()
        if (!cardJson.isNullOrBlank()) {
            injectCardLookupJson(wv, cardJson)
        }
        syncDcpRoutePopup(cardJson, currentDcpRoute)

        val animStart = android.os.SystemClock.elapsedRealtime()
        if (asBigPush) {
            CompanionPerfTracker.recordAnimationMs(0L)
            if (companion.state == OverlayState.BIG_PUSH) {
                CompanionBigPushDiag.noteBigPushVisible(
                    companion.snapshot(),
                    source = "attach_no_anim"
                )
            }
            VlueBigPushTrace.dumpOverlayVisibility(
                rootContainer,
                layoutParams,
                reactHint = "bigPush immediate alpha=1 webView=${webView != null}"
            )
        } else {
        container.animate()
            .alpha(1f)
            .translationY(0f)
            .setDuration(320)
            .setInterpolator(DecelerateInterpolator())
                .withEndAction {
                    CompanionPerfTracker.recordAnimationMs(
                        (android.os.SystemClock.elapsedRealtime() - animStart).coerceAtLeast(0L)
                    )
                    VlueBigPushTrace.dumpOverlayVisibility(
                        rootContainer,
                        layoutParams,
                        reactHint = "post-animate alpha=${rootContainer?.alpha} webView=${webView != null}"
                    )
                }
            .start()
        }
    }

    /**
     * Native Answer / OFFHOOK / ACTIVE → call UI phase per [CALL_OVERLAY_CONTRACT.md].
     * Decisions go through [CallUiPhasePolicy] — do not add parallel open paths.
     */
    private fun enterShowcaseFromAnswer(
        source: String,
        trustedPeerConnected: Boolean = false
    ) {
        if (dismissing) {
            CompanionRuntimeStabilityDiag.noteStaleEvent(
                "CONNECTED",
                source,
                detail = "enterShowcaseFromAnswer ignored dismissing=true"
            )
            return
        }
        /* 세션 플래그만 꺼진 채 오버레이가 남은 경우 — 수화 UI 를 버리지 않고 세션 복구 */
        if (!CompanionRuntimeStabilityDiag.isCallSessionActive()) {
            CompanionRuntimeStabilityDiag.beginCallSession("enterShowcaseFromAnswer_$source")
            VlueBigPushTrace.lifecycle(
                "CALL_SESSION_REACTIVATE",
                "source=$source — session was inactive, overlay still up"
            )
        }
        if (!CallUiPhasePolicy.mayAdvancePastBigPush(
                outgoing = currentOutgoing,
                remoteConnected = remoteConnected,
                dialingOrConnecting = VlueInCallController.isDialingOrConnecting(),
                hasActiveConnectedCall = VlueInCallController.hasConnectedActiveCall(),
                trustedPeerConnected = trustedPeerConnected,
                userTapRequested = currentOutgoing && outgoingExpandRequestedByUser
            )
        ) {
            VlueBigPushTrace.lifecycle(
                "ANSWER_HOLD_DIALING",
                "source=$source keep BigPush — CallUiPhasePolicy dialing gate " +
                    "trusted=$trustedPeerConnected"
            )
            restartOutgoingPeerProbeIfNeeded()
            return
        }
        CompanionRuntimeStabilityDiag.mark("ANSWER_DETECTED", source)
        CompanionRuntimeStabilityDiag.mark("CONTROLLER_ON_ANSWER", source)
        /*
         * v2 원터치: 다이얼링 중 사용자 탭으로 통과한 경우 remoteConnected 를 세우지 않는다.
         * (실제 ACTIVE 가 오면 프로브/InCall 경로가 라벨과 함께 확정)
         */
        val realConnect =
            !currentOutgoing ||
                remoteConnected ||
                VlueInCallController.hasConnectedActiveCall() ||
                !VlueInCallController.isDialingOrConnecting()
        if (realConnect) {
            OutgoingPeerConnectProbe.stop()
            remoteConnected = true
        }
        VlueBigPushTrace.milestone(
            "ANSWER_DETECTED",
            "Answer Detected",
            seq = 8,
            detail = source
        )

        /* 발신: 수화 후에도 중앙 로고 유지 — 사용자 탭 전까지 팝업/쇼케이스 금지 (§3b) */
        if (!CallUiPhasePolicy.mayAutoExpandAfterAnswer(
                outgoing = currentOutgoing,
                expandRequestedByUser = outgoingExpandRequestedByUser
            )
        ) {
            cancelAnswerUiResume()
            ensureOutgoingLogoWindowLayout()
            notifyWebCallState("outgoing_logo")
            notifyWebCallState("outgoing_connected")
            VlueBigPushTrace.lifecycle(
                "OUTGOING_LOGO_HOLD",
                "source=$source — wait user logo tap"
            )
            return
        }

        if (authPopupConfirmedToMini ||
            userMinimized ||
            companion.state == OverlayState.MINI_CASE
        ) {
            VlueBigPushTrace.lifecycle(
                "ANSWER_KEEP_MINI_PHASE",
                "source=$source state=${companion.state.name}"
            )
            return
        }

        /*
         * 메모리 프리패치 결과를 즉시 채택 (Zero Latency).
         * 수신 수화·발신 탭: 프리패치가 없으면 미등록 확정으로 안심팝업을 바로 연다.
         * 조회를 기다리며 BigPush 에 남기면 수화 후에도 팝업/쇼케이스가 안 뜬다.
         * 더 높은 티어가 늦게 오면 applyCallInfoUpdate 가 제자리 업그레이드한다.
         */
        adoptPrefetchedCardIfPending(
            source = source,
            allowUnregisteredFallback = !currentOutgoing || outgoingExpandRequestedByUser
        )

        val verified = pendingVerified || parseIsVerified(pendingCardJson)
        val safeCare = isContactSafeCare(pendingCardJson)
        val authOnly = VlueAuthMemberPopupPolicy.isAuthMemberOnly(pendingCardJson, verified)
        val pendingLookup =
            pendingCardJson.isNullOrBlank() || isLookupPendingCard(pendingCardJson)
        val contactName = DeviceContactsReader.resolveDisplayNameForSafeCare(this, currentPhone)
        val canPromote =
            !safeCare && !contactName.isNullOrBlank() &&
                (pendingLookup || !verified)
        val hasBroadcastContent =
            VlueAuthMemberPopupPolicy.hasBroadcastShowcaseContent(pendingCardJson)
        val pathAbnormal = isCurrentPathAbnormal(pendingCardJson)
        val unverifiedResolved =
            !pendingLookup &&
                !safeCare &&
                !verified &&
                !authOnly &&
                VlueAuthMemberPopupPolicy.isUnverifiedResolved(pendingCardJson)

        val phase =
            CallUiPhasePolicy.decideAfterAnswer(
                CallUiPhasePolicy.AnswerInput(
                    alreadyMiniOrAuthConfirmed = false,
                    isContactSafeCare = safeCare,
                    isAuthMemberOnly = authOnly,
                    hasBroadcastShowcaseContent = hasBroadcastContent,
                    canPromoteContactSafeCare = canPromote,
                    isUnverifiedResolved = unverifiedResolved,
                    isPathAbnormal = pathAbnormal,
                    reportRequested = unregisteredReportRequested
                )
            )
        VlueBigPushTrace.lifecycle(
            "CALL_UI_PHASE",
            "source=$source phase=${phase.name} verified=$verified pending=$pendingLookup " +
                "unverified=$unverifiedResolved pathAbnormal=$pathAbnormal"
        )

        when (phase) {
            CallUiPhasePolicy.Phase.MINI_CASE -> return
            CallUiPhasePolicy.Phase.CENTER_SAFE_POPUP -> {
                if (pathAbnormal) {
                    val verdict =
                        CallPathSession.lastVerdict ?: CallPathSession.consumeOrVerify(this)
                    if (!safeCare && canPromote) {
                        val name = contactName.orEmpty()
                        val json = ContactSafeCarePayload.toJson(currentPhone, name, verdict)
                        pendingCardJson = json
                        pendingVerified = false
                        bindDcpRoute(currentPhone, verdict.routeQuery, json)
                        VlueBigPushTrace.lifecycle(
                            "ANSWER_PROMOTE_CONTACT_SAFE_CARE_ABNORMAL",
                            "name=$name source=$source"
                        )
                    } else {
                        val raw = pendingCardJson.orEmpty()
                        if (raw.isNotBlank()) {
                            val merged =
                                CallPathLookupMerge.merge(raw, verdict, currentOutgoing)
                            pendingCardJson = merged.json
                            bindDcpRoute(
                                currentPhone,
                                merged.route.ifBlank { "abnormal" },
                                pendingCardJson
                            )
                        } else {
                            bindDcpRoute(currentPhone, "abnormal", pendingCardJson)
                        }
                        VlueBigPushTrace.lifecycle(
                            "ANSWER_PATH_ABNORMAL_SAFE_POPUP",
                            "source=$source — showcase blocked"
                        )
                    }
                    presentCenterSafePopup(source = source, authMember = false)
                    return
                }
                if (!safeCare && canPromote) {
                    val name = contactName.orEmpty()
                    val verdict = CallPathSession.lastVerdict ?: CallPathSession.consumeOrVerify(this)
                    val json = ContactSafeCarePayload.toJson(currentPhone, name, verdict)
                    pendingCardJson = json
                    pendingVerified = false
                    bindDcpRoute(currentPhone, verdict.routeQuery, json)
                    VlueBigPushTrace.lifecycle(
                        "ANSWER_PROMOTE_CONTACT_SAFE_CARE",
                        "name=$name source=$source"
                    )
                }
                presentCenterSafePopup(source = source, authMember = false)
                return
            }
            CallUiPhasePolicy.Phase.CENTER_AUTH_POPUP -> {
                presentCenterSafePopup(source = source, authMember = true)
                return
            }
            CallUiPhasePolicy.Phase.KEEP_BIG_PUSH,
            CallUiPhasePolicy.Phase.BIG_PUSH -> {
                val fromOutgoingLogoTap = source == "outgoing_logo_tap"
                val fromBarTap = source.startsWith("bigPush_bar_tap")
                if (fromOutgoingLogoTap || (fromBarTap && currentOutgoing)) {
                    /*
                     * 발신 로고 탭인데 조회 중/빈 경로 — peer 상단 바로 바꾸지 않음.
                     * 주소록 있으면 안심 팝업 승격, 없으면 중앙 로고 유지.
                     */
                    val name = DeviceContactsReader.resolveDisplayNameForSafeCare(this, currentPhone)
                    if (!name.isNullOrBlank() && !safeCare) {
                        val verdict =
                            CallPathSession.lastVerdict ?: CallPathSession.consumeOrVerify(this)
                        val json = ContactSafeCarePayload.toJson(currentPhone, name, verdict)
                        pendingCardJson = json
                        pendingVerified = false
                        bindDcpRoute(currentPhone, verdict.routeQuery, json)
                        VlueBigPushTrace.lifecycle(
                            "OUTGOING_LOGO_TAP_PROMOTE_SAFE",
                            "name=$name source=$source"
                        )
                        presentCenterSafePopup(source = source, authMember = false)
                        return
                    }
                    VlueBigPushTrace.lifecycle(
                        "OUTGOING_LOGO_TAP_KEEP_LOGO",
                        "phase=${phase.name} source=$source — no peer big_push_bar"
                    )
                    outgoingExpandRequestedByUser = false
                    ensureOutgoingLogoWindowLayout(force = true)
                    notifyWebCallState("outgoing_logo")
                    if (remoteConnected) notifyWebCallState("outgoing_connected")
                    restartOutgoingPeerProbeIfNeeded()
                    return
                }
                if (fromBarTap) {
                    VlueBigPushTrace.lifecycle(
                        "BIG_PUSH_TAP_KEEP",
                        "phase=${phase.name} source=$source"
                    )
                    restartOutgoingPeerProbeIfNeeded()
                    return
                }
                if (pendingLookup) {
                    if (!currentOutgoing &&
                        promoteIncomingContactSafeCareAndPopup("${source}_pending_lookup")
                    ) {
                        return
                    }
                    if (!source.startsWith("answer_ui_resume_")) {
                        showcaseHoldUntilElapsed =
                            android.os.SystemClock.elapsedRealtime() + 8_000L
                        VlueBigPushTrace.lifecycle(
                            "ANSWER_KEEP_BIGPUSH_PENDING",
                            "lookup pending — resume source=$source"
                        )
                    }
                    /*
                     * 재시도에서도 다음 재시도를 예약해야 한다.
                     * 이전에는 answer_ui_resume_* 에서 예약 없이 return해
                     * 수화 후 BigPush가 영구 고착됐다.
                     */
                    scheduleAnswerUiResume("pending_after_$source")
                    return
                }
                if (!currentOutgoing &&
                    promoteIncomingContactSafeCareAndPopup("${source}_keep_bigpush")
                ) {
                    return
                }
                VlueBigPushTrace.lifecycle(
                    "ANSWER_KEEP_BIGPUSH",
                    "phase=${phase.name} source=$source — no empty FULLSCREEN"
                )
                restartOutgoingPeerProbeIfNeeded()
                return
            }
            CallUiPhasePolicy.Phase.FULL_SHOWCASE -> {
                /*
                 * 계약 §3a: 회원 송출 쇼케이스가 확정되면 주소록 안심케어로 덮지 않는다.
                 * (이전 _before_showcase promote 가 저장 연락처 회원 통화를 안심팝업으로 빼앗김)
                 */
                /* fall through to fullscreen showcase layout */
            }
        }

        VlueBigPushTrace.milestone(
            "SHOWCASE_REQUESTED",
            "Showcase Requested",
            seq = 8,
            detail = "event-driven ($source), phase=FULL_SHOWCASE"
        )
        CompanionRuntimeStabilityDiag.mark("SHOWCASE_LAYOUT_BEGIN", source)
        bigPushPeeking = false
        wakeScreenForCallOverlay()
        /*
         * Answer: 이전 DCP/안심 팝업과 HUN을 먼저 제거하고 단일 Showcase로 전환.
         * 별도 팝업 Window가 남은 채 같은 root를 펼쳐 겹치는 상태를 금지한다.
         */
        removeDcpPopupWindow()
        LetteringIncomingNotifier.cancel(this)
        LetteringRingingActivity.requestFinish(this)
        rootContainer?.animate()?.cancel()
        nativeBanner?.visibility = android.view.View.GONE
        webView?.visibility = android.view.View.VISIBLE
        rootContainer?.setBackgroundColor(Color.parseColor("#0B101B"))
        committedAnswerPhase = CallUiPhasePolicy.Phase.FULL_SHOWCASE
        companion.onAnswer(OverlayContext.IN_CALL)
        publishCompanion(OverlayTriggerEvent.ANSWER)
        userMinimized = false
        /* Answer 후 ContextWatch 가 OTHER_APP 으로 오판해 빅푸시로 되돌리지 않도록 충분히 유지 */
        showcaseHoldUntilElapsed = android.os.SystemClock.elapsedRealtime() + 120_000L
        /* 네이티브 창 성장을 먼저 시작해 작은 바 안에서 풀 UI가 잘리는 첫 프레임을 없앤다. */
        showcaseWebExpandPending = true
        val showcaseOpen =
            if (rootContainer?.isAttachedToWindow == true) {
                enterShowcaseLayout(source = source)
            } else {
                /* 첫 부착만 — 전환용 remove/add 아님. 단일 TYPE_APPLICATION_OVERLAY */
                attachOverlayWindow(
                    phone = currentPhone.ifBlank { "unknown" },
                    verified = false,
                    outgoing = currentOutgoing,
                    cardJson = pendingCardJson,
                    asBigPush = false
                )
                enterShowcaseLayout(source = source)
            }
        if (!showcaseOpen) {
            showcaseWebExpandPending = false
            return
        }
        syncOverlayChromeForState(source = source)
        syncDcpRoutePopup(pendingCardJson, currentDcpRoute)
        CompanionRuntimeStabilityDiag.mark("SHOWCASE_LAYOUT_APPLIED", source)
        CompanionRuntimeStabilityDiag.mark("SHOWCASE_VISIBLE", source)
        notifyWebCallState("connected")
    }

    /**
     * 수화 시점 카드 미도착으로 BigPush 에 머문 뒤, 카드/연락처 승격이 오면 자동 재시도.
     * (탭 없이 쇼케이스·정상팝업이 뜨도록)
     */
    private var answerUiResumeAttempt = 0
    private var answerUiResumeRunnable: Runnable? = null

    /** 발신 BigPush 유지 중 상대응답 프로브가 꺼져 있으면 재시작 */
    private fun restartOutgoingPeerProbeIfNeeded() {
        if (!currentOutgoing || remoteConnected || dismissing) return
        if (!CompanionRuntimeStabilityDiag.isCallSessionActive()) return
        if (companion.state != OverlayState.BIG_PUSH && companion.state != OverlayState.SHOWCASE) return
        OutgoingPeerConnectProbe.start(this)
    }

    private fun answerResumeAttemptFromSource(source: String): Int {
        val m = Regex("""answer_ui_resume_(\d+)""").find(source)
        return m?.groupValues?.getOrNull(1)?.toIntOrNull() ?: 0
    }

    private fun cancelAnswerUiResume() {
        answerUiResumeRunnable?.let { mainHandler.removeCallbacks(it) }
        answerUiResumeRunnable = null
    }

    private fun scheduleAnswerUiResume(reason: String) {
        if (dismissing || !remoteConnected) return
        /* 발신 로고 단계 — 카드 도착으로 자동 재시도 금지 */
        if (currentOutgoing && !outgoingExpandRequestedByUser) return
        if (companion.state != OverlayState.BIG_PUSH) return
        if (authPopupConfirmedToMini || userMinimized) return
        cancelAnswerUiResume()
        val attempt = ++answerUiResumeAttempt
        if (attempt > 8) {
            VlueBigPushTrace.lifecycle(
                "ANSWER_UI_RESUME_EXHAUSTED",
                "resolve pending lookup after $attempt attempts reason=$reason"
            )
            val force = Runnable {
                if (dismissing || !remoteConnected) return@Runnable
                if (companion.state != OverlayState.BIG_PUSH) return@Runnable
                /*
                 * 조회 응답이 끝내 오지 않아도 BigPush에 영구 고착하지 않는다.
                 * 비정상 경로는 기존 정책대로 안심 팝업으로 보내고, 정상·미확정
                 * 빈 조회만 미인증 확정으로 승격해 기존 신고 패널로 전환한다.
                 */
                if (!isCurrentPathAbnormal(pendingCardJson) &&
                    (pendingCardJson.isNullOrBlank() || isLookupPendingCard(pendingCardJson))
                ) {
                    val fallback =
                        org.json.JSONObject()
                            .put("matched", false)
                            .put("is_verified", false)
                            .put("verified", false)
                            .put("source", "unmatched")
                            .put("profileKind", "unverified")
                            .put("displayName", "")
                            .put("phoneE164", currentPhone)
                            .toString()
                    pendingCardJson = fallback
                    pendingVerified = false
                    webView?.let { injectCardLookupJson(it, fallback) }
                    VlueBigPushTrace.lifecycle(
                        "ANSWER_LOOKUP_TIMEOUT_UNVERIFIED",
                        "phone=${ReleaseDebugGate.maskPhoneForLog(currentPhone)}"
                    )
                }
                enterShowcaseFromAnswer(source = "answer_ui_resume_$attempt")
            }
            answerUiResumeRunnable = force
            mainHandler.post(force)
            return
        }
        val delayMs = 280L + (attempt - 1) * 200L
        val retry = Runnable {
            if (dismissing || !remoteConnected) return@Runnable
            if (companion.state != OverlayState.BIG_PUSH) return@Runnable
            if (authPopupConfirmedToMini || userMinimized) return@Runnable
            VlueBigPushTrace.lifecycle(
                "ANSWER_UI_RESUME_RETRY",
                "attempt=$attempt reason=$reason state=${companion.state.name}"
            )
            enterShowcaseFromAnswer(source = "answer_ui_resume_$attempt")
        }
        answerUiResumeRunnable = retry
        mainHandler.postDelayed(retry, delayMs)
    }

    /**
     * Single Window 내부 UI 스왑 — 한 시점에 BIG_PUSH banner / SHOWCASE / MINI 중 하나만.
     * Window 추가 금지.
     */
    private fun syncOverlayChromeForState(source: String) {
        /* 네이티브 로드-실패 폴백은 링잉/발신 BigPush 단계에서만 */
        if (companion.state != OverlayState.BIG_PUSH ||
            authPopupOnlyMode ||
            dcpPopupView?.isAttachedToWindow == true
        ) {
            hideOverlayNativeFallback()
        }
        when (companion.state) {
            OverlayState.BIG_PUSH -> {
                /*
                 * 앱 홈 쇼케이스바와 동일 — WebView LetteringIncomingNotification(home-glass).
                 * Native BigPushShowcaseBar 는 사용하지 않음 (임의 UI 금지).
                 */
                if (authPopupOnlyMode || dcpPopupView?.isAttachedToWindow == true) {
                    softHideCompanionOverlayChrome()
                    return
                }
                nativeBanner?.visibility = android.view.View.GONE
                rootContainer?.setBackgroundColor(Color.TRANSPARENT)
                webView?.setBackgroundColor(Color.TRANSPARENT)
                applyCapsuleClip(rootContainer, enabled = false)
                if (bigPushPeeking) {
                    applyBigPushPeekChrome(onRight = bigPushPeekOnRight)
                } else {
                    bigPushPeekTab?.visibility = android.view.View.GONE
                    webView?.visibility = android.view.View.VISIBLE
                    /* restore hold 중에는 웹을 다시 바로 접지 않음 */
                    val hold =
                        android.os.SystemClock.elapsedRealtime() < showcaseHoldUntilElapsed
                    if (!hold) {
                        notifyCompactCallChrome()
                    }
                }
            }
            OverlayState.SHOWCASE -> {
                bigPushPeeking = false
                bigPushPeekTab?.visibility = android.view.View.GONE
                nativeBanner?.visibility = android.view.View.GONE
                /*
                 * 인증/안심케어: 중앙 팝업이 떠 있을 때만 크롬 제거.
                 * 팝업 확인 후 MiniCase 부착 직전 SHOWCASE sync 가 창을 지우면
                 * Mini 레이아웃 실패 → 이후 showOverlay 가 BigPush 를 다시 붙인다.
                 */
                val popupUp = dcpPopupView?.isAttachedToWindow == true
                if (popupUp &&
                    (isContactSafeCare(pendingCardJson) ||
                        VlueAuthMemberPopupPolicy.isAuthMemberOnly(
                            pendingCardJson,
                            verified = pendingVerified || parseIsVerified(pendingCardJson)
                        ))
                ) {
                    softHideCompanionOverlayChrome()
                } else {
                    webView?.visibility = android.view.View.VISIBLE
                }
                syncDcpRoutePopup(pendingCardJson, currentDcpRoute)
            }
            OverlayState.MINI_CASE -> {
                bigPushPeeking = false
                bigPushPeekTab?.visibility = android.view.View.GONE
                nativeBanner?.visibility = android.view.View.GONE
                /*
                 * 안심케어 확인 후에도 인증회원과 동일하게 MiniCase WebView 유지.
                 * (이전: contactSafeCare 이면 hideChrome → 검정 빈 창/종료 후에도 잔존)
                 */
                webView?.visibility = android.view.View.VISIBLE
                rootContainer?.setBackgroundColor(Color.TRANSPARENT)
                webView?.setBackgroundColor(Color.TRANSPARENT)
                removeDcpPopupWindow()
            }
            OverlayState.IDLE -> {
                bigPushPeeking = false
                bigPushPeekTab?.visibility = android.view.View.GONE
                nativeBanner?.visibility = android.view.View.GONE
                webView?.visibility = android.view.View.GONE
                removeDcpPopupWindow()
            }
        }
        VlueBigPushTrace.lifecycle(
            "UI_MODE_SYNC",
            "source=$source state=${companion.state.name} pos=${companion.position.name} " +
                "banner=${nativeBanner?.visibility} web=${webView?.visibility}"
        )
    }

    /** Controller position FULLSCREEN을 단일 Window에 updateViewLayout으로 반영.
     *  @return 전체화면이 반영됐으면 true. false 면 웹에 restore 를 보내지 않는다. */
    private fun enterShowcaseLayout(source: String): Boolean {
        if (!mayCommitFullscreenShowcase()) {
            refuseEmptyFullscreen("enterLayout_$source")
            return false
        }
        if (companion.state != OverlayState.SHOWCASE) {
            companion.onAnswer(OverlayContext.IN_CALL)
        } else if (companion.position != OverlayPosition.FULLSCREEN) {
            companion.onRestoreShowcase(OverlayContext.IN_CALL)
        }
        publishCompanion(OverlayTriggerEvent.INTERNAL)
        applyLayoutFromController(source = source)
        return companion.position == OverlayPosition.FULLSCREEN
    }

    private fun cancelFullscreenExpandAnimator() {
        fullscreenExpandAnimator?.cancel()
        fullscreenExpandAnimator = null
    }

    private fun shouldForceInstantFullscreen(source: String): Boolean =
        source.contains("reaffirm") ||
            source.contains("reeval") ||
            source.contains("onPageFinished")

    private fun shouldAnimateToFullscreen(
        params: WindowManager.LayoutParams,
        view: android.view.View
    ): Boolean {
        val (sw, sh) = screenSizePx()
        val currentH = when {
            params.height == WindowManager.LayoutParams.MATCH_PARENT -> view.height
            params.height > 0 -> params.height
            else -> view.height
        }
        val currentW = when {
            params.width == WindowManager.LayoutParams.MATCH_PARENT -> view.width
            params.width > 0 -> params.width
            else -> view.width
        }
        if (currentH <= 0 && currentW <= 0) return false
        return currentH < sh - dp(32) || currentW < sw - dp(8)
    }

    private fun notifyWebExpandShowcase() {
        webView?.evaluateJavascript(
            "try{window.VlueLettering&&window.VlueLettering.setExpanded&&window.VlueLettering.setExpanded(true);" +
                "window.dispatchEvent(new CustomEvent('vlue-native-expand-showcase',{detail:{expanded:true}}));}catch(e){}",
            null
        )
    }

    /**
     * FULLSCREEN 허용 여부 — CallUiPhasePolicy / 계약 §3.
     * false 면 빈 다크 창·터치 가로채기 금지.
     */
    private fun mayCommitFullscreenShowcase(allowFromMiniRestore: Boolean = false): Boolean {
        if (dismissing) return false
        if (
            (allowFromMiniRestore || fullscreenRestoreBypass) &&
            showcaseOpenedThisCall &&
            !isCurrentPathAbnormal(pendingCardJson) &&
            !isContactSafeCare(pendingCardJson)
        ) {
            return true
        }
        if (authPopupConfirmedToMini) return false
        if (!allowFromMiniRestore && authPopupOnlyMode) return false
        /*
         * 자동/재진입은 Mini 유지. 단, 사용자가 MiniCase를 직접 탭한 복원 요청은
         * 이 검사 시점에 userMinimized=true인 것이 정상이라 명시적으로 허용한다.
         */
        if (CallUiPhasePolicy.blocksFullscreenForMiniState(
                userMinimized = userMinimized,
                isMiniCase = companion.state == OverlayState.MINI_CASE,
                explicitMiniRestore = allowFromMiniRestore
            )
        ) {
            return false
        }
        /* 비정상 경로 — 쇼케이스 금지 (안심 팝업만) */
        if (isCurrentPathAbnormal(pendingCardJson)) return false
        if (isContactSafeCare(pendingCardJson)) return false
        if (allowFromMiniRestore && showcaseOpenedThisCall) return true
        val verified = pendingVerified || parseIsVerified(pendingCardJson)
        if (VlueAuthMemberPopupPolicy.isAuthMemberOnly(pendingCardJson, verified)) return false
        if (VlueAuthMemberPopupPolicy.hasBroadcastShowcaseContent(pendingCardJson)) return true
        /*
         * 미등록 번호 — 자동 풀 쇼케이스 금지(안심팝업만).
         * 사용자가 팝업의 「스팸/피싱 제보 및 신고하기」를 누른 경우에만 신고 패널로 펼친다.
         */
        return VlueAuthMemberPopupPolicy.isUnverifiedResolved(pendingCardJson) &&
            unregisteredReportRequested
    }

    /**
     * 빈 FULLSCREEN 거부 — 팝업 또는 컴팩트 BigPush 로 되돌리고 터치 차단 해제.
     */
    private fun refuseEmptyFullscreen(source: String) {
        showcaseWebExpandPending = false
        VlueBigPushTrace.lifecycle(
            "REFUSE_EMPTY_FULLSCREEN",
            "source=$source state=${companion.state.name} — contract KEEP_BIG_PUSH/popup"
        )
        cancelFullscreenExpandAnimator()
        /* 웹이 창보다 먼저 풀 쇼케이스를 그리면 120dp·미니 안에 잘린 먹통이 남는다. 접어서 되돌린다. */
        webView?.evaluateJavascript(
            "try{window.VlueLettering&&window.VlueLettering.setExpanded&&" +
                "window.VlueLettering.setExpanded(false);}catch(e){}",
            null
        )
        val verified = pendingVerified || parseIsVerified(pendingCardJson)
        if (isCurrentPathAbnormal(pendingCardJson) ||
            isContactSafeCare(pendingCardJson) ||
            VlueAuthMemberPopupPolicy.isAuthMemberOnly(pendingCardJson, verified) ||
            VlueAuthMemberPopupPolicy.isUnverifiedResolved(pendingCardJson)
        ) {
            presentCenterSafePopup(
                source = "refuse_empty_$source",
                authMember = !isContactSafeCare(pendingCardJson) &&
                    !isCurrentPathAbnormal(pendingCardJson)
            )
            return
        }
        val contactName = DeviceContactsReader.resolveDisplayNameForSafeCare(this, currentPhone)
        if (!contactName.isNullOrBlank() &&
            (pendingCardJson.isNullOrBlank() ||
                isLookupPendingCard(pendingCardJson) ||
                !verified)
        ) {
            val verdict = CallPathSession.lastVerdict ?: CallPathSession.consumeOrVerify(this)
            val json = ContactSafeCarePayload.toJson(currentPhone, contactName, verdict)
            pendingCardJson = json
            pendingVerified = false
            bindDcpRoute(currentPhone, verdict.routeQuery, json)
            presentCenterSafePopup(source = "refuse_empty_promote_$source", authMember = false)
            return
        }
        companion.collapseToCompactBigPush(OverlayContext.IN_CALL)
        authPopupOnlyMode = false
        bigPushPeeking = false
        rootContainer?.setBackgroundColor(Color.TRANSPARENT)
        webView?.setBackgroundColor(Color.TRANSPARENT)
        nativeBanner?.visibility = View.GONE
        webView?.visibility = View.VISIBLE
        if (currentOutgoing) {
            ensureOutgoingLogoWindowLayout()
            notifyCompactCallChrome()
        } else {
            applyCompactRingingWindow()
            notifyCompactCallChrome()
        }
        publishCompanion(OverlayTriggerEvent.INTERNAL)
    }

    /**
     * FULLSCREEN commit — 기존 Window 유지, updateViewLayout만.
     * BIG_PUSH/Mini → 풀 전환은 420ms 애니 (웹 expand 슬롯 과 동기).
     * 실콘텐츠 없으면 즉시 거부 (빈케이스·휴대폰 제어불가 방지).
     */
    private fun commitFullscreenLayout(source: String, animate: Boolean? = null) {
        if (!mayCommitFullscreenShowcase()) {
            refuseEmptyFullscreen(source)
            return
        }
        val apply = Runnable {
            val wm = windowManager
            val view = rootContainer
            val params = layoutParams
            if (wm == null || view == null || params == null) {
                OverlayDiagTracker.markLayoutFailed(
                    OverlayFailureReason.UNKNOWN,
                    OverlayPosition.FULLSCREEN.name,
                    null
                )
                return@Runnable
            }
            /* 레이스: 애니 중 카드가 안심/인증-only 로 바뀌면 중단 */
            if (!mayCommitFullscreenShowcase()) {
                refuseEmptyFullscreen("$source:late_gate")
                return@Runnable
            }
            /* 수신 바·발신 로고·미니 복원 모두 같은 경로.
             * 프레임마다 창을 키우면 쇼케이스 WebView가 전환 중에 화면을 덮은 채 멈춘다.
             * 안심팝업은 이 애니를 타지 않는다. */
            val doAnimate = false
            if (!doAnimate) {
                cancelFullscreenExpandAnimator()
                commitFullscreenLayoutImmediate(source)
                return@Runnable
            }
            cancelFullscreenExpandAnimator()
            val (sw, sh) = screenSizePx()
            val startH = (
                if (params.height > 0) params.height else view.height
                ).coerceAtLeast(dp(BigPushShowcaseBar.WINDOW_HEIGHT_DP / 3))
            val startW = (
                if (params.width > 0) params.width else view.width
                ).coerceAtLeast(1)
            val startX = params.x
            val startY = params.y
            view.animate().cancel()
            view.alpha = 1f
            view.translationY = 0f
            view.visibility = android.view.View.VISIBLE
            userMinimized = false
            nativeBanner?.visibility = android.view.View.GONE
            webView?.visibility = android.view.View.VISIBLE
            view.clipToOutline = false
            view.outlineProvider = android.view.ViewOutlineProvider.BACKGROUND
            applyCapsuleClip(view, enabled = false)
            view.setBackgroundColor(Color.parseColor("#0B101B"))
            webView?.setBackgroundColor(Color.TRANSPARENT)
            applyFullscreenInteractiveFlags(params)
            params.gravity = Gravity.TOP or Gravity.START
            VlueBigPushTrace.lifecycle(
                "SHOWCASE_EXPAND_ANIM_BEGIN",
                "source=$source from=${startW}x${startH}@($startX,$startY) → ${sw}x$sh"
            )
            fullscreenExpandAnimator = ValueAnimator.ofFloat(0f, 1f).apply {
                duration = SHOWCASE_EXPAND_DURATION_MS
                interpolator = DecelerateInterpolator(1.8f)
                addUpdateListener { anim ->
                    val t = anim.animatedValue as Float
                    params.height = (startH + (sh - startH) * t).toInt()
                    params.y = (startY * (1f - t)).toInt()
                    if (startW < sw - dp(4)) {
                        params.width = (startW + (sw - startW) * t).toInt()
                        params.x = (startX * (1f - t)).toInt()
                    } else {
                        params.width = WindowManager.LayoutParams.MATCH_PARENT
                        params.x = 0
                    }
                    try {
                        wm.updateViewLayout(view, params)
                    } catch (_: Exception) {
                        /* frame drop — onAnimationEnd 에서 즉시 커밋 */
                    }
                }
                addListener(object : AnimatorListenerAdapter() {
                    override fun onAnimationEnd(animation: android.animation.Animator) {
                        fullscreenExpandAnimator = null
                        commitFullscreenLayoutImmediate(source)
                    }

                    override fun onAnimationCancel(animation: android.animation.Animator) {
                        fullscreenExpandAnimator = null
                        /* 취소는 다음 레이아웃이 이어받는다. 여기서 웹을 펼치면 작은 창에 쇼케이스가 붙는다. */
                        commitFullscreenLayoutImmediate(source, notifyWeb = false)
                    }
                })
                start()
            }
        }
        if (Looper.myLooper() == Looper.getMainLooper()) {
            apply.run()
        } else {
            mainHandler.post(apply)
        }
    }

    private fun commitFullscreenLayoutImmediate(source: String, notifyWeb: Boolean = true) {
        if (!mayCommitFullscreenShowcase()) {
            refuseEmptyFullscreen("immediate_$source")
            return
        }
        val wm = windowManager
        val view = rootContainer
        val params = layoutParams
        if (wm == null || view == null || params == null) {
            OverlayDiagTracker.markLayoutFailed(
                OverlayFailureReason.UNKNOWN,
                OverlayPosition.FULLSCREEN.name,
                null
            )
            return
        }
        view.animate().cancel()
        /* 측정 높이가 로고·미니로 남은 동안 웹에 높이를 넣지 않는다. */
        fullscreenHeightLock = true
        fullscreenHeightLockAttempts = 0
        fullscreenChromePublished = false
        lastChromeSignature = ""
        /*
         * 창을 alpha 0 으로 숨기면 측정이 끝나기 전에 삼성 전화 UI만 남는다.
         * 미리보기와 같이 문서는 보이는 상태에서 높이만 확정한다.
         */
        view.alpha = 1f
        view.translationY = 0f
        view.visibility = android.view.View.VISIBLE
        userMinimized = false
        val (screenW, screenH) = screenSizePx()
        params.height = screenH
        params.width = screenW
        params.x = 0
        params.y = 0
        params.gravity = Gravity.TOP or Gravity.START
        view.clipToOutline = false
        view.outlineProvider = android.view.ViewOutlineProvider.BACKGROUND
        applyCapsuleClip(view, enabled = false)
        view.setBackgroundColor(Color.parseColor("#0B101B"))
        webView?.setBackgroundColor(Color.TRANSPARENT)
        showcaseOpenedThisCall = true
        /* 전체화면 제보 input은 Window 포커스가 있어야 WebView IME가 열린다. */
        applyFullscreenInteractiveFlags(params)
        nativeBanner?.visibility = android.view.View.GONE
        try {
            CompanionPerfTracker.measureUpdateViewLayout {
                wm.updateViewLayout(view, params)
            }
            OverlayDiagTracker.markShowcaseFullscreenCommit()
            OverlayDiagTracker.markLayoutApplied("FULLSCREEN", OverlayPosition.FULLSCREEN.name)
            if (!notifyWeb) showcaseWebExpandPending = false
            lastChromeSignature = ""
            /* Window 는 이미 화면 높이. 자식 측정이 미니로 남아도 CSS·펼침을 막지 않는다. */
            (webView?.layoutParams as? FrameLayout.LayoutParams)?.let { lp ->
                if (lp.height != FrameLayout.LayoutParams.MATCH_PARENT ||
                    lp.width != FrameLayout.LayoutParams.MATCH_PARENT
                ) {
                    lp.width = FrameLayout.LayoutParams.MATCH_PARENT
                    lp.height = FrameLayout.LayoutParams.MATCH_PARENT
                    webView?.layoutParams = lp
                }
            }
            view.requestLayout()
            writeOverlaySafeInsetsNow(forceScreenHeight = true)
            scheduleFullscreenSettle()
            VlueBigPushTrace.milestone(
                "OVERLAY_ATTACHED",
                "Overlay Attached",
                seq = 8,
                detail = "Showcase FULLSCREEN commit ($source) pos=${companion.position.name}"
            )
        } catch (e: Exception) {
            val reason = OemDeviceProbe.classifyFailure(
                e,
                canDrawOverlays = LetteringPermissionHelper.canDrawOverlays(this@CallOverlayService)
            )
            OverlayDiagTracker.markLayoutFailed(reason, OverlayPosition.FULLSCREEN.name, e)
            VlueBigPushTrace.lifecycle(
                "SHOWCASE_LAYOUT_FAIL",
                "${e.javaClass.simpleName}: ${e.message} ($source)"
            )
            if (notifyWeb) showcaseWebExpandPending = false
        }
        publishCompanion(OverlayTriggerEvent.INTERNAL)
    }

    /**
     * 창이 MATCH_PARENT 로 잡힌 다음 프레임에만 웹 쇼케이스를 연다.
     * 로고·미니 높이에서 setExpanded 하면 풀 UI가 잘리고, 그 창이 화면을 덮어 먹통이 된다.
     */
    private fun revealShowcaseWindow(anchor: android.view.View) {
        anchor.animate().cancel()
        anchor.animate().alpha(1f).setDuration(220L).start()
    }

    private fun flushShowcaseWebExpand(anchor: android.view.View) {
        if (!showcaseWebExpandPending || companion.position != OverlayPosition.FULLSCREEN) {
            anchor.alpha = 1f
            return
        }
        val wroteHost = writeOverlaySafeInsetsNow(forceScreenHeight = true)
        if (!wroteHost) {
            VlueBigPushTrace.lifecycle(
                "FULLSCREEN_EXPAND_WITHOUT_HOST_H",
                "viewH=${rootContainer?.height} screen=${screenSizePx().second} layoutH=${layoutParams?.height}"
            )
            scheduleFullscreenSettle()
            return
        }
        showcaseWebExpandPending = false
        anchor.alpha = 1f
        anchor.post {
            if (dismissing || companion.state != OverlayState.SHOWCASE ||
                companion.position != OverlayPosition.FULLSCREEN
            ) {
                anchor.alpha = 1f
                return@post
            }
            val wv = webView
            if (wv == null) {
                anchor.alpha = 1f
                return@post
            }
            wv.requestLayout()
            wv.post {
                if (dismissing || companion.state != OverlayState.SHOWCASE) {
                    anchor.alpha = 1f
                    return@post
                }
                notifyWebExpandShowcase()
                notifyWebCallState("restore_showcase")
                dispatchOverlayResize()
                wv.post { revealShowcaseWindow(anchor) }
            }
        }
    }

    /** 링잉 BigPush ▾ 펼침 — 삭제됨. 바 탭 → Showcase */
    private fun expandBigPushPanelFromBar() {
        openShowcaseFromBigPushTap()
    }

    /** BigPush 아무 곳 탭 → Showcase FULLSCREEN (텔레콤 Answer 와 무관, UI만) */
    private fun openShowcaseFromBigPushTap() {
        if (dismissing) return
        val unverified =
            VlueAuthMemberPopupPolicy.isUnverifiedResolved(pendingCardJson)
        /* 발신 「거는 중」— 안심/정상 팝업·회원 풀쇼케이스 금지.
         * 미인증 확정 후에는 신고 패널 펼침 허용 (탭 무반응 해소).
         * 사용자 로고 탭(outgoingExpandRequestedByUser) 은 예외 — 탭 무반응 금지. */
        if (currentOutgoing &&
            !remoteConnected &&
            !unverified &&
            !outgoingExpandRequestedByUser
        ) {
            VlueBigPushTrace.lifecycle(
                "BIG_PUSH_TAP_HOLD_DIALING",
                "outgoing dialing — keep logo only"
            )
            return
        }
        if (companion.state == OverlayState.SHOWCASE) {
            /* 인증 팝업만 떠 있는 재탭 — 팝업 재부착 */
            if (dcpPopupView?.isAttachedToWindow != true &&
                VlueAuthMemberPopupPolicy.isAuthMemberOnly(
                    pendingCardJson,
                    verified = pendingVerified || parseIsVerified(pendingCardJson)
                )
            ) {
                presentCenterSafePopup(source = "bigPush_bar_tap_retry", authMember = true)
            }
            return
        }
        if (currentOutgoing) {
            outgoingExpandRequestedByUser = true
        }
        CompanionRuntimeStabilityDiag.mark("BIG_PUSH_BAR_TAP", "openShowcase")
        VlueBigPushTrace.lifecycle(
            "BIG_PUSH_BAR_TAP",
            "open Showcase from bar/logo tap unverified=$unverified outgoing=$currentOutgoing"
        )
        enterShowcaseFromAnswer(source = "bigPush_bar_tap")
    }

    /** 웹 발신 중앙 로고 탭 (눈 깜빡임 후) → 정상/비정상·인증 팝업 또는 쇼케이스 */
    fun onOutgoingLogoTapFromWeb() {
        mainHandler.post {
            if (dismissing || !currentOutgoing) return@post
            outgoingExpandRequestedByUser = true
            /*
             * 팝업 shouldShow(callAnswered) 는 발신에서 remoteConnected 만 본다.
             * 탭 시 실제 ACTIVE 이면 플래그를 올려 정상/비정상 팝업이 붙게 한다.
             * 아직 거는 중이면 로고 유지 (규격 §2).
             */
            if (!remoteConnected) {
                when {
                    VlueInCallController.hasConnectedActiveCall() -> remoteConnected = true
                    VlueInCallController.isDialingOrConnecting() -> {
                        /*
                         * v2 원터치: 아직 연결 전이어도 탭은 유효하다.
                         * 메모리 프리패치 결과(없으면 미등록)를 즉시 표시하고 remoteConnected 는 세우지 않는다.
                         */
                        VlueBigPushTrace.lifecycle(
                            "OUTGOING_LOGO_TAP_WHILE_DIALING",
                            "one-touch — show prefetched result now"
                        )
                    }
                    else -> {
                        /* OEM: dialing 종료됐는데 remoteConnected 미반영 */
                        remoteConnected = true
                    }
                }
            }
            VlueBigPushTrace.lifecycle(
                "OUTGOING_LOGO_TAP",
                "remoteConnected=$remoteConnected → enterShowcaseFromAnswer"
            )
            enterShowcaseFromAnswer(source = "outgoing_logo_tap")
        }
    }

    /**
     * 미등록 안심팝업의 「제보하기」/「신고하기」 — 사용자 명시 액션.
     * 계약 §3a rule 6: 이때만 미인증 번호가 제보·신고 패널(FULL_SHOWCASE)로 열린다.
     *
     * @param openReportSheet true=「신고하기」(신고 시트까지 연다), false=「제보하기」(패널의 한 줄 제보 입력만)
     */
    private fun onUnregisteredReportRequested(openReportSheet: Boolean = true) {
        mainHandler.post {
            if (dismissing) return@post
            unregisteredReportRequested = true
            unregisteredPopupShown = false
            authPopupOnlyMode = false
            authPopupConfirmedToMini = false
            userMinimized = false
            removeDcpPopupWindow()
            VlueBigPushTrace.lifecycle(
                "UNREGISTERED_REPORT_TAP",
                "phone=${ReleaseDebugGate.maskPhoneForLog(currentPhone)} outgoing=$currentOutgoing"
            )
            if (openReportSheet) {
                webView?.evaluateJavascript("try{window.__VLUE_OPEN_REPORT__=1;}catch(e){}", null)
            }
            enterShowcaseFromAnswer(source = "unregistered_report_button")
            if (!openReportSheet) return@post
            /*
             * 웹이 펼쳐진 뒤 기존 신고 시트를 연다.
             * 웹이 소비하면 __VLUE_OPEN_REPORT__=0 — 재시도 스크립트는 그때 아무것도 하지 않는다.
             */
            val openReport =
                Runnable {
                    if (dismissing) return@Runnable
                    webView?.evaluateJavascript(
                        "try{if(window.__VLUE_OPEN_REPORT__===1){" +
                            "window.dispatchEvent(new CustomEvent('vlue-native-open-report'));}}catch(e){}",
                        null
                    )
                }
            mainHandler.postDelayed(openReport, 250L)
            mainHandler.postDelayed(openReport, 900L)
        }
    }

    /**
     * 미등록 안심팝업 「제보하기」.
     * 팝업을 지우지 않고 같은 카드에 입력칸을 연 뒤 키보드를 올린다.
     */
    private fun beginUnregisteredTipOnPopup() {
        mainHandler.post {
            if (dismissing) return@post
            val view = dcpPopupView ?: return@post
            allowUnregisteredTipIme()
            val input = DcpAbnormalWarningView.showTipComposer(view) { raw ->
                submitUnregisteredTipFromPopup(raw)
            } ?: return@post
            input.post {
                input.requestFocus()
                val imm = getSystemService(INPUT_METHOD_SERVICE) as InputMethodManager
                imm.showSoftInput(input, InputMethodManager.SHOW_IMPLICIT)
            }
            VlueBigPushTrace.lifecycle(
                "UNREGISTERED_TIP_COMPOSER",
                "phone=${ReleaseDebugGate.maskPhoneForLog(currentPhone)}"
            )
        }
    }

    private fun allowUnregisteredTipIme() {
        val view = dcpPopupView ?: return
        val params = dcpPopupParams ?: return
        val wm = getSystemService(WINDOW_SERVICE) as WindowManager
        params.flags = params.flags and WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE.inv()
        @Suppress("DEPRECATION")
        params.softInputMode =
            WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE or
                WindowManager.LayoutParams.SOFT_INPUT_ADJUST_PAN
        params.height = WindowManager.LayoutParams.WRAP_CONTENT
        try {
            wm.updateViewLayout(view, params)
        } catch (e: Exception) {
            VlueBigPushTrace.lifecycle(
                "UNREGISTERED_TIP_FOCUS_FAIL",
                "${e.javaClass.simpleName}: ${e.message}"
            )
        }
    }

    private fun submitUnregisteredTipFromPopup(raw: String) {
        val label = raw.trim().replace(Regex("\\s+"), " ").take(40)
        if (label.isEmpty()) return
        val view = dcpPopupView
        val input = view?.findViewWithTag<EditText>(DcpAbnormalWarningView.TIP_INPUT_TAG)
        input?.let {
            val imm = getSystemService(INPUT_METHOD_SERVICE) as InputMethodManager
            imm.hideSoftInputFromWindow(it.windowToken, 0)
        }
        val quoted = label
            .replace("\\", "\\\\")
            .replace("'", "\\'")
            .replace("\n", " ")
            .replace("\r", " ")
        onUnregisteredTipSaved(true, label, "")
        webView?.evaluateJavascript(
            "try{if(typeof window.__VLUE_SUBMIT_TIP__==='function'){window.__VLUE_SUBMIT_TIP__('$quoted');}else{}}catch(e){}",
            null
        )
    }

    /** 웹 제보 저장 결과. 실패해도 팝업은 유지하고, 성공하면 제보 문구를 카드에 남긴다. */
    fun onUnregisteredTipSaved(ok: Boolean, label: String, error: String) {
        mainHandler.post {
            val view = dcpPopupView ?: return@post
            if (!ok) {
                allowUnregisteredTipIme()
                val input = DcpAbnormalWarningView.showTipComposer(view) { raw ->
                    submitUnregisteredTipFromPopup(raw)
                }
                if (!label.isBlank()) input?.setText(label)
                DcpAbnormalWarningView.showTipError(
                    view,
                    error.ifBlank { "로그인 후 제보할 수 있습니다." }
                )
                return@post
            }
            DcpAbnormalWarningView.showSavedTip(view, label)
            val params = dcpPopupParams
            if (params != null) {
                applyPassThroughTouchFlags(params)
                params.height = WindowManager.LayoutParams.WRAP_CONTENT
                try {
                    val wm = getSystemService(WINDOW_SERVICE) as WindowManager
                    wm.updateViewLayout(view, params)
                } catch (_: Exception) {
                }
            }
            VlueBigPushTrace.lifecycle("UNREGISTERED_TIP_SAVED", "len=${label.length}")
        }
    }

    /**
     * 인증 회원·안심케어: 중앙 「경로 검증」팝업.
     * 빅푸시 창을 먼저 지우면 WM 연속 remove/add 로 팝업 addView 가 실패하는 경우가 있어
     * 팝업을 붙인 뒤 크롬을 제거한다. ContextWatch collapse 는 hold + 팝업 가드로 막는다.
     */
    private fun presentCenterSafePopup(
        source: String,
        authMember: Boolean,
        allowFromMiniRestore: Boolean = false
    ) {
        if (dismissing || !CompanionRuntimeStabilityDiag.isCallSessionActive()) return
        /* 잠금·화면 꺼짐에서도 안심/인증 팝업이 BigPush처럼 즉시 보이게 */
        wakeScreenForCallOverlay()
        /*
         * 확인→Mini 이후 웹 connected / 카드 갱신이 다시 여기로 오면
         * onAnswer+hideChrome 으로 Mini 가 사라지고 BigPush 가 재부착된다.
         */
        if (!allowFromMiniRestore &&
            (authPopupConfirmedToMini ||
                userMinimized ||
                companion.state == OverlayState.MINI_CASE)
        ) {
            VlueBigPushTrace.lifecycle(
                "CENTER_SAFE_POPUP_SKIP",
                "source=$source keepMini authConfirmed=$authPopupConfirmedToMini " +
                    "userMinimized=$userMinimized state=${companion.state.name}"
            )
            return
        }
        /* 발신 다이얼 중에는 팝업 금지 — 단, 사용자 로고 탭 후 수화 확정이면 허용 */
        if (currentOutgoing && !remoteConnected) {
            if (outgoingExpandRequestedByUser) {
                /*
                 * v2 원터치: 탭이 unlock. 실제 연결 신호가 있으면 remoteConnected 로 확정하되,
                 * 아직 다이얼링 중이어도 프리패치된 팝업을 막지 않는다.
                 */
                if (VlueInCallController.hasConnectedActiveCall() ||
                    !VlueInCallController.isDialingOrConnecting()
                ) {
                    remoteConnected = true
                }
            } else {
                VlueBigPushTrace.lifecycle(
                    "CENTER_SAFE_POPUP_HOLD_DIALING",
                    "source=$source outgoing dialing — keep logo " +
                        "(mayShowCenterPopupWhileUnanswered=${CallUiPhasePolicy.mayShowCenterPopupWhileUnanswered()})"
                )
                restartOutgoingPeerProbeIfNeeded()
                return
            }
        }
        /* 발신: 로고 탭 전 중앙 팝업 금지 (§3b) */
        if (currentOutgoing && !outgoingExpandRequestedByUser) {
            VlueBigPushTrace.lifecycle(
                "CENTER_SAFE_POPUP_HOLD_OUTGOING_LOGO",
                "source=$source wait user logo tap"
            )
            return
        }
        val nextPhase = if (authMember) {
            CallUiPhasePolicy.Phase.CENTER_AUTH_POPUP
        } else {
            CallUiPhasePolicy.Phase.CENTER_SAFE_POPUP
        }
        if (!allowFromMiniRestore &&
            !CallUiPhasePolicy.mayReplaceCommittedPhase(
                committedAnswerPhase,
                nextPhase,
                nextIsPathAbnormal = isCurrentPathAbnormal(pendingCardJson)
            )
        ) {
            VlueBigPushTrace.lifecycle(
                "CENTER_SAFE_POPUP_HOLD_COMMIT",
                "source=$source committed=${committedAnswerPhase.name} next=${nextPhase.name}"
            )
            return
        }
        committedAnswerPhase = nextPhase
        /*
         * Samsung에서 Receiver/Telecom/InCall 경로가 같은 수화를 연속 통지한다.
         * 이미 전환 완료된 팝업을 remove/add 하면 BigPush가 순간 재노출되거나
         * 팝업과 겹쳐 보이므로 현재 팝업을 그대로 유지한다.
         */
        if (authPopupOnlyMode && dcpPopupView?.isAttachedToWindow == true) {
            softHideCompanionOverlayChrome()
            VlueBigPushTrace.lifecycle(
                "CENTER_SAFE_POPUP_ALREADY_VISIBLE",
                "source=$source — duplicate connected ignored"
            )
            return
        }
        /* 인증-only: SHOWCASE(풀스크린) 전이 금지 — 네이티브 중앙 팝업만 */
        authPopupOnlyMode = true
        /* 확인 전까지 OTHER_APP→하단바 collapse 금지 */
        showcaseHoldUntilElapsed = android.os.SystemClock.elapsedRealtime() + 120_000L
        LetteringIncomingNotifier.cancel(this)
        /* 팝업을 먼저 부착 — 실패 시 BigPush 유지(빈 다크 풀스크린 방지) */
        syncDcpRoutePopup(pendingCardJson, currentDcpRoute)
        if (dcpPopupView?.isAttachedToWindow != true) {
            syncDcpRoutePopup(pendingCardJson, currentDcpRoute)
        }
        if (dcpPopupView?.isAttachedToWindow == true) {
            /*
             * 창을 remove 하면 삼성 풀 InCall 중 Mini 재부착이 OEM 거부로 실패한다.
             * 기존 Window 는 유지하고 GONE 만 — 미니 전화 UI 경로와 동일 창 재사용.
             */
            softHideCompanionOverlayChrome()
        } else {
            authPopupOnlyMode = false
            VlueBigPushTrace.lifecycle(
                "CENTER_SAFE_POPUP_ATTACH_FAIL",
                "source=$source keep BigPush — popup not attached"
            )
            if (companion.state == OverlayState.BIG_PUSH) {
                if (currentOutgoing && outgoingExpandRequestedByUser) {
                    /* 탭은 했으나 팝업이 안 붙음 — 로고 창으로 되돌린다. 120dp 안에 미니를 두면 정사각형으로 잘린다. */
                    outgoingExpandRequestedByUser = false
                    ensureOutgoingLogoWindowLayout(force = true)
                    notifyWebCallState("outgoing_logo")
                    if (remoteConnected) notifyWebCallState("outgoing_connected")
                } else {
                    applyLayoutFromController(source = "safe_popup_attach_fail")
                }
            }
            restartOutgoingPeerProbeIfNeeded()
            return
        }
        CompanionRuntimeStabilityDiag.mark(
            if (authMember) "AUTH_MEMBER_POPUP" else "SAFE_CARE_POPUP",
            source
        )
        VlueBigPushTrace.lifecycle(
            "CENTER_SAFE_POPUP",
            "source=$source authMember=$authMember " +
                "popupOnly=$authPopupOnlyMode attached=${dcpPopupView?.isAttachedToWindow == true}"
        )
        if (webView != null) {
            /*
             * connected 는 웹이 풀 쇼케이스를 setExpanded(true) 한다.
             * 팝업 뒤에 120dp·미니 창에 그려지면 잘린 정사각형으로 남는다.
             */
            webView?.evaluateJavascript(
                "try{window.VlueLettering&&window.VlueLettering.setExpanded&&" +
                    "window.VlueLettering.setExpanded(false);}catch(e){}",
                null
            )
        }
    }

    /**
     * MiniCase 가 최종 UX 인 경로 (안심팝업·인증-only·DCP·만료).
     * 이 경우 Mini 탭으로 풀쇼케이스/팝업 복원하지 않는다.
     */
    private fun isPopupOnlyMiniCaseSession(): Boolean {
        val json = pendingCardJson
        val verified = pendingVerified || parseIsVerified(json)
        if (VlueAuthMemberPopupPolicy.isAuthMemberOnly(json, verified)) return true
        if (isContactSafeCare(json)) return true
        if (parseProfileKind(json) == "expired_line") return true
        val route =
            NationalAgencyWhitelist.routeForCall(
                currentPhone,
                currentDcpRoute,
                parseDcpRoute(json)
            )
        if (route == "normal" || route == "abnormal") return true
        if (parsePathVerify(json)) return true
        /* 미등록 번호 — Mini 탭은 같은 안심팝업으로 복원 (풀 쇼케이스 아님) */
        if (VlueAuthMemberPopupPolicy.isUnverifiedResolved(json) &&
            NationalAgencyWhitelist.match(currentPhone) == null
        ) {
            return true
        }
        return false
    }

    /**
     * 인증 팝업 「확인」→ MiniCase.
     * SHOWCASE 로 붙인 뒤 sync 가 auth 창을 지우면 Mini 실패 → BigPush 재부착이 난다.
     * 상태를 MINI_CASE 로 먼저 고정한 다음 창을 붙인다.
     */
    private fun enterMiniCaseAfterAuthPopupConfirm() {
        if (dismissing || !CompanionRuntimeStabilityDiag.isCallSessionActive()) return
        /* 가드를 먼저 — 팝업 remove 직후 ContextWatch 가 BigPush 로 접지 못하게 */
        authPopupConfirmedToMini = true
        userMinimized = true
        committedAnswerPhase = CallUiPhasePolicy.Phase.MINI_CASE
        authPopupOnlyMode = false
        showcaseHoldUntilElapsed = android.os.SystemClock.elapsedRealtime() + 120_000L
        removeDcpPopupWindow()
        /* auth-only: onAnswer(→SHOWCASE) 호출 금지 — BIG_PUSH/SHOWCASE 에서 바로 Mini */
        companion.onMinimize(
            if (keypadOpen) OverlayContext.KEYPAD else OverlayContext.MINIMIZED
        )
        if (companion.state != OverlayState.MINI_CASE) {
            VlueBigPushTrace.lifecycle(
                "AUTH_POPUP_TO_MINI_REJECTED",
                companion.rejectedTransition ?: "state=${companion.state.name}"
            )
            return
        }
        publishCompanion(OverlayTriggerEvent.HOME_CHANGED, userAction = true)
        if (rootContainer == null || rootContainer?.isAttachedToWindow != true) {
            attachOverlayWindow(
                phone = currentPhone.ifBlank { "unknown" },
                verified = pendingVerified || parseIsVerified(pendingCardJson),
                outgoing = currentOutgoing,
                cardJson = pendingCardJson,
                asBigPush = false
            )
        } else {
            /* 빅푸시 WebView 재사용 — mini=1 문서로 교체해 CompanionMiniCase 부팅 */
            webView?.let { wv ->
                loadOverlayDocument(
                    wv,
                    phone = currentPhone.ifBlank { "unknown" },
                    verified = pendingVerified || parseIsVerified(pendingCardJson),
                    outgoing = currentOutgoing,
                    cardJson = pendingCardJson,
                    forceNewDocument = true
                )
            }
        }
        applyLayoutFromController(source = "authPopup_confirm")
        /*
         * minimize 를 먼저 — connected 가 웹 notifyVlueAuthMemberReady 를 다시 켜도
         * authPopupConfirmedToMini 가드가 팝업 재진입을 막는다.
         * 새 WebView 는 onPageFinished 에서도 재주입 (리스너 레이스 대비).
         */
        notifyWebCallState("minimize_showcase")
        webView?.evaluateJavascript(
            "try{window.VlueLettering&&window.VlueLettering.setExpanded&&" +
                "window.VlueLettering.setExpanded(false);}catch(e){}",
            null
        )
        webView?.postDelayed({
            if (dismissing || companion.state != OverlayState.MINI_CASE) return@postDelayed
            notifyWebCallState("minimize_showcase")
        }, 350L)
        VlueBigPushTrace.lifecycle(
            "AUTH_POPUP_TO_MINI",
            "userMinimized=$userMinimized state=${companion.state.name} " +
                "pos=${companion.position.name} attached=${rootContainer?.isAttachedToWindow == true}"
        )
    }

    private fun detectOverlayContext(forceRinging: Boolean): OverlayContext {
        val phase = when {
            forceRinging && !isCallAlreadyAnswered() -> OverlayContextDetector.CallPhase.RINGING
            isCallAlreadyAnswered() -> OverlayContextDetector.CallPhase.OFFHOOK
            else -> when (telephonyCallState()) {
                TelephonyManager.CALL_STATE_RINGING -> OverlayContextDetector.CallPhase.RINGING
                TelephonyManager.CALL_STATE_OFFHOOK -> OverlayContextDetector.CallPhase.OFFHOOK
                else -> OverlayContextDetector.CallPhase.IDLE
            }
        }
        val activity = VlueCallOverlayApp.currentActivityName.orEmpty()
        val pausedOrGone = activity.isBlank() || activity.contains("(paused)", ignoreCase = true)
        val ourApp = activity.contains("kr.vlue", ignoreCase = true) && !pausedOrGone

        /* RINGING: 미니 카드 → BELOW, 전체 수신 UI → TOP (앱 종류 무관) */
        if (phase == OverlayContextDetector.CallPhase.RINGING) {
            /*
             * 발신 다이얼링은 항상 전체 InCallUI.
             * 잠금화면 수신도 삼성 전체 전화 UI — 백그라운드에 앱이 있어도 미니 카드가 아님.
             * (이전: OTHER_APP/COMPACT → BELOW → 잠금 전체 UI 중앙에 빅푸시)
             */
            if (currentOutgoing) {
                android.util.Log.i(
                    "VlueOverlayCtx",
                    "phase=RINGING outgoing dialing → TOP (Samsung InCallUI)"
                )
                VlueBigPushTrace.lifecycle(
                    "OVERLAY_CONTEXT",
                    "phase=RINGING outgoing=true ctx=INCOMING_CALL_UI"
                )
                return OverlayContext.INCOMING_CALL_UI
            }
            if (isDeviceKeyguardLocked()) {
                android.util.Log.i(
                    "VlueOverlayCtx",
                    "phase=RINGING keyguardLocked → TOP (full lock-screen InCallUI)"
                )
                VlueBigPushTrace.lifecycle(
                    "OVERLAY_CONTEXT",
                    "phase=RINGING keyguard=true ctx=INCOMING_CALL_UI"
                )
                return OverlayContext.INCOMING_CALL_UI
            }
            /*
             * 링잉 시작 이후 InCallActivity 가 resume 됐다 = 삼성 **풀 전화 UI**.
             * VLUÉ 전면·전화앱 task 잔존으로 미니(BELOW=화면 중앙)로 오판하지 않도록 TOP 확정.
             * 미니 수신 팝업(HUN)은 InCallActivity 를 띄우지 않는다.
             */
            if (ForegroundPackageProbe.fullInCallResumedSince(this, ringingSinceWallMs)) {
                VlueBigPushTrace.lifecycle(
                    "OVERLAY_CONTEXT",
                    "phase=RINGING freshInCallResume=true ctx=INCOMING_CALL_UI"
                )
                return OverlayContext.INCOMING_CALL_UI
            }
            val hints = ForegroundPackageProbe.processImportanceHints(this)
            val tasksPkg = ForegroundPackageProbe.runningTaskPackage(this)
            val resumedPkg = ForegroundPackageProbe.lastResumedPackage(this)
            val surface = ForegroundPackageProbe.classifyRingingSurface(
                tasksPkg = tasksPkg,
                inCallImportance = hints.inCallImportance,
                otherForegroundPackages = hints.otherForegroundPackages,
                ourApp = ourApp,
                lastResumedPkg = resumedPkg
            )
            val ctx = when (surface) {
                ForegroundPackageProbe.RingingSurface.FULL_INCALL ->
                    OverlayContext.INCOMING_CALL_UI
                ForegroundPackageProbe.RingingSurface.COMPACT_DIALER,
                ForegroundPackageProbe.RingingSurface.HOME_OR_OTHER ->
                    OverlayContext.COMPACT_INCOMING
            }.let { resolved ->
                /*
                 * VLUÉ 전면 + 전체 InCall task/resume 아님 → 미니(BELOW).
                 * resumed 가 InCallActivity 이면 풀 UI(TOP) 유지.
                 */
                if (ourApp &&
                    resolved == OverlayContext.INCOMING_CALL_UI &&
                    !OverlayContextDetector.isLikelyFullInCallUiPackage(tasksPkg) &&
                    !OverlayContextDetector.isLikelyFullInCallUiPackage(resumedPkg)
                ) {
                    OverlayContext.COMPACT_INCOMING
                } else {
                    resolved
                }
            }
            val detail =
                "phase=RINGING surface=$surface ctx=${ctx.name} ourApp=$ourApp " +
                    "resumed=$resumedPkg tasks=$tasksPkg inCallImp=${hints.inCallImportance} " +
                    "otherFg=${hints.otherForegroundPackages.joinToString(",")} " +
                    "usageAccess=${UsageAccessHelper.hasAccess(this)}"
            android.util.Log.i("VlueOverlayCtx", detail)
            VlueBigPushTrace.lifecycle("OVERLAY_CONTEXT", detail)
            return ctx
        }

        val sysFg = ForegroundPackageProbe.topPackage(this)
        val tasksPkg = ForegroundPackageProbe.runningTaskPackage(this)
        val tasksLauncher = OverlayContextDetector.isLikelyLauncherPackage(tasksPkg)
        val tasksInCall = OverlayContextDetector.isLikelyInCallUiPackage(tasksPkg)
        val tasksOther =
            !tasksPkg.isNullOrBlank() &&
                !tasksLauncher &&
                !tasksInCall &&
                !tasksPkg.contains("kr.vlue", ignoreCase = true) &&
                !tasksPkg.contains("systemui", ignoreCase = true) &&
                !tasksPkg.contains("permissioncontroller", ignoreCase = true)
        val launcher =
            tasksLauncher ||
                OverlayContextDetector.isLikelyLauncherPackage(sysFg) ||
                (!pausedOrGone && activity.contains("Launcher", ignoreCase = true))
        val knownOther =
            tasksOther ||
                (!sysFg.isNullOrBlank() &&
                    !OverlayContextDetector.isLikelyInCallUiPackage(sysFg) &&
                    !OverlayContextDetector.isLikelyLauncherPackage(sysFg) &&
                    !sysFg.contains("kr.vlue", ignoreCase = true) &&
                    !sysFg.contains("systemui", ignoreCase = true) &&
                    !sysFg.contains("android.permissioncontroller", ignoreCase = true))
        val systemUi =
            !sysFg.isNullOrBlank() && sysFg.contains("systemui", ignoreCase = true)
        val inCallUi =
            tasksInCall ||
                OverlayContextDetector.isLikelyInCallUiPackage(sysFg) ||
                (OverlayContextDetector.isLikelyInCallUiPackage(activity) && !pausedOrGone)
        val homeLike = launcher || (systemUi && !inCallUi)
        val ctx = OverlayContextDetector.detect(
            callPhase = phase,
            foregroundIsOurApp = ourApp,
            foregroundIsLauncher = homeLike,
            foregroundIsInCallUi = inCallUi && !knownOther,
            foregroundIsKnownOtherApp = knownOther && !inCallUi,
            userMinimized = userMinimized,
            keypadOpen = keypadOpen
        )
        VlueBigPushTrace.lifecycle(
            "OVERLAY_CONTEXT",
            "phase=$phase ctx=${ctx.name} sysFg=$sysFg tasks=$tasksPkg inCall=$inCallUi ourApp=$ourApp"
        )
        return ctx
    }

    private fun registerIdleTelephonyWatch() {
        if (idleTelephonyCallback != null || idlePhoneStateListener != null) return
        val tm = getSystemService(TELEPHONY_SERVICE) as? TelephonyManager ?: return
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val executor: Executor = ContextCompat.getMainExecutor(this)
                val cb = object : TelephonyCallback(), TelephonyCallback.CallStateListener {
                    override fun onCallStateChanged(state: Int) {
                        onTelephonyStateForDismiss(state)
                    }
                }
                tm.registerTelephonyCallback(executor, cb)
                idleTelephonyCallback = cb
            } else {
                @Suppress("DEPRECATION")
                val listener = object : android.telephony.PhoneStateListener() {
                    @Deprecated("Deprecated in Java")
                    override fun onCallStateChanged(state: Int, phoneNumber: String?) {
                        onTelephonyStateForDismiss(state)
                    }
                }
                @Suppress("DEPRECATION")
                tm.listen(listener, android.telephony.PhoneStateListener.LISTEN_CALL_STATE)
                idlePhoneStateListener = listener
            }
        } catch (e: Exception) {
            VlueBigPushTrace.lifecycle(
                "IDLE_TELEPHONY_WATCH_FAIL",
                "${e.javaClass.simpleName}: ${e.message}"
            )
        }
    }

    private fun unregisterIdleTelephonyWatch() {
        val tm = getSystemService(TELEPHONY_SERVICE) as? TelephonyManager
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                idleTelephonyCallback?.let { tm?.unregisterTelephonyCallback(it) }
            } else {
                @Suppress("DEPRECATION")
                idlePhoneStateListener?.let {
                    tm?.listen(it, android.telephony.PhoneStateListener.LISTEN_NONE)
                }
            }
        } catch (_: Exception) {
            /* ignore */
        }
        idleTelephonyCallback = null
        idlePhoneStateListener = null
    }

    private fun onTelephonyStateForDismiss(state: Int) {
        val prev = lastTelephonyStateForDismiss
        lastTelephonyStateForDismiss = state
        if (state == TelephonyManager.CALL_STATE_OFFHOOK) {
            sawLiveCallForEndWatch = true
            idleConfirmStreak = 0
        } else if (state == TelephonyManager.CALL_STATE_RINGING) {
            idleConfirmStreak = 0
        }
        if (state != TelephonyManager.CALL_STATE_IDLE) return
        mainHandler.post {
            /*
             * 실제 종료: RINGING/OFFHOOK → IDLE.
             * 세션이 이미 끝났는데 창만 남은 orphan 도 제거.
             * 세션 활성 + prev==IDLE(콜백 초기값/발신 레이스) 에서는 BigPush 를 죽이지 않음.
             */
            val realHangup =
                prev == TelephonyManager.CALL_STATE_RINGING ||
                    prev == TelephonyManager.CALL_STATE_OFFHOOK
            val sessionActive = CompanionRuntimeStabilityDiag.isCallSessionActive()
            if (realHangup || !sessionActive) {
                dismissOrphanOverlayIfPresent("telephony_idle prev=$prev realHangup=$realHangup")
            }
        }
    }

    /**
     * 세션이 끝났거나 통화가 IDLE 로 확정된 뒤 Companion 창이 남으면 제거.
     * 활성 통화 세션에서는 getCallState() IDLE 오판으로 BigPush 를 내리지 않는다.
     */
    private fun dismissOrphanOverlayIfPresent(reason: String): Boolean {
        if (dismissing) return false
        val attached = rootContainer?.isAttachedToWindow == true
        val popupUp = dcpPopupView?.isAttachedToWindow == true
        val activeUi =
            companion.state == OverlayState.BIG_PUSH ||
                companion.state == OverlayState.SHOWCASE ||
                companion.state == OverlayState.MINI_CASE
        if (!attached && !popupUp && !activeUi) return false
        VlueBigPushTrace.lifecycle(
            "ORPHAN_OR_IDLE_DISMISS",
            "reason=$reason state=${companion.state.name} attached=$attached " +
                "session=${CompanionRuntimeStabilityDiag.isCallSessionActive()}"
        )
        LetteringIncomingNotifier.cancel(this)
        dismissOverlay()
        return true
    }

    private fun telephonyCallState(): Int {
        return try {
            val tm = getSystemService(TELEPHONY_SERVICE) as? TelephonyManager
            val raw = tm?.callState ?: TelephonyManager.CALL_STATE_IDLE
            /*
             * getCallState() 가 잠깐 IDLE 을 돌려도 TelephonyCallback 이 OFFHOOK/RINGING 을
             * 이미 봤으면 그 값을 우선 — 발신 BigPush 가 showOverlay IDLE 게이트에 막히지 않게.
             */
            if (raw == TelephonyManager.CALL_STATE_IDLE &&
                (lastTelephonyStateForDismiss == TelephonyManager.CALL_STATE_OFFHOOK ||
                    lastTelephonyStateForDismiss == TelephonyManager.CALL_STATE_RINGING)
            ) {
                lastTelephonyStateForDismiss
            } else {
                raw
            }
        } catch (_: Exception) {
            lastTelephonyStateForDismiss
        }
    }

    private fun isCallAlreadyAnswered(): Boolean {
        if (isInCallOverlayState() || remoteConnected) return true
        /* 발신 다이얼 OFFHOOK 는 미연결 — Showcase/Answered 로 취급하지 않음 */
        if (currentOutgoing) return false
        return telephonyCallState() == TelephonyManager.CALL_STATE_OFFHOOK
    }

    /** 잠금화면(키가드) — 삼성 수신은 항상 전체 전화 UI */
    private fun isDeviceKeyguardLocked(): Boolean {
        return try {
            val kg = getSystemService(KEYGUARD_SERVICE) as? android.app.KeyguardManager
            kg?.isKeyguardLocked == true
        } catch (_: Exception) {
            false
        }
    }

    private fun applyCallInfoUpdate(
        phone: String,
        verified: Boolean,
        outgoing: Boolean,
        cardJson: String?,
        dcpRoute: String = ""
    ) {
        mainHandler.post {
            if (dismissing || !CompanionRuntimeStabilityDiag.isCallSessionActive()) {
                CompanionRuntimeStabilityDiag.noteStaleEvent(
                    "CALL_INFO_UPDATE",
                    "applyCallInfoUpdate",
                    detail = "dismissing=$dismissing"
                )
                return@post
            }
            if (IncomingNumberResolver.isUnknown(phone) && cardJson.isNullOrBlank()) return@post
            val phoneChanged = overlayPhoneChanged(phone)
            /*
             * 동일 번호에 이미 인증 카드가 있는데 미인증/unmatched 로 덮으면 깜박임.
             * 안심케어·기관 등 의도된 verified=false 는 허용.
             */
            if (!phoneChanged &&
                !verified &&
                !isContactSafeCare(cardJson) &&
                parseProfileKind(cardJson) != "expired_line" &&
                pendingVerified &&
                parseIsVerified(pendingCardJson)
            ) {
                VlueBigPushTrace.lifecycle(
                    "CALL_INFO_SKIP_DOWNGRADE",
                    "keep verified overlay phone=${ReleaseDebugGate.maskPhoneForLog(phone)}"
                )
                return@post
            }
            /*
             * API unmatched 가 늦게 오면 contact_safe_care 를 unverified 로 덮어
             * 수화 후 미인증 풀화면으로 가고 정상(안심) 팝업이 안 뜬다.
             */
            if (!phoneChanged &&
                isContactSafeCare(pendingCardJson) &&
                !isContactSafeCare(cardJson) &&
                !verified
            ) {
                val kind = parseProfileKind(cardJson)
                if (kind == "unverified" || kind == "lookup_pending") {
                    VlueBigPushTrace.lifecycle(
                        "CALL_INFO_SKIP_SAFE_CARE_DOWNGRADE",
                        "phone=${ReleaseDebugGate.maskPhoneForLog(phone)}"
                    )
                    if (dcpRoute.isNotBlank()) {
                        bindDcpRoute(phone, dcpRoute, pendingCardJson)
                    }
                    if (isCallAlreadyAnswered() &&
                        companion.state == OverlayState.BIG_PUSH &&
                        !authPopupConfirmedToMini &&
                        !userMinimized &&
                        dcpPopupView?.isAttachedToWindow != true
                    ) {
                        promoteIncomingContactSafeCareAndPopup("applyCallInfoUpdate_safe_care_hold")
                    }
                    LetteringPrefs.setLastCallEvent(this, "overlay_updated:$phone")
                    return@post
                }
            }
            if (phoneChanged) {
                committedAnswerPhase = CallUiPhasePolicy.Phase.BIG_PUSH
                showcaseOpenedThisCall = false
            }
            /*
             * 이미 쇼케이스/상위 팝업이 확정된 통화에 안심·인증·미등록 카드가 늦게 오면
             * 화면을 뒤집지 않는다. 카드 JSON 도 갈아끼우지 않는다.
             */
            val incomingPhase = when {
                cardJson.isNullOrBlank() -> CallUiPhasePolicy.Phase.KEEP_BIG_PUSH
                isCurrentPathAbnormal(cardJson) -> CallUiPhasePolicy.Phase.CENTER_SAFE_POPUP
                isContactSafeCare(cardJson) -> CallUiPhasePolicy.Phase.CENTER_SAFE_POPUP
                VlueAuthMemberPopupPolicy.isAuthMemberOnly(cardJson, verified) ->
                    CallUiPhasePolicy.Phase.CENTER_AUTH_POPUP
                VlueAuthMemberPopupPolicy.hasBroadcastShowcaseContent(cardJson) ->
                    CallUiPhasePolicy.Phase.FULL_SHOWCASE
                VlueAuthMemberPopupPolicy.isUnverifiedResolved(cardJson) ->
                    CallUiPhasePolicy.Phase.CENTER_SAFE_POPUP
                else -> CallUiPhasePolicy.Phase.KEEP_BIG_PUSH
            }
            if (!phoneChanged &&
                incomingPhase != committedAnswerPhase &&
                !CallUiPhasePolicy.mayReplaceCommittedPhase(
                    committedAnswerPhase,
                    incomingPhase,
                    nextIsPathAbnormal = isCurrentPathAbnormal(cardJson)
                )
            ) {
                VlueBigPushTrace.lifecycle(
                    "CALL_INFO_SKIP_PHASE_DOWNGRADE",
                    "committed=${committedAnswerPhase.name} phone=${ReleaseDebugGate.maskPhoneForLog(phone)}"
                )
                LetteringPrefs.setLastCallEvent(this, "overlay_updated:$phone")
                return@post
            }
            currentPhone = phone
            currentOutgoing = outgoing
            pendingCardJson = cardJson
            pendingVerified = verified
            bindDcpRoute(phone, dcpRoute, cardJson)
            if (incomingPhase == CallUiPhasePolicy.Phase.FULL_SHOWCASE &&
                committedAnswerPhase != CallUiPhasePolicy.Phase.FULL_SHOWCASE &&
                isCallAlreadyAnswered() &&
                !(currentOutgoing && !remoteConnected && !outgoingExpandRequestedByUser)
            ) {
                enterShowcaseFromAnswer(source = "applyCallInfoUpdate_upgrade")
                LetteringPrefs.setLastCallEvent(this, "overlay_updated:$phone")
                return@post
            }
            /*
             * 미등록 팝업이 떠 있는 상태에서 더 높은 티어(회원·공공DB·비정상 경로)가 늦게 도착 —
             * 제자리 업그레이드. 낮은 티어/동일 미등록 재전송은 무시(깜박임 방지).
             */
            if (unregisteredPopupShown &&
                !phoneChanged &&
                !cardJson.isNullOrBlank() &&
                !isLookupPendingCard(cardJson) &&
                (!VlueAuthMemberPopupPolicy.isUnverifiedResolved(cardJson) ||
                    isCurrentPathAbnormal(cardJson))
            ) {
                VlueBigPushTrace.lifecycle(
                    "UNREGISTERED_POPUP_UPGRADE",
                    "phone=${ReleaseDebugGate.maskPhoneForLog(phone)} kind=${parseProfileKind(cardJson)}"
                )
                removeDcpPopupWindow()
                authPopupOnlyMode = false
                webView?.let { wv ->
                    if (!wv.url.isNullOrBlank()) injectCardLookupJson(wv, cardJson)
                }
                enterShowcaseFromAnswer(source = "applyCallInfoUpdate_upgrade_from_unregistered")
                LetteringPrefs.setLastCallEvent(this, "overlay_updated:$phone")
                return@post
            }
            if (isContactSafeCare(cardJson)) {
                /* 링잉: 빅푸시 바 유지(회원과 동일 페인트). 팝업만 수화 후. */
                val banner = nativeBanner
                if (banner != null) {
                    BigPushShowcaseBar.bind(banner, phone, verified, outgoing, cardJson)
                }
                val wv = webView
                if (wv != null && !IncomingNumberResolver.isUnknown(phone)) {
                    if (phoneChanged || wv.url.isNullOrBlank()) {
                        loadOverlayDocument(
                            wv,
                            phone,
                            verified,
                            outgoing,
                            cardJson,
                            forceNewDocument = phoneChanged
                        )
                    } else if (!cardJson.isNullOrBlank()) {
                        injectCardLookupJson(wv, cardJson)
                    }
                    if (companion.state == OverlayState.BIG_PUSH) {
                        notifyCompactCallChrome()
                    }
                }
                if (isCallAlreadyAnswered() || companion.state == OverlayState.SHOWCASE) {
                    /* 발신 미연결 — 카드 enrich 로 정상 팝업 금지 (단, 사용자 탭 후에는 허용) */
                    if (currentOutgoing && !remoteConnected && !outgoingExpandRequestedByUser) {
                        VlueBigPushTrace.lifecycle(
                            "CONTACT_SAFE_CARE_HOLD_BIGPUSH",
                            "outgoing unanswered — keep BigPush phone=${ReleaseDebugGate.maskPhoneForLog(phone)}"
                        )
                        LetteringPrefs.setLastCallEvent(this, "overlay_updated:$phone")
                        return@post
                    }
                    if (authPopupConfirmedToMini ||
                        userMinimized ||
                        companion.state == OverlayState.MINI_CASE
                    ) {
                        LetteringPrefs.setLastCallEvent(this, "overlay_updated:$phone")
                        return@post
                    }
                    presentCenterSafePopup(source = "applyCallInfoUpdate", authMember = false)
                } else {
                    VlueBigPushTrace.lifecycle(
                        "CONTACT_SAFE_CARE_HOLD_BIGPUSH",
                        "ringing — keep BigPush bar phone=${ReleaseDebugGate.maskPhoneForLog(phone)}"
                    )
                }
                LetteringPrefs.setLastCallEvent(this, "overlay_updated:$phone")
                return@post
            }
            if (VlueAuthMemberPopupPolicy.isAuthMemberOnly(cardJson, verified) &&
                (companion.state == OverlayState.SHOWCASE || isCallAlreadyAnswered())
            ) {
                if (currentOutgoing && !remoteConnected && !outgoingExpandRequestedByUser) {
                    VlueBigPushTrace.lifecycle(
                        "AUTH_MEMBER_HOLD_BIGPUSH",
                        "outgoing unanswered — keep BigPush phone=${ReleaseDebugGate.maskPhoneForLog(phone)}"
                    )
                    if (webView != null && !cardJson.isNullOrBlank()) {
                        injectCardLookupJson(webView, cardJson)
                    }
                    val bannerHold = nativeBanner
                    if (bannerHold != null) {
                        BigPushShowcaseBar.bind(bannerHold, phone, verified, outgoing, cardJson)
                    }
                    if (companion.state == OverlayState.BIG_PUSH) {
                        notifyCompactCallChrome()
                    }
                    LetteringPrefs.setLastCallEvent(this, "overlay_updated:$phone")
                    return@post
                }
                /* 팝업만 띄우고 카드를 주입하지 않으면 웹이 미인증으로 남는다 */
                if (webView != null && !cardJson.isNullOrBlank()) {
                    injectCardLookupJson(webView, cardJson)
                }
                /* 확인→Mini 이후 카드 enrich 가 팝업/SHOWCASE 로 되돌리지 않음 */
                if (authPopupConfirmedToMini ||
                    userMinimized ||
                    companion.state == OverlayState.MINI_CASE
                ) {
                    LetteringPrefs.setLastCallEvent(this, "overlay_updated:$phone")
                    return@post
                }
                presentCenterSafePopup(source = "applyCallInfoUpdate", authMember = true)
                LetteringPrefs.setLastCallEvent(this, "overlay_updated:$phone")
                return@post
            }
            val banner = nativeBanner
            if (banner != null) {
                BigPushShowcaseBar.bind(banner, phone, verified, outgoing, cardJson)
            }
            val wv = webView
            if (wv != null && !IncomingNumberResolver.isUnknown(phone)) {
                val navigated = loadOverlayDocument(
                    wv,
                    phone,
                    verified,
                    outgoing,
                    cardJson,
                    forceNewDocument = phoneChanged
                )
                if (navigated) {
                    CompanionPerfTracker.noteWebViewLoadStart()
                }
                CompanionRuntimeStabilityDiag.noteMemberLookup(
                    phase = "WEB_CARD_RENDERED",
                    maskedPhone = ReleaseDebugGate.maskPhoneForLog(phone),
                    matched = !cardJson.isNullOrBlank(),
                    dataSource = "applyCallInfoUpdate"
                )
                /*
                 * 이미 떠 있는 문서에 connected 를 다시 넣으면
                 * 웹이 expand/enrich 를 처음부터 다시 타고, 2초 뒤 빈 DCC 가 된다.
                 * 상태 재알림은 문서를 실제로 새로 연 경우에만.
                 */
                if (navigated && isInCallOverlayState()) {
                    notifyWebCallState("connected")
                    /*
                     * Mini 유지 중 connected 만 보내면 웹이 setExpanded(true) 하여
                     * 두 번째 Mini→풀 복원이 140dp 창에 풀 UI 로 깨진다.
                     * minimize 를 뒤에 다시 넣어 웹 expanded=false 를 고정.
                     */
                    if (userMinimized || companion.state == OverlayState.MINI_CASE) {
                        notifyWebCallState("minimize_showcase")
                        webView?.evaluateJavascript(
                            "try{window.VlueLettering&&window.VlueLettering.setExpanded&&" +
                                "window.VlueLettering.setExpanded(false);}catch(e){}",
                            null
                        )
                    }
                } else if (
                    remoteConnected &&
                    companion.state == OverlayState.BIG_PUSH &&
                    !authPopupConfirmedToMini &&
                    !userMinimized &&
                    !cardJson.isNullOrBlank() &&
                    !isLookupPendingCard(cardJson) &&
                    /* 발신: 카드 지연 도착으로 자동 쇼케이스 금지 — 로고 탭만 */
                    !(currentOutgoing && !outgoingExpandRequestedByUser)
                ) {
                    /*
                     * 수신 수화 후 카드가 늦게 도착한 경우 — BigPush 고착 해제.
                     * 인증 회원 → 쇼케이스 / 안심케어는 위 분기에서 이미 return.
                     */
                    VlueBigPushTrace.lifecycle(
                        "ANSWER_DEFERRED_CARD",
                        "remoteConnected+BIG_PUSH → enterShowcase verified=$verified"
                    )
                    enterShowcaseFromAnswer(source = "applyCallInfoUpdate_deferred")
                    LetteringPrefs.setLastCallEvent(this, "overlay_updated:$phone")
                    return@post
                } else if (
                    remoteConnected &&
                    currentOutgoing &&
                    !outgoingExpandRequestedByUser &&
                    companion.state == OverlayState.BIG_PUSH
                ) {
                    notifyWebCallState("outgoing_logo")
                    notifyWebCallState("outgoing_connected")
                }
            } else if (rootContainer == null) {
                /* MiniCase 유지 중 카드 갱신 — showOverlay(BigPush) 재진입 금지 */
                if (userMinimized && companion.state == OverlayState.MINI_CASE) {
                    attachOverlayWindow(
                        phone = phone,
                        verified = verified,
                        outgoing = outgoing,
                        cardJson = cardJson,
                        asBigPush = false
                    )
                    applyLayoutFromController(source = "applyCallInfo_reattach_mini")
                    notifyWebCallState("connected")
                    notifyWebCallState("minimize_showcase")
                } else {
                    showOverlay(phone, verified, outgoing, cardJson, currentDcpRoute)
                }
            }
            syncDcpRoutePopup(cardJson, currentDcpRoute)
            LetteringPrefs.setLastCallEvent(this, "overlay_updated:$phone")
        }
    }

    private fun bindDcpRoute(phone: String, requested: String, cardJson: String?) {
        if (isContactSafeCare(cardJson)) {
            val fromCard = parseDcpRoute(cardJson)
            currentDcpRoute = requested.trim().lowercase().ifBlank { fromCard }
                .ifBlank { "normal" }
            if (currentDcpRoute != "normal" && currentDcpRoute != "abnormal") {
                currentDcpRoute = "normal"
            }
            return
        }
        currentDcpRoute = NationalAgencyWhitelist.routeForCall(phone, requested, parseDcpRoute(cardJson))
    }

    /**
     * 설정 DCP 테스트 — 전체 먹색 오버레이 없이 팝업만.
     * 홈·뒤로가기·다른 앱 터치를 가로채지 않는다.
     */
    private fun showDcpTestPopupOnly(phone: String, cardJson: String?, dcpRoute: String) {
        dcpPopupOnly = true
        currentPhone = phone
        pendingCardJson = cardJson
        bindDcpRoute(phone, dcpRoute, cardJson)
        detachCompanionOverlayKeepingService()
        if (!CompanionRuntimeStabilityDiag.isCallSessionActive()) {
            CompanionRuntimeStabilityDiag.beginCallSession("dcp_popup_test")
        }
        syncDcpRoutePopup(cardJson, currentDcpRoute)
    }

    /** DCP 팝업 테스트 때 이전 전체 오버레이가 홈/뒤로가기를 먹지 않게 제거 */
    private fun detachCompanionOverlayKeepingService() {
        rootContainer?.animate()?.cancel()
        overlayBannerAds?.destroy()
        overlayBannerAds = null
        webView?.destroy()
        webView = null
        forgetLiveOverlayDocument()
        rootContainer?.let { v ->
            try {
                windowManager?.removeView(v)
            } catch (_: Exception) {
            }
        }
        rootContainer = null
        layoutParams = null
        nativeBanner = null
        bigPushPeekTab = null
        bigPushPeeking = false
        companion.onCallEnd()
    }

    /** 서버가 실어 준 유료·가족 시안 배지. 본인인증만으로는 켜지지 않는다. */
    private fun cardHasOfficialCyanBadge(cardJson: String?): Boolean {
        if (cardJson.isNullOrBlank()) return false
        return try {
            val o = org.json.JSONObject(cardJson)
            o.optBoolean("vlue_verified_badge", false) || o.optBoolean("vlueVerifiedBadge", false)
        } catch (_: Exception) {
            false
        }
    }

    private fun syncDcpRoutePopup(cardJson: String?, dcpRoute: String) {
        if (parseProfileKind(cardJson) == "expired_line") {
            if (dismissing) {
                removeDcpPopupWindow()
                return
            }
            removeDcpPopupWindow()
            val spec = DcpAbnormalWarningView.Spec(
                abnormal = false,
                expired = true,
                agencyName = "",
                shortNumber = currentPhone.ifBlank { parseDcpPhone(cardJson) },
                officialWebsite = "",
                expiredMessage = parseExpiredDetail(cardJson),
                fromMock = false
            )
            attachDcpPopupWindow(spec)
            return
        }
        if (isContactSafeCare(cardJson)) {
            val route = currentDcpRoute.ifBlank { parseDcpRoute(cardJson) }.ifBlank { "normal" }
            val show = ContactSafeCarePolicy.shouldShow(
                profileKind = ContactSafeCarePayload.PROFILE_KIND,
                overlayState = companion.state,
                popupOnly = dcpPopupOnly || authPopupOnlyMode,
                callAnswered = isCallAnsweredForPopup()
            ) && !dismissing
            if (!show) {
                removeDcpPopupWindow()
                return
            }
            val contactName = parseDcpAgencyName(cardJson).ifBlank { currentPhone }
            val pathAbnormal = route == "abnormal"
            val intelBadge = parseIntelligenceBadge(cardJson)
            val spec = DcpAbnormalWarningView.Spec(
                abnormal = pathAbnormal,
                agencyName = contactName,
                shortNumber = parseDcpPhone(cardJson).ifBlank { currentPhone },
                officialWebsite = "",
                fromMock = dcpPopupOnly || CallPathSession.lastVerdict?.fromMock == true,
                contactSafeCare = true,
                vlueNonMember = true,
                showShareShowcase = true,
                pathVerify = pathAbnormal,
                intelligenceBadge = intelBadge,
                reasonLine = if (pathAbnormal) {
                    parseDcpWarning(cardJson).ifBlank {
                        CallPathReasonCopy.summary(
                            CallPathSession.lastVerdict?.reasons.orEmpty(),
                            currentOutgoing
                        )
                    }
                } else {
                    ""
                }
            )
            attachDcpPopupWindow(spec)
            return
        }
        if (VlueAuthMemberPopupPolicy.isAuthMemberOnly(
                cardJson,
                verified = pendingVerified || parseIsVerified(cardJson)
            )
        ) {
            if (!authPopupOnlyMode &&
                (authPopupConfirmedToMini ||
                    userMinimized ||
                    companion.state == OverlayState.MINI_CASE)
            ) {
                removeDcpPopupWindow()
                return
            }
            val show = VlueAuthMemberPopupPolicy.shouldShow(
                overlayState = companion.state,
                popupOnlyTest = dcpPopupOnly || authPopupOnlyMode,
                callAnswered = isCallAnsweredForPopup()
            ) && !dismissing
            if (!show) {
                /* ContextWatch 가 BIG_PUSH 로 접어도 이미 표시 중인 인증 팝업은 유지 */
                if (dcpPopupView?.isAttachedToWindow == true) return
                removeDcpPopupWindow()
                return
            }
            val name = VlueAuthMemberPopupPolicy.displayName(cardJson, currentPhone)
            val spec = DcpAbnormalWarningView.Spec(
                abnormal = false,
                agencyName = name,
                shortNumber = parseDcpPhone(cardJson).ifBlank { currentPhone },
                officialWebsite = "",
                fromMock = dcpPopupOnly,
                vlueAuthMember = true,
                cyanBadge = cardHasOfficialCyanBadge(cardJson)
            )
            attachDcpPopupWindow(spec)
            return
        }
        /*
         * 미등록 번호(조회 완료·타임아웃) — 쇼케이스 없이 2줄 안심팝업 + 제보/신고 버튼.
         * 경로 비정상·국가기관은 아래 기존 DCP 분기가 우선한다.
         */
        if (!isCurrentPathAbnormal(cardJson) &&
            NationalAgencyWhitelist.match(currentPhone) == null &&
            VlueAuthMemberPopupPolicy.isUnverifiedResolved(cardJson)
        ) {
            if (!authPopupOnlyMode &&
                (authPopupConfirmedToMini ||
                    userMinimized ||
                    companion.state == OverlayState.MINI_CASE)
            ) {
                removeDcpPopupWindow()
                return
            }
            /* 신고 패널로 펼친 뒤에는 팝업을 다시 붙이지 않는다 */
            if (unregisteredReportRequested) {
                removeDcpPopupWindow()
                return
            }
            val show = ContactSafeCarePolicy.shouldShowUnregistered(
                overlayState = companion.state,
                popupOnly = dcpPopupOnly || authPopupOnlyMode,
                callAnswered = isCallAnsweredForPopup()
            ) && !dismissing
            if (!show) {
                if (dcpPopupView?.isAttachedToWindow == true) return
                removeDcpPopupWindow()
                return
            }
            val hadPopupBefore = dcpPopupView?.isAttachedToWindow == true
            val tipLabel = parseCommunityTipLabel(cardJson)
            attachDcpPopupWindow(
                DcpAbnormalWarningView.Spec(
                    abnormal = false,
                    agencyName = tipLabel,
                    shortNumber = parseDcpPhone(cardJson).ifBlank { currentPhone },
                    officialWebsite = "",
                    fromMock = dcpPopupOnly,
                    unregistered = true,
                    communityTipLabel = tipLabel
                )
            )
            /* dcpPopupView 는 addView 성공 뒤에만 세팅된다 — isAttachedToWindow 는 첫 트래버설 전 false */
            unregisteredPopupShown =
                dcpPopupView != null && (!hadPopupBefore || unregisteredPopupShown)
            return
        }
        val route = NationalAgencyWhitelist.routeForCall(currentPhone, dcpRoute, parseDcpRoute(cardJson))
        val pathVerify = parsePathVerify(cardJson) ||
            (route == "abnormal" && NationalAgencyWhitelist.match(currentPhone) == null)
        val show = DcpPopupPolicy.shouldShow(
            route = route,
            overlayState = companion.state,
            popupOnlyTest = dcpPopupOnly || authPopupOnlyMode,
            pathVerifyAbnormal = pathVerify,
            callAnswered = isCallAnsweredForPopup()
        ) && !dismissing
        if (!show) {
            removeDcpPopupWindow()
            return
        }
        val reason = parseDcpWarning(cardJson).ifBlank {
            CallPathReasonCopy.summary(
                CallPathSession.lastVerdict?.reasons.orEmpty(),
                currentOutgoing
            )
        }
        val spec = if (pathVerify) {
            DcpAbnormalWarningView.Spec(
                abnormal = route == "abnormal",
                agencyName = parseDcpAgencyName(cardJson),
                shortNumber = parseDcpPhone(cardJson).ifBlank { currentPhone },
                officialWebsite = "",
                fromMock = dcpPopupOnly || CallPathSession.lastVerdict?.fromMock == true,
                pathVerify = true,
                reasonLine = reason
            )
        } else {
            DcpAbnormalWarningView.Spec(
                abnormal = route == "abnormal",
                agencyName = parseDcpAgencyName(cardJson).ifBlank { "경찰청" },
                shortNumber = parseDcpPhone(cardJson).ifBlank { "112" },
                officialWebsite = parseDcpWebsite(cardJson).ifBlank { "https://www.police.go.kr" },
                fromMock = dcpPopupOnly || CallPathSession.lastVerdict?.fromMock == true
            )
        }
        attachDcpPopupWindow(spec)
    }

    private fun ensureWindowManager(): android.view.WindowManager? {
        val existing = windowManager
        if (existing != null) return existing
        val wm = getSystemService(WINDOW_SERVICE) as? android.view.WindowManager ?: return null
        windowManager = wm
        return wm
    }

    private fun attachDcpPopupWindow(spec: DcpAbnormalWarningView.Spec) {
        if (dcpPopupView?.isAttachedToWindow == true) return
        val wm = ensureWindowManager() ?: return
        removeDcpPopupWindow()
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }
        val params = WindowManager.LayoutParams(
            dp(320),
            WindowManager.LayoutParams.WRAP_CONTENT,
            type,
            0,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.CENTER
            width = dp(320)
            height = WindowManager.LayoutParams.WRAP_CONTENT
            /* BigPush와 동일 — 잠금화면 위에서도 안심/인증 팝업 표시 */
            applyPassThroughTouchFlags(this)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
        val built = DcpAbnormalWarningView.build(
            this,
            spec,
            onConfirm = {
                if (spec.vlueAuthMember) {
                    /* enterMini 가 가드 설정 후 팝업 제거 — remove 먼저 하면 BigPush 레이스 */
                    enterMiniCaseAfterAuthPopupConfirm()
                } else if (spec.contactSafeCare) {
                    /* 정상 팝업 확인 → MiniCase (인증회원과 동일 UX) */
                    enterMiniCaseAfterAuthPopupConfirm()
                } else if (spec.unregistered && !spec.fromMock && !dcpPopupOnly) {
                    /* 미등록 팝업 닫기(X) → 미니버블 복귀. 미니 탭 시 같은 팝업 재표시 */
                    enterMiniCaseAfterAuthPopupConfirm()
                } else if (spec.fromMock || dcpPopupOnly) {
                    authPopupOnlyMode = false
                    dcpPopupOnly = false
                    dismissOverlay()
                } else {
                    authPopupOnlyMode = false
                    removeDcpPopupWindow()
                }
            },
            onShareShowcase = if (spec.showShareShowcase) {
                {
                    hideCompanionOverlayChrome()
                    removeDcpPopupWindow()
                    ShowcaseSmsComposer.openPrefill(
                        this,
                        toPhone = spec.shortNumber.ifBlank { currentPhone },
                        ownerPhone = LetteringPrefs.getMemberPhone(this)
                    )
                }
            } else {
                null
            },
            onReport = if (spec.unregistered) {
                { onUnregisteredReportRequested(openReportSheet = true) }
            } else {
                null
            },
            onTip = if (spec.unregistered) {
                { beginUnregisteredTipOnPopup() }
            } else {
                null
            }
        )
        val view = built.view
        dcpPopupDestroyAds = built.destroyAds
        DcpAbnormalWarningView.bindDrag(view, wm, params, enabled = !spec.abnormal && !spec.expired)
        try {
            wm.addView(view, params)
            dcpPopupView = view
            dcpPopupParams = params
            view.post {
                val h = view.height
                val w = view.width.coerceAtLeast(dp(280))
                if (h > 0 && (params.height != h || params.width != w)) {
                    params.width = w
                    params.height = h
                    try {
                        wm.updateViewLayout(view, params)
                    } catch (_: Exception) {
                    }
                }
            }
        } catch (e: Exception) {
            built.destroyAds()
            dcpPopupDestroyAds = null
            VlueBigPushTrace.lifecycle("DCP_POPUP_ADD_FAIL", e.message ?: e.javaClass.simpleName)
        }
    }

    private fun removeDcpPopupWindow() {
        unregisteredPopupShown = false
        val view = dcpPopupView ?: return
        try {
            dcpPopupDestroyAds?.invoke()
        } catch (_: Exception) {
        }
        dcpPopupDestroyAds = null
        try {
            windowManager?.removeView(view)
        } catch (_: Exception) {
        }
        dcpPopupView = null
        dcpPopupParams = null
        DcpAbnormalWarningView.detach(rootContainer)
    }

    private fun parseDcpRoute(cardJson: String?): String {
        if (cardJson.isNullOrBlank()) return ""
        return try {
            val json = org.json.JSONObject(cardJson)
            json.optJSONObject("dcp")?.optString("routeStatus").orEmpty()
                .ifBlank { json.optString("dcp_route") }
        } catch (_: Exception) {
            ""
        }
    }

    private fun parseDcpWarning(cardJson: String?): String {
        if (cardJson.isNullOrBlank()) return ""
        return try {
            org.json.JSONObject(cardJson).optJSONObject("dcp")?.optString("warning").orEmpty()
        } catch (_: Exception) {
            ""
        }
    }

    private fun parsePathVerify(cardJson: String?): Boolean {
        if (cardJson.isNullOrBlank()) return false
        return try {
            org.json.JSONObject(cardJson).optJSONObject("dcp")?.optBoolean("pathVerify", false) == true
        } catch (_: Exception) {
            false
        }
    }

    /**
     * 경로 검증 비정상 — 쇼케이스 차단·안심 팝업 전용.
     * route / card pathVerify / 세션 verdict 중 하나라도 비정상이면 true.
     */
    private fun isCurrentPathAbnormal(cardJson: String? = pendingCardJson): Boolean {
        if (currentDcpRoute.equals("abnormal", ignoreCase = true)) return true
        if (parseDcpRoute(cardJson).equals("abnormal", ignoreCase = true)) return true
        if (parsePathVerify(cardJson)) return true
        if (CallPathSession.lastVerdict?.isAbnormal == true) return true
        return false
    }

    private fun parseDcpAgencyName(cardJson: String?): String {
        if (cardJson.isNullOrBlank()) return ""
        return try {
            val json = org.json.JSONObject(cardJson)
            json.optJSONObject("dcp")?.optString("agencyName").orEmpty()
                .ifBlank { json.optString("displayName") }
                .ifBlank { json.optString("contactName") }
                .ifBlank { json.optString("companyName") }
        } catch (_: Exception) {
            ""
        }
    }

    private fun parseIntelligenceBadge(cardJson: String?): String {
        if (cardJson.isNullOrBlank()) return ""
        return try {
            val json = org.json.JSONObject(cardJson)
            json.optString("intelligenceBadge").orEmpty()
                .ifBlank { json.optJSONObject("dcp")?.optString("intelligenceBadge").orEmpty() }
                .ifBlank { json.optJSONObject("directory")?.optString("intelligenceBadge").orEmpty() }
                .ifBlank {
                    if (json.optBoolean("vlueIntelligenceFound", false) ||
                        json.optJSONObject("dcp")?.optBoolean("vlueIntelligenceFound", false) == true
                    ) {
                        "VLUE 스마트 인텔리전스로 찾은 번호입니다"
                    } else {
                        ""
                    }
                }
        } catch (_: Exception) {
            ""
        }
    }

    private fun parseCommunityTipLabel(cardJson: String?): String {
        if (cardJson.isNullOrBlank()) return ""
        return try {
            val json = org.json.JSONObject(cardJson)
            json.optString("communityTipLabel").orEmpty()
                .ifBlank { json.optString("topLabel").orEmpty() }
                .ifBlank { json.optJSONObject("tip")?.optString("topLabel").orEmpty() }
        } catch (_: Exception) {
            ""
        }
    }

    private fun parseDcpPhone(cardJson: String?): String {
        if (cardJson.isNullOrBlank()) return ""
        return try {
            val json = org.json.JSONObject(cardJson)
            json.optJSONObject("dcp")?.optString("shortNumber").orEmpty()
                .ifBlank { json.optString("phoneE164") }
        } catch (_: Exception) {
            ""
        }
    }

    private fun parseProfileKind(cardJson: String?): String {
        if (cardJson.isNullOrBlank()) return ""
        return try {
            org.json.JSONObject(cardJson).optString("profileKind").orEmpty()
        } catch (_: Exception) {
            ""
        }
    }

    /**
     * 수신 · 기기 주소록 저장 번호 → 안심케어 정상 팝업.
     * 조회 pending/blank 일 때만. 회원 송출·인증 카드는 덮지 않음 (계약 §3a).
     */
    private fun promoteIncomingContactSafeCareAndPopup(source: String): Boolean {
        if (currentOutgoing || dismissing) return false
        if (authPopupConfirmedToMini || userMinimized) return false
        if (!CallUiPhasePolicy.mayAutoExpandAfterAnswer(
                outgoing = false,
                expandRequestedByUser = outgoingExpandRequestedByUser
            )
        ) {
            return false
        }
        if (isContactSafeCare(pendingCardJson)) {
            presentCenterSafePopup(source = source, authMember = false)
            return dcpPopupView?.isAttachedToWindow == true
        }
        /* 회원 쇼케이스/인증 확정 카드는 주소록 이름만으로 안심팝업으로 강등 금지 */
        if (VlueAuthMemberPopupPolicy.hasBroadcastShowcaseContent(pendingCardJson)) {
            VlueBigPushTrace.lifecycle(
                "INCOMING_PROMOTE_SKIP_BROADCAST",
                "source=$source — keep member showcase"
            )
            return false
        }
        val verifiedMember = pendingVerified || parseIsVerified(pendingCardJson)
        val pendingLookup =
            pendingCardJson.isNullOrBlank() || isLookupPendingCard(pendingCardJson)
        if (verifiedMember && !pendingLookup) {
            VlueBigPushTrace.lifecycle(
                "INCOMING_PROMOTE_SKIP_VERIFIED",
                "source=$source — keep auth/member path"
            )
            return false
        }
        val name = DeviceContactsReader.resolveDisplayNameForSafeCare(this, currentPhone)?.trim().orEmpty()
        if (name.isBlank()) return false
        val verdict = CallPathSession.lastVerdict ?: CallPathSession.consumeOrVerify(this)
        val safeJson = ContactSafeCarePayload.toJson(currentPhone, name, verdict)
        pendingCardJson = safeJson
        pendingVerified = false
        bindDcpRoute(currentPhone, verdict.routeQuery, safeJson)
        VlueBigPushTrace.lifecycle(
            "INCOMING_PROMOTE_CONTACT_SAFE",
            "name=$name source=$source"
        )
        webView?.let { wv ->
            if (!wv.url.isNullOrBlank()) {
                injectCardLookupJson(wv, safeJson)
            }
            if (companion.state == OverlayState.BIG_PUSH) {
                notifyCompactCallChrome()
            }
        }
        presentCenterSafePopup(source = source, authMember = false)
        return dcpPopupView?.isAttachedToWindow == true
    }

    private fun isContactSafeCare(cardJson: String?): Boolean {
        val kind = parseProfileKind(cardJson)
        return kind == ContactSafeCarePayload.PROFILE_KIND ||
            kind == PublicDirectorySafePayload.PROFILE_KIND
    }

    private fun isLookupPendingCard(cardJson: String?): Boolean =
        parseProfileKind(cardJson) == "lookup_pending"

    private fun parseIsVerified(cardJson: String?): Boolean {
        if (cardJson.isNullOrBlank()) return false
        return try {
            val json = org.json.JSONObject(cardJson)
            json.optBoolean("is_verified", false) ||
                json.optBoolean("verified", false) ||
                json.optBoolean("matched", false) ||
                json.optJSONObject("card")?.optBoolean("verified", false) == true
        } catch (_: Exception) {
            false
        }
    }

    /**
     * 미인증 쇼케이스 대신 안심케어 팝업만 남긴다.
     * 오버레이 창이 남아 있으면 문자 앱을 가린다.
     */
    private fun hideCompanionOverlayChrome() {
        nativeBanner?.visibility = View.GONE
        webView?.visibility = View.GONE
        bigPushPeekTab?.visibility = View.GONE
        val root = rootContainer
        val wm = windowManager
        if (root != null && wm != null && root.isAttachedToWindow) {
            try {
                wm.removeView(root)
            } catch (_: Exception) {
            }
        }
        rootContainer = null
        layoutParams = null
        try {
            overlayBannerAds?.destroy()
            overlayBannerAds = null
            webView?.destroy()
        } catch (_: Exception) {
        }
        webView = null
        forgetLiveOverlayDocument()
        nativeBanner = null
        bigPushPeekTab = null
    }

    /**
     * 중앙 팝업 표시 중 빅푸시/쇼케이스 크롬만 숨김 — Window 유지.
     * 삼성 풀 InCall 중 removeView 후 Mini 재부착이 OEM 거부로 실패하는 것을 방지.
     */
    private fun softHideCompanionOverlayChrome() {
        nativeBanner?.visibility = View.GONE
        webView?.visibility = View.GONE
        bigPushPeekTab?.visibility = View.GONE
        rootContainer?.visibility = View.GONE
        VlueBigPushTrace.lifecycle(
            "SOFT_HIDE_CHROME",
            "keepAttached=${rootContainer?.isAttachedToWindow == true}"
        )
    }

    private fun parseExpiredDetail(cardJson: String?): String {
        val fallback = "인증기간이 만료된 번호입니다. 직접 확인 부탁드립니다."
        if (cardJson.isNullOrBlank()) return fallback
        return try {
            val json = org.json.JSONObject(cardJson)
            json.optString("expiredDetail").ifBlank { fallback }
        } catch (_: Exception) {
            fallback
        }
    }

    private fun parseDcpWebsite(cardJson: String?): String {
        if (cardJson.isNullOrBlank()) return ""
        return try {
            val json = org.json.JSONObject(cardJson)
            json.optJSONObject("dcp")?.optString("officialWebsite").orEmpty()
                .ifBlank { json.optString("website") }
                .ifBlank { json.optJSONObject("profile")?.optString("website").orEmpty() }
        } catch (_: Exception) {
            ""
        }
    }

    private fun overlayPhoneChanged(nextPhone: String): Boolean {
        if (IncomingNumberResolver.isUnknown(currentPhone)) return true
        return !IncomingNumberResolver.sameCanonicalNumber(currentPhone, nextPhone)
    }

    /**
     * 번호가 바뀌면 `_n` 로 문서를 새로 연다. 해시만 바꾸면 이전 incoming(070)이 CEO 카드와 섞인다.
     */
    /**
     * 오버레이 웹 문서 로드 실패 — 폴백을 즉시 띄우고 백오프로 재시도한다.
     * (www.vlue.kr 이 배포/재시작 중 Railway 404 "Application not found" 를 돌려주면
     *  투명 WebView 에 404 본문만 남아 BigPush·발신 탭로고가 안 보였다.)
     */
    private fun onOverlayWebLoadFailed(reason: String) {
        if (dismissing) return
        overlayLoadFailed = true
        VlueBigPushTrace.lifecycle(
            "OVERLAY_WEB_LOAD_FAILED",
            "reason=$reason retry=$overlayLoadFailCount outgoing=$currentOutgoing state=${companion.state.name}"
        )
        showOverlayNativeFallback()
        if (overlayLoadFailCount >= OVERLAY_WEB_RETRY_MAX) return
        val delayMs = (700L * (overlayLoadFailCount + 1)).coerceAtMost(3_000L)
        overlayLoadFailCount++
        mainHandler.postDelayed({
            if (dismissing || !overlayLoadFailed) return@postDelayed
            webView?.reload()
        }, delayMs)
    }

    private fun hideOverlayNativeFallback() {
        val v = overlayFallbackView ?: return
        overlayFallbackView = null
        try {
            (v.parent as? android.view.ViewGroup)?.removeView(v)
        } catch (_: Exception) {
        }
    }

    /** 발신 로고 라벨 — 웹 resolveOutgoingLogoLabel 과 동일 규칙 (카드 JSON 기준) */
    private fun outgoingFallbackLabel(): String {
        val json = pendingCardJson
        if (json.isNullOrBlank()) return CallUiPhasePolicy.outgoingBubbleLabel(null)
        return try {
            val o = org.json.JSONObject(json)
            val kind = o.optString("profileKind")
            fun clean(s: String?): String {
                val t = s?.trim().orEmpty()
                if (t.isEmpty() || t == "null") return ""
                return if (t.all { it.isDigit() || it in " -()+." }) "" else t
            }
            val name =
                if (kind == "contact_safe_care") {
                    clean(o.optString("contactName")).ifBlank { clean(o.optString("displayName")) }
                } else if (kind == "lookup_pending" || kind == "unverified" ||
                    (o.has("matched") && !o.optBoolean("matched", true))
                ) {
                    clean(o.optString("contactName"))
                        .ifBlank { clean(o.optString("softDisplayName")) }
                        .ifBlank { clean(o.optString("displayName")) }
                        .ifBlank { clean(o.optString("name")) }
                } else {
                    clean(o.optString("softDisplayName"))
                        .ifBlank { clean(o.optString("organization")) }
                        .ifBlank { clean(o.optString("companyName")) }
                        .ifBlank { clean(o.optString("displayName")) }
                        .ifBlank { clean(o.optString("name")) }
                }
            CallUiPhasePolicy.outgoingBubbleLabel(name.ifBlank { null })
        } catch (_: Exception) {
            CallUiPhasePolicy.outgoingBubbleLabel(null)
        }
    }

    private fun showOverlayNativeFallback() {
        if (overlayFallbackView != null) return
        val root = rootContainer ?: return
        if (companion.state != OverlayState.BIG_PUSH) return
        val view: android.view.View
        val lp: FrameLayout.LayoutParams
        if (currentOutgoing) {
            if (outgoingExpandRequestedByUser) return
            /* 발신 탭로고 — 원형 VLUÉ 마크 + 위쪽 라벨 (웹 OutgoingCallLogo 와 같은 구성) */
            val col = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER
            }
            attachOutgoingLogoDragGestures(col)
            col.addView(
                TextView(this).apply {
                    text = outgoingFallbackLabel()
                    setTextColor(Color.WHITE)
                    textSize = 12f
                    typeface = Typeface.DEFAULT_BOLD
                    maxLines = 1
                    ellipsize = android.text.TextUtils.TruncateAt.END
                    gravity = Gravity.CENTER
                    setPadding(dp(10), dp(4), dp(10), dp(4))
                    background = android.graphics.drawable.GradientDrawable().apply {
                        cornerRadius = dp(12).toFloat()
                        setColor(Color.parseColor("#CC0B101B"))
                    }
                },
                LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { bottomMargin = dp(8) }
            )
            col.addView(
                TextView(this).apply {
                    text = "VLUÉ"
                    setTextColor(Color.WHITE)
                    textSize = 15f
                    typeface = Typeface.DEFAULT_BOLD
                    gravity = Gravity.CENTER
                    background = android.graphics.drawable.GradientDrawable().apply {
                        shape = android.graphics.drawable.GradientDrawable.OVAL
                        setColor(Color.parseColor("#1D4ED8"))
                        setStroke(dp(2), Color.parseColor("#66FFFFFF"))
                    }
                },
                LinearLayout.LayoutParams(dp(64), dp(64))
            )
            view = col
            lp = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER
            )
        } else {
            /* 수신 BigPush — 네이티브 바 (이름/번호). 웹이 살아나면 자동 제거 */
            val model = BigPushShowcaseBar.parseModel(currentPhone, pendingVerified, pendingCardJson)
            val col = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(dp(14), dp(10), dp(14), dp(12))
                background = android.graphics.drawable.GradientDrawable().apply {
                    cornerRadius = dp(18).toFloat()
                    setColor(Color.parseColor("#E60B101B"))
                    setStroke(dp(1), Color.parseColor("#5522D3EE"))
                }
            }
            col.addView(
                TextView(this).apply {
                    text = model.brandLabel
                    setTextColor(Color.parseColor("#22D3EE"))
                    textSize = 11f
                    typeface = Typeface.DEFAULT_BOLD
                }
            )
            col.addView(
                TextView(this).apply {
                    text = model.primaryLine
                    setTextColor(Color.WHITE)
                    textSize = 17f
                    typeface = Typeface.DEFAULT_BOLD
                    maxLines = 1
                    ellipsize = android.text.TextUtils.TruncateAt.END
                }
            )
            col.addView(
                TextView(this).apply {
                    text = model.secondaryLine
                    setTextColor(Color.parseColor("#CBD5E1"))
                    textSize = 13f
                    maxLines = 1
                    ellipsize = android.text.TextUtils.TruncateAt.END
                }
            )
            view = col
            lp = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.TOP
            ).apply {
                marginStart = dp(10)
                marginEnd = dp(10)
            }
        }
        overlayFallbackView = view
        root.addView(view, lp)
        view.bringToFront()
    }

    /**
     * 같은 통화 문서는 유지하고 카드 JSON 만 넣는다.
     * @return true 면 loadUrl 로 새 문서를 열었다. false 면 기존 DOM 에 데이터만 바인딩했다.
     */
    private fun loadOverlayDocument(
        wv: WebView,
        phone: String,
        verified: Boolean,
        outgoing: Boolean,
        cardJson: String?,
        forceNewDocument: Boolean
    ): Boolean {
        val directionChanged =
            lastLoadedOutgoing != null && lastLoadedOutgoing != outgoing
        val forceDoc = forceNewDocument || directionChanged
        val docKey = overlayDocumentKey(phone, outgoing)
        val urlNow = wv.url.orEmpty()
        /*
         * url 이 아직 비어 있으면 첫 loadUrl 이 진행 중이다. 여기서 다시 loadUrl 하면
         * 그 문서가 죽고 빈 DCC 로 다시 부팅된다.
         */
        lastLoadedOutgoing = outgoing
        /*
         * 풀 쇼케이스 펼침 중 loadUrl 은 React/DCC 를 죽이고 빈 화면으로 재부팅한다.
         * 같은 통화 카드 갱신은 JSON 바인딩만. 렌더러 복구(새 WebView)는 url 이 비어 navigate 된다.
         */
        val showcaseLive =
            companion.state == OverlayState.SHOWCASE &&
                companion.position == OverlayPosition.FULLSCREEN &&
                committedAnswerPhase == CallUiPhasePolicy.Phase.FULL_SHOWCASE &&
                urlNow.isNotBlank()
        val forceDocSafe = forceDoc && !showcaseLive
        val navigate = overlaySession.shouldLoadDocument(docKey, urlNow, forceDocSafe)
        liveOverlayDocumentKey = overlaySession.documentKey
        if (!navigate) {
            OverlayDebugLog.page(
                "loadOverlayDocument KEEP url=$urlNow key=$docKey forceDoc=$forceDoc cardChanged=${cardJson != lastInjectedCardJson}"
            )
            bindCardJsonIfChanged(wv, cardJson)
            return false
        }
        OverlayDebugLog.page(
            "loadOverlayDocument NAVIGATE reason=session key=$docKey prev=$urlNow forceDoc=$forceDoc"
        )
        lastInjectedCardJson = cardJson
        val nonce = if (forceDoc) System.currentTimeMillis() else 0L
        /*
         * 이동 전에 카드 전역을 null 로 지우면, loadUrl 이 끝나기 전 현재 문서가
         * 빈 DCC 로 다시 그려진다. 새 문서는 로드 후 injectLetteringFlag 가 채운다.
         * mini=1 은 콜드 스타트 부팅 힌트일 뿐, 미니↔쇼케이스 왕복으로 URL 을 바꾸지 않는다.
         */
        val nextUrl = VlueLetteringConfig.overlayUrl(
            phone,
            verified,
            outgoing,
            currentDcpRoute,
            nonce,
            miniCase =
                userMinimized ||
                    authPopupConfirmedToMini ||
                    companion.state == OverlayState.MINI_CASE
        )
        OverlayDebugLog.page(
            "loadOverlayDocument NAVIGATE forceDoc=$forceDoc prev=$urlNow next=$nextUrl"
        )
        wv.loadUrl(nextUrl)
        if (!forceDoc && !cardJson.isNullOrBlank()) {
            injectCardLookupJson(wv, cardJson)
            /* WebView 재사용 시 React 리스너 등록 전에 이벤트가 사라질 수 있음 — 재주입 */
            wv.postDelayed({ injectCardLookupJson(wv, cardJson) }, 120L)
            wv.postDelayed({ injectCardLookupJson(wv, cardJson) }, 450L)
        }
        /* forceNewDocument 이면 onPageStarted 의 injectLetteringFlag 가 pendingCardJson 주입 */
        if (userMinimized ||
            authPopupConfirmedToMini ||
            companion.state == OverlayState.MINI_CASE
        ) {
            wv.postDelayed({
                if (dismissing || companion.state != OverlayState.MINI_CASE) return@postDelayed
                notifyWebCallState("minimize_showcase")
                notifyWebCallState("connected")
            }, 200L)
        }
        return true
    }

    /** 번호+방향. verified·mini·nonce 는 문서 정체성이 아니다. */
    private fun overlayDocumentKey(phone: String, outgoing: Boolean): String {
        val digits = IncomingNumberResolver.canonicalDigits(phone).ifBlank { phone.trim() }
        return "$digits|${if (outgoing) "out" else "in"}"
    }

    private fun forgetLiveOverlayDocument(keepRendererBudget: Boolean = false) {
        lastLoadedOutgoing = null
        liveOverlayDocumentKey = null
        lastInjectedCardJson = null
        if (keepRendererBudget) overlaySession.resetDocument("forgetLiveOverlayDocument")
        else overlaySession.reset("forgetLiveOverlayDocument")
    }

    private fun overlayChromeClient(): android.webkit.WebChromeClient =
        object : android.webkit.WebChromeClient() {
            override fun onConsoleMessage(consoleMessage: android.webkit.ConsoleMessage?): Boolean {
                val msg = consoleMessage?.message().orEmpty()
                val level = consoleMessage?.messageLevel()?.name ?: "UNKNOWN"
                OverlayDebugLog.console(
                    level,
                    msg,
                    consoleMessage?.sourceId().orEmpty(),
                    consoleMessage?.lineNumber() ?: -1
                )
                if (msg.contains("VlueBigPushTrace") || msg.contains("Showcase")) {
                    VlueBigPushTrace.step(0, "JS", msg)
                }
                return super.onConsoleMessage(consoleMessage)
            }
        }

    private fun overlayWebViewClient(): WebViewClient = object : WebViewClient() {
            /* 오버레이 번들(/vlue-overlay/ 하위) 은 APK assets 에서 즉시 — 서버 404/오프라인 무관 */
            override fun shouldInterceptRequest(
                view: WebView?,
                request: android.webkit.WebResourceRequest?
            ): android.webkit.WebResourceResponse? =
                OverlayAssetServer.intercept(this@CallOverlayService, request)
                    ?: super.shouldInterceptRequest(view, request)

            override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                /* 새 문서 로드 시작 — 실패 플래그 리셋 (실패면 곧 onReceived*Error 가 다시 세운다) */
                overlayLoadFailed = false
                /* 직전 문서에 넣은 통화 상태는 새 문서가 받지 못했다. 다음 notify 한 번은 통과. */
                lastDeliveredWebCallState = ""
                OverlayDebugLog.page("onPageStarted url=$url cacheMode=${view?.settings?.cacheMode}")
                injectLetteringFlag(view)
                installJsErrorHook(view)
            }

            /* 서버(Railway) 404/5xx — "Not Found" 본문이 투명 오버레이에 그려져 아무것도 안 보이던 문제 */
            override fun onReceivedHttpError(
                view: WebView?,
                request: android.webkit.WebResourceRequest?,
                errorResponse: android.webkit.WebResourceResponse?
            ) {
                super.onReceivedHttpError(view, request, errorResponse)
                val code = errorResponse?.statusCode ?: 0
                if (request?.isForMainFrame == true && code >= 400) {
                    onOverlayWebLoadFailed("http_$code")
                }
            }

            override fun onReceivedError(
                view: WebView?,
                request: android.webkit.WebResourceRequest?,
                error: android.webkit.WebResourceError?
            ) {
                super.onReceivedError(view, request, error)
                if (request?.isForMainFrame == true) {
                    onOverlayWebLoadFailed("err_${error?.errorCode ?: 0}")
                }
            }

            override fun onRenderProcessGone(
                view: WebView?,
                detail: RenderProcessGoneDetail?
            ): Boolean {
                val info =
                    "didCrash=${detail?.didCrash()} priority=${detail?.rendererPriorityAtExit()} " +
                        "url=${view?.url.orEmpty()}"
                OverlayDebugLog.page("RENDERER_GONE $info")
                VlueBigPushTrace.lifecycle("WEBVIEW_RENDERER_GONE", info)
                val recover = overlaySession.allowRendererRecovery(info)
                if (recover && !dismissing) {
                    mainHandler.post { replaceOverlayWebView("renderer_gone") }
                }
                return true
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                OverlayDebugLog.page(
                    "onPageFinished url=$url progress=${view?.progress} title=${view?.title}"
                )
                /* 로드 중에 넣은 상태는 리스너 등록 전일 수 있다. 준비된 문서에 한 번 다시 넣는다.
                 * 이미 펼친 FULL_SHOWCASE 에서 비우면 connected 가 다시 타며 DCC enrich 가 빈 페이로드로 덮인다. */
                val showcaseAlreadyOpen =
                    companion.state == OverlayState.SHOWCASE &&
                        companion.position == OverlayPosition.FULLSCREEN &&
                        lastDeliveredWebCallState.isNotBlank()
                if (!showcaseAlreadyOpen) lastDeliveredWebCallState = ""
                if (!overlayLoadFailed) {
                    overlayLoadFailCount = 0
                    hideOverlayNativeFallback()
                }
                CompanionPerfTracker.noteWebViewReady()
                injectLetteringFlag(view)
                if (dismissing || companion.state == OverlayState.IDLE ||
                    !CompanionRuntimeStabilityDiag.isCallSessionActive()
                ) {
                    CompanionRuntimeStabilityDiag.noteStaleEvent(
                        "WEB_PAGE_FINISHED",
                        "onPageFinished",
                        detail = "state=${companion.state.name}"
                    )
                    return
                }
                syncOverlayChromeForState(source = "onPageFinished")
                syncDcpRoutePopup(pendingCardJson, currentDcpRoute)
                /*
                 * Showcase 레이아웃은 Answer Event에서 이미 commit됨.
                 * onPageFinished는 Web 알림·레이아웃 재확인만 — Showcase 표시를 지연시키지 않는다.
                 */
                when (companion.state) {
                    OverlayState.SHOWCASE -> {
                        if (companion.position == OverlayPosition.FULLSCREEN) {
                            if (showcaseAlreadyOpen && fullscreenChromePublished) {
                                writeOverlaySafeInsetsNow(forceScreenHeight = true)
                            } else {
                                commitFullscreenLayout(source = "onPageFinished_reaffirm")
                            }
                        }
                        /* Web Content Ready — state 전이 아님 (이미 Answer에서 connected 알림) */
                        if (!showcaseAlreadyOpen) notifyWebCallState("connected")
                    }
                    OverlayState.MINI_CASE -> {
                        /*
                         * 팝업 확인 후 새 WebView 는 링잉 BigPush 로 부팅됨.
                         * loadUrl 직후 notify 는 리스너 전에 사라져 사진1 바가 고착된다.
                         * 페이지 준비 후 MiniCase(사진2) 상태로 재주입.
                         */
                        commitMiniCaseLayout(source = "onPageFinished_mini")
                        notifyWebCallState("minimize_showcase")
                        notifyWebCallState("connected")
                        webView?.evaluateJavascript(
                            "try{window.VlueLettering&&window.VlueLettering.setExpanded&&" +
                                "window.VlueLettering.setExpanded(false);}catch(e){}",
                            null
                        )
                    }
                    OverlayState.BIG_PUSH -> {
                        /*
                         * 발신 로고 단계 — compact TOP(156dp) 로 줄이면
                         * 중앙 로고가 상단에 잘려 보이고 BigPush 바로 바뀐 것처럼 보인다.
                         */
                        if (currentOutgoing && !outgoingExpandRequestedByUser) {
                            ensureOutgoingLogoWindowLayout()
                            notifyCompactCallChrome()
                        } else {
                            applyCompactRingingWindow()
                        }
                    }
                    OverlayState.IDLE -> Unit
                }
            }
    }

    /**
     * 렌더러가 죽은 WebView 는 다시 loadUrl 할 수 없다.
     * 창 크기·통화 상태는 유지하고 WebView 만 바꾼 뒤 같은 카드를 다시 넣는다.
     */
    private fun replaceOverlayWebView(reason: String) {
        val container = rootContainer
        val dead = webView
        if (dismissing || container == null) return
        OverlayDebugLog.page(
            "replaceOverlayWebView reason=$reason phone=${ReleaseDebugGate.maskPhoneForLog(currentPhone)} " +
                "state=${companion.state.name}"
        )
        VlueBigPushTrace.lifecycle("WEBVIEW_REPLACE", reason)
        overlayBannerAds?.destroy()
        overlayBannerAds = null
        webView = null
        if (dead != null) {
            try {
                container.removeView(dead)
            } catch (_: Exception) {
            }
            try {
                dead.destroy()
            } catch (_: Exception) {
            }
        }
        forgetLiveOverlayDocument(keepRendererBudget = true)
        val wv = WebView(this)
        LetteringJavascriptBridge.attach(wv, this)
        wv.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            cacheMode = WebSettings.LOAD_NO_CACHE
            userAgentString = VlueLetteringConfig.withAndroidUserAgent(userAgentString.orEmpty())
        }
        wv.setBackgroundColor(Color.TRANSPARENT)
        wv.setLayerType(android.view.View.LAYER_TYPE_NONE, null)
        wv.visibility = android.view.View.VISIBLE
        if (currentOutgoing &&
            companion.state == OverlayState.BIG_PUSH &&
            !outgoingExpandRequestedByUser
        ) {
            attachOutgoingLogoDragGestures(wv)
        }
        wv.webChromeClient = overlayChromeClient()
        container.addView(
            wv,
            0,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        webView = wv
        overlayBannerAds = VlueBannerAdManager(this, container, wv)
        wv.webViewClient = overlayWebViewClient()
        val mini = companion.state == OverlayState.MINI_CASE || userMinimized || authPopupConfirmedToMini
        loadOverlayDocument(
            wv,
            currentPhone.ifBlank { "unknown" },
            pendingVerified,
            currentOutgoing,
            pendingCardJson,
            forceNewDocument = true
        )
        if (mini) {
            wv.postDelayed({
                if (dismissing) return@postDelayed
                notifyWebCallState("minimize_showcase")
                notifyWebCallState("connected")
            }, 200L)
        } else if (companion.state == OverlayState.SHOWCASE) {
            wv.postDelayed({
                if (dismissing) return@postDelayed
                notifyWebCallState("connected")
            }, 200L)
        }
    }

    private fun bindCardJsonIfChanged(view: WebView, cardJson: String?) {
        if (cardJson.isNullOrBlank() || cardJson == lastInjectedCardJson) return
        lastInjectedCardJson = cardJson
        injectCardLookupJson(view, cardJson)
    }

    private fun injectCardLookupJson(view: WebView?, cardJson: String) {
        val patched = OverlayCardOrgFill.applyLocalDefaults(cardJson)
        val escaped = org.json.JSONObject.quote(patched)
        OverlayDebugLog.bridgeOut("injectCardLookupJson", patched)
        view?.evaluateJavascript(
            "try{window.__VLUE_CARD_LOOKUP__=JSON.parse($escaped);" +
                "window.dispatchEvent(new CustomEvent('vlue-card-lookup',{detail:window.__VLUE_CARD_LOOKUP__}));" +
                "}catch(e){}",
            null
        )
    }

    private fun injectLetteringFlag(view: WebView?) {
        val route = currentDcpRoute.replace("'", "")
        val js =
            if (route == "normal" || route == "abnormal") {
                "try{localStorage.setItem('vlue_lettering_enabled','1');" +
                    "sessionStorage.setItem('vlue_dcp_test_route','$route');" +
                    "window.dispatchEvent(new CustomEvent('vlue-lettering-settings-changed',{detail:{enabled:true}}));" +
                    "document.documentElement.style.background='transparent';" +
                    "if(document.body){document.body.style.background='transparent';}" +
                    "}catch(e){}"
            } else {
                "try{localStorage.setItem('vlue_lettering_enabled','1');" +
                    "sessionStorage.removeItem('vlue_dcp_test_route');" +
                    "sessionStorage.removeItem('vlue_dcp_test_number');" +
                    "window.dispatchEvent(new CustomEvent('vlue-lettering-settings-changed',{detail:{enabled:true}}));" +
                    "document.documentElement.style.background='transparent';" +
                    "if(document.body){document.body.style.background='transparent';}" +
                    "}catch(e){}"
            }
        OverlayDebugLog.bridgeOut("injectLetteringFlag", js)
        view?.evaluateJavascript(js, null)
        injectOverlaySafeInsets(view)
        pendingCardJson?.let { injectCardLookupJson(view, it) }
    }

    /** window.onerror / unhandledrejection → Logcat. 페이지 로직은 바꾸지 않는다. */
    private fun installJsErrorHook(view: WebView?) {
        val js = """
            (function(){
              if (window.__VLUE_JS_ERROR_HOOK__) return;
              window.__VLUE_JS_ERROR_HOOK__ = 1;
              window.onerror = function(msg, src, line, col, err) {
                try {
                  Android.logJsError('onerror', String(msg)+' @ '+String(src)+':'+line+':'+col+' '+(err&&err.stack?err.stack:''));
                } catch (e) {}
                return false;
              };
              window.addEventListener('unhandledrejection', function(ev) {
                var reason = ev && ev.reason;
                var text = reason && (reason.stack || reason.message || String(reason)) || '';
                try { Android.logJsError('unhandledrejection', String(text)); } catch (e) {}
              });
            })();
        """.trimIndent()
        OverlayDebugLog.bridgeOut("installJsErrorHook", js)
        view?.evaluateJavascript(js, null)
    }

    /**
     * 오버레이 WebView 는 edge-to-edge 라 env(safe-area-inset-top) 이 0인 경우가 많다.
     * FULLSCREEN 의 창 높이는 MATCH_PARENT 확정값(화면 픽셀)이다.
     * rootContainer.height 는 updateViewLayout 이전 프레임에 미니(≈168dp)를 돌려준다.
     * 그 값을 --vlue-overlay-h 로 남기면 복귀 쇼케이스 DCC 가 접히고 상단이 내려간다.
     */
    private fun overlayHostHeightPx(): Int {
        return when (companion.position) {
            OverlayPosition.FULLSCREEN -> screenSizePx().second
            OverlayPosition.MINI_CASE -> {
                val h = layoutParams?.height ?: 0
                if (h > 0) h else dp(168)
            }
            else -> {
                val h = layoutParams?.height ?: 0
                if (h > 0) h else rootContainer?.height?.takeIf { it > 0 } ?: 0
            }
        }
    }

    /** 풀스크린 측정 높이가 화면 픽셀에 붙었는가. 로고·미니 잔여 높이는 미확정. */
    private fun fullscreenHostSettled(view: android.view.View?): Boolean {
        if (view == null) return false
        val screenH = screenSizePx().second
        if (screenH <= 0) return false
        val h = view.height
        if (h <= dp(240)) return false
        return h >= (screenH * 0.80f).toInt()
    }

    private fun cancelFullscreenSettle() {
        fullscreenSettleGen += 1
        fullscreenHeightLock = false
        fullscreenHeightLockAttempts = 0
        pendingFullscreenCallStates.clear()
        /* 펼치기 전에 접히면 alpha 0 이 미니 창에 남지 않게 */
        rootContainer?.animate()?.cancel()
        rootContainer?.alpha = 1f
    }

    /** 측정이 끝난 다음 프레임에만 크롬을 넣는다. 미니 좌표가 끼면 MATCH_PARENT 를 다시 고정. */
    private fun scheduleFullscreenSettle() {
        val gen = fullscreenSettleGen
        val anchor = rootContainer
        if (anchor == null) {
            mainHandler.post {
                if (gen == fullscreenSettleGen) publishSettledFullscreenChrome(gen)
            }
            return
        }
        anchor.post {
            if (gen == fullscreenSettleGen) publishSettledFullscreenChrome(gen)
        }
    }

    private fun publishSettledFullscreenChrome(gen: Int) {
        if (gen != fullscreenSettleGen || dismissing) return
        if (companion.position != OverlayPosition.FULLSCREEN) {
            fullscreenHeightLock = false
            return
        }
        if (fullscreenChromePublished &&
            pendingFullscreenCallStates.isEmpty() &&
            !showcaseWebExpandPending
        ) {
            fullscreenHeightLock = false
            return
        }
        val view = rootContainer
        val params = layoutParams
        val wm = windowManager
        if (view != null && params != null && wm != null) {
            val (screenW, screenH) = screenSizePx()
            params.width = screenW
            params.height = screenH
            params.x = 0
            params.y = 0
            params.gravity = Gravity.TOP or Gravity.START
            applyFullscreenInteractiveFlags(params)
            try {
                wm.updateViewLayout(view, params)
            } catch (_: Exception) {
                /* 다음 프레임이 이어받는다 */
            }
        }
        val layoutHNow = params?.height ?: 0
        val screenHNow = screenSizePx().second
        val layoutAlreadyFullscreen =
            layoutHNow >= (screenHNow * 0.8f).toInt() ||
                layoutHNow == WindowManager.LayoutParams.MATCH_PARENT
        if (!fullscreenHostSettled(view) && !layoutAlreadyFullscreen) {
            fullscreenHeightLockAttempts += 1
            if (fullscreenHeightLockAttempts <= 24) {
                scheduleFullscreenSettle()
                return
            }
            VlueBigPushTrace.lifecycle(
                "FULLSCREEN_HEIGHT_UNSETTLED",
                "viewH=${view?.height} screen=$screenHNow attempts=$fullscreenHeightLockAttempts"
            )
            view?.alpha = 1f
        }
        fullscreenHeightLock = false
        fullscreenChromePublished = true
        val wroteCss = writeOverlaySafeInsetsNow(forceScreenHeight = true)
        if (!wroteCss) {
            VlueBigPushTrace.lifecycle(
                "FULLSCREEN_EXPAND_WITHOUT_HOST_H",
                "viewH=${view?.height} screen=${screenSizePx().second} layoutH=${layoutParams?.height}"
            )
        }
        val queued = pendingFullscreenCallStates.toList()
        pendingFullscreenCallStates.clear()
        for (state in queued) {
            deliverWebCallState(state, withInsets = false, holdIfUnsettled = false)
        }
        if (showcaseWebExpandPending && view != null) {
            if (wroteCss || writeOverlaySafeInsetsNow(forceScreenHeight = true)) {
                flushShowcaseWebExpand(view)
            } else {
                scheduleFullscreenSettle()
            }
        } else {
            dispatchOverlayResize()
        }
    }

    private fun dispatchOverlayResize() {
        val js = """
            (function(){try{
              var r=document.documentElement;
              var root=document.getElementById('root');
              [r,document.body,root].forEach(function(el){
                if(!el)return;
                el.style.height='100%';
                el.style.minHeight='100%';
              });
              if(root){void root.offsetHeight;}
              window.dispatchEvent(new Event('resize'));
            }catch(e){}})();
        """.trimIndent()
        webView?.evaluateJavascript(js, null)
    }

    private fun enqueueFullscreenCallState(state: String) {
        if (pendingFullscreenCallStates.lastOrNull() != state) {
            pendingFullscreenCallStates.add(state)
        }
        fullscreenHeightLock = true
        scheduleFullscreenSettle()
    }

    private fun injectOverlaySafeInsets(view: WebView? = webView) {
        if (companion.position == OverlayPosition.FULLSCREEN &&
            (fullscreenHeightLock || !fullscreenHostSettled(rootContainer))
        ) {
            val layoutH = layoutParams?.height ?: 0
            val screenH = screenSizePx().second
            val layoutFullscreen =
                layoutH >= (screenH * 0.8f).toInt() ||
                    layoutH == WindowManager.LayoutParams.MATCH_PARENT
            if (layoutFullscreen) {
                writeOverlaySafeInsetsNow(view, forceScreenHeight = true)
            }
            fullscreenHeightLock = true
            scheduleFullscreenSettle()
            return
        }
        writeOverlaySafeInsetsNow(view)
    }

    /** 확정된 높이만 --vlue-overlay-h 로 넣는다. 같은 값의 재주입은 하지 않는다. */
    private fun writeOverlaySafeInsetsNow(
        view: WebView? = webView,
        forceScreenHeight: Boolean = false
    ): Boolean {
        val density = resources.displayMetrics.density.coerceAtLeast(1f)
        val sbCss = statusBarHeightPx() / density
        val sbLabel = ((sbCss * 10).toInt() / 10f).toString()
        val navCss = navigationBarHeightPx() / density
        val navLabel = ((navCss * 10).toInt() / 10f).toString()
        val measuredPx = overlayHostHeightPx()
        val screenH = screenSizePx().second
        val layoutH = layoutParams?.height ?: 0
        val hostPx = if (companion.position == OverlayPosition.FULLSCREEN) {
            val layoutFullscreen = layoutH >= (screenH * 0.8f).toInt() || layoutH == WindowManager.LayoutParams.MATCH_PARENT
            overlaySession.fullscreenCssHeightPx(
                screenH,
                rootContainer?.height ?: 0,
                layoutFullscreen || forceScreenHeight
            ) ?: return false
        } else {
            measuredPx
        }
        if (hostPx <= 0) return false
        val signature = "${companion.position.name}:$hostPx:$navLabel"
        if (signature == lastChromeSignature) return true
        lastChromeSignature = signature
        val hostLabel = ((hostPx / density * 10).toInt() / 10f).toString()
        OverlayDebugLog.bridgeOut(
            "injectOverlaySafeInsets",
            "position=${companion.position.name} hostPx=$hostPx statusCss=${sbLabel}px " +
                "layoutW=${layoutParams?.width} layoutH=${layoutParams?.height} " +
                "viewH=${rootContainer?.height}"
        )
        val script =
            "(function(){try{" +
                "var r=document.documentElement;" +
                "r.classList.add('vlue-android-app');" +
                "r.classList.add('vlue-overlay-webview');" +
                "r.classList.add('vlue-status-inset-ready');" +
                "r.style.setProperty('--vlue-status-inset','${sbLabel}px');" +
                "r.style.setProperty('--vlue-nav-inset','${navLabel}px');" +
                "r.style.setProperty('--vlue-overlay-h','${hostLabel}px');" +
                "}catch(e){}})();"
        view?.evaluateJavascript(script, null)
        return true
    }

    fun showOverlayBannerAd(slotKey: String?, rectJson: String?) {
        mainHandler.post {
            val root = rootContainer ?: return@post
            val wv = webView ?: return@post
            val ads = overlayBannerAds ?: VlueBannerAdManager(this, root, wv).also { overlayBannerAds = it }
            ads.show(slotKey, rectJson)
        }
    }

    fun hideOverlayBannerAd(slotKey: String?) {
        mainHandler.post { overlayBannerAds?.hide(slotKey) }
    }

    private fun navigationBarHeightPx(): Int {
        val resId = resources.getIdentifier("navigation_bar_height", "dimen", "android")
        val fromRes = if (resId > 0) resources.getDimensionPixelSize(resId) else 0
        val insets = rootContainer?.rootWindowInsets
        val fromWindow = if (insets == null) {
            0
        } else if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.R) {
            insets.getInsets(android.view.WindowInsets.Type.navigationBars()).bottom
        } else {
            @Suppress("DEPRECATION")
            insets.systemWindowInsetBottom
        }
        return maxOf(fromRes, fromWindow)
    }

    private fun dp(v: Int): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()

    private fun screenSizePx(): Pair<Int, Int> {
        val dm = resources.displayMetrics
        return Pair(dm.widthPixels, dm.heightPixels)
    }

    /** 상태바(시간·통신사) 아래부터 BigPush 배치 */
    private fun statusBarHeightPx(): Int {
        val id = resources.getIdentifier("status_bar_height", "dimen", "android")
        if (id > 0) {
            val h = resources.getDimensionPixelSize(id)
            if (h > 0) return h
        }
        /* 일부 OEM 리소스 0 — 최소 inset 보장 */
        return dp(28)
    }

    /** BigPush 최소 Y — 상태바+여백 (알림바 가림 방지) */
    private fun topBigPushOffsetY(): Int = statusBarHeightPx() + dp(8)

    /** 삼성 미니 수신 팝업 바로 아래 (사진 3 "원기") — 미니 팝업 전용 */
    private fun compactIncomingBelowY(): Int =
        statusBarHeightPx() +
            dp(CompactIncomingMetrics.CARD_HEIGHT_DP) +
            dp(CompactIncomingMetrics.GAP_DP)

    /**
     * BigPush 창 Y.
     * - BELOW_COMPACT_INCOMING: 삼성 **미니** 수신 팝업 바로 아래 (의도된 중앙 배치)
     * - 그 외(TOP, 전체 전화 UI 포함): 화면 상단 (Gravity.TOP|START, 상태바+8dp)
     * 전체 전화 UI 오판(미니로 잘못 분류)은 [detectOverlayContext] 에서 잡는다.
     */
    private fun compactBarY(pos: OverlayPosition, barH: Int, screenH: Int): Int =
        when (pos) {
            OverlayPosition.BOTTOM -> (screenH - barH - dp(8)).coerceAtLeast(0)
            OverlayPosition.BELOW_COMPACT_INCOMING -> compactIncomingBelowY()
            else -> topBigPushOffsetY()
        }

    /** MiniCase: WebView 사각 표면을 타원(캡슐)으로 잘라 모서리를 투명하게 */
    private fun applyCapsuleClip(view: android.view.View?, enabled: Boolean) {
        if (view == null) return
        if (!enabled) {
            view.clipToOutline = false
            view.outlineProvider = ViewOutlineProvider.BACKGROUND
            return
        }
        view.outlineProvider = object : ViewOutlineProvider() {
            override fun getOutline(v: android.view.View, outline: Outline) {
                val w = v.width.coerceAtLeast(1)
                val h = v.height.coerceAtLeast(1)
                /* 1px inset — stroke/inset-shadow 가 clip 에 잘리지 않게 */
                val inset = 1
                val radius = (minOf(w, h) / 2f)
                outline.setRoundRect(inset, inset, w - inset, h - inset, radius)
            }
        }
        view.clipToOutline = true
        view.invalidateOutline()
    }

    /**
     * Web Answer Request — telecom accept는 Bridge, Companion 전이는 여기.
     * JS는 layout/state를 직접 바꾸지 않는다.
     */
    fun onAnswerRequestedFromWeb() {
        if (Looper.myLooper() != Looper.getMainLooper()) {
            mainHandler.post { onAnswerRequestedFromWeb() }
            return
        }
        enterShowcaseFromAnswer(source = "js.answerCall")
    }

    /**
     * Web Minimize / Reveal System Call UI Request.
     * Controller → MINI_CASE → layout.
     * JavascriptInterface 는 JavaBridge 스레드 — View/WebView 는 반드시 main.
     */
    fun onMinimizeRequestedFromWeb(source: String = "js.revealSystemCallUi") {
        if (Looper.myLooper() != Looper.getMainLooper()) {
            mainHandler.post { onMinimizeRequestedFromWeb(source) }
            return
        }
        if (!CompanionRuntimeStabilityDiag.isCallSessionActive()) {
            CompanionRuntimeStabilityDiag.noteStaleEvent("MINI", source)
            return
        }
        /*
         * Mini→풀 복원 직후(~1s) 고스트 click 이 revealSystemCallUi 를 부르면
         * 깜빡이고 Mini 로 돌아간다. 의도적 「통화화면 보기」는 1초 뒤 허용.
         */
        if (android.os.SystemClock.elapsedRealtime() < restoreGhostGuardUntilElapsed &&
            companion.state == OverlayState.SHOWCASE
        ) {
            VlueBigPushTrace.lifecycle(
                "MINIMIZE_SKIP_GHOST_GUARD",
                "source=$source keep SHOWCASE"
            )
            return
        }
        authPopupOnlyMode = false
        showcaseWebExpandPending = false
        committedAnswerPhase = CallUiPhasePolicy.Phase.MINI_CASE
        /* 신고 패널에서 닫으면(X) 미니로 — 이후 미니 탭은 미등록 안심팝업을 다시 띄운다 */
        unregisteredReportRequested = false
        companion.onMinimize(
            if (keypadOpen) OverlayContext.KEYPAD else OverlayContext.MINIMIZED
        )
        if (companion.state != OverlayState.MINI_CASE) {
            /* BIG_PUSH 등에서 거부되면 Answer→Minimize 로 강제 */
            companion.onAnswer(OverlayContext.IN_CALL)
            companion.onMinimize(
                if (keypadOpen) OverlayContext.KEYPAD else OverlayContext.MINIMIZED
            )
        }
        publishCompanion(OverlayTriggerEvent.HOME_CHANGED, userAction = true)
        userMinimized = true
        /* Mini 유지 — ContextWatch 가 BigPush 중간 바로 접지 못하게 홀드 */
        showcaseHoldUntilElapsed = android.os.SystemClock.elapsedRealtime() + 120_000L
        if (rootContainer?.isAttachedToWindow != true) {
            attachOverlayWindow(
                phone = currentPhone.ifBlank { "unknown" },
                verified = pendingVerified || parseIsVerified(pendingCardJson),
                outgoing = currentOutgoing,
                cardJson = pendingCardJson,
                asBigPush = false
            )
        }
        applyLayoutFromController(source = source)
        notifyWebCallState("minimize_showcase")
        webView?.evaluateJavascript(
            "try{window.VlueLettering&&window.VlueLettering.setExpanded&&" +
                "window.VlueLettering.setExpanded(false);}catch(e){}",
            null
        )
        VlueBigPushTrace.lifecycle(
            "USER_MINIMIZE_TO_MINI",
            "source=$source state=${companion.state.name} pos=${companion.position.name} " +
                "h=${layoutParams?.height} userMinimized=$userMinimized"
        )
    }

    /**
     * Web Restore Showcase Request.
     * Controller → SHOWCASE/FULLSCREEN → layout.
     * JavascriptInterface 는 JavaBridge 스레드 — View/WebView 는 반드시 main.
     */
    fun onRestoreShowcaseRequestedFromWeb(source: String = "js.restoreShowcase") {
        if (Looper.myLooper() != Looper.getMainLooper()) {
            mainHandler.post { onRestoreShowcaseRequestedFromWeb(source) }
            return
        }
        if (!CompanionRuntimeStabilityDiag.isCallSessionActive()) {
            CompanionRuntimeStabilityDiag.noteStaleEvent("RESTORE", source)
            return
        }
        /*
         * 안심팝업·인증-only·DCP: Mini 탭 → 직전 중앙 팝업 복원.
         * 팝업은 별도 Window로 붙이고 Mini 크롬은 soft-hide하여 겹침을 막는다.
         */
        if (isPopupOnlyMiniCaseSession() &&
            companion.state == OverlayState.MINI_CASE &&
            !showcaseOpenedThisCall
        ) {
            authPopupConfirmedToMini = false
            userMinimized = false
            showcaseHoldUntilElapsed = android.os.SystemClock.elapsedRealtime() + 120_000L
            val verified = pendingVerified || parseIsVerified(pendingCardJson)
            val authMember =
                !isCurrentPathAbnormal(pendingCardJson) &&
                    !isContactSafeCare(pendingCardJson) &&
                    VlueAuthMemberPopupPolicy.isAuthMemberOnly(pendingCardJson, verified)
            VlueBigPushTrace.lifecycle(
                "RESTORE_FROM_MINI_TO_POPUP",
                "source=$source authMember=$authMember state=${companion.state.name}"
            )
            presentCenterSafePopup(
                source = "restore_$source",
                authMember = authMember,
                allowFromMiniRestore = true
            )
            return
        }
        /* 빈 FULLSCREEN 복원 금지 — 계약 §3 */
        if (!mayCommitFullscreenShowcase(allowFromMiniRestore = true)) {
            refuseEmptyFullscreen("restore_$source")
            return
        }
        /*
         * Mini / BigPush 바 → Showcase FULLSCREEN.
         * BIG_PUSH 에서 onRestore 거절되면 웹만 expanded → 156dp 에 풀 UI 짤림.
         */
        showcaseHoldUntilElapsed = android.os.SystemClock.elapsedRealtime() + 120_000L
        restoreGhostGuardUntilElapsed = android.os.SystemClock.elapsedRealtime() + 1_200L
        userMinimized = false
        authPopupOnlyMode = false
        bigPushPeeking = false
        val fromState = companion.state.name
        companion.onRestoreShowcase(OverlayContext.IN_CALL)
        if (companion.state != OverlayState.SHOWCASE) {
            companion.onAnswer(OverlayContext.IN_CALL)
        }
        if (companion.rejectedTransition != null && companion.state != OverlayState.SHOWCASE) {
            OverlayDiagTracker.recordOverlayFailure(
                OverlayFailureReason.UNKNOWN,
                phase = "MINI_RESTORE",
                detail = companion.rejectedTransition ?: source
            )
        }
        publishCompanion(OverlayTriggerEvent.USER_RESTORE, userAction = true)
        LetteringIncomingNotifier.cancel(this)
        nativeBanner?.visibility = android.view.View.GONE
        webView?.visibility = android.view.View.VISIBLE
        rootContainer?.setBackgroundColor(Color.parseColor("#0B101B"))
        /* Mini 창을 먼저 키운 뒤 웹을 펼친다. 먼저 펼치면 미니 높이 안에 쇼케이스가 잘려 버튼이 안 먹는다. */
        showcaseWebExpandPending = true
        fullscreenRestoreBypass = true
        val showcaseOpen =
            try {
                if (rootContainer?.isAttachedToWindow == true) {
                    enterShowcaseLayout(source = source)
                } else {
                    attachOverlayWindow(
                        phone = currentPhone.ifBlank { "unknown" },
                        verified = pendingVerified || parseIsVerified(pendingCardJson),
                        outgoing = currentOutgoing,
                        cardJson = pendingCardJson,
                        asBigPush = false
                    )
                    enterShowcaseLayout(source = source)
                }
            } finally {
                fullscreenRestoreBypass = false
            }
        if (!showcaseOpen) {
            showcaseWebExpandPending = false
            return
        }
        syncOverlayChromeForState(source = source)
        VlueBigPushTrace.lifecycle(
            "RESTORE_SHOWCASE",
            "source=$source from=$fromState → ${companion.state.name} " +
                "pos=${companion.position.name} h=${layoutParams?.height}"
        )
    }

    /**
     * Mini Visibility Request — OverlayState 변경 없음 (MINI_CASE 유지).
     * EDGE_HIDDEN = peek, Window 제거/Call End 아님.
     */
    fun onMiniVisibilityRequestedFromWeb(visibility: MiniCaseVisibility, source: String = "js") {
        companion.onMiniVisibilityChanged(visibility)
        val trigger =
            if (visibility == MiniCaseVisibility.EDGE_HIDDEN) {
                OverlayTriggerEvent.MINI_EDGE_HIDE
            } else {
                OverlayTriggerEvent.MINI_RESTORE
            }
        publishCompanion(trigger, userAction = true)
        VlueBigPushTrace.lifecycle(
            "MINI_VISIBILITY",
            "source=$source vis=${companion.miniCaseVisibility.name} " +
                "state=${companion.state.name} pos=${companion.position.name}"
        )
    }

    /**
     * Companion Mini Case — 좌표만 반영 (MINI_CASE일 때만).
     * OverlayState / MiniCaseVisibility를 변경하지 않는다.
     */
    fun updateMiniOverlayFrame(xPx: Int, yPx: Int, wPx: Int, hPx: Int) {
        mainHandler.post {
            if (fullscreenHeightLock ||
                companion.position == OverlayPosition.FULLSCREEN ||
                companion.state != OverlayState.MINI_CASE
            ) {
                VlueBigPushTrace.lifecycle(
                    "MINI_FRAME_IGNORED",
                    "state=${companion.state.name} pos=${companion.position.name} " +
                        "lock=$fullscreenHeightLock (coords only when MINI_CASE)"
                )
                return@post
            }
            val wm = windowManager ?: return@post
            val view = rootContainer ?: return@post
            val params = layoutParams ?: return@post
            val (sw, sh) = screenSizePx()
            val keep = dp(28)
            /* peek(~32dp) 은 좁게, 일반 MiniCase 는 가로형 최소폭 유지 — 정사각 붕괴 방지 */
            val peekLikely = wPx <= dp(48)
            val minW = if (peekLikely) keep else (sw * 0.72f).toInt().coerceIn(dp(260), sw - dp(16))
            val w = wPx.coerceIn(minW, sw)
            /* MATCH_PARENT 잔존 금지 — 높이 상한으로 전화앱 터치 통과 */
            val maxH = if (peekLikely) dp(140) else dp(220)
            val h = hPx.coerceIn(keep, maxH)
            /*
             * 좌/우 테두리·라운드가 WebView 창 가장자리에서 잘리지 않게 inset.
             * (증상: 왼쪽 모서리만 수직으로 잘린 것처럼 보임)
             */
            val edgePad = if (peekLikely) 0 else dp(4)
            val minX = keep - w
            val maxX = sw - keep
            val minY = if (peekLikely) keep - h else statusBarHeightPx() + dp(8)
            val maxY = sh - keep
            params.width = (w + edgePad * 2).coerceAtMost(sw)
            params.height = (h + edgePad * 2).coerceAtMost(maxH + edgePad * 2)
            params.x = (xPx - edgePad).coerceIn(minX, maxX)
            params.y = (yPx - edgePad).coerceIn(minY, maxY)
            params.gravity = Gravity.TOP or Gravity.START
            params.format = PixelFormat.TRANSLUCENT
            applyPassThroughTouchFlags(params)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                params.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT
            }
            view.visibility = android.view.View.VISIBLE
            nativeBanner?.visibility = android.view.View.GONE
            view.setBackgroundColor(Color.TRANSPARENT)
            webView?.setBackgroundColor(Color.TRANSPARENT)
            (view as? android.view.ViewGroup)?.clipChildren = false
            (view as? android.view.ViewGroup)?.clipToPadding = false
            webView?.clipToOutline = false
            applyCapsuleClip(view, enabled = false)
            try {
                CompanionPerfTracker.measureUpdateViewLayout {
                    wm.updateViewLayout(view, params)
                }
                view.post { applyCapsuleClip(view, enabled = false) }
            } catch (_: Exception) {
            }
        }
    }

    /**
     * 발신 탭로고(OUTGOING_LOGO) — 오버레이 창 위치를 delta(px)로 이동.
     * - BIG_PUSH + outgoing 로고 단계에서만 적용한다.
     * - WebView 내부 drag 로직이 창을 이동시켜 중앙 터치 블로킹을 피할 수 있게 한다.
     */
    fun updateOutgoingLogoFrameDelta(dxPx: Int, dyPx: Int) {
        val apply = Runnable {
            if (dismissing ||
                companion.state != OverlayState.BIG_PUSH ||
                !currentOutgoing ||
                outgoingExpandRequestedByUser
            ) {
                return@Runnable
            }
            val wm = windowManager ?: return@Runnable
            val view = rootContainer ?: return@Runnable
            val params = layoutParams ?: return@Runnable
            val (sw, sh) = screenSizePx()

            // Only the outgoing-logo window size should be moved here.
            val w = params.width.takeIf { it > 0 } ?: dp(outgoingLogoWindowDp)
            val h = params.height.takeIf { it > 0 } ?: dp(outgoingLogoWindowDp)

            // Convert CENTER gravity offsets → TOP|START absolute coords on first drag.
            if (params.gravity != (Gravity.TOP or Gravity.START)) {
                val xAbs = ((sw - w) / 2 + params.x).coerceAtLeast(0)
                val yAbs = ((sh - h) / 2 + params.y).coerceAtLeast(0)
                params.gravity = Gravity.TOP or Gravity.START
                params.x = xAbs
                params.y = yAbs
            }

            val keep = dp(24)
            val minX = keep - w
            val maxX = sw - keep
            val minY = statusBarHeightPx() + dp(8)
            val maxY = sh - keep
            val nextX = (params.x + dxPx).coerceIn(minX, maxX)
            val nextY = (params.y + dyPx).coerceIn(minY, maxY)
            if (nextX == params.x && nextY == params.y) return@Runnable
            params.x = nextX
            params.y = nextY
            outgoingLogoDragX = nextX
            outgoingLogoDragY = nextY
            params.format = PixelFormat.TRANSLUCENT
            applyPassThroughTouchFlags(params)
            try {
                wm.updateViewLayout(view, params)
                layoutParams = params
            } catch (_: Exception) {
            }
        }
        if (android.os.Looper.myLooper() == mainHandler.looper) {
            apply.run()
        } else {
            mainHandler.post(apply)
        }
    }

    /**
     * Controller position → 단일 Window updateViewLayout.
     * Bridge/boolean fullscreen API가 상태를 밀어 넣지 않는다.
     */
    private fun applyLayoutFromController(source: String) {
        if (dismissing || companion.state == OverlayState.IDLE) {
            if (companion.state == OverlayState.IDLE && !dismissing) {
                CompanionRuntimeStabilityDiag.noteStaleEvent("LAYOUT", source, detail = "state=IDLE")
            }
            return
        }
        val pos = companion.position
        CompanionRuntimeStabilityDiag.noteLayoutCommit(
            state = companion.state.name,
            position = pos.name,
            source = source,
            miniVisibility = companion.miniCaseVisibility.name
        )
        syncOverlayChromeForState(source = source)
        OverlayDiagTracker.beginLayout(pos.name, source = source)
        when (pos) {
            OverlayPosition.FULLSCREEN -> commitFullscreenLayout(
                source = source,
                animate = if (shouldForceInstantFullscreen(source)) false else null
            )
            OverlayPosition.MINI_CASE -> {
                CompanionRuntimeStabilityDiag.mark("MINI_REQUEST", source)
                commitMiniCaseLayout(source = source)
                CompanionRuntimeStabilityDiag.mark("MINI_VISIBLE", source)
            }
            OverlayPosition.TOP,
            OverlayPosition.BOTTOM,
            OverlayPosition.BELOW_COMPACT_INCOMING -> {
                if (currentOutgoing &&
                    !outgoingExpandRequestedByUser &&
                    companion.state == OverlayState.BIG_PUSH &&
                    !authPopupOnlyMode
                ) {
                    ensureOutgoingLogoWindowLayout()
                    notifyCompactCallChrome()
                } else if (currentOutgoing && outgoingExpandRequestedByUser) {
                    /*
                     * 탭 이후 ContextWatch 가 BIG_PUSH 로 접을 때:
                     * - 팝업이 떠 있으면 크롬만 숨김
                     * - 창이 아직 120dp 로고 크기면 로고 UI 로 고정
                     *   (미니/풀 HTML 이 정사각형으로 잘리는 것 방지)
                     * - 이미 커진 창은 다시 120dp 로 줄이지 않음
                     */
                    if (authPopupOnlyMode || dcpPopupView?.isAttachedToWindow == true) {
                        softHideCompanionOverlayChrome()
                    } else if (companion.state == OverlayState.BIG_PUSH && isOutgoingLogoWindowSized()) {
                        ensureOutgoingLogoWindowLayout(force = true)
                        notifyWebCallState("outgoing_logo")
                        if (remoteConnected) notifyWebCallState("outgoing_connected")
                        webView?.evaluateJavascript(
                            "try{window.VlueLettering&&window.VlueLettering.setExpanded&&" +
                                "window.VlueLettering.setExpanded(false);}catch(e){}",
                            null
                        )
                    }
                } else {
                    applyCompactRingingWindow()
                }
            }
            OverlayPosition.HIDDEN -> commitHiddenLayout(source = source)
        }
        publishCompanion(OverlayTriggerEvent.INTERNAL)
    }

    /**
     * Position HIDDEN — view GONE만. removeView / dismiss / Call End 금지.
     * (예: BIG_PUSH + SCREEN_OFF)
     */
    private fun commitHiddenLayout(source: String) {
        val apply = Runnable {
            cancelFullscreenExpandAnimator()
            val view = rootContainer ?: run {
                OverlayDiagTracker.markLayoutFailed(
                    OverlayFailureReason.UNKNOWN,
                    OverlayPosition.HIDDEN.name,
                    null
                )
                return@Runnable
            }
            view.animate().cancel()
            view.visibility = android.view.View.GONE
            OverlayDiagTracker.markLayoutApplied("GONE", OverlayPosition.HIDDEN.name)
            VlueBigPushTrace.lifecycle(
                "LAYOUT_HIDDEN",
                "source=$source state=${companion.state.name} screen=${companion.screenState.name}"
            )
        }
        if (Looper.myLooper() == Looper.getMainLooper()) {
            apply.run()
        } else {
            mainHandler.post(apply)
        }
    }

    private fun commitMiniCaseLayout(source: String) {
        val apply = Runnable {
            cancelFullscreenExpandAnimator()
            val wm = windowManager
            val view = rootContainer
            val params = layoutParams
            if (wm == null || view == null || params == null) {
                OverlayDiagTracker.markLayoutFailed(
                    OverlayFailureReason.UNKNOWN,
                    OverlayPosition.MINI_CASE.name,
                    null
                )
                return@Runnable
            }
            view.animate().cancel()
            view.alpha = 1f
            view.translationY = 0f
            view.visibility = android.view.View.VISIBLE
            userMinimized = true
            val (sw, _) = screenSizePx()
            /* 가로형 기본 창 — JS updateMiniOverlayFrame 이 이어서 정밀 맞춤 */
            val w = (sw * 0.86f).toInt().coerceIn(dp(280), sw - dp(16))
            val h = dp(168)
            val x = ((sw - w) / 2).coerceAtLeast(dp(8))
            val y = (statusBarHeightPx() + dp(8)).coerceAtLeast(dp(36))
            params.width = w
            params.height = h
            params.x = x
            params.y = y
            params.gravity = Gravity.TOP or Gravity.START
            params.format = PixelFormat.TRANSLUCENT
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                params.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT
            }
            nativeBanner?.visibility = android.view.View.GONE
            webView?.visibility = android.view.View.VISIBLE
            view.setBackgroundColor(Color.TRANSPARENT)
            webView?.setBackgroundColor(Color.TRANSPARENT)
            applyPassThroughTouchFlags(params)
            /* 캡슐 clip 금지 — 모서리 가위질·테두리 잘림 */
            applyCapsuleClip(view, enabled = false)
            try {
                CompanionPerfTracker.measureUpdateViewLayout {
                    wm.updateViewLayout(view, params)
                }
                view.post { applyCapsuleClip(view, enabled = false) }
                OverlayDiagTracker.markLayoutApplied("MINI_CASE", OverlayPosition.MINI_CASE.name)
                VlueBigPushTrace.milestone(
                    "OVERLAY_ATTACHED",
                    "Overlay Attached",
                    seq = 8,
                    detail = "MINI_CASE layout ($source) pos=${companion.position.name}"
                )
            } catch (e: Exception) {
                OverlayDiagTracker.markLayoutFailed(
                    OemDeviceProbe.classifyFailure(
                        e,
                        LetteringPermissionHelper.canDrawOverlays(this@CallOverlayService)
                    ),
                    OverlayPosition.MINI_CASE.name,
                    e
                )
            }
        }
        if (Looper.myLooper() == Looper.getMainLooper()) {
            apply.run()
        } else {
            mainHandler.post(apply)
        }
    }

    /** Mini/compact: 포커스·모달 점유 없이 창 밖 터치가 하위 앱으로 전달 + 잠금화면 위 표시 */
    private fun applyPassThroughTouchFlags(params: WindowManager.LayoutParams) {
        @Suppress("DEPRECATION")
        params.flags = (
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
                WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
            )
    }

    /**
     * 전체화면 Showcase/미인증 제보 패널: WebView input과 IME를 위해 포커스를 허용한다.
     * Mini/BigPush는 applyPassThroughTouchFlags를 계속 사용하므로 전화 앱 터치 통과 정책은 유지된다.
     */
    private fun applyFullscreenInteractiveFlags(params: WindowManager.LayoutParams) {
        @Suppress("DEPRECATION")
        params.flags = (
            WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
                WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
            )
        @Suppress("DEPRECATION")
        params.softInputMode =
            WindowManager.LayoutParams.SOFT_INPUT_STATE_UNCHANGED or
                WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
        /* 미니가 DEFAULT 로 바꿔 두면 y=0 이 상태바 아래가 되어 라이브바가 한 칸 내려온다. */
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            params.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
    }

    /** 신고 시트 등 — 전체 창 + 터치 포커스 (취소 버튼이 compact 창 밖으로 나가 무반응이던 문제) */
    fun setOverlayModal(open: Boolean) {
        mainHandler.post {
            overlayModal = open
            if (open) {
                applyOverlayModalWindow()
            } else if (!dismissing) {
                applyLayoutFromController(source = "setOverlayModal_close")
            }
        }
    }

    private fun applyOverlayModalWindow() {
        val wm = windowManager ?: return
        val view = rootContainer ?: return
        val params = layoutParams ?: return
        params.gravity = Gravity.TOP or Gravity.START
                params.width = WindowManager.LayoutParams.MATCH_PARENT
        params.height = WindowManager.LayoutParams.MATCH_PARENT
        params.x = 0
                params.y = 0
        applyFullscreenInteractiveFlags(params)
        nativeBanner?.visibility = android.view.View.GONE
        webView?.visibility = android.view.View.VISIBLE
        view.visibility = android.view.View.VISIBLE
        try {
            wm.updateViewLayout(view, params)
        } catch (_: Exception) {
        }
    }

    /** 화면 꺼짐/잠금 수신 시 시스템 전화처럼 화면을 깨워 오버레이를 보이게 함 */
    private fun wakeScreenForCallOverlay() {
        try {
            val pm = getSystemService(POWER_SERVICE) as? android.os.PowerManager ?: return
            if (pm.isInteractive) return
            @Suppress("DEPRECATION")
            val wl = pm.newWakeLock(
                android.os.PowerManager.SCREEN_BRIGHT_WAKE_LOCK or
                    android.os.PowerManager.ACQUIRE_CAUSES_WAKEUP or
                    android.os.PowerManager.ON_AFTER_RELEASE,
                "vlue:call_overlay"
            )
            wl.setReferenceCounted(false)
            wl.acquire(8_000L)
            CompanionPerfTracker.noteWakeLock(true)
            mainHandler.postDelayed({
                try {
                    if (wl.isHeld) wl.release()
                } catch (_: Exception) {
                }
                CompanionPerfTracker.noteWakeLock(false)
            }, 8_500L)
        } catch (e: Exception) {
            VlueBigPushTrace.lifecycle("WAKE_SCREEN_FAIL", e.message ?: e.javaClass.simpleName)
        }
    }

    /** 수신 링잉 — BigPush TOP/BOTTOM (PositionManager) */
    private fun applyCompactRingingWindow() {
        mainHandler.post {
            if (overlayModal) {
                applyOverlayModalWindow()
                return@post
            }
            /*
             * 중앙 인증/안심 팝업이 떠 있는 동안 BigPush를 다시 VISIBLE 하면
             * 팝업과 상단 바가 동시에 보인다 (김진현 수신 로그: SOFT_HIDE → COMPACT 반복).
             */
            if (authPopupOnlyMode || dcpPopupView?.isAttachedToWindow == true) {
                softHideCompanionOverlayChrome()
                VlueBigPushTrace.lifecycle(
                    "COMPACT_RINGING_SKIP_POPUP",
                    "authPopupOnly=$authPopupOnlyMode popupUp=${dcpPopupView?.isAttachedToWindow == true}"
                )
                return@post
            }
            val wm = windowManager
            val view = rootContainer
            val params = layoutParams
            if (wm == null || view == null || params == null) {
                OverlayDiagTracker.markLayoutFailed(
                    OverlayFailureReason.UNKNOWN,
                    companion.position.name,
                    null
                )
                if (companion.state == OverlayState.BIG_PUSH) {
                    CompanionBigPushDiag.noteLayoutFailed(
                        companion.snapshot(),
                        OverlayFailureReason.UNKNOWN,
                        null,
                        source = "applyCompactRingingWindow_null"
                    )
                }
                return@post
            }
            if (companion.state == OverlayState.BIG_PUSH) {
                CompanionBigPushDiag.noteLayoutRequest(
                    companion.snapshot(),
                    source = "applyCompactRingingWindow"
                )
            }
            applyCompactRingingWindowLocked(params)
            view.visibility = android.view.View.VISIBLE
            try {
                CompanionPerfTracker.measureUpdateViewLayout {
                    wm.updateViewLayout(view, params)
                }
                if (companion.state == OverlayState.BIG_PUSH) {
                    OverlayDiagTracker.markBigPushVisibleCommit()
                    CompanionBigPushDiag.noteLayoutApplied(
                        companion.snapshot(),
                        source = "applyCompactRingingWindow"
                    )
                }
                val result =
                    if (companion.position == OverlayPosition.BOTTOM) "BOTTOM" else "TOP"
                OverlayDiagTracker.markLayoutApplied(result, companion.position.name)
            } catch (e: Exception) {
                val reason = OemDeviceProbe.classifyFailure(
                    e,
                    LetteringPermissionHelper.canDrawOverlays(this@CallOverlayService)
                )
                OverlayDiagTracker.markLayoutFailed(reason, companion.position.name, e)
                if (companion.state == OverlayState.BIG_PUSH) {
                    CompanionBigPushDiag.noteLayoutFailed(
                        companion.snapshot(),
                        reason,
                        e,
                        source = "applyCompactRingingWindow"
                    )
                }
            }
        }
    }

    private fun applyCompactRingingWindowLocked(params: WindowManager.LayoutParams) {
        /* 발신 로고 — TOP compact(peer 바) 로 덮어쓰지 않음 */
        if (currentOutgoing &&
            (!outgoingExpandRequestedByUser ||
                (companion.state == OverlayState.BIG_PUSH && !authPopupOnlyMode))
        ) {
            ensureOutgoingLogoWindowLayout()
            return
        }
        val pos = companion.position
        val (sw, sh) = screenSizePx()
        val barH = dp(BigPushShowcaseBar.WINDOW_HEIGHT_DP)
        val topY = topBigPushOffsetY()
        /* TOP|START 고정 — 드래그/피크가 BOTTOM gravity 와 충돌하지 않게 */
        params.gravity = Gravity.TOP or Gravity.START
        if (bigPushPeeking) {
            val keep = dp(32)
            val peekH = dp(112)
            params.width = keep
            params.height = peekH
            params.x = if (bigPushPeekOnRight) (sw - keep).coerceAtLeast(0) else 0
            params.y = compactBarY(pos, peekH, sh).coerceAtLeast(topY)
            applyBigPushPeekChrome(onRight = bigPushPeekOnRight)
        } else {
            params.width = WindowManager.LayoutParams.MATCH_PARENT
            params.height = barH
            params.x = 0
            /* 상태바(시간·배터리) 아래 — y=0 고착으로 알림바에 가려지던 문제 */
            params.y = compactBarY(pos, barH, sh).coerceAtLeast(topY)
            bigPushPeekTab?.visibility = android.view.View.GONE
            if (companion.state == OverlayState.BIG_PUSH) {
                webView?.visibility = android.view.View.VISIBLE
            }
        }
        applyPassThroughTouchFlags(params)
        applyCapsuleClip(rootContainer, enabled = false)
        rootContainer?.setBackgroundColor(Color.TRANSPARENT)
        webView?.setBackgroundColor(Color.TRANSPARENT)
        VlueBigPushTrace.lifecycle(
            "COMPACT_RINGING_LAYOUT",
            "pos=${pos.name} y=${params.y} h=${params.height} peek=$bigPushPeeking " +
                "ctx=${companion.context.name} state=${companion.state.name}"
        )
    }

    /** 좌/우 동일 크롬 — 화면 밖 VLUÉ 탭 */
    private fun buildBigPushPeekTab(): FrameLayout {
        val tab = FrameLayout(this).apply {
            setBackgroundColor(Color.TRANSPARENT)
            isClickable = true
            isFocusable = true
        }
        val shell = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#0B1220"))
            clipToOutline = true
            outlineProvider = object : ViewOutlineProvider() {
                override fun getOutline(v: View, outline: Outline) {
                    outline.setRoundRect(0, 0, v.width.coerceAtLeast(1), v.height.coerceAtLeast(1), dp(16).toFloat())
                }
            }
        }
        val rail = View(this).apply {
            setBackgroundColor(Color.parseColor("#38BDF8"))
        }
        val chevron = TextView(this).apply {
            text = "‹"
            setTextColor(Color.parseColor("#E0F2FE"))
            textSize = 16f
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            setBackgroundColor(Color.parseColor("#0F172A"))
        }
        shell.addView(
            rail,
            FrameLayout.LayoutParams(dp(4), FrameLayout.LayoutParams.MATCH_PARENT, Gravity.CENTER).apply {
                topMargin = dp(14)
                bottomMargin = dp(14)
            }
        )
        shell.addView(
            chevron,
            FrameLayout.LayoutParams(dp(22), dp(22), Gravity.CENTER)
        )
        tab.addView(
            shell,
            FrameLayout.LayoutParams(dp(32), dp(112), Gravity.CENTER)
        )
        tab.tag = chevron
        return tab
    }

    private fun applyBigPushPeekChrome(onRight: Boolean) {
        bigPushPeekOnRight = onRight
        val tab = bigPushPeekTab ?: return
        webView?.visibility = android.view.View.GONE
        nativeBanner?.visibility = android.view.View.GONE
        tab.visibility = android.view.View.VISIBLE
        (tab.tag as? TextView)?.text = if (onRight) "‹" else "›"
        tab.invalidateOutline()
    }

    /**
     * BigPush: 드래그 금지(MiniCase만 이동 가능). 탭만 Showcase 진입.
     * 이전 드래그 제스처가 미세 움직임으로 탭을 먹어 「반응 없음」·바가 화면 밖으로 빠지는 UX를 막는다.
     */
    private fun attachBigPushDragGestures(banner: View) {
        var downRawX = 0f
        var downRawY = 0f
        var moved = false
        banner.setOnTouchListener { _, ev ->
            if (companion.state != OverlayState.BIG_PUSH) return@setOnTouchListener false
            when (ev.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    downRawX = ev.rawX
                    downRawY = ev.rawY
                    moved = false
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = abs(ev.rawX - downRawX)
                    val dy = abs(ev.rawY - downRawY)
                    if (dx > 28f || dy > 28f) moved = true
                    // 위치 갱신 없음 — 빅푸시는 고정
                    true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    if (!moved && ev.actionMasked == MotionEvent.ACTION_UP) {
                        if (bigPushPeeking) {
                            restoreBigPushFromPeek()
                        } else {
                            openShowcaseFromBigPushTap()
                        }
                    }
                    true
                }
                else -> false
            }
        }
    }

    /**
     * 발신 탭로고 — WindowManager rawXY 로 창을 직접 이동.
     * 웹 screenX/movementX 가 OEM WebView에서 0·불안정해 네이티브가 SoT.
     */
    private fun attachOutgoingLogoDragGestures(target: View) {
        var lastRawX = 0f
        var lastRawY = 0f
        var moved = false
        val slop = dp(6).toFloat()
        target.setOnTouchListener { _, ev ->
            if (dismissing ||
                !currentOutgoing ||
                outgoingExpandRequestedByUser ||
                companion.state != OverlayState.BIG_PUSH
            ) {
                return@setOnTouchListener false
            }
            when (ev.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    lastRawX = ev.rawX
                    lastRawY = ev.rawY
                    moved = false
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = (ev.rawX - lastRawX).toInt()
                    val dy = (ev.rawY - lastRawY).toInt()
                    if (!moved) {
                        if (abs(ev.rawX - lastRawX) < slop && abs(ev.rawY - lastRawY) < slop) {
                            return@setOnTouchListener true
                        }
                        moved = true
                    }
                    if (dx != 0 || dy != 0) {
                        lastRawX = ev.rawX
                        lastRawY = ev.rawY
                        updateOutgoingLogoFrameDelta(dx, dy)
                    }
                    true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    if (!moved && ev.actionMasked == MotionEvent.ACTION_UP) {
                        onOutgoingLogoTapFromWeb()
                    }
                    moved = false
                    true
                }
                else -> false
            }
        }
    }

    private fun ensureBigPushTopStartGravity(params: WindowManager.LayoutParams) {
        if (params.gravity == (Gravity.TOP or Gravity.START)) return
        val (sw, sh) = screenSizePx()
        val h = if (params.height > 0) params.height else dp(BigPushShowcaseBar.WINDOW_HEIGHT_DP)
        val yAbs = when {
            params.gravity and Gravity.BOTTOM == Gravity.BOTTOM ->
                (sh - h - params.y).coerceAtLeast(0)
            else -> params.y
        }
        params.gravity = Gravity.TOP or Gravity.START
        params.y = yAbs
        if (params.width <= 0) params.width = sw
        try {
            windowManager?.updateViewLayout(rootContainer ?: return, params)
        } catch (_: Exception) {
        }
    }

    private fun expandBigPushFromPeekForDrag(params: WindowManager.LayoutParams) {
        bigPushPeeking = false
        bigPushPeekTab?.visibility = android.view.View.GONE
        webView?.visibility = android.view.View.VISIBLE
        params.width = WindowManager.LayoutParams.MATCH_PARENT
        params.height = dp(BigPushShowcaseBar.WINDOW_HEIGHT_DP)
        params.x = 0
        try {
            windowManager?.updateViewLayout(rootContainer ?: return, params)
        } catch (_: Exception) {
        }
    }

    private fun snapBigPushEdgePeek(params: WindowManager.LayoutParams) {
        val wm = windowManager ?: return
        val view = rootContainer ?: return
        val (sw, sh) = screenSizePx()
        val keep = dp(32)
        val peekH = dp(112)
        val barH = dp(BigPushShowcaseBar.WINDOW_HEIGHT_DP)
        val w = when {
            params.width > 0 && params.width != WindowManager.LayoutParams.MATCH_PARENT -> params.width
            else -> sw
        }
        val mid = params.x + w / 2
        when {
            mid < keep * 3 || params.x < keep - w / 2 -> {
                bigPushPeeking = true
                bigPushPeekOnRight = false
                params.width = keep
                params.height = peekH
                params.x = 0
                params.y = params.y.coerceIn(keep - peekH, sh - keep)
                applyBigPushPeekChrome(onRight = false)
            }
            mid > sw - keep * 3 || params.x + w > sw - keep + w / 2 -> {
                bigPushPeeking = true
                bigPushPeekOnRight = true
                params.width = keep
                params.height = peekH
                params.x = sw - keep
                params.y = params.y.coerceIn(keep - peekH, sh - keep)
                applyBigPushPeekChrome(onRight = true)
            }
            else -> {
                bigPushPeeking = false
                bigPushPeekTab?.visibility = android.view.View.GONE
                webView?.visibility = android.view.View.VISIBLE
                params.width = WindowManager.LayoutParams.MATCH_PARENT
                params.height = barH
                params.x = 0
                params.y = params.y.coerceIn(0, sh - barH)
            }
        }
        params.gravity = Gravity.TOP or Gravity.START
        applyPassThroughTouchFlags(params)
        try {
            wm.updateViewLayout(view, params)
        } catch (_: Exception) {
        }
        VlueBigPushTrace.lifecycle(
            "BIG_PUSH_DRAG",
            "peek=$bigPushPeeking right=$bigPushPeekOnRight x=${params.x} y=${params.y} w=${params.width}"
        )
    }

    private fun restoreBigPushFromPeek() {
        bigPushPeeking = false
        bigPushPeekTab?.visibility = android.view.View.GONE
        webView?.visibility = android.view.View.VISIBLE
        val params = layoutParams ?: return
        val (_, sh) = screenSizePx()
        val h = dp(BigPushShowcaseBar.WINDOW_HEIGHT_DP)
        val wasRight = bigPushPeekOnRight
        params.width = WindowManager.LayoutParams.MATCH_PARENT
        params.height = h
        params.x = 0
        params.y = params.y.coerceIn(0, sh - h)
        params.gravity = Gravity.TOP or Gravity.START
        applyPassThroughTouchFlags(params)
        try {
            windowManager?.updateViewLayout(rootContainer ?: return, params)
        } catch (_: Exception) {
        }
        VlueBigPushTrace.lifecycle("BIG_PUSH_PEEK_RESTORE", "wasRight=$wasRight y=${params.y}")
    }

    /** CSS px 클램프용 — WebView가 Mini Case로 줄어든 뒤에도 전체 화면 크기 제공 */
    fun getScreenSizeJson(): String {
        val dm = resources.displayMetrics
        return """{"w":${dm.widthPixels},"h":${dm.heightPixels},"d":${dm.density},"sb":${statusBarHeightPx()}}"""
    }

    fun notifyWebCallState(state: String) {
        /*
         * Web Content / UI sync only (예: "connected").
         * OverlayState 전이는 하지 않는다 — ANSWER/OFFHOOK는 enterShowcaseFromAnswer → onAnswer.
         */
        mainHandler.post { deliverWebCallState(state, withInsets = true, holdIfUnsettled = true) }
    }

    private fun deliverWebCallState(
        state: String,
        withInsets: Boolean,
        holdIfUnsettled: Boolean
    ) {
        if (state == "minimize_showcase" || state == "idle") {
            cancelFullscreenSettle()
        }
        val holdForFullscreen =
            state == "connected" || state == "restore_showcase"
        val layoutHHold = layoutParams?.height ?: 0
        val screenHHold = screenSizePx().second
        val layoutAlreadyFullscreen =
            companion.position == OverlayPosition.FULLSCREEN &&
                (layoutHHold >= (screenHHold * 0.8f).toInt() ||
                    layoutHHold == WindowManager.LayoutParams.MATCH_PARENT)
        if (holdIfUnsettled &&
            holdForFullscreen &&
            companion.position == OverlayPosition.FULLSCREEN &&
            !layoutAlreadyFullscreen &&
            (fullscreenHeightLock || !fullscreenHostSettled(rootContainer))
        ) {
            enqueueFullscreenCallState(state)
            return
        }
        /* 같은 상태의 반복(outgoing_logo 450ms)은 웹을 다시 접지 않는다. */
        if (state == lastDeliveredWebCallState) return
        lastDeliveredWebCallState = state
        val safe = state.replace("'", "").replace("\\", "")
        val js =
            "try{window.__VLUE_LAST_CALL_STATE__='$safe';" +
                "window.VlueLettering&&window.VlueLettering.onNativeCallState&&window.VlueLettering.onNativeCallState('$safe');" +
                "window.dispatchEvent(new CustomEvent('vlue-native-call-state',{detail:{callState:'$safe'}}));}catch(e){}"
        OverlayDebugLog.bridgeOut("notifyWebCallState", js)
        /*
         * connected / restore_showcase 는 뷰 모드만 바꾼다.
         * 여기서 카드를 다시 넣으면 onNativeCard → peer enrich 가 새로 열리고
         * 약 2.8초 뒤 이미 그린 DCC 를 빈 페이로드로 덮는다.
         * --vlue-overlay-h 를 이벤트보다 먼저 넣는다. 나중에 넣으면 첫 페인트가
         * 높이 0(100% of 0 viewport)으로 고정되고 overflow:hidden 이 DCC 를 잘라 빈 화면이 된다.
         */
        if (withInsets &&
            (state == "connected" || state == "restore_showcase" || state == "minimize_showcase")
        ) {
            injectOverlaySafeInsets(webView)
        }
        webView?.evaluateJavascript(js, null)
    }

    /** 수신 BigPush 바 / 발신 중앙 로고 — compact chrome 동기 */
    private fun notifyCompactCallChrome() {
        if (currentOutgoing && !outgoingExpandRequestedByUser) {
            notifyWebCallState("outgoing_logo")
            if (remoteConnected) {
                notifyWebCallState("outgoing_connected")
            }
        } else if (!currentOutgoing) {
            notifyWebCallState("big_push_bar")
        }
    }

    /** 발신 중앙 로고 창(≈120dp)인지 — 미니 HTML 잘림 가드용 */
    private fun isOutgoingLogoWindowSized(): Boolean {
        val params = layoutParams ?: return false
        val logo = dp(outgoingLogoWindowDp)
        val slack = dp(16)
        return params.width in (logo - slack)..(logo + slack) &&
            params.height in (logo - slack)..(logo + slack)
    }

    /**
     * 발신 로고 단계 — 중앙 작은 창만 (전체화면이면 종료 버튼 터치 불가).
     * 사용자가 로고를 탭한 뒤에는 이 창을 다시 씌우지 않는다. force 는 로고로 되돌릴 때만.
     */
    private fun ensureOutgoingLogoWindowLayout(force: Boolean = false) {
        if (!currentOutgoing) return
        if (outgoingExpandRequestedByUser && !force) return
        if (companion.state != OverlayState.BIG_PUSH) return
        val params = layoutParams ?: return
        val root = rootContainer ?: return
        val size = dp(outgoingLogoWindowDp)
        params.width = size
        params.height = size
        val dragX = outgoingLogoDragX
        val dragY = outgoingLogoDragY
        if (dragX != null && dragY != null) {
            // Keep user-dragged position — do not snap back to center on sync.
            val (sw, sh) = screenSizePx()
            val keep = dp(24)
            params.gravity = Gravity.TOP or Gravity.START
            params.x = dragX.coerceIn(keep - size, sw - keep)
            params.y = dragY.coerceIn(statusBarHeightPx() + dp(8), sh - keep)
        } else {
            params.x = 0
            params.y = 0
            params.gravity = Gravity.CENTER
        }
        params.flags = params.flags or
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
            WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
        applyCapsuleClip(root, enabled = false)
        bigPushPeeking = false
        bigPushPeekTab?.visibility = android.view.View.GONE
        root.setBackgroundColor(Color.TRANSPARENT)
        webView?.setBackgroundColor(Color.TRANSPARENT)
        webView?.visibility = android.view.View.VISIBLE
        nativeBanner?.visibility = android.view.View.GONE
        try {
            windowManager?.updateViewLayout(root, params)
            layoutParams = params
        } catch (_: Exception) {
        }
    }

    /**
     * 웹 notifyVlueAuthMemberReady — 인증 회원·미송출 수화 시 중앙 팝업.
     * 이름표시 빅푸시가 수화 후에도 남는 것 방지.
     */
    fun onVlueAuthMemberReadyFromWeb(phone: String) {
        mainHandler.post {
            if (dismissing) return@post
            if (phone.isNotBlank() &&
                !IncomingNumberResolver.isUnknown(phone) &&
                currentPhone.isNotBlank() &&
                !IncomingNumberResolver.sameCanonicalNumber(currentPhone, phone)
            ) {
                return@post
            }
            /* 발신 로고 단계 — 웹 connected 경로의 auth ready 로 자동 팝업 금지 */
            if (currentOutgoing && !outgoingExpandRequestedByUser) {
                VlueBigPushTrace.lifecycle(
                    "AUTH_READY_HOLD_OUTGOING_LOGO",
                    "phone=${ReleaseDebugGate.maskPhoneForLog(phone)}"
                )
                return@post
            }
            if (!VlueAuthMemberPopupPolicy.isAuthMemberOnly(
                    pendingCardJson,
                    verified = pendingVerified || parseIsVerified(pendingCardJson)
                )
            ) {
                return@post
            }
            if (authPopupConfirmedToMini ||
                userMinimized ||
                companion.state == OverlayState.MINI_CASE
            ) {
                VlueBigPushTrace.lifecycle(
                    "AUTH_READY_SKIP_MINI",
                    "phone=${ReleaseDebugGate.maskPhoneForLog(phone)} state=${companion.state.name}"
                )
                return@post
            }
            presentCenterSafePopup(source = "onVlueAuthMemberReadyFromWeb", authMember = true)
        }
    }

    /** 웹 VlueAuthMemberPopup 「확인」 — 네이티브 팝업과 동일 MiniCase 전환 */
    fun onAuthMemberPopupConfirmFromWeb() {
        mainHandler.post {
            if (dismissing) return@post
            enterMiniCaseAfterAuthPopupConfirm()
        }
    }

    /**
     * 통화 오버레이(WebView)만 닫고 이 서비스만 stopSelf.
     * MainActivity·LetteringCallMonitorService·앱 프로세스는 종료하지 않는다.
     * Phase 6-G FINAL: 애니 대기 없이 즉시 remove — CallEnd→Gone &lt; 300ms.
     */
    fun dismissOverlay() {
        if (dismissing) return
        dismissing = true
        sawLiveCallForEndWatch = false
        idleConfirmStreak = 0
        overlayShownAtElapsed = 0L
        showcaseWebExpandPending = false
        cancelFullscreenExpandAnimator()
        cancelBigPushSettle()
        cancelAnswerUiResume()
        OutgoingPeerConnectProbe.stop()
        stopContextWatch()
        CompanionRuntimeStabilityDiag.mark("CONTROLLER_ON_CALL_END", "dismissOverlay")
        CompanionRuntimeStabilityDiag.endCallSession("dismissOverlay")
        companion.onCallEnd()
        remoteConnected = false
        outgoingExpandRequestedByUser = false
        outgoingLogoDragX = null
        outgoingLogoDragY = null
        unregisteredPopupShown = false
        unregisteredReportRequested = false
        committedAnswerPhase = CallUiPhasePolicy.Phase.BIG_PUSH
        showcaseOpenedThisCall = false
        forgetLiveOverlayDocument()
        answerUiResumeAttempt = 0
        userMinimized = false
        authPopupConfirmedToMini = false
        authPopupOnlyMode = false
        bigPushPeeking = false
        overlayModal = false
        dcpPopupOnly = false
        LetteringIncomingNotifier.cancel(this)
        publishCompanion(OverlayTriggerEvent.CALL_END)
        /* 애니/큐보다 먼저 Web idle — stale connected 가 UI 를 되살리지 않게 */
        notifyWebCallState("idle")
        CompanionRuntimeStabilityDiag.mark("WEB_CALL_STATE_IDLE", "dismissOverlay")
        CompanionRuntimeStabilityDiag.mark("OVERLAY_HIDE_BEGIN", "dismissOverlay")
        rootContainer?.animate()?.cancel()
        removeOverlayImmediate()
        CompanionRuntimeStabilityDiag.mark("OVERLAY_HIDE_COMPLETE", "dismissOverlay_immediate")
        LetteringRingingActivity.requestFinish(this)
        val queued = pendingShowAfterDismiss
        pendingShowAfterDismiss = null
        /* 통화 종료(IDLE) 중에는 대기 중인 재표시를 버림 — 홈 고착 방지 */
        if (queued != null && telephonyCallState() != TelephonyManager.CALL_STATE_IDLE) {
            CompanionRuntimeStabilityDiag.mark("SHOW_OVERLAY_AFTER_DISMISS", "dismissOverlay")
            mainHandler.post {
                showOverlay(
                    queued.phone,
                    queued.verified,
                    queued.outgoing,
                    queued.cardJson,
                    queued.dcpRoute
                )
            }
            return
        }
        stopSelfTraced("dismissOverlay_immediate")
    }

    private fun removeOverlayImmediate() {
        cancelBigPushSettle()
        cancelAnswerUiResume()
        ShowcaseProximitySensor.detach()
        overlayBannerAds?.destroy()
        overlayBannerAds = null
        webView?.destroy()
        webView = null
        forgetLiveOverlayDocument()
        rootContainer?.let { v ->
            try {
                OverlayDiagTracker.onRemoveView()
                try {
                    windowManager?.removeViewImmediate(v)
                } catch (_: Exception) {
                    windowManager?.removeView(v)
                }
                VlueBigPushTrace.lifecycle(
                    "REMOVE_VIEW",
                    "attachedWas=${v.isAttachedToWindow} ${OverlayDiagTracker.detailSuffix()}"
                )
            } catch (e: Exception) {
                VlueBigPushTrace.lifecycle(
                    "REMOVE_VIEW_EXCEPTION",
                    "${e.javaClass.simpleName}: ${e.message}"
                )
            }
        }
        OverlayWindowRegistry.removeIfAttached()
        rootContainer = null
        layoutParams = null
        nativeBanner = null
        bigPushPeekTab = null
        bigPushPeeking = false
        currentDcpRoute = ""
        removeDcpPopupWindow()
        webView = null
        dismissing = false
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        CompanionRecoveryTracker.recordServiceLifecycle("ON_TASK_REMOVED")
        super.onTaskRemoved(rootIntent)
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        CompanionRecoveryTracker.recordServiceLifecycle(
            "CONFIGURATION_CHANGE",
            "orientation=${newConfig.orientation}"
        )
        super.onConfigurationChanged(newConfig)
    }

    override fun onDestroy() {
        CompanionRecoveryTracker.recordServiceLifecycle("ON_DESTROY")
        unregisterIdleTelephonyWatch()
        unregisterMemoryCallbackObserver()
        stopContextWatch()
        stopScreenStateDetector()
        OverlayDiagTracker.onDestroy()
        VlueBigPushTrace.lifecycle(
            "ON_DESTROY",
            "fgsEndedAt=${OverlayDiagTracker.foregroundEndedAtMs} ${OverlayDiagTracker.detailSuffix()}"
        )
        if (activeInstance === this) activeInstance = null
        removeOverlayImmediate()
        super.onDestroy()
    }

    private fun registerMemoryCallbackObserver() {
        unregisterMemoryCallbackObserver()
        val cb = object : ComponentCallbacks2 {
            override fun onTrimMemory(level: Int) {
                CompanionRecoveryTracker.recordMemoryCallback(
                    kind = "onTrimMemory",
                    level = level
                )
            }

            override fun onConfigurationChanged(newConfig: Configuration) {
                /* Service.onConfigurationChanged에서도 기록 — 중복 허용(관찰) */
            }

            override fun onLowMemory() {
                CompanionRecoveryTracker.recordMemoryCallback(kind = "onLowMemory")
            }
        }
        memoryCallbacks = cb
        applicationContext.registerComponentCallbacks(cb)
    }

    private fun unregisterMemoryCallbackObserver() {
        memoryCallbacks?.let {
            try {
                applicationContext.unregisterComponentCallbacks(it)
            } catch (_: Exception) {
            }
        }
        memoryCallbacks = null
    }

    private fun startScreenStateDetector() {
        stopScreenStateDetector()
        val detector = ScreenStateDetector(applicationContext) { next ->
            mainHandler.post { handleScreenStateChanged(next) }
        }
        screenStateDetector = detector
        detector.start()
    }

    private fun stopScreenStateDetector() {
        screenStateDetector?.stop()
        screenStateDetector = null
    }

    /**
     * ScreenState → Controller Position Context만.
     * OverlayState / dismiss / Call End를 유발하지 않는다.
     */
    private fun handleScreenStateChanged(next: ScreenState) {
        val previous = companion.screenState
        if (previous == next) return
        companion.onScreenStateChanged(next)
        publishCompanion(OverlayTriggerEvent.SCREEN_CHANGED)
        val detail = org.json.JSONObject()
            .put("event", "SCREEN_CHANGED")
            .put("previous", previous.name)
            .put("current", next.name)
            .put("overlayState", companion.state.name)
            .put("position", companion.position.name)
            .put("screenState", companion.screenState.name)
            .toString()
        VlueBigPushTrace.milestone(
            "SCREEN_CHANGED",
            "Screen Changed",
            seq = 0,
            detail = detail
        )
        applyLayoutFromController(source = "screen:$previous→$next")
        /*
         * 잠금 해제·화면 ON 직후: 수화했는데 BigPush만 남은 경우 안심팝업/쇼케이스 재시도.
         * (잠금 중 DCP 팝업이 키가드 뒤에 가려졌다가 해지 후에도 안 뜨는 경우 보정)
         */
        if (next == ScreenState.SCREEN_ON &&
            companion.state == OverlayState.BIG_PUSH &&
            remoteConnected &&
            !authPopupConfirmedToMini &&
            !userMinimized &&
            dcpPopupView?.isAttachedToWindow != true
        ) {
            VlueBigPushTrace.lifecycle(
                "SCREEN_ON_ANSWER_RETRY",
                "prev=$previous → enterShowcaseFromAnswer"
            )
            enterShowcaseFromAnswer(source = "screen_on_answer_retry")
        }
    }

    /**
     * HOME / 다른 앱 전환 시 Activity lifecycle 또는 ContextWatch 에서 호출.
     * SHOWCASE → MINI: 확정된 OTHER_APP / HOME 만 (InCallUI 오판 유예 후).
     */
    private fun reevaluateForegroundContext(source: String) {
        if (dismissing) return
        /*
         * 세션 종료 후 창만 남은 orphan 만 제거.
         * 활성 세션에서 getCallState()==IDLE 이라고 BigPush 를 내리면 발신 빅푸시가 사라진다.
         */
        if (!CompanionRuntimeStabilityDiag.isCallSessionActive()) {
            dismissOrphanOverlayIfPresent("contextWatch:$source")
            return
        }
        if (companion.state != OverlayState.SHOWCASE &&
            companion.state != OverlayState.MINI_CASE &&
            companion.state != OverlayState.BIG_PUSH
        ) {
            return
        }
        val prevState = companion.state
        val prevPos = companion.position
        val prevCtx = companion.context
        val forceRinging = companion.state == OverlayState.BIG_PUSH && !isCallAlreadyAnswered()
        val ourAppForeground =
            VlueCallOverlayApp.currentActivityName.orEmpty().let { activity ->
                activity.contains("kr.vlue", ignoreCase = true) &&
                    !activity.contains("(paused)", ignoreCase = true)
            }
        val detected = detectOverlayContext(forceRinging = forceRinging)
        val tasksPkg = ForegroundPackageProbe.runningTaskPackage(this)
        /*
         * 풀 InCallUI 확정: tasks=InCall 또는 resume=InCallActivity(다이얼러 task 잔존 포함).
         * dialer task 만으로 holdBelow 를 풀지 못하면 전체 삼선 UI 중앙에 빅푸시가 남는다.
         */
        val lastResumed = ForegroundPackageProbe.lastResumedPackage(this)
        val confirmedFullInCall =
            isDeviceKeyguardLocked() ||
                ForegroundPackageProbe.fullInCallResumedSince(this, ringingSinceWallMs) ||
                OverlayContextDetector.isLikelyFullInCallUiPackage(tasksPkg) ||
                (OverlayContextDetector.isLikelyFullInCallUiPackage(lastResumed) &&
                    !OverlayContextDetector.isLikelyLauncherPackage(tasksPkg) &&
                    !ForegroundPackageProbe.isKnownOtherAppPackage(tasksPkg) &&
                    !ourAppForeground)
        val ctx = OverlayPositionManager.holdBelowCompactIncoming(
            previous = prevPos,
            previousContext = prevCtx,
            nextContext = detected,
            ringing = forceRinging,
            ourAppForeground = ourAppForeground,
            confirmedFullInCall = confirmedFullInCall
        )
        if (ctx != detected) {
            android.util.Log.i(
                "VlueOverlayCtx",
                "holdBelowHun source=$source prevPos=$prevPos detected=${detected.name} held=${ctx.name}"
            )
        }
        /*
         * 수화 후 BIG_PUSH 잔존(풀 InCall) — HIDDEN 하지 말고 팝업/쇼케이스 재진입.
         * 미니 전화 UI(OTHER_APP)는 이미 enterShowcase 가 성공하는 경로 — 여기도 안전.
         */
        if (companion.state == OverlayState.BIG_PUSH &&
            remoteConnected &&
            !authPopupConfirmedToMini &&
            !userMinimized &&
            !(currentOutgoing && !outgoingExpandRequestedByUser) &&
            dcpPopupView?.isAttachedToWindow != true
        ) {
            VlueBigPushTrace.lifecycle(
                "REEVAL_ANSWERED_BIGPUSH",
                "source=$source ctx=${ctx.name} → enterShowcaseFromAnswer"
            )
            enterShowcaseFromAnswer(source = "reeval_answered_$source")
            if (companion.state != OverlayState.BIG_PUSH ||
                dcpPopupView?.isAttachedToWindow == true
            ) {
                return
            }
        }
        if (companion.state == OverlayState.SHOWCASE || companion.state == OverlayState.MINI_CASE) {
            /* 중앙 안심/인증 팝업 표시 중 — 하단 바로 collapse 금지 (팝업 소실 방지) */
            if (dcpPopupView?.isAttachedToWindow == true || authPopupOnlyMode) {
                companion.updateContext(OverlayContext.IN_CALL)
                return
            }
            val hold =
                android.os.SystemClock.elapsedRealtime() < showcaseHoldUntilElapsed
            /*
             * 사용자가 팝업 확인/접기로 MiniCase 를 택한 뒤 ContextWatch 가
             * InCallUI 를 OTHER_APP 으로 오판하면 collapse→BigPush 로 되돌린다.
             * userMinimized 유지 중에는 MiniCase 를 빅푸시로 바꾸지 않는다.
             */
            if (!hold &&
                !userMinimized &&
                !authPopupConfirmedToMini &&
                !remoteConnected &&
                /* 발신 로고 단계는 하단 컴팩트 바로 접지 않음 */
                !(currentOutgoing && !outgoingExpandRequestedByUser) &&
                (ctx == OverlayContext.OTHER_APP || ctx == OverlayContext.HOME_SCREEN)
            ) {
                /* 통화 미연결·다른 앱 — 하단 쇼케이스 바. remoteConnected 중에는 자동 collapse 금지 */
                companion.collapseToBottomShowcaseBar(ctx)
                userMinimized = false
                publishCompanion(OverlayTriggerEvent.HOME_CHANGED)
                syncOverlayChromeForState(source = "reeval:$source:bottomBar")
                applyLayoutFromController(source = "reeval:$source:bottomBar")
                notifyCompactCallChrome()
                CompanionRuntimeStabilityDiag.mark(
                    "HOME_CONTEXT_REEVAL",
                    source,
                    org.json.JSONObject()
                        .put("context", ctx.name)
                        .put("state", companion.state.name)
                        .put("position", companion.position.name)
                )
                return
            }
            if (companion.state == OverlayState.MINI_CASE) {
                /* 사용자 Mini 유지 — BigPush 중간 바로 절대 접지 않음 */
                companion.updateContext(
                    if (ctx == OverlayContext.OTHER_APP || ctx == OverlayContext.HOME_SCREEN) {
                        OverlayContext.MINIMIZED
                    } else {
                        OverlayContext.IN_CALL
                    }
                )
                val h = layoutParams?.height ?: 0
                if (userMinimized && (h <= 0 || h > dp(220))) {
                    /* 창이 풀/바로 커져 있으면 Mini 레이아웃 재커밋 */
                    applyLayoutFromController(source = "reeval:$source:pinMini")
                }
                return
            }
            if (companion.state == OverlayState.SHOWCASE) {
                companion.updateContext(OverlayContext.IN_CALL)
                val h = layoutParams?.height ?: 0
                if (h > 0 && h < dp(400)) {
                    commitFullscreenLayout(source = "reeval:$source:pinFull")
                }
                return
            }
        }
        companion.updateContext(ctx)
        if (companion.state != prevState || companion.position != prevPos) {
            publishCompanion(OverlayTriggerEvent.HOME_CHANGED)
            applyLayoutFromController(source = "reeval:$source")
            if (companion.state == OverlayState.BIG_PUSH) {
                notifyCompactCallChrome()
            }
            CompanionRuntimeStabilityDiag.mark(
                "HOME_CONTEXT_REEVAL",
                source,
                org.json.JSONObject()
                    .put("context", ctx.name)
                    .put("state", companion.state.name)
                    .put("position", companion.position.name)
            )
        } else if (companion.state == OverlayState.BIG_PUSH) {
            if (authPopupOnlyMode || dcpPopupView?.isAttachedToWindow == true) {
                softHideCompanionOverlayChrome()
                return
            }
            if (currentOutgoing && !outgoingExpandRequestedByUser) {
                ensureOutgoingLogoWindowLayout()
                notifyCompactCallChrome()
            } else {
                applyCompactRingingWindow()
            }
        }
    }

    /**
     * IDLE 콜백이 없어도 통화가 끝났으면 로고·미니를 내린다.
     * 발신 직후 잠깐 IDLE 은 [CallEndWatchPolicy] 유예로 로고를 유지한다.
     */
    private fun confirmCallEndedByWatch(): Boolean {
        val attached =
            rootContainer?.isAttachedToWindow == true ||
                dcpPopupView?.isAttachedToWindow == true
        if (!attached) {
            idleConfirmStreak = 0
            return false
        }
        val raw = rawTelephonyCallState()
        val telecomInCall = telecomReportsInCall()
        val audioInCall = audioReportsInCall()
        if (raw == TelephonyManager.CALL_STATE_OFFHOOK || telecomInCall || audioInCall) {
            sawLiveCallForEndWatch = true
        }
        val age = android.os.SystemClock.elapsedRealtime() - overlayShownAtElapsed
        val decision = CallEndWatchPolicy.decide(
            CallEndWatchPolicy.Sample(
                callIdle = raw == TelephonyManager.CALL_STATE_IDLE,
                telecomInCall = telecomInCall,
                audioInCall = audioInCall,
                sawLiveCall = sawLiveCallForEndWatch,
                overlayAgeMs = age.coerceAtLeast(0L),
                priorIdleStreak = idleConfirmStreak
            )
        )
        idleConfirmStreak = decision.nextIdleStreak
        if (!decision.dismiss) return false
        VlueBigPushTrace.lifecycle(
            "CALL_END_WATCH",
            "age=$age sawLive=$sawLiveCallForEndWatch raw=$raw audio=$audioInCall"
        )
        dismissOrphanOverlayIfPresent("call_end_watch")
        return true
    }

    private fun rawTelephonyCallState(): Int {
        return try {
            (getSystemService(TELEPHONY_SERVICE) as? TelephonyManager)?.callState
                ?: TelephonyManager.CALL_STATE_IDLE
        } catch (_: Exception) {
            TelephonyManager.CALL_STATE_IDLE
        }
    }

    private fun telecomReportsInCall(): Boolean {
        return try {
            val telecom = getSystemService(TELECOM_SERVICE) as? TelecomManager ?: return false
            telecom.isInCall
        } catch (_: Exception) {
            false
        }
    }

    private fun audioReportsInCall(): Boolean {
        return try {
            val audio = getSystemService(AUDIO_SERVICE) as? AudioManager ?: return false
            val mode = audio.mode
            mode == AudioManager.MODE_IN_CALL || mode == AudioManager.MODE_IN_COMMUNICATION
        } catch (_: Exception) {
            /*
             * 오디오를 못 읽으면 fail-open(true) 하지 않는다.
             * 예외 시 통화 중으로 간주하면 CallEndWatch 가 영구히 창을 못 내린다.
             */
            false
        }
    }

    private val contextWatchRunnable = object : Runnable {
        override fun run() {
            if (dismissing) return
            if (confirmCallEndedByWatch()) return
            /* 세션 종료 후 잔존 창만 주기적으로 수거 — 활성 통화 중엔 getCallState IDLE 로 내리지 않음 */
            if (!CompanionRuntimeStabilityDiag.isCallSessionActive()) {
                if (dismissOrphanOverlayIfPresent("contextWatch_tick")) return
            }
            when (companion.state) {
                OverlayState.BIG_PUSH, OverlayState.SHOWCASE, OverlayState.MINI_CASE -> {
                    reevaluateForegroundContext("contextWatch")
                    mainHandler.postDelayed(this, 450L)
                }
                else -> {
                    if (rootContainer?.isAttachedToWindow == true) {
                        mainHandler.postDelayed(this, 450L)
                    }
                }
            }
        }
    }

    private fun startContextWatch() {
        mainHandler.removeCallbacks(contextWatchRunnable)
        mainHandler.postDelayed(contextWatchRunnable, 450L)
    }

    private fun stopContextWatch() {
        mainHandler.removeCallbacks(contextWatchRunnable)
    }

    private fun stopSelfTraced(reason: String) {
        OverlayDiagTracker.onStopSelf()
        VlueBigPushTrace.lifecycle("STOP_SELF", reason)
        stopSelf()
    }

    /**
     * 통화 중 showOverlay 와 동일 type / flags / size / gravity.
     * NORMAL_OVERLAY_PROBE 비교 실험용 단일 소스.
     */
    /**
     * BigPush LayoutParams — PositionManager TOP/BOTTOM.
     * NORMAL_OVERLAY_PROBE 는 TOP 기준 동일 type/flags 사용.
     */
    private fun buildBigPushLayoutParams(position: OverlayPosition): WindowManager.LayoutParams {
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }
        /*
         * Phase 6-I + Showcase Bar: 컴팩트 높이만.
         * Companion Overlay 는 NOT_FOCUSABLE + NOT_TOUCH_MODAL 로 하위 앱 터치 통과.
         */
        return WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            dp(BigPushShowcaseBar.WINDOW_HEIGHT_DP),
            type,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
            PixelFormat.TRANSLUCENT
        ).apply {
            /* 항상 TOP|START + y — BOTTOM gravity 와 드래그/피크 충돌 방지 */
            gravity = Gravity.TOP or Gravity.START
            val (_, sh) = screenSizePx()
            val barH = dp(BigPushShowcaseBar.WINDOW_HEIGHT_DP)
            y = compactBarY(position, barH, sh).coerceAtLeast(topBigPushOffsetY())
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
    }

    /** 발신: 중앙 VLUÉ 로고 — 작은 창만 (시스템 종료 버튼 터치 통과) */
    private fun buildOutgoingLogoLayoutParams(): WindowManager.LayoutParams {
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }
        val size = dp(outgoingLogoWindowDp)
        return WindowManager.LayoutParams(
            size,
            size,
            type,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.CENTER
            x = 0
            y = 0
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
    }

    private fun buildShowcaseLayoutParams(): WindowManager.LayoutParams =
        buildBigPushLayoutParams(OverlayPosition.TOP).apply {
            height = WindowManager.LayoutParams.MATCH_PARENT
            width = WindowManager.LayoutParams.MATCH_PARENT
            gravity = Gravity.TOP or Gravity.START
            applyFullscreenInteractiveFlags(this)
        }

    /** 인증 팝업 확인 후 MiniCase — 풀스크린 addView 금지 */
    private fun buildMiniCaseLayoutParams(): WindowManager.LayoutParams {
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }
        val (sw, _) = screenSizePx()
        val w = (sw * 0.86f).toInt().coerceIn(dp(280), sw - dp(16))
        val h = dp(168)
        val x = ((sw - w) / 2).coerceAtLeast(dp(8))
        val y = (statusBarHeightPx() + dp(8)).coerceAtLeast(dp(36))
        return WindowManager.LayoutParams(
            w,
            h,
            type,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            this.x = x
            this.y = y
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT
            }
        }
    }

    /** @deprecated use buildBigPushLayoutParams — probe 호환 */
    private fun buildStandardOverlayLayoutParams(): WindowManager.LayoutParams =
        buildBigPushLayoutParams(OverlayPosition.TOP)

    /**
     * 통화 중이 아닐 때 동일 Context(CallOverlayService) + LayoutParams 로 addView.
     * 뷰는 비가시(alpha=0)이며 즉시 remove — 제품 UI 미표시.
     */
    private fun runNormalOverlayProbe() {
        VlueBigPushTrace.bind(this)
        if (!NormalOverlayProbe.isPhoneIdle(this)) {
            VlueBigPushTrace.recordOverlayAddViewProbe(
                context = this,
                probeKind = "NORMAL_OVERLAY_PROBE",
                result = "FAIL",
                params = null,
                extra = org.json.JSONObject().put("phase", "skipped").put("reason", "phone_not_idle")
            )
            DiagnosticsSessionStore.endSessionIfFeature(this, DiagnosticsFeature.OVERLAY, "SKIPPED")
            if (rootContainer == null) stopSelfTraced("normalProbeSkippedNotIdle")
            return
        }
        if (rootContainer?.isAttachedToWindow == true) {
            VlueBigPushTrace.recordOverlayAddViewProbe(
                context = this,
                probeKind = "NORMAL_OVERLAY_PROBE",
                result = "FAIL",
                params = layoutParams,
                extra = org.json.JSONObject().put("phase", "skipped").put("reason", "overlay_already_attached")
            )
            DiagnosticsSessionStore.endSessionIfFeature(this, DiagnosticsFeature.OVERLAY, "SKIPPED")
            return
        }

        windowManager = getSystemService(WINDOW_SERVICE) as WindowManager
        val params = buildStandardOverlayLayoutParams()
        val probeView = FrameLayout(this).apply {
            alpha = 0f
            importantForAccessibility = android.view.View.IMPORTANT_FOR_ACCESSIBILITY_NO
        }

        VlueBigPushTrace.dumpOverlayPermissionProbe(
            context = this,
            params = params,
            phase = "NORMAL_OVERLAY_PROBE pre-addView"
        )
        VlueBigPushTrace.dumpLayoutParams(params, "NORMAL_OVERLAY_PROBE LayoutParams")

        var status = "OK"
        try {
            windowManager?.addView(probeView, params)
            VlueBigPushTrace.recordOverlayAddViewProbe(
                context = this,
                probeKind = "NORMAL_OVERLAY_PROBE",
                result = "SUCCESS",
                params = params,
                extra = org.json.JSONObject()
                    .put("phase", "idle")
                    .put("callState", "IDLE")
                    .put("viewClass", probeView.javaClass.name)
            )
            try {
                windowManager?.removeViewImmediate(probeView)
            } catch (_: Exception) {
                try {
                    windowManager?.removeView(probeView)
                } catch (_: Exception) {
                }
            }
        } catch (e: Exception) {
            status = "FAILED"
            VlueBigPushTrace.recordOverlayAddViewProbe(
                context = this,
                probeKind = "NORMAL_OVERLAY_PROBE",
                result = "EXCEPTION",
                params = params,
                error = e,
                extra = org.json.JSONObject().put("phase", "idle").put("callState", "IDLE")
            )
        }

        DiagnosticsSessionStore.endSessionIfFeature(this, DiagnosticsFeature.OVERLAY, status)
        if (rootContainer == null) {
            stopSelfTraced("normalOverlayProbeDone")
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val channel = NotificationChannel(
            CHANNEL_ID,
            getString(R.string.lettering_channel_name),
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = getString(R.string.lettering_channel_desc)
        }
        (getSystemService(NOTIFICATION_SERVICE) as NotificationManager)
            .createNotificationChannel(channel)
    }

    private fun buildNotification(): Notification {
        val pending = PendingIntent.getActivity(
            this, 0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(getString(R.string.lettering_notification_title))
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentIntent(pending)
            .setOngoing(true)
            .build()
    }

    fun setKeypadOpen(open: Boolean) {
        keypadOpen = open
        companion.onKeypad(open)
        publishCompanion(
            if (open) OverlayTriggerEvent.KEYPAD_OPEN else OverlayTriggerEvent.KEYPAD_CLOSE,
            userAction = true
        )
        if (open) {
            applyLayoutFromController(source = "keypadOpen")
        }
    }

    companion object {
        const val EXTRA_PHONE = "phone"
        const val EXTRA_VERIFIED = "verified"
        const val EXTRA_OUTGOING = "outgoing"
        const val EXTRA_CARD_JSON = "card_json"
        const val EXTRA_DCP_ROUTE = "dcp_route"
        /** OutgoingPeerConnectProbe 오디오 휴리스틱 — 다이얼링 종료 후 trusted 수화 */
        const val EXTRA_TRUSTED_PEER_CONNECTED = "trusted_peer_connected"
        const val ACTION_DISMISS = "kr.vlue.calloverlay.DISMISS"
        const val ACTION_CONNECTED = "kr.vlue.calloverlay.CONNECTED"
        const val ACTION_ENDED_KEEP = "kr.vlue.calloverlay.ENDED_KEEP"
        const val ACTION_UPDATE_CALL_INFO = "kr.vlue.calloverlay.UPDATE_CALL_INFO"
        /** 설정 DCP 테스트 — 팝업만 (전체 오버레이 없음) */
        const val ACTION_DCP_TEST_POPUP = "kr.vlue.calloverlay.DCP_TEST_POPUP"
        /** 유휴 상태 동일 LayoutParams addView 실험 — 제품 UI 없음 */
        const val ACTION_NORMAL_OVERLAY_PROBE = "kr.vlue.calloverlay.NORMAL_OVERLAY_PROBE"
        private const val CHANNEL_ID = "vlue_lettering_overlay"
        private const val NOTIFICATION_ID = 41001
        /** web --lettering-push-expand-duration: 0.42s */
        private const val SHOWCASE_EXPAND_DURATION_MS = 420L

        @Volatile
        private var activeInstance: CallOverlayService? = null

        fun isRunning(): Boolean = activeInstance != null

        /** 오버레이 웹 문서 로드 실패 시 백오프 재시도 최대 횟수 */
        private const val OVERLAY_WEB_RETRY_MAX = 8

        /**
         * 서비스가 살아 있을 뿐 아니라 오버레이 창이 실제로 WindowManager 에 붙어 있는지.
         * (서비스만 남고 창이 없는 stale 상태에서 RINGING 을 skip 해 BigPush 가 안 뜨는 것 방지)
         */
        fun isOverlayAttached(): Boolean {
            val svc = activeInstance ?: return false
            if (svc.dismissing) return false
            return svc.rootContainer?.isAttachedToWindow == true
        }

        fun isRemoteConnectedPublic(): Boolean = activeInstance?.remoteConnected == true

        fun isOutgoingPublic(): Boolean = activeInstance?.currentOutgoing == true

        /**
         * 기본 전화앱이 아니라 STATE_ACTIVE 를 받을 수 없을 때 — 발신 미니버블 **라벨만**
         * 「연결중...」→「상호명/안심통화」로 갱신한다. remoteConnected 는 세우지 않는다.
         */
        fun notifyOutgoingLabelConnected() {
            val svc = activeInstance ?: return
            svc.mainHandler.post {
                if (svc.dismissing || !svc.currentOutgoing) return@post
                if (svc.companion.state != OverlayState.BIG_PUSH || svc.outgoingExpandRequestedByUser) {
                    return@post
                }
                svc.notifyWebCallState("outgoing_logo")
                svc.notifyWebCallState("outgoing_connected")
            }
        }

        /** 통화 종료 시 강제 제거 — IDLE 검사와 무관하게 창을 없앤다 */
        fun dismissNow(context: android.content.Context? = null) {
            val svc = activeInstance
            if (svc != null) {
                val run = Runnable {
                    try {
                        LetteringIncomingNotifier.cancel(svc)
                    } catch (_: Exception) {
                        /* ignore */
                    }
                    if (!svc.dismissing) {
                        svc.dismissOverlay()
                    }
                }
                if (Looper.myLooper() == Looper.getMainLooper()) {
                    run.run()
                } else {
                    svc.mainHandler.post(run)
                }
                return
            }
            if (context == null) return
            try {
                LetteringIncomingNotifier.cancel(context.applicationContext)
            } catch (_: Exception) {
                /* ignore */
            }
            val intent = Intent(context.applicationContext, CallOverlayService::class.java).apply {
                action = ACTION_DISMISS
            }
            try {
                context.applicationContext.startService(intent)
            } catch (_: Exception) {
                /* ignore */
            }
        }

        /** BigPush/Showcase/Mini 가 화면에 있으면 HUN 폴백 금지 */
        fun isCompanionSurfaceVisible(): Boolean {
            val svc = activeInstance ?: return false
            if (svc.dismissing) return false
            if (svc.rootContainer == null) return false
            return when (svc.companion.state) {
                OverlayState.BIG_PUSH,
                OverlayState.SHOWCASE,
                OverlayState.MINI_CASE -> true
                else -> false
            }
        }

        /**
         * PHONE_STATE OFFHOOK 시 Showcase 진입 여부.
         * 발신 다이얼 중(currentOutgoing && !remoteConnected) 은 false.
         */
        fun shouldConnectOnOffhook(): Boolean {
            val svc = activeInstance ?: return false
            if (svc.remoteConnected) return true
            if (svc.currentOutgoing) return false
            return svc.companion.state == OverlayState.BIG_PUSH ||
                svc.isInCallOverlayState()
        }

        /** Activity pause/stop → HOME 점유 해제용 Context 재평가 */
        fun notifyForegroundContextChanged(source: String = "activityLifecycle") {
            val svc = activeInstance ?: return
            svc.mainHandler.post { svc.reevaluateForegroundContext(source) }
        }

        fun updateCallInfo(
            context: android.content.Context,
            phone: String,
            verified: Boolean,
            cardJson: String?,
            outgoing: Boolean,
            dcpRoute: String = ""
        ) {
            try {
                val intent = Intent(context, CallOverlayService::class.java).apply {
                    action = ACTION_UPDATE_CALL_INFO
                    putExtra(EXTRA_PHONE, phone)
                    putExtra(EXTRA_VERIFIED, verified)
                    putExtra(EXTRA_OUTGOING, outgoing)
                    putExtra(EXTRA_CARD_JSON, cardJson)
                    putExtra(EXTRA_DCP_ROUTE, dcpRoute)
                }
                if (activeInstance != null) {
                    context.startService(intent)
                } else {
                    context.startForegroundService(
                        Intent(context, CallOverlayService::class.java).apply {
                            putExtra(EXTRA_PHONE, phone)
                            putExtra(EXTRA_VERIFIED, verified)
                            putExtra(EXTRA_OUTGOING, outgoing)
                            putExtra(EXTRA_CARD_JSON, cardJson)
                            putExtra(EXTRA_DCP_ROUTE, dcpRoute)
                        }
                    )
                }
            } catch (e: Exception) {
                activeInstance?.applyCallInfoUpdate(phone, verified, outgoing, cardJson, dcpRoute)
            }
        }

        fun notifyConnected(
            context: android.content.Context,
            trustedPeerConnected: Boolean = false
        ) {
            /* Native Call Event (OFFHOOK/ACTIVE) → Controller.onAnswer — Web "connected" 알림과 역할 분리 */
            if (!CompanionRuntimeStabilityDiag.isCallSessionActive()) {
                CompanionRuntimeStabilityDiag.noteStaleEvent(
                    "CONNECTED",
                    "notifyConnected",
                    detail = "session inactive — try activeInstance fallback trusted=$trustedPeerConnected"
                )
                /* 세션 플래그가 잠깐 꺼져도 활성 오버레이가 있으면 수화 UI 는 진행 */
                activeInstance?.enterShowcaseFromAnswer(
                    source = "notifyConnected_session_inactive",
                    trustedPeerConnected = trustedPeerConnected
                )
                return
            }
            try {
                val intent = Intent(context, CallOverlayService::class.java).apply {
                    action = ACTION_CONNECTED
                    putExtra(EXTRA_TRUSTED_PEER_CONNECTED, trustedPeerConnected)
                }
                context.startService(intent)
            } catch (_: Exception) {
                activeInstance?.enterShowcaseFromAnswer(
                    source = "notifyConnected_fallback",
                    trustedPeerConnected = trustedPeerConnected
                )
            }
        }

        fun notifyKeepAfterEnd(context: android.content.Context) {
            try {
                val intent = Intent(context, CallOverlayService::class.java).apply {
                    action = ACTION_ENDED_KEEP
                }
                context.startService(intent)
            } catch (_: Exception) {
                activeInstance?.onRestoreShowcaseRequestedFromWeb(source = "notifyKeepAfterEnd_fallback")
                activeInstance?.notifyWebCallState("ended_keep_overlay")
            }
        }
    }
}
