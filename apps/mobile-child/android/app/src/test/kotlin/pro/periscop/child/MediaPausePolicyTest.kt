package pro.periscop.child

import android.media.session.PlaybackState
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class MediaPausePolicyTest {
    @Test fun pausesPlayingLocalYouTubeWhenItsRuleApplies() {
        assertTrue(shouldPauseMedia(YOUTUBE, true, true, PlaybackState.STATE_PLAYING, PlaybackState.ACTION_PAUSE))
    }

    @Test fun doesNotPauseAllowedMediaOrASeparatePackage() {
        assertFalse(shouldPauseMedia(YOUTUBE, false, true, PlaybackState.STATE_PLAYING, PlaybackState.ACTION_PAUSE))
        assertFalse(shouldPauseMedia("com.example.player", true, true, PlaybackState.STATE_PLAYING, PlaybackState.ACTION_PAUSE))
    }

    @Test fun doesNotPauseRemoteMediaOrUseAToggleAsPause() {
        assertFalse(shouldPauseMedia(YOUTUBE, true, false, PlaybackState.STATE_PLAYING, PlaybackState.ACTION_PAUSE))
        assertFalse(shouldPauseMedia(YOUTUBE, true, true, PlaybackState.STATE_PLAYING, PlaybackState.ACTION_PLAY_PAUSE))
        assertFalse(shouldPauseMedia(YOUTUBE, true, true, PlaybackState.STATE_PAUSED, PlaybackState.ACTION_PAUSE))
    }

    private companion object {
        const val YOUTUBE = "com.google.android.youtube"
    }
}
