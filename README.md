# YHWH Mobile

YHWH is a local file manager and text editor for Android and iOS. On the welcome screen, **~** opens the device home and **cd** shows bookmarks. In a folder, the bottom bar offers **~**, **cd**, **history**, **creat**, and **mkdir**. The house icon goes to the device home from any screen. Choose a startup folder in Settings or from a folder's menu to open it directly on launch.

In Browse, the **一 十 .. ～ ＠ /** row steps through this session's directory history, opens the parent or home, jumps to the working bookmark, or opens the filesystem or granted folder root. The working bookmark starts at the first folder and can be changed with **Set @** in the folder menu. With a hardware keyboard, use Alt+Left or Backspace to go back, Alt+Right to go forward, Alt+Up to open the parent, Alt+Down to open the focused or selected item, Alt+Home to open home, and Ctrl+L to enter a path. On Apple keyboards, Alt is Option.

The top-left button opens a file tree for the current location. **creat** opens a new Markdown file with its title selected. **mkdir** selects the new folder name in the list or drawer where you created it. Both use **Nameless**, then **Nameless 1**, and so on as needed. Tap the body to start writing, or tap a Nameless title later to rename it. Use the file menu to switch views, pin a file, or manage it.

Markdown opens in **Live Preview**. Tap a heading, paragraph, or other block to edit its Markdown in place. The top-right view button switches between Live Preview and **Reading view**. Choose **Source mode** in the file menu for whole-file editing and selections. **Save** writes the draft in either editing mode.

Images such as `![[include/photo.jpg]]` display centered. Configure search directories in **Settings → Image paths** using `IMAGE_PATH`, `PREFIX`, and `PREFIXES`. Leave `IMAGE_PATH_IS_RECURSIVE` empty to limit `IMAGE_PATH` searches to the listed directories. **Hey You! Click Me.** in Settings offers to repair a `PREFIX` the app cannot open.

The top bar shows the current folder path. Tap a folder name to jump there, or tap **…** to see earlier folders when the path runs out of room. File names wrap and images and videos show thumbnails by default. You can change both in Settings.

Tap a text file to edit it in **Source mode**. YHWH reads the contents, so extensionless files such as `Makefile` and scripts or TeX with unfamiliar names open the same way. The editor handles files up to 2 MiB and preserves UTF-8, UTF-16, and UTF-32 encodings it recognizes from the byte-order mark or byte pattern. If the file changed on disk, YHWH keeps the draft open for review.

Other files open through Android's app association or the iOS **Open In** menu, with Quick Look when iOS has no associated app. Use **Open in** in the file menu to choose an app, or **View in gallery** to browse nearby images.

Touch and hold a file or folder to select it. The bottom bar offers **Copy**, **Cut**, **Delete**, **Rename**, and **More**. After Copy or Cut, browse to the destination and use the paste bar. **More** includes file properties, bookmarks, and ZIP compression.

## Storage

On Android, open **cd → Filesystem /** to browse from the filesystem root, or **cd → Open path** to enter an absolute path such as `/storage/emulated/0/Download`. YHWH uses Android's permissions for each operation and displays access errors for the path you tried. Enable **All files access** in Android settings to use primary shared storage as home. **Choose from Android Files** opens the system picker for document provider folders.

Choose **Open shell path** to give Android's system shell an expression such as `"$PWD/Download"` or `"$(pwd)/Download"`. The shell runs with YHWH's normal app permissions.

On a rooted Android device, tap **Enable root access** in **Open path** or **Settings** and approve YHWH in your superuser manager. **Filesystem /** and **Open path** then use your root session for browsing and file operations. Turn it off in Settings or the path dialog. Enable it again after restarting the app.

On iOS, choose a home folder in Files and use **cd → Add a device folder** to add more locations. YHWH remembers each grant when the provider supports bookmarks.

**Samuel Mode** is an opt-in sandbox in Settings. It confines browsing and file operations to YHWH's own Documents folder and maintains its own startup folder. The sandbox includes files saved under App files in earlier versions.

## Clouds

Choose **cd → Connect to a cloud** or use **Settings**. Enter a server domain to browse its WebDAV folders, or enter a complete HTTPS address such as `https://yhwhs.cloud/dav/main/`. Each connection can use its own account. YHWH stores passwords in the device's secure storage.

Open **Remote files** to browse without downloading a whole folder. Tap a file for a read-only preview. Text, images and videos open here. Page through PDFs on Android or tap **Preview PDF** for Quick Look on iOS. For other attachments, tap **Open in system app**. **Open website** takes you to the server in your browser.

### Edit offline

1. Open the cloud. If you started at the server root, open the folder you want and tap **Save this remote folder**.
2. Tap **Choose a local folder** and select a dedicated folder. You can also browse to a folder in YHWH before opening Clouds.
3. Tap **Sync with** and check the folder and server before confirming. All visible files and their subfolders sync both ways. Use a different local folder for each connection and only one sync app per folder. Hidden files and symlinks are skipped. **Files in `/dav/docs/` may become public.**
4. In **Clouds**, select the connection and open its local folder even when offline. Edit and save files normally. From a remote preview, **Open local copy** opens the matching synced file.

Saving a document schedules a sync. YHWH also checks when you return and every 20 seconds in the foreground. It requests background work with a minimum interval of 15 minutes. Android and iOS decide when to run it. Check status or tap **Sync now** in Clouds. Transfers use staging files so large attachments can stream to disk.

If both copies change, look for a conflict copy. Review deletion paths and which side will change before tapping **Apply**. An approved server deletion moves the local copy to a hidden `.trash-` file. **Stop sync** and **Forget cloud** leave both folders in place. Samuel Mode pauses cloud access.

## Development

Use Node.js 22.13 or later. From this directory, run `npm ci` and `npm run typecheck`. Run `npm start` for Metro. With the platform toolchain installed, use `npx expo run:android --variant release` or `npx expo run:ios` to build and run locally. The `android-preview` and `ios-simulator` profiles in [eas.json](eas.json) build an installable Android APK and an iOS simulator development client.

The cross-platform app in [src](src) ports the navigation and storage workflows from the original Android [YHWH Files snapshot](context/new-base-app-to-begin-from). The [legacy Androgen and Estrogen snapshots](context/old-legacy-apps-for-context) are project context. EAS builds use the runnable app source. The mark and Wadi el-Hol tracing come from YHWH El’s desktop assets.
