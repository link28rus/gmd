package pro.periscop.child

import android.app.Activity
import android.app.NotificationManager
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.UserManager
import android.provider.Settings

internal object MediaPauseAccess {
    fun component(context: Context): ComponentName = ComponentName(context, MediaPauseListener::class.java)

    fun status(context: Context): String = when {
        !isSupported(context) -> "unsupported"
        isGranted(context) -> "granted"
        else -> "required"
    }

    fun isGranted(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return false
        return try {
            context.getSystemService(NotificationManager::class.java)
                ?.isNotificationListenerAccessGranted(component(context)) == true
        } catch (_: SecurityException) {
            false
        }
    }

    fun openSettings(activity: Activity): Boolean {
        if (!isSupported(activity)) return false
        val details = Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS).putExtra(
            Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME,
            component(activity).flattenToString(),
        )
        return open(activity, details) || open(activity, Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
    }

    private fun isSupported(context: Context): Boolean = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
        context.getSystemService(UserManager::class.java)?.isManagedProfile != true

    private fun open(activity: Activity, intent: Intent): Boolean = try {
        activity.startActivity(intent)
        true
    } catch (_: ActivityNotFoundException) {
        false
    } catch (_: SecurityException) {
        false
    }
}
