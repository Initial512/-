package expo.modules.phototemp

import java.io.File
import java.io.IOException
import java.util.ArrayDeque

/** Read-only helper. Metadata must throw on IO/access failures; null means confirmed ENOENT only. */
internal object PhotoDirectory {
  enum class EntryType { DIRECTORY, FILE, LINK, OTHER }

  fun list(filesDir: File, datasetRoot: String, readType: (File) -> EntryType?): List<String> {
    require(datasetRoot.isEmpty() || Regex("^datasets/[A-Za-z0-9-]{8,64}$").matches(datasetRoot)) { "invalid dataset root" }
    val documents = filesDir.canonicalFile
    // Inspect each ancestor without following links. Boolean exists/isDirectory cannot
    // distinguish ENOENT from EACCES/EIO and must never authorize an empty clear manifest.
    var root = documents
    val segments = (if (datasetRoot.isEmpty()) emptyList() else datasetRoot.split('/')) + "photos"
    if (readType(documents) != EntryType.DIRECTORY) throw IOException("invalid private documents directory")
    for (segment in segments) {
      root = File(root, segment)
      when (readType(root)) {
        null -> return emptyList()
        EntryType.DIRECTORY -> Unit
        else -> throw IOException("invalid private photo directory")
      }
    }
    val pending = ArrayDeque<Pair<File, String>>()
    val paths = ArrayList<String>()
    pending.add(root to "photos")
    while (pending.isNotEmpty()) {
      val (directory, relative) = pending.removeFirst()
      val entries = directory.listFiles() ?: throw IOException("unable to list private photo directory")
      for (entry in entries) {
        if (entry.name.contains('\\')) throw IOException("invalid private photo entry")
        val path = "$relative/${entry.name}"
        when (readType(entry)) {
          null -> Unit // Only a confirmed ENOENT is an already-admitted removal.
          EntryType.DIRECTORY -> pending.add(entry to path)
          EntryType.FILE -> paths.add(path)
          else -> throw IOException("invalid private photo entry")
        }
      }
    }
    return paths
  }
}
