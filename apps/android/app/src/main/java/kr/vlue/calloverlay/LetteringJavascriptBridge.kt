package kr.vlue.calloverlay

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.telecom.TelecomManager
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.content.ContextCompat
import kr.vlue.calloverlay.companion.MiniCaseVisibility
import kr.vlue.calloverlay.diagnostics.perf.CompanionPerfTracker
import kr.vlue.calloverlay.incall.DialerRoleHelper
import kr.vlue.calloverlay.incall.VlueInCallController

/**
 * window.Android — Web ↔ Native Request/Event 전달만 수행.
 * OverlayState / OverlayPosition / updateViewLayout 은 CallOverlayService + Controller 책임.
 */
class LetteringJavascriptBridge(
    private val service: CallOverlayService
) {
    @JavascriptInterface
    fun onUnregisteredTipSaved(ok: String?, label: String?, error: String?) {
        service.onUnregisteredTipSaved(ok == "1", label.orEmpty(), error.orEmpty())
    }

    @JavascriptInterface
    fun logJsError(detail: String?) {
        OverlayDebugLog.jsError("hook", detail.orEmpty())
    }

    @JavascriptInterface
    fun dismissOverlay() {
        OverlayDebugLog.bridgeIn("dismissOverlay", "")
        service.dismissOverlay()
    }

    @JavascriptInterface
    fun logBigPushTrace(step: String?, detail: String?) {
        OverlayDebugLog.bridgeIn("logBigPushTrace", "step=${step.orEmpty()} detail=${detail.orEmpty()}")
        val s = step.orEmpty()
        val d = detail.orEmpty()
        when {
            s.startsWith("SKIP after") -> {
                val after = Regex("""\[(\d+)\]""").find(s)?.groupValues?.getOrNull(1)?.toIntOrNull() ?: 0
                val reason = d.removePrefix("reason = ").ifBlank { d.ifBlank { s } }
                VlueBigPushTrace.skip(after, reason)
            }
            s.contains("[9]") -> VlueBigPushTrace.step(9, "React Root Mounted", d)
            s.contains("[10]") -> VlueBigPushTrace.step(10, "Showcase Visible", d)
            s.contains("[11]") -> VlueBigPushTrace.step(11, "Call End", d)
            s.contains("[DCC]", ignoreCase = true) ||
                s.contains("DCC_BOUND", ignoreCase = true) ||
                d.contains("DCC_BOUND", ignoreCase = true) ->
                VlueBigPushTrace.milestone("DCC_BOUND", "DCC Bound", seq = 9, detail = d.ifBlank { s })
            else -> VlueBigPushTrace.step(0, s.ifBlank { "JS" }, d)
        }
    }

    /** 통화만 종료 — 쇼케이스 오버레이 유지 */
    @JavascriptInterface
    fun endCallKeepOverlay() {
        OverlayDebugLog.bridgeIn("endCallKeepOverlay", "")
        try {
            LetteringCallAudioHelper.endCallOnly(service, keepOverlay = true)
            service.notifyWebCallState("ended_keep_overlay")
        } catch (e: Exception) {
            Log.e(TAG, "endCallKeepOverlay failed", e)
        }
    }

    @JavascriptInterface
    fun endCallOnly() {
        OverlayDebugLog.bridgeIn("endCallOnly", "")
        endCallKeepOverlay()
    }

    /** 통화 종료 + 오버레이 닫기. MainActivity·모니터는 종료하지 않음. */
    @JavascriptInterface
    fun endCall() {
        OverlayDebugLog.bridgeIn("endCall", "")
        try {
            if (!VlueInCallController.disconnect(keepOverlay = false)) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    val telecom = service.getSystemService(TelecomManager::class.java)
                    val granted = ContextCompat.checkSelfPermission(
                        service,
                        Manifest.permission.ANSWER_PHONE_CALLS
                    ) == PackageManager.PERMISSION_GRANTED
                    if (granted && telecom != null) {
                        @Suppress("DEPRECATION")
                        telecom.endCall()
                    }
                }
            }
        } catch (e: Exception) {
            Log.e(TAG, "endCall failed", e)
        } finally {
            service.dismissOverlay()
        }
    }

    /**
     * Answer Request — telecom accept + Native Answer Event 하나만 전달.
     * Layout / OverlayState는 Service → Controller 경로에서만 변경.
     */
    @JavascriptInterface
    fun answerCall() {
        OverlayDebugLog.bridgeIn("answerCall", "")
        CompanionPerfTracker.measureJsBridge("answerCall") {
            try {
                if (!LetteringCallAudioHelper.answerCall()) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        val telecom = service.getSystemService(TelecomManager::class.java)
                        val granted = ContextCompat.checkSelfPermission(
                            service,
                            Manifest.permission.ANSWER_PHONE_CALLS
                        ) == PackageManager.PERMISSION_GRANTED
                        if (granted && telecom != null) {
                            telecom.acceptRingingCall()
                        }
                    }
                }
                service.onAnswerRequestedFromWeb()
            } catch (e: Exception) {
                Log.e(TAG, "answerCall failed", e)
            }
        }
    }

    /**
     * Minimize Request — Showcase → MINI_CASE (시스템 전화 UI 노출).
     * fullscreen boolean으로 상태를 강제하지 않는다.
     */
    @JavascriptInterface
    fun revealSystemCallUi() {
        OverlayDebugLog.bridgeIn("revealSystemCallUi", "")
        CompanionPerfTracker.measureJsBridge("revealSystemCallUi") {
            try {
                service.onMinimizeRequestedFromWeb(source = "js.revealSystemCallUi")
            } catch (e: Exception) {
                Log.e(TAG, "revealSystemCallUi failed", e)
            }
        }
    }

    /** Restore Request — MINI_CASE / BIG_PUSH → SHOWCASE/FULLSCREEN (Controller 판단) */
    @JavascriptInterface
    fun restoreShowcaseOverlay() {
        OverlayDebugLog.bridgeIn("restoreShowcaseOverlay", "")
        CompanionPerfTracker.measureJsBridge("restoreShowcaseOverlay") {
            try {
                Log.i(TAG, "restoreShowcaseOverlay invoked")
                VlueBigPushTrace.lifecycle(
                    "JS_RESTORE_REQUEST",
                    "bridge restoreShowcaseOverlay"
                )
                service.onRestoreShowcaseRequestedFromWeb(source = "js.restoreShowcase")
            } catch (e: Exception) {
                Log.e(TAG, "restoreShowcaseOverlay failed", e)
            }
        }
    }

    /**
     * Mini Visibility Request — VISIBLE | EDGE_HIDDEN.
     * OverlayState는 바꾸지 않는다. 좌표는 updateMiniOverlayFrame 담당.
     */
    @JavascriptInterface
    fun setMiniCaseVisibility(value: String) {
        OverlayDebugLog.bridgeIn("setMiniCaseVisibility", value)
        try {
            val vis = when {
                value.equals("EDGE_HIDDEN", ignoreCase = true) ||
                    value == "1" ||
                    value.equals("edge", ignoreCase = true) ->
                    MiniCaseVisibility.EDGE_HIDDEN
                else -> MiniCaseVisibility.VISIBLE
            }
            service.onMiniVisibilityRequestedFromWeb(vis, source = "js.setMiniCaseVisibility")
        } catch (e: Exception) {
            Log.e(TAG, "setMiniCaseVisibility failed", e)
        }
    }

    /**
     * Mini Case 좌표만. OverlayState / MiniCaseVisibility 변경 없음.
     */
    @JavascriptInterface
    fun updateMiniOverlayFrame(x: String, y: String, w: String, h: String) {
        OverlayDebugLog.bridgeIn("updateMiniOverlayFrame", "x=$x y=$y w=$w h=$h")
        try {
            val xi = x.toFloatOrNull()?.toInt() ?: return
            val yi = y.toFloatOrNull()?.toInt() ?: return
            val wi = w.toFloatOrNull()?.toInt() ?: return
            val hi = h.toFloatOrNull()?.toInt() ?: return
            service.updateMiniOverlayFrame(xi, yi, wi, hi)
        } catch (e: Exception) {
            Log.e(TAG, "updateMiniOverlayFrame failed", e)
        }
    }

    /**
     * 발신 탭로고(중앙 로고) 창 위치를 드래그로 이동 — delta(px)만 반영.
     * - absolute 좌표를 모르는 웹에서도 이동 가능하게 delta 방식만 제공한다.
     * - BIG_PUSH + outgoing 단계에서만 적용 (서비스에서 가드).
     */
    @JavascriptInterface
    fun updateOutgoingLogoFrameDelta(dx: String, dy: String) {
        OverlayDebugLog.bridgeIn("updateOutgoingLogoFrameDelta", "dx=$dx dy=$dy")
        try {
            val dxi = dx.toFloatOrNull()?.toInt() ?: return
            val dyi = dy.toFloatOrNull()?.toInt() ?: return
            service.updateOutgoingLogoFrameDelta(dxi, dyi)
        } catch (e: Exception) {
            Log.e(TAG, "updateOutgoingLogoFrameDelta failed", e)
        }
    }

    @JavascriptInterface
    fun getScreenSizeJson(): String {
        val json = try {
            service.getScreenSizeJson()
        } catch (e: Exception) {
            Log.e(TAG, "getScreenSizeJson failed", e)
            """{"w":360,"h":640,"d":1,"sb":0}"""
        }
        OverlayDebugLog.bridgeIn("getScreenSizeJson", "return=$json")
        return json
    }

    @JavascriptInterface
    fun setMicrophoneMute(value: String): Boolean {
        val muted = value == "1" || value.equals("true", ignoreCase = true)
        return LetteringCallAudioHelper.setMicrophoneMute(service, muted)
    }

    @JavascriptInterface
    fun isMicrophoneMute(): String {
        return if (LetteringCallAudioHelper.isMicrophoneMute(service)) "1" else "0"
    }

    @JavascriptInterface
    fun setSpeakerphoneOn(value: String): Boolean {
        val on = value == "1" || value.equals("true", ignoreCase = true)
        return LetteringCallAudioHelper.setSpeakerphoneOn(service, on)
    }

    @JavascriptInterface
    fun isSpeakerphoneOn(): String {
        return if (LetteringCallAudioHelper.isSpeakerphoneOn(service)) "1" else "0"
    }

    @JavascriptInterface
    fun playDtmfTone(digit: String): Boolean {
        return LetteringCallAudioHelper.playDtmfTone(service, digit)
    }

    @JavascriptInterface
    fun stopDtmfTone() {
        LetteringCallAudioHelper.stopDtmfTone()
    }

    /** InCall / 기본 전화앱 역할 상태 */
    @JavascriptInterface
    fun getInCallCapabilityJson(): String {
        return try {
            org.json.JSONObject()
                .put("defaultDialer", DialerRoleHelper.isDefaultDialer(service))
                .put("inCallBound", VlueInCallController.isDefaultDialerBound())
                .put("hasActiveCall", VlueInCallController.hasActiveCall())
                .put("realDtmf", VlueInCallController.isDefaultDialerBound() && VlueInCallController.hasActiveCall())
                .toString()
        } catch (_: Exception) {
            "{}"
        }
    }

    @JavascriptInterface
    fun getDeviceContactsJson(): String {
        return try {
            DeviceContactsReader.readAsJson(service)
        } catch (e: Exception) {
            Log.e(TAG, "getDeviceContactsJson failed", e)
            "[]"
        }
    }

    @JavascriptInterface
    fun expandOutgoingShowcase() {
        OverlayDebugLog.bridgeIn("expandOutgoingShowcase", "")
        service.onOutgoingLogoTapFromWeb()
    }

    @JavascriptInterface
    fun syncMemberPhone(phone: String?) {
        OverlayDebugLog.bridgeIn("syncMemberPhone", phone.orEmpty())
        LetteringPrefs.setMemberPhone(service, phone)
    }

    @JavascriptInterface
    fun openShowcaseSms(toPhone: String?) {
        val to = toPhone?.trim().orEmpty()
        if (to.isEmpty()) return
        ShowcaseSmsComposer.openPrefill(
            service,
            toPhone = to,
            ownerPhone = LetteringPrefs.getMemberPhone(service)
        )
    }

    @JavascriptInterface
    fun blockPhoneNumber(phone: String) {
        val e164 = CardLookupBridge.normalizeKr(phone) ?: return
        BlockedPhoneCache.add(service, e164)
        service.dismissOverlay()
    }

    @JavascriptInterface
    fun setOverlayModal(value: String) {
        OverlayDebugLog.bridgeIn("setOverlayModal", value)
        val open = value == "1" || value.equals("true", ignoreCase = true)
        service.setOverlayModal(open)
    }

    @JavascriptInterface
    fun setLetteringEnabled(value: String) {
        LetteringPrefs.setLetteringEnabled(service, value == "1" || value == "true")
    }

    @JavascriptInterface
    fun requestLetteringPermissions() {
        val intent = Intent(service, MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            putExtra(MainActivity.EXTRA_REQUEST_PERMISSIONS, true)
        }
        service.startActivity(intent)
    }

    @JavascriptInterface
    fun requestDefaultDialerRole() {
        val intent = Intent(service, MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            putExtra(MainActivity.EXTRA_REQUEST_DIALER_ROLE, true)
        }
        service.startActivity(intent)
    }

    @JavascriptInterface
    fun getLetteringPermissionStatusJson(): String {
        return LetteringPermissionHelper.statusJson(service)
    }

    @JavascriptInterface
    fun openAppSettings() {
        val intent = Intent(service, MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            putExtra(MainActivity.EXTRA_OPEN_APP_SETTINGS, true)
        }
        service.startActivity(intent)
    }

    @JavascriptInterface
    fun openVlueCertInfo(json: String) {
        val intent = Intent(service, MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            putExtra(MainActivity.EXTRA_OPEN_CERT, json)
        }
        service.startActivity(intent)
    }

    /**
     * 웹이 인증-only(쇼케이스·DCC 미송출) 수화를 알림 → 중앙 「경로 검증 · 정상」팝업.
     * BigPush/이름바 크롬은 제거.
     */
    @JavascriptInterface
    fun notifyVlueAuthMemberReady(phone: String?) {
        OverlayDebugLog.bridgeIn("notifyVlueAuthMemberReady", phone.orEmpty())
        service.onVlueAuthMemberReadyFromWeb(phone.orEmpty())
    }

    /** 웹 정상 팝업 「확인」→ MiniCase (enterMiniCaseAfterAuthPopupConfirm) */
    @JavascriptInterface
    fun confirmVlueAuthMemberPopup() {
        OverlayDebugLog.bridgeIn("confirmVlueAuthMemberPopup", "")
        service.onAuthMemberPopupConfirmFromWeb()
    }

    /** 통화 오버레이 DCC 하단 320x50 띠배너. 앱 미리보기와 같은 AdView 를 창 안에 붙인다. */
    @JavascriptInterface
    fun showBannerAd(slotKey: String?, rectJson: String?): String {
        service.showOverlayBannerAd(slotKey, rectJson)
        return """{"ok":true,"accepted":true}"""
    }

    @JavascriptInterface
    fun hideBannerAd(slotKey: String?) {
        service.hideOverlayBannerAd(slotKey)
    }

    /** DCC 「연락처 저장」→ 시스템 새 연락처 추가 */
    @JavascriptInterface
    fun saveContactProfile(json: String?) {
        OverlayDebugLog.bridgeIn("saveContactProfile", json.orEmpty().take(120))
        android.os.Handler(android.os.Looper.getMainLooper()).post {
            ContactInsertHelper.openInsert(service, json)
        }
    }

    @JavascriptInterface
    fun saveContact(vcf: String?, filename: String?) {
        OverlayDebugLog.bridgeIn("saveContact", filename.orEmpty())
        android.os.Handler(android.os.Looper.getMainLooper()).post {
            ContactInsertHelper.shareVcf(service, vcf, filename)
        }
    }

    /**
     * 웹 → 시스템 클립보드 직접 복사 (Android OS ClipboardManager 호출).
     */
    @JavascriptInterface
    fun copyToClipboard(text: String?): String {
        val value = text.orEmpty()
        if (value.isEmpty()) return "0"
        return try {
            val cm = service.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
            android.os.Handler(android.os.Looper.getMainLooper()).post {
                try {
                    cm?.setPrimaryClip(ClipData.newPlainText("vlue", value))
                } catch (e: Exception) {
                    Log.w("LetteringJsBridge", "copyToClipboard on mainHandler failed", e)
                }
            }
            cm?.setPrimaryClip(ClipData.newPlainText("vlue", value))
            "1"
        } catch (e: Exception) {
            Log.w("LetteringJsBridge", "copyToClipboard failed", e)
            "0"
        }
    }

    @JavascriptInterface
    fun copyText(text: String?): String {
        return copyToClipboard(text)
    }

    companion object {
        const val INTERFACE_NAME = "Android"
        private const val TAG = "LetteringJsBridge"

        fun attach(webView: WebView, service: CallOverlayService) {
            webView.addJavascriptInterface(LetteringJavascriptBridge(service), INTERFACE_NAME)
            val bridgeJs = """
                window.VlueLettering = window.VlueLettering || {};
                window.VlueLettering.dismissOverlay = function(){ Android.dismissOverlay(); };
                window.VlueLettering.logBigPushTrace = function(s,d){ try{ Android.logBigPushTrace(String(s||''), String(d||'')); }catch(e){} };
                window.Android = window.Android || Android;
                window.Android.logBigPushTrace = window.VlueLettering.logBigPushTrace;
                window.Android.copyToClipboard = function(t){ try { return Android.copyToClipboard(String(t||'')); }catch(e){ return '0'; } };
                window.Android.copyText = window.Android.copyToClipboard;
                window.VlueLettering.endCall = function(){ Android.endCall(); };
                window.VlueLettering.endCallKeepOverlay = function(){ Android.endCallKeepOverlay(); };
                window.VlueLettering.endCallOnly = function(){ Android.endCallOnly(); };
                window.VlueLettering.answerCall = function(){ Android.answerCall(); };
                window.VlueLettering.revealSystemCallUi = function(){ Android.revealSystemCallUi(); };
                window.VlueLettering.restoreShowcaseOverlay = function(){ Android.restoreShowcaseOverlay(); };
                window.VlueLettering.setMiniCaseVisibility = function(v){ Android.setMiniCaseVisibility(String(v||'VISIBLE')); };
                window.VlueLettering.updateMiniOverlayFrame = function(x,y,w,h){ Android.updateMiniOverlayFrame(String(x),String(y),String(w),String(h)); };
                window.VlueLettering.updateOutgoingLogoFrameDelta = function(dx,dy){ try{ Android.updateOutgoingLogoFrameDelta(String(dx||'0'), String(dy||'0')); }catch(e){} };
                window.VlueLettering.getScreenSizeJson = function(){ return Android.getScreenSizeJson(); };
                window.VlueLettering.setMicrophoneMute = function(v){ return Android.setMicrophoneMute(String(v)); };
                window.VlueLettering.isMicrophoneMute = function(){ return Android.isMicrophoneMute(); };
                window.VlueLettering.setSpeakerphoneOn = function(v){ return Android.setSpeakerphoneOn(String(v)); };
                window.VlueLettering.isSpeakerphoneOn = function(){ return Android.isSpeakerphoneOn(); };
                window.VlueLettering.playDtmfTone = function(d){ return Android.playDtmfTone(String(d)); };
                window.VlueLettering.stopDtmfTone = function(){ Android.stopDtmfTone(); };
                window.VlueLettering.getInCallCapabilityJson = function(){ return Android.getInCallCapabilityJson(); };
                window.VlueLettering.requestDefaultDialerRole = function(){ Android.requestDefaultDialerRole(); };
                window.VlueLettering.getDeviceContactsJson = function(){ return Android.getDeviceContactsJson(); };
                window.VlueLettering.syncMemberPhone = function(p){ Android.syncMemberPhone(String(p||'')); };
                window.VlueLettering.openShowcaseSms = function(p){ Android.openShowcaseSms(String(p||'')); };
                window.VlueLettering.expandOutgoingShowcase = function(){ try{ Android.expandOutgoingShowcase(); }catch(e){} };
                window.Android.expandOutgoingShowcase = window.VlueLettering.expandOutgoingShowcase;
                window.VlueLettering.blockPhoneNumber = function(p){ Android.blockPhoneNumber(p); };
                window.VlueLettering.setLetteringEnabled = function(v){ Android.setLetteringEnabled(v ? '1' : '0'); };
                window.VlueLettering.requestLetteringPermissions = function(){ Android.requestLetteringPermissions(); };
                window.VlueLettering.getLetteringPermissionStatusJson = function(){ return Android.getLetteringPermissionStatusJson(); };
                window.VlueLettering.openCertInfo = function(msg){ Android.openVlueCertInfo(JSON.stringify(msg||{})); };
                window.VlueLettering.notifyVlueAuthMemberReady = function(p){ try{ Android.notifyVlueAuthMemberReady(String(p||'')); }catch(e){} };
                window.Android.notifyVlueAuthMemberReady = window.VlueLettering.notifyVlueAuthMemberReady;
                window.VlueLettering.confirmVlueAuthMemberPopup = function(){ try{ Android.confirmVlueAuthMemberPopup(); }catch(e){} };
                window.Android.confirmVlueAuthMemberPopup = window.VlueLettering.confirmVlueAuthMemberPopup;
                window.VlueLettering.showBannerAd = function(slot,rect){ try{ return Android.showBannerAd(String(slot||''), String(rect||'{}')); }catch(e){ return '{"ok":false}'; } };
                window.Android.showBannerAd = window.VlueLettering.showBannerAd;
                window.VlueLettering.hideBannerAd = function(slot){ try{ Android.hideBannerAd(String(slot||'')); }catch(e){} };
                window.Android.hideBannerAd = window.VlueLettering.hideBannerAd;
                window.VlueLettering.saveContactProfile = function(j){ try{ Android.saveContactProfile(String(j||'{}')); }catch(e){} };
                window.Android.saveContactProfile = window.VlueLettering.saveContactProfile;
                window.VlueLettering.saveContact = function(v,f){ try{ Android.saveContact(String(v||''), String(f||'')); }catch(e){} };
                window.Android.saveContact = window.VlueLettering.saveContact;
                window.VlueLettering.onNativeCallState = window.VlueLettering.onNativeCallState || function(){};
                window.VlueLettering.logJsError = function(detail){ try{ Android.logJsError(String(detail||'')); }catch(e){} };
                window.Android.logJsError = window.VlueLettering.logJsError;
                try { delete window.VlueLettering.setOverlayFullscreen; } catch (e) {}
            """.trimIndent()
            webView.evaluateJavascript(bridgeJs, null)
        }
    }
}
