package pro.periscop.child

import android.media.session.MediaController
import android.media.session.MediaSession
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.SystemClock
import android.service.notification.NotificationListenerService
import android.util.Log
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

/** Использует системный допуск к MediaSession. Уведомления не обрабатывает. */
class MediaPauseListener : NotificationListenerService() {
    private val executor = Executors.newSingleThreadScheduledExecutor()
    private var polling: ScheduledFuture<*>? = null
    @Volatile private var connection: Any? = null

    override fun onListenerConnected() {
        if (executor.isShutdown) return
        stopPolling()
        val connected = Any()
        connection = connected
        val pauseRequestedAt = mutableMapOf<MediaSession.Token, Long>()
        polling = executor.scheduleWithFixedDelay({
            try {
                pauseBlockedPlayback(connected, pauseRequestedAt)
            } catch (_: SecurityException) {
                // Допуск можно отозвать между проверкой и вызовом системного сервиса.
            } catch (error: RuntimeException) {
                Log.d(TAG, "Media session unavailable: ${error.javaClass.simpleName}")
            }
        }, 0, 1, TimeUnit.SECONDS)
    }

    override fun onListenerDisconnected() = stopPolling()

    override fun onDestroy() {
        stopPolling()
        executor.shutdownNow()
        super.onDestroy()
    }

    private fun stopPolling() {
        connection = null
        polling?.cancel(false)
        polling = null
    }

    private fun canEnforce(connected: Any, deviceToken: String): Boolean =
        connection === connected && PeriscopAccessibilityService.isConnected() &&
            !NativeCreds.isUnlinked(this) &&
            deviceToken == NativeCreds.getToken(this) &&
            MediaPauseAccess.isGranted(this)

    private fun pauseBlockedPlayback(connected: Any, pauseRequestedAt: MutableMap<MediaSession.Token, Long>) {
        val deviceToken = NativeCreds.getToken(this)?.takeIf { it.isNotEmpty() } ?: return
        if (!canEnforce(connected, deviceToken)) return
        if (BlockManager.blockScreen(this, YOUTUBE_PACKAGE) == null) {
            pauseRequestedAt.clear()
            return
        }
        val sessions = getSystemService(MediaSessionManager::class.java)
            ?.getActiveSessions(MediaPauseAccess.component(this)).orEmpty()
            .filter { it.packageName == YOUTUBE_PACKAGE }
        pauseRequestedAt.keys.retainAll(sessions.map { it.sessionToken }.toSet())
        for (session in sessions) {
            val state = session.playbackState ?: continue
            if (state.state != PlaybackState.STATE_PLAYING) {
                pauseRequestedAt.remove(session.sessionToken)
                continue
            }
            val now = SystemClock.elapsedRealtime()
            if (pauseRequestedAt[session.sessionToken]?.let { now - it < PAUSE_RETRY_MS } == true) continue
            val local = session.playbackInfo?.playbackType == MediaController.PlaybackInfo.PLAYBACK_TYPE_LOCAL
            val blocked = BlockManager.blockScreen(this, session.packageName) != null
            if (!shouldPauseMedia(session.packageName, blocked, local, state.state, state.actions)) continue
            if (!canEnforce(connected, deviceToken)) return
            pauseRequestedAt[session.sessionToken] = now
            session.transportControls.pause()
            Log.d(TAG, "Requested pause of blocked local playback")
        }
    }

    private companion object {
        const val TAG = "PeriscopMediaPause"
        const val PAUSE_RETRY_MS = 3_000L
    }
}
