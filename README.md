# YHWH Mobile

YHWH is a local file manager and text editor for Android and iOS. On the welcome screen, **~** opens the device home and **cd** shows bookmarks. Welcome and Browse share the same bottom bar with **~**, **cd**, **history**, **set**, and **+ New**. Tap **+ New** to choose **creat** or **mkdir**. Drag the grip on a **cd** bookmark to change its position. The order is saved. Use **Remove bookmark** to forget a shortcut. The **cd** menu and selection bar leave out **Delete**. Use **history → Clear history** to clear the visible list of recent files. The house icon goes to the device home from any screen. Choose a startup folder in Settings or from a folder's menu to open it directly on launch. On Welcome, **set**, **creat**, **mkdir** and search use that folder, or Home by default.

In Browse, the **＜ ＞ ∧ ～ ＠ /** row steps through this session's directory history, opens the parent or home, jumps to the working bookmark, or opens the filesystem or granted folder root. The working bookmark starts at the first folder. Tap **＠ set** in the bottom bar to mark the current folder, then tap **＠** in the top row to return to it. With a hardware keyboard, use Alt+Left or Backspace to go back, Alt+Right to go forward, Alt+Up to open the parent, Alt+Down to open the focused or selected item, Alt+Home to open home, and Ctrl+L to enter a path. On Apple keyboards, Alt is Option.

The top-left button opens **~/bin**. Tap **+** to name a command, choose Copy or Move, enter a pattern like `*.jpg`, and pick the source and destination folders. Tap a saved command to preview the matches and confirm the transfer. Hold and drag to reorder commands. The **Files** tab opens the file tree.

Patterns match file names in the source folder only. They are case sensitive. Use `*` for any number of characters, `?` for one, and `[0-9]` for one digit. Start the pattern with a dot to match hidden names. Commands skip folders, symbolic links and names already in the destination.

**creat** opens a new file with its name selected. Type the full name, such as `Makefile`, `hello.c`, or `notes.md`. No extension is added. **mkdir** selects the new folder name in the list or drawer where you created it. Both use **Nameless**, then **Nameless 1**, and so on as needed. Tap the body to start writing, or tap a Nameless title later to rename it. Use the file menu to switch views, pin a file, or manage it.

Markdown opens in **Live Preview**. Tap a heading, paragraph, or other block to edit its Markdown in place. The top-right view button switches between Live Preview and **Reading view**. Choose **Source mode** in the file menu for whole-file editing and selections. **Save** writes the draft in either editing mode.

Images such as `![[include/photo.jpg]]` display centered. Configure search directories in **Settings → Image paths** using `IMAGE_PATH`, `PREFIX`, and `PREFIXES`. Leave `IMAGE_PATH_IS_RECURSIVE` empty to limit `IMAGE_PATH` searches to the listed directories. **Hey You! Click Me.** in Settings offers to repair a `PREFIX` the app cannot open.

The top bar shows the current folder path. Pull down at the top of the file list or tree and release to refresh. Tap a folder name to jump there, or tap **…** to see earlier folders when the path runs out of room. File names wrap and images and videos show thumbnails by default. Switch to grid view for tile-sized previews. Each folder shows how many files and folders are directly inside it, following the hidden files setting. **Settings → Folder thumbnails** is on by default. A folder shows the first eligible image or video by filename directly inside it, with a small folder badge. Empty folders keep the folder icon. File thumbnails and folder thumbnails have separate switches.

Tap the magnifying glass to search filenames in the current folder and its subfolders. Enter a fragment like `photo` or a glob like `*.jpg` or `IMG_??[0-9].png`. Check **Regex** for a regular expression such as `^IMG_.*\.(jpg|png)$`. Searches ignore case. Uncheck **Subfolders** to stay in the current folder. Each new search starts with Subfolders on and Regex off. If more than 1,000 names match, narrow the query to see more specific results.

Tap a text file to edit it in **Source mode**. YHWH reads the contents, so extensionless files such as `Makefile` and scripts or TeX with unfamiliar names open the same way. The editor handles files up to 2 MiB and preserves UTF-8, UTF-16, and UTF-32 encodings it recognizes from the byte-order mark or byte pattern. If the file changed on disk, YHWH keeps the draft open for review.

Other files open through Android's app association or the iOS **Open In** menu, with Quick Look when iOS has no associated app. Use **Open in** in the file menu to choose an app, or **View in gallery** to browse nearby images.

Touch and hold a file or folder for 400 ms to select it. A short pulse confirms the selection on devices with haptics enabled. The bottom bar offers **Copy**, **Cut**, **Delete**, **Rename**, and **More**. After Copy or Cut, browse to the destination and use the paste bar. **More** includes file properties, bookmarks, and ZIP compression.

## Storage

On Android, tap **/** above the file list to open the filesystem root, or press **Ctrl+L** to enter an absolute path such as `/storage/emulated/0/Download`. YHWH uses Android's permissions for each operation and displays access errors for the path you tried. When **All files access** is missing, YHWH asks for it at startup. Allow access in Android settings and return to the app. If you declined, tap **Retry** to reopen the request.

Choose **Open shell path** to give Android's system shell an expression such as `"$PWD/Download"` or `"$(pwd)/Download"`. The shell runs with YHWH's normal app permissions.

On a rooted Android device, tap **Enable root access** in **Open path** or **Settings** and approve YHWH in your superuser manager. **/** and **Open path** then use your root session for browsing and file operations. Turn it off in Settings or the path dialog. Enable it again after restarting the app.

On iOS, choose a home folder in Files and use **cd → Add a device folder** to add more locations. YHWH remembers each grant when the provider supports bookmarks.

**Samuel Mode** is an opt-in sandbox in Settings. It confines browsing and file operations to YHWH's own Documents folder and maintains its own startup folder. The sandbox includes files saved under App files in earlier versions.

## Clouds

In **cd** or **Settings**, choose **Connect to a cloud**. New connections start at `https://yhwhs.cloud/dav/`. Use that address or enter your own domain or HTTPS WebDAV collection URL, then enter your account details. Saved connections keep their original address. A domain opens its `/dav/` directory. The account password goes in Android Keystore-backed storage or iOS Keychain. Open **Clouds** to add more accounts, browse the remote folders, preview text, open a file in another app, or sign in to the website separately.

To keep a folder on your phone, open a local directory in Browse. Go to **⋮ → Clouds**, choose an account, browse to the remote directory, then **Choose a local folder**. Select a directory or create **Horeb**, then tap **Sync here**. Check both paths before confirming. Existing visible files in the local folder will upload. Each profile pairs one remote directory with one local directory. Add the account again for another pair. Samuel Mode uses a separate set of connections confined to its sandbox.

Work with local files as usual. Open the cloud icon in the file list for progress, pause, retry or disconnect. Sync runs while you use the app and resumes when you return. The operating system can suspend transfers while the app is closed. Unlinking or forgetting a cloud leaves both copies in place. A server that changes a file while you edit it can produce a second file with `(conflict …)` in its name. Deletions sync both ways. Remote deletions move the local copy into `.yhwh-trash` under the linked directory. Large batches of deletions pause for review.

Use a regular folder on device storage or a persistent Files grant. Root access, symlinks, dot files, special files and empty folders are outside sync. WebDAV needs strong ETags and conditional writes. The phone transfers files up to 64 MiB each. Use a native build for the new storage and credential modules.

## Development

Use Node.js 22.13 or later. From this directory, run `npm ci` and `npm run typecheck`. Run `npm start` for Metro. With the platform toolchain installed, use `npx expo run:android --variant release` or `npx expo run:ios` to build and run locally. The `android-preview` and `ios-simulator` profiles in [eas.json](eas.json) build an installable Android APK and an iOS simulator development client.

The cross-platform app in [src](src) ports the navigation and storage workflows from the original Android [YHWH Files snapshot](context/new-base-app-to-begin-from). The [legacy Androgen and Estrogen snapshots](context/old-legacy-apps-for-context) are project context. EAS builds use the runnable app source. The mark and Wadi el-Hol tracing come from YHWH El’s desktop assets.
