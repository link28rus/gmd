package pro.periscop.child

import android.media.session.PlaybackState

internal const val YOUTUBE_PACKAGE = "com.google.android.youtube"

internal fun shouldPauseMedia(
    packageName: String,
    blocked: Boolean,
    local: Boolean,
    state: Int,
    actions: Long,
): Boolean = packageName == YOUTUBE_PACKAGE && blocked && local &&
    state == PlaybackState.STATE_PLAYING && (actions and PlaybackState.ACTION_PAUSE) != 0L
