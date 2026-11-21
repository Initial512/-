package expo.modules.phototemp

import org.junit.After
import org.junit.Assert.*
import org.junit.Test
import java.io.File
import java.nio.file.Files
import java.util.UUID

// JVM-only adapter. Production uses API21 Os.lstat, never boolean File.exists.
internal fun jvmPhotoType(file: File): PhotoDirectory.EntryType? = try {
  val a = Files.readAttributes(file.toPath(), java.nio.file.attribute.BasicFileAttributes::class.java, java.nio.file.LinkOption.NOFOLLOW_LINKS)
  when {
    a.isSymbolicLink -> PhotoDirectory.EntryType.LINK
    a.isDirectory -> PhotoDirectory.EntryType.DIRECTORY
    a.isRegularFile -> PhotoDirectory.EntryType.FILE
    else -> PhotoDirectory.EntryType.OTHER
  }
} catch (_: java.nio.file.NoSuchFileException) { null }
internal fun PhotoDirectory.list(filesDir: File, root: String): List<String> = list(filesDir, root, ::jvmPhotoType)

class PhotoDirectoryJvmTest {
  private val dir = File(System.getProperty("java.io.tmpdir"), "photo-list-${UUID.randomUUID()}").also { it.mkdirs() }
  @After fun cleanup() { Files.walk(dir.toPath()).use { paths -> paths.sorted(java.util.Comparator.reverseOrder()).forEach { Files.deleteIfExists(it) } } }
  private fun file(path: String): File = File(dir, path).apply { parentFile!!.mkdirs(); writeText("synthetic") }
  private fun rejects(work: () -> Unit) {
    try { work(); fail("unsafe scan accepted") } catch (expected: Exception) { /* Expected fail-closed scan. */ }
  }
  @Test fun missingAndEmptyRoots() {
    assertTrue(PhotoDirectory.list(dir, "").isEmpty())
    File(dir, "photos").mkdirs()
    assertTrue(PhotoDirectory.list(dir, "").isEmpty())
  }
  @Test fun recursiveNamesAndReadOnlySemantics() {
    val names = listOf("photos/a.jpg", "photos/a.thumb.jpg", "photos/tmp/source.jpg", "photos/nested.jpg/中文 #%.jpg", "photos/other/nested/no-extension")
    names.forEach { file(it) }
    assertEquals(names.sorted(), PhotoDirectory.list(dir, "").sorted())
    names.forEach { assertEquals("synthetic", File(dir, it).readText()) }
    assertEquals(names.sorted(), PhotoDirectory.list(dir, "").sorted())
  }
  @Test fun selectedDatasetOnly() {
    file("photos/guest.jpg"); file("datasets/account-0001/photos/owned.jpg"); file("datasets/account-0002/photos/other.jpg")
    assertEquals(listOf("photos/owned.jpg"), PhotoDirectory.list(dir, "datasets/account-0001"))
  }
  @Test fun rejectsArbitraryRoots() {
    for (root in listOf("..", "/photos", "datasets/../other", "datasets/short", "datasets/account-0001/photos", "datasets/account-0001/..")) {
      rejects { PhotoDirectory.list(dir, root) }
    }
  }
  @Test fun rejectsLinksAndInvalidRootType() {
    val external = file("outside/keep.jpg")
    File(dir, "photos").mkdirs()
    Files.createSymbolicLink(File(dir, "photos/link.jpg").toPath(), external.toPath())
    rejects { PhotoDirectory.list(dir, "") }
    assertTrue(external.exists())
    File(dir, "photos/link.jpg").delete()
    File(dir, "photos").delete()
    file("photos")
    rejects { PhotoDirectory.list(dir, "") }
  }
  @Test fun rejectsAncestorLinksAndCycles() {
    file("outside/photos/keep.jpg")
    File(dir, "datasets").mkdirs()
    Files.createSymbolicLink(File(dir, "datasets/account-0001").toPath(), File(dir, "outside").toPath())
    rejects { PhotoDirectory.list(dir, "datasets/account-0001") }
    File(dir, "photos").mkdirs()
    Files.createSymbolicLink(File(dir, "photos/cycle").toPath(), File(dir, "photos").toPath())
    rejects { PhotoDirectory.list(dir, "") }
  }
  @Test fun largeDirectoryHasNoMissingOrDuplicateNames() {
    repeat(4097) { file("photos/$it.jpg") }
    val all = PhotoDirectory.list(dir, "")
    assertEquals(4097, all.size); assertEquals(4097, all.toSet().size)
  }

  @Test fun inaccessibleAncestorFailsThenRecoversWithoutLosingPhoto() {
    val photo = file("datasets/account-0001/photos/private.jpg")
    val account = photo.parentFile.parentFile
    Files.setPosixFilePermissions(account.toPath(), java.nio.file.attribute.PosixFilePermissions.fromString("rw-------"))
    try { rejects { PhotoDirectory.list(dir, "datasets/account-0001") } }
    finally { Files.setPosixFilePermissions(account.toPath(), java.nio.file.attribute.PosixFilePermissions.fromString("rwx------")) }
    assertEquals(listOf("photos/private.jpg"), PhotoDirectory.list(dir, "datasets/account-0001"))
    assertEquals("synthetic", photo.readText())
  }
  @Test fun unreadableListFailsThenRecovers() {
    file("photos/private.jpg")
    val photos = File(dir, "photos")
    Files.setPosixFilePermissions(photos.toPath(), java.nio.file.attribute.PosixFilePermissions.fromString("--x------"))
    try { rejects { PhotoDirectory.list(dir, "") } }
    finally { Files.setPosixFilePermissions(photos.toPath(), java.nio.file.attribute.PosixFilePermissions.fromString("rwx------")) }
    assertEquals(listOf("photos/private.jpg"), PhotoDirectory.list(dir, ""))
  }
  @Test fun rootAndEntryStatErrorsNeverReturnPartialOrEmptySuccess() {
    file("photos/a.jpg"); file("photos/b.jpg")
    for (bad in listOf("photos", "a.jpg", "b.jpg")) {
      rejects { PhotoDirectory.list(dir, "") { entry ->
        if (entry.name == bad) throw java.io.IOException("synthetic EIO")
        jvmPhotoType(entry)
      } }
    }
    assertEquals(2, PhotoDirectory.list(dir, "").size)
  }
  @Test fun danglingLinksAreNotMissingAndMustFailClosed() {
    File(dir, "photos").mkdirs()
    Files.createSymbolicLink(File(dir, "photos/broken.jpg").toPath(), File(dir, "never-created").toPath())
    rejects { PhotoDirectory.list(dir, "") }
    File(dir, "photos/broken.jpg").delete(); File(dir, "photos").delete()
    Files.createSymbolicLink(File(dir, "photos").toPath(), File(dir, "never-created").toPath())
    rejects { PhotoDirectory.list(dir, "") }
  }
  @Test fun confirmedEntryDisappearanceOnlySkipsThatEntry() {
    file("photos/keep.jpg"); val removed = file("photos/gone.jpg").canonicalFile
    val all = PhotoDirectory.list(dir, "") { entry ->
      if (entry == removed) { Files.delete(removed.toPath()); null } else jvmPhotoType(entry)
    }
    assertEquals(listOf("photos/keep.jpg"), all)
  }
  @Test fun genuinelyMissingDatasetAndPhotosAreEmpty() {
    assertTrue(PhotoDirectory.list(dir, "datasets/account-0001").isEmpty())
    File(dir, "datasets/account-0001").mkdirs()
    assertTrue(PhotoDirectory.list(dir, "datasets/account-0001").isEmpty())
  }
}
