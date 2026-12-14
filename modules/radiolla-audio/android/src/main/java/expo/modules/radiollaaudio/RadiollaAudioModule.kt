package expo.modules.radiollaaudio

import android.content.ContentResolver
import android.content.Intent
import android.net.Uri
import android.os.Environment
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.concurrent.atomic.AtomicReference

class RadiollaAudioModule : Module() {
  // The activity can receive a file before JS finishes restoring the playlist.
  private val pending = AtomicReference<Intent?>()
  private var receivedLaunch = false

  override fun definition() = ModuleDefinition {
    Name("RadiollaAudio")
    Events("onOpenAudio")

    OnActivityEntersForeground {
      if (!receivedLaunch) {
        receivedLaunch = true
        appContext.currentActivity?.intent?.let { receive(it) }
      }
    }

    OnActivityDestroys { receivedLaunch = false }

    OnNewIntent { intent ->
      receivedLaunch = true
      receive(intent)
    }

    AsyncFunction("consumePending") {
      pending.getAndSet(null)?.let { resolveAudio(it) }
    }
  }

  private fun receive(intent: Intent) {
    if (intent.action != Intent.ACTION_VIEW ||
        intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0 ||
        intent.data?.scheme !in listOf("content", "file")) return

    pending.set(intent)
    sendEvent("onOpenAudio")
  }

  private fun resolveAudio(intent: Intent): Map<String, String>? {
    val uri = intent.data ?: return null
    val resolver = appContext.reactContext?.contentResolver ?: return null
    val name = if (uri.scheme == "content") {
      val type = resolver.getType(uri) ?: intent.type
      if (type?.startsWith("audio/") != true) return null
      if (intent.flags and Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION != 0) {
        try {
          resolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        } catch (_: SecurityException) {
          // Some file managers only grant access for this launch.
        }
      }
      displayName(resolver, uri) ?: uri.lastPathSegment?.substringAfterLast('/')
    } else {
      // Only accept legacy file paths in shared storage, never app-private paths.
      val file = File(uri.path ?: return null).canonicalFile
      val storage = Environment.getExternalStorageDirectory().canonicalPath
      if (!file.path.startsWith("$storage/")) return null
      val type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase())
      if (type?.startsWith("audio/") != true) return null
      require(file.isFile && file.canRead()) { "Open this track via Add audio files to grant access." }
      file.name
    }
    return mapOf("name" to (name?.takeIf { it.isNotBlank() } ?: "Audio file"), "url" to uri.toString())
  }

  private fun displayName(resolver: ContentResolver, uri: Uri): String? =
    resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
      val index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
      if (index >= 0 && cursor.moveToFirst()) cursor.getString(index) else null
    }
}
