package kr.vlue.calloverlay

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.IBinder
import android.telephony.TelephonyCallback
import android.telephony.TelephonyManager
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import java.util.concurrent.Executor

/**
 * 레터링 ON 동안 TelephonyCallback 으로 통화 상태를 감시.
 * 매니페스트 PHONE_STATE 리시버가 OEM 에서 누락될 때 보완한다.
 */
class LetteringCallMonitorService : Service() {
    private var telephonyManager: TelephonyManager? = null
    private var callback: TelephonyCallback? = null
    @Suppress("DEPRECATION")
    private var legacyListener: android.telephony.PhoneStateListener? = null
    private var lastState: Int = TelephonyManager.CALL_STATE_IDLE

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        VlueBigPushTrace.bind(this)
        createChannel()
        if (!VlueForegroundHelper.start(this, NOTIFICATION_ID, buildNotification())) {
            Log.e(TAG, "foreground start denied — stop without killing the process")
            stopSelf()
            return
        }
        running = true
        registerCallCallback()
        Log.i(TAG, "monitor started lettering=${LetteringPrefs.isLetteringEnabled(this)}")
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (!running || !LetteringPrefs.isLetteringEnabled(this)) {
            stopSelf()
            return START_NOT_STICKY
        }
        /* 콜백이 없으면(권한 뒤늦게 허용·프로세스 재생성) 매 start 마다 재등록 */
        if (callback == null && legacyListener == null) registerCallCallback()
        return START_STICKY
    }

    override fun onDestroy() {
        running = false
        unregisterCallCallback()
        super.onDestroy()
    }

    /**
     * 최근 앱에서 스와이프 제거 시 일부 OEM 이 FGS 를 함께 죽인다 — 통화 감지가 끊기면
     * 수신 BigPush 가 나오지 않으므로 즉시 재기동한다.
     */
    override fun onTaskRemoved(rootIntent: Intent?) {
        super.onTaskRemoved(rootIntent)
        Log.w(TAG, "onTaskRemoved — re-arm monitor")
        syncWithPrefs(this)
    }

    private fun registerCallCallback() {
        if (ContextCompat.checkSelfPermission(this, android.Manifest.permission.READ_PHONE_STATE)
            != PackageManager.PERMISSION_GRANTED
        ) {
            Log.w(TAG, "READ_PHONE_STATE missing — monitor idle")
            LetteringPrefs.setLastOverlayError(this, "READ_PHONE_STATE missing")
            return
        }
        try {
            val tm = getSystemService(TelephonyManager::class.java) ?: return
            telephonyManager = tm
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val executor: Executor = mainExecutor
                val cb = object : TelephonyCallback(), TelephonyCallback.CallStateListener {
                    override fun onCallStateChanged(state: Int) {
                        handleState(state)
                    }
                }
                callback = cb
                tm.registerTelephonyCallback(executor, cb)
                Log.i(TAG, "TelephonyCallback registered")
            } else {
                @Suppress("DEPRECATION")
                val listener = object : android.telephony.PhoneStateListener() {
                    @Deprecated("Deprecated in Java")
                    override fun onCallStateChanged(state: Int, phoneNumber: String?) {
                        handleState(state)
                    }
                }
                legacyListener = listener
                @Suppress("DEPRECATION")
                tm.listen(listener, android.telephony.PhoneStateListener.LISTEN_CALL_STATE)
                Log.i(TAG, "PhoneStateListener registered")
            }
        } catch (e: Exception) {
            Log.e(TAG, "register call listener failed", e)
            LetteringPrefs.setLastOverlayError(this, "register:${e.message}")
        }
    }

    private fun unregisterCallCallback() {
        try {
            val tm = telephonyManager
            if (tm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val cb = callback
                if (cb != null) tm.unregisterTelephonyCallback(cb)
            } else if (tm != null && legacyListener != null) {
                @Suppress("DEPRECATION")
                tm.listen(legacyListener, android.telephony.PhoneStateListener.LISTEN_NONE)
            }
        } catch (_: Exception) {
        }
        callback = null
        legacyListener = null
        telephonyManager = null
    }

    private fun handleState(state: Int) {
        /* IDLE 정리는 게이트 밖 — 오버레이 잔류 방지 */
        if (state == TelephonyManager.CALL_STATE_IDLE) {
            Log.i(TAG, "callState=IDLE prev=$lastState → onCallEnded (ungated)")
            LetteringCallCoordinator.onCallEnded(this)
            lastState = state
            return
        }
        if (!LetteringAuthGate.canRunCallOverlay(this)) {
            if (state == TelephonyManager.CALL_STATE_RINGING) {
                VlueBigPushTrace.skip(2, "auth_gate=${LetteringAuthGate.denyReason(this)}")
            }
            return
        }
        if (!LetteringPrefs.isLetteringEnabled(this)) {
            if (state == TelephonyManager.CALL_STATE_RINGING) {
                VlueBigPushTrace.skip(2, "lettering_enabled=false")
            }
            return
        }
        Log.i(TAG, "callState=$state prev=$lastState")
        when (state) {
            TelephonyManager.CALL_STATE_RINGING -> {
                VlueBigPushTrace.beginIncoming(this, null, source = "LetteringCallMonitorService")
                VlueBigPushTrace.step(
                    2,
                    "LetteringCallMonitorService received",
                    "state=RINGING prev=$lastState number=null(TelephonyCallback has no number)"
                )
                if (CallOverlayService.isOverlayAttached()) {
                    /* PHONE_STATE 가 070 등 실번호를 이미 넣었으면 unknown 으로 덮지 않음 */
                    Log.i(TAG, "RINGING — overlay attached, skip unknown onRinging")
                } else {
                    /*
                     * 서비스만 살아 있고 창이 없는 stale 상태(isRunning=true)도 여기로 온다.
                     * 반드시 BigPush 를 다시 기동한다 — 수신 100% 송출 보장.
                     */
                    LetteringCallCoordinator.onRinging(this, null, outgoing = false)
                }
            }
            TelephonyManager.CALL_STATE_OFFHOOK -> {
                VlueBigPushTrace.step(
                    2,
                    "LetteringCallMonitorService received",
                    "state=OFFHOOK prev=$lastState"
                )
                if (lastState == TelephonyManager.CALL_STATE_RINGING) {
                    /* 수신 Answer → Showcase / 안심 팝업 */
                    CallOverlayService.notifyConnected(applicationContext)
                } else if (CallOverlayService.shouldConnectOnOffhook()) {
                    /*
                     * Monitor 가 RINGING 을 놓친 경우(늦게 기동·콜백 누락)에도
                     * 수신 BigPush 가 떠 있으면 수화 전환을 놓치지 않는다.
                     * LetteringCallReceiver OFFHOOK 와 동일 게이트.
                     */
                    CallOverlayService.notifyConnected(applicationContext)
                } else if (CallOverlayService.isRunning()) {
                    /* 발신 다이얼 중 — NEW_OUTGOING_CALL 로 이미 기동됨 */
                    Log.i(TAG, "OFFHOOK outgoing dialing — overlay running, skip connect")
                } else {
                    LetteringCallCoordinator.onRinging(this, null, outgoing = true)
                }
            }
        }
        lastState = state
    }

    private fun createChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val channel = NotificationChannel(
            CHANNEL_ID,
            getString(R.string.lettering_channel_name),
            NotificationManager.IMPORTANCE_LOW
        )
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
            .setContentTitle("VLUÉ 레터링 통화 감지 중")
            .setContentText("수신·발신 시 쇼케이스를 표시합니다")
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentIntent(pending)
            .setOngoing(true)
            .build()
    }

    companion object {
        private const val TAG = "LetteringCallMonitor"
        private const val CHANNEL_ID = "vlue_lettering_monitor"
        private const val NOTIFICATION_ID = 41002

        @Volatile
        var running: Boolean = false
            private set

        fun isRunning(): Boolean = running

        fun syncWithPrefs(context: Context) {
            val app = context.applicationContext
            val intent = Intent(app, LetteringCallMonitorService::class.java)
            try {
                /* 인증+레터링 ON 일 때만 통화 감지 FGS — 미가입/미인증은 완전 비활성 */
                if (LetteringAuthGate.canRunCallOverlay(app) && LetteringPrefs.isLetteringEnabled(app)) {
                    ContextCompat.startForegroundService(app, intent)
                } else {
                    app.stopService(intent)
                }
            } catch (e: Exception) {
                Log.e(TAG, "syncWithPrefs failed", e)
                LetteringPrefs.setLastOverlayError(app, "monitor:${e.message}")
            }
        }
    }
}
