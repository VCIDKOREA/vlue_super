package kr.vlue.calloverlay.quick

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.provider.Settings
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.view.animation.OvershootInterpolator
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.TextView
import kr.vlue.calloverlay.MainActivity
import kr.vlue.calloverlay.R
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin

/**
 * XRecorder 형 바탕화면 플로팅.
 * - 접힘: 파란 VLUE 로고, 반투명, 가장자리에 살짝 끼움
 * - 펼침: 100% 노출 + 딤 + 안쪽(좌/우)으로 4개 원형 방사 / X·딤 탭 시 반투명 복귀
 */
object VlueQuickBubbleOverlay {
    const val ACTION_HOME = "home"
    const val ACTION_DCC = "dcc"
    const val ACTION_FAMILY = "family"
    const val ACTION_PATCH = "safety_patch"
    const val ACTION_TODAY = ACTION_PATCH
    const val EXTRA_QUICK_ACTION = "vlue_quick_action"

    private const val BRAND_BLUE = 0xFF2563EB.toInt()
    private const val BUBBLE_DP = 40
    private const val ACTION_DP = 44
    /** Chord at 60° ≈ radius — keep > action size so 12/10/8/6 never overlap */
    private const val FAN_RADIUS_DP = 86
    private const val FAN_EDGE_INSET_DP = 16
    private const val HIDE_DP = 14
    private const val IDLE_ALPHA = 0.58f
    private const val DIM_COLOR = 0x66000000

    private var windowManager: WindowManager? = null
    @Volatile
    private var root: FrameLayout? = null
    private var dimView: View? = null
    private var fanHost: FrameLayout? = null
    private var params: WindowManager.LayoutParams? = null
    private var bubbleView: FrameLayout? = null
    private var bubbleIcon: ImageView? = null
    private var bubbleClose: TextView? = null
    private var actionViews: List<View> = emptyList()
    @Volatile
    private var expanded = false
    private var dockRight = true
    private var dockY = 0

    private var touchSlop = 12
    private var downRawX = 0f
    private var downRawY = 0f
    private var startX = 0
    private var startY = 0
    private var moved = false

    fun isAttached(): Boolean = root != null

    fun show(context: Context) {
        val app = context.applicationContext
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(app)) return
        app.mainExecutorOrHandler().execute { ensureAttached(app) }
    }

    fun hide(context: Context) {
        context.applicationContext.mainExecutorOrHandler().execute { detach() }
    }

    fun collapse(context: Context) {
        context.applicationContext.mainExecutorOrHandler().execute {
            setExpanded(context.applicationContext, false)
        }
    }

    /** 가로/세로 회전 후 가장자리 좌표를 다시 잡아 화면 밖으로 사라지지 않게 한다. */
    fun relayoutAfterDisplayChange(context: Context) {
        val app = context.applicationContext
        app.mainExecutorOrHandler().execute {
            if (root == null || params == null) return@execute
            val lp = params ?: return@execute
            val bubble = dp(app, BUBBLE_DP)
            if (expanded) {
                setExpanded(app, false)
            } else {
                restoreIdleWindow(app, lp, bubble)
            }
        }
    }

    private fun ensureAttached(app: Context) {
        if (root != null) return
        val wm = app.getSystemService(Context.WINDOW_SERVICE) as WindowManager
        windowManager = wm
        touchSlop = TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP, 8f, app.resources.displayMetrics
        ).toInt()

        val container = FrameLayout(app)
        val dim = View(app).apply {
            setBackgroundColor(DIM_COLOR)
            visibility = View.GONE
            isClickable = true
            setOnClickListener { setExpanded(app, false) }
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        }
        val fan = FrameLayout(app).apply {
            clipChildren = false
            clipToPadding = false
            layoutParams = FrameLayout.LayoutParams(
                dp(app, BUBBLE_DP),
                dp(app, BUBBLE_DP)
            )
        }
        val bubble = buildBubble(app)
        val actions = buildActionButtons(app)
        actions.forEach {
            it.visibility = View.GONE
            it.alpha = 0f
            it.scaleX = 0.15f
            it.scaleY = 0.15f
            fan.addView(it)
        }
        fan.addView(bubble)
        container.addView(dim)
        container.addView(fan)
        container.clipChildren = false

        dimView = dim
        fanHost = fan
        bubbleView = bubble
        actionViews = actions

        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }
        val bubblePx = dp(app, BUBBLE_DP)
        val lp = WindowManager.LayoutParams(
            bubblePx,
            bubblePx,
            type,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS or
                WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
            PixelFormat.TRANSLUCENT
        )
        lp.gravity = Gravity.TOP or Gravity.START
        val dm = app.resources.displayMetrics
        dockRight = true
        lp.x = dm.widthPixels - bubblePx + dp(app, HIDE_DP)
        dockY = (dm.heightPixels * 0.58f).toInt()
        lp.y = dockY
        params = lp
        applyCollapsedChrome()
        try {
            wm.addView(container, lp)
            root = container
            bindBubbleTouch(app, bubble)
        } catch (_: Exception) {
            root = null
            dimView = null
            fanHost = null
            bubbleView = null
            actionViews = emptyList()
        }
    }

    private fun detach() {
        val c = root ?: return
        try {
            windowManager?.removeViewImmediate(c)
        } catch (_: Exception) {
        }
        root = null
        dimView = null
        fanHost = null
        bubbleView = null
        bubbleIcon = null
        bubbleClose = null
        actionViews = emptyList()
        params = null
        expanded = false
        windowManager = null
    }

    private fun buildBubble(app: Context): FrameLayout {
        val size = dp(app, BUBBLE_DP)
        val wrap = FrameLayout(app)
        wrap.layoutParams = FrameLayout.LayoutParams(size, size)
        wrap.background = circle(BRAND_BLUE)
        wrap.elevation = dp(app, 4).toFloat()
        wrap.isClickable = true

        val icon = ImageView(app)
        icon.layoutParams = FrameLayout.LayoutParams(
            dp(app, 20), dp(app, 20), Gravity.CENTER
        )
        icon.setImageResource(R.drawable.ic_vlue_quick_mark)
        icon.scaleType = ImageView.ScaleType.FIT_CENTER
        bubbleIcon = icon

        val close = TextView(app)
        close.layoutParams = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        )
        close.gravity = Gravity.CENTER
        close.text = "✕"
        close.setTextColor(Color.WHITE)
        close.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
        close.typeface = Typeface.DEFAULT_BOLD
        close.visibility = View.GONE
        // X is only a visual; parent touch toggles collapse (avoid double handlers)
        bubbleClose = close

        wrap.addView(icon)
        wrap.addView(close)
        return wrap
    }

    private fun buildActionButtons(app: Context): List<View> {
        val specs = listOf(
            ACTION_HOME to R.drawable.ic_quick_home,
            ACTION_DCC to R.drawable.ic_quick_dcc,
            ACTION_FAMILY to R.drawable.ic_quick_family,
            ACTION_PATCH to R.drawable.ic_quick_patch
        )
        val size = dp(app, ACTION_DP)
        val icon = dp(app, 22)
        return specs.map { (action, resId) ->
            val btn = FrameLayout(app)
            btn.layoutParams = FrameLayout.LayoutParams(size, size)
            btn.background = whiteCircle()
            btn.elevation = dp(app, 6).toFloat()
            btn.tag = action
            val iv = ImageView(app)
            iv.layoutParams = FrameLayout.LayoutParams(icon, icon, Gravity.CENTER)
            iv.setImageResource(resId)
            iv.scaleType = ImageView.ScaleType.FIT_CENTER
            btn.addView(iv)
            btn.setOnClickListener {
                setExpanded(app, false)
                launchQuickAction(app, action)
            }
            btn
        }
    }

    private fun whiteCircle(): GradientDrawable {
        val d = GradientDrawable()
        d.shape = GradientDrawable.OVAL
        d.setColor(Color.WHITE)
        return d
    }

    private fun bindBubbleTouch(app: Context, bubble: View) {
        bubble.setOnTouchListener { _, ev ->
            val lp = params ?: return@setOnTouchListener false
            when (ev.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    downRawX = ev.rawX
                    downRawY = ev.rawY
                    startX = if (expanded) 0 else lp.x
                    startY = if (expanded) dockY else lp.y
                    moved = false
                    if (!expanded) bubbleView?.alpha = 1f
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = abs(ev.rawX - downRawX)
                    val dy = abs(ev.rawY - downRawY)
                    if (dx > touchSlop || dy > touchSlop) {
                        moved = true
                    }
                    // Expanded: no drag — only tap closes (prevents accidental vanish)
                    if (expanded) return@setOnTouchListener true
                    if (moved) {
                        lp.x = (startX + (ev.rawX - downRawX)).toInt()
                        lp.y = (startY + (ev.rawY - downRawY)).toInt().coerceAtLeast(0)
                        dockY = lp.y
                        try {
                            windowManager?.updateViewLayout(root, lp)
                        } catch (_: Exception) {
                        }
                    }
                    true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    if (expanded) {
                        if (!moved) setExpanded(app, false)
                        return@setOnTouchListener true
                    }
                    if (!moved) {
                        setExpanded(app, true)
                    } else {
                        snapIdle(app)
                    }
                    true
                }
                else -> false
            }
        }
    }

    private fun snapIdle(app: Context) {
        val lp = params ?: return
        val dm = app.resources.displayMetrics
        val bubble = dp(app, BUBBLE_DP)
        val hide = dp(app, HIDE_DP)
        // Use finger/window mid only when not fullscreen
        val mid = if (lp.width == WindowManager.LayoutParams.MATCH_PARENT) {
            if (dockRight) dm.widthPixels else 0
        } else {
            lp.x + bubble / 2
        }
        dockRight = mid >= dm.widthPixels / 2
        restoreIdleWindow(app, lp, bubble, hide)
    }

    /** Collapse fan → small translucent edge bubble (must stay visible) */
    private fun restoreIdleWindow(
        app: Context,
        lp: WindowManager.LayoutParams,
        bubble: Int = dp(app, BUBBLE_DP),
        hide: Int = dp(app, HIDE_DP)
    ) {
        val dm = app.resources.displayMetrics
        expanded = false
        hideFanInstant()
        dimView?.animate()?.cancel()
        dimView?.visibility = View.GONE
        dimView?.alpha = 1f

        // Critical: shrink fanHost back to bubble-only so it fits the small window
        resetFanToBubbleOnly(app)

        lp.width = bubble
        lp.height = bubble
        lp.x = if (dockRight) dm.widthPixels - bubble + hide else -hide
        dockY = dockY.coerceIn(dp(app, 48), dm.heightPixels - bubble - dp(app, 64))
        lp.y = dockY
        applyCollapsedChrome()
        try {
            windowManager?.updateViewLayout(root, lp)
        } catch (_: Exception) {
        }
        // Ensure logo paint after layout
        root?.post {
            applyCollapsedChrome()
            bubbleView?.invalidate()
        }
    }

    private fun hideFanInstant() {
        actionViews.forEach { v ->
            v.animate().cancel()
            v.visibility = View.GONE
            v.alpha = 0f
            v.scaleX = 0.15f
            v.scaleY = 0.15f
            (v.layoutParams as? FrameLayout.LayoutParams)?.let { p ->
                p.leftMargin = 0
                p.topMargin = 0
                v.layoutParams = p
            }
        }
    }

    private fun resetFanToBubbleOnly(app: Context) {
        val bubble = dp(app, BUBBLE_DP)
        (bubbleView?.layoutParams as? FrameLayout.LayoutParams)?.let { p ->
            p.width = bubble
            p.height = bubble
            p.leftMargin = 0
            p.topMargin = 0
            p.gravity = Gravity.TOP or Gravity.START
            bubbleView?.layoutParams = p
        }
        (fanHost?.layoutParams as? FrameLayout.LayoutParams)?.let { p ->
            p.width = bubble
            p.height = bubble
            p.gravity = Gravity.TOP or Gravity.START
            p.leftMargin = 0
            p.topMargin = 0
            p.rightMargin = 0
            p.bottomMargin = 0
            fanHost?.layoutParams = p
        }
        fanHost?.minimumWidth = 0
        fanHost?.minimumHeight = 0
        root?.requestLayout()
    }

    private fun applyCollapsedChrome() {
        if (expanded) {
            bubbleView?.alpha = 1f
            bubbleIcon?.visibility = View.GONE
            bubbleClose?.visibility = View.VISIBLE
            bubbleView?.background = circle(0xCC0F172A.toInt())
        } else {
            bubbleView?.alpha = IDLE_ALPHA
            bubbleIcon?.visibility = View.VISIBLE
            bubbleClose?.visibility = View.GONE
            bubbleView?.background = circle(BRAND_BLUE)
        }
    }

    private fun setExpanded(app: Context, on: Boolean) {
        if (expanded == on) return
        val lp = params ?: return
        val bubble = dp(app, BUBBLE_DP)
        if (on) {
            expanded = true
            // Remember vertical dock from current idle window if still small
            if (lp.height != WindowManager.LayoutParams.MATCH_PARENT) {
                dockY = lp.y
                val mid = lp.x + bubble / 2
                dockRight = mid >= app.resources.displayMetrics.widthPixels / 2
            }
            lp.width = WindowManager.LayoutParams.MATCH_PARENT
            lp.height = WindowManager.LayoutParams.MATCH_PARENT
            lp.x = 0
            lp.y = 0
            dimView?.visibility = View.VISIBLE
            dimView?.alpha = 0f
            dimView?.animate()?.alpha(1f)?.setDuration(160)?.start()
            layoutFan(app)
            try {
                windowManager?.updateViewLayout(root, lp)
            } catch (_: Exception) {
            }
            applyCollapsedChrome()
            actionViews.forEachIndexed { i, v ->
                v.visibility = View.VISIBLE
                v.animate()
                    .alpha(1f)
                    .scaleX(1f)
                    .scaleY(1f)
                    .setStartDelay((i * 28).toLong())
                    .setDuration(220)
                    .setInterpolator(OvershootInterpolator(1.1f))
                    .start()
            }
        } else {
            restoreIdleWindow(app, lp, bubble)
        }
    }

    /**
     * Close (X) on the docked edge (vertically centered).
     * Right: 12·10·8·6 o'clock (open left). Left: 12·2·4·6 (open right).
     */
    private fun layoutFan(app: Context) {
        val bubble = dp(app, BUBBLE_DP)
        val action = dp(app, ACTION_DP)
        val radius = dp(app, FAN_RADIUS_DP)
        val inset = dp(app, FAN_EDGE_INSET_DP)
        val pad = dp(app, 10)
        val dm = app.resources.displayMetrics

        // Room for X on the wall side + full semicircle (up / inward / down)
        val fanW = pad + bubble + radius + action / 2 + pad
        val fanH = pad + (radius + action / 2) * 2 + pad

        val hostLp = (fanHost?.layoutParams as? FrameLayout.LayoutParams)
            ?: FrameLayout.LayoutParams(fanW, fanH)
        hostLp.width = fanW
        hostLp.height = fanH

        // Keep X near previous idle Y
        val preferTop = (dockY + bubble / 2 - fanH / 2)
            .coerceIn(dp(app, 56), dm.heightPixels - fanH - dp(app, 48))
        if (dockRight) {
            hostLp.gravity = Gravity.TOP or Gravity.END
            hostLp.rightMargin = inset
            hostLp.leftMargin = 0
            hostLp.topMargin = preferTop
            hostLp.bottomMargin = 0
        } else {
            hostLp.gravity = Gravity.TOP or Gravity.START
            hostLp.leftMargin = inset
            hostLp.rightMargin = 0
            hostLp.topMargin = preferTop
            hostLp.bottomMargin = 0
        }
        fanHost?.layoutParams = hostLp
        fanHost?.clipChildren = false
        fanHost?.clipToPadding = false

        // X on the outer edge, vertically centered (so 12 and 6 both fit)
        val bx = if (dockRight) fanW - bubble - pad / 2 else pad / 2
        val by = (fanH - bubble) / 2
        (bubbleView?.layoutParams as? FrameLayout.LayoutParams)?.let { p ->
            p.width = bubble
            p.height = bubble
            p.leftMargin = bx
            p.topMargin = by
            p.gravity = Gravity.TOP or Gravity.START
            bubbleView?.layoutParams = p
        }

        // Clock hours → standard math degrees (0°=3 o'clock, CCW, Y-up)
        val hours = if (dockRight) {
            listOf(12, 10, 8, 6)
        } else {
            listOf(12, 2, 4, 6)
        }
        val cx = bx + bubble / 2f
        val cy = by + bubble / 2f
        val half = action / 2f
        val r = radius.toFloat()
        actionViews.forEachIndexed { i, v ->
            val hour = hours.getOrElse(i) { 12 }
            var deg = 90.0 - hour * 30.0
            deg = ((deg % 360.0) + 360.0) % 360.0
            val rad = Math.toRadians(deg)
            // Android Y-down: negate sin so 12 o'clock goes up
            val ax = (cx + cos(rad).toFloat() * r - half)
                .toInt()
                .coerceIn(0, fanW - action)
            val ay = (cy - sin(rad).toFloat() * r - half)
                .toInt()
                .coerceIn(0, fanH - action)
            val alp = (v.layoutParams as? FrameLayout.LayoutParams)
                ?: FrameLayout.LayoutParams(action, action)
            alp.width = action
            alp.height = action
            alp.leftMargin = ax
            alp.topMargin = ay
            alp.gravity = Gravity.TOP or Gravity.START
            v.layoutParams = alp
        }
        fanHost?.requestLayout()
    }

    private fun launchQuickAction(app: Context, action: String) {
        val intent = Intent(app, MainActivity::class.java).apply {
            addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP or
                    Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
            )
            putExtra(EXTRA_QUICK_ACTION, action)
            putExtra("vlue_open_from_notification", true)
        }
        try {
            app.startActivity(intent)
        } catch (_: Exception) {
        }
    }

    private fun circle(color: Int): GradientDrawable {
        val d = GradientDrawable()
        d.shape = GradientDrawable.OVAL
        d.setColor(color)
        return d
    }

    private fun dp(ctx: Context, v: Int): Int =
        TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            v.toFloat(),
            ctx.resources.displayMetrics
        ).toInt()

    private fun Context.mainExecutorOrHandler() =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) mainExecutor
        else java.util.concurrent.Executor { r -> android.os.Handler(mainLooper).post(r) }
}
