# YHWH Mobile

**Connect agent** on the Android welcome screen opens the optional workshop. Try the offline Day clock example, or tap **Continue with ChatGPT** and ask for a dark green theme with large buttons. After applying a change, return to YHWH. Removing the snippet restores the previous appearance. Press Back from Browse to revisit the welcome screen. Samuel Mode hides this button.

An extension can add interactive tools to the workshop, show a live clock and progress bar on Welcome, reorder the two welcome shortcuts, and change the appearance of the app. The separate Android module in `modules/yhwh-agent` checks each tool. It can list files in a folder you choose. Tools do not receive cloud credentials. The optional ChatGPT request sends the user's prompt and tool specification. Plan limits and credits may apply.

YHWH is a local file manager and text editor for Android and iOS. On the welcome screen, **~** opens the device home and **cd** shows bookmarks. The bottom bar starts with **~**, **cd**, **history**, **+ New** and **Settings**. In **Settings → Bottom bar**, hold and drag to reorder shortcuts, tap − to remove one or add an action from the list. Scroll the bar sideways if needed. Settings always stays on the right. Tap **+ New** to choose **File** or **Folder**.

In **cd**, hold a bookmark or its grip and drag to move it. Hold and release a bookmark without moving to select it. The order is saved. Use **Remove bookmark** to forget a shortcut. The **cd** menu and selection bar leave out **Delete**. Use **history → Clear history** to clear the visible list of recent files. Choose a startup folder in Settings or from a folder's menu to open it directly on launch. On Welcome, **Set**, **File**, **Folder** and search use that folder, or Home by default.

The navigation row above the file list has **Goto ＠**, **Back**, **Forward**, **Up**, **Home** and **Set ＠**. The phone’s Back gesture and the Back button return to the previous folder at the same scroll position. Forward restores its position too. The working bookmark starts at the first folder. Tap **Set ＠** on the right to mark the current folder, then **Goto ＠** on the left to return to it. With a hardware keyboard, use Alt+Left or Backspace to go back, Alt+Right to go forward, Alt+Up to open the parent, Alt+Down to open the focused or selected item, Alt+Home to open home, and Ctrl+L to enter a path. On Apple keyboards, Alt is Option.

The top-left button opens **~/bin**. Tap **+** to name a command, choose Copy or Move, enter a pattern like `*.jpg`, and pick the source and destination folders. Tap a saved command to preview the matches and confirm the transfer. Hold and drag to reorder commands. The **Files** tab opens the file tree.

Patterns match file names in the source folder only. They are case sensitive. Use `*` for any number of characters, `?` for one, and `[0-9]` for one digit. Start the pattern with a dot to match hidden names. Commands skip folders, symbolic links and names already in the destination.

**File** opens a new file with its name selected. Type the full name, such as `Makefile`, `hello.c`, or `notes.md`. No extension is added. **Folder** selects the new folder name in the list or drawer where you created it. Both use **Nameless**, then **Nameless 1**, and so on as needed. Tap the body to start writing, or tap a Nameless title later to rename it. Use the file menu to switch views, pin a file, or manage it.

Markdown opens in **Live Preview**. Tap a heading, paragraph, or other block to edit its Markdown in place. The top-right view button switches between Live Preview and **Reading view**. Choose **Source mode** in the file menu for whole-file editing and selections. **Save** writes the draft in either editing mode.

Images such as `![[include/photo.jpg]]` display centered. Configure search directories in **Settings → Image paths** using `IMAGE_PATH`, `PREFIX`, and `PREFIXES`. Leave `IMAGE_PATH_IS_RECURSIVE` empty to limit `IMAGE_PATH` searches to the listed directories. **Hey You! Click Me.** in Settings offers to repair a `PREFIX` the app cannot open.

The top bar shows the current folder path. Pull down at the top of the file list or tree and release to refresh. Tap a folder name to jump there, or tap **…** to see earlier folders when the path runs out of room. File names wrap and images and videos show thumbnails by default. Switch to grid view for tile-sized previews. Each folder shows how many files and folders are directly inside it, following the hidden files setting. **Settings → Folder thumbnails** is on by default. A folder shows the first eligible image or video by filename directly inside it, with a small folder badge. Empty folders keep the folder icon. File thumbnails and folder thumbnails have separate switches.

Tap the magnifying glass to search filenames in the current folder and its subfolders. Enter a fragment like `photo` or a glob like `*.jpg` or `IMG_??[0-9].png`. Check **Regex** for a regular expression such as `^IMG_.*\.(jpg|png)$`. Searches ignore case. Uncheck **Subfolders** to stay in the current folder. Each new search starts with Subfolders on and Regex off. If more than 1,000 names match, narrow the query to see more specific results.

Tap a text file to edit it in **Source mode**. YHWH reads the contents, so extensionless files such as `Makefile` and scripts or TeX with unfamiliar names open the same way. The editor handles files up to 2 MiB and preserves UTF-8, UTF-16, and UTF-32 encodings it recognizes from the byte-order mark or byte pattern. If the file changed on disk, YHWH keeps the draft open for review.

Tap the file name above a photo or video to see its full path. Tap again to show just the name. Cloud previews show the original remote path.

In the gallery, pinch to zoom or double-tap to zoom in and back out. Drag to pan when zoomed. At normal size, swipe between photos, or use the filmstrip at any size.

On Android, **Rotate clockwise** previews a quarter turn. Leaving the image, closing the viewer or opening photo actions saves the rotation to the original local file. Four turns cancel. JPEG uses EXIF orientation without recompression. PNG and still WebP (Android 11+) are re-encoded at full size and may lose metadata. The app skips unsupported formats and refuses to overwrite animated images, 16-bit PNGs, links and files changed since opening.

## Open all and saved views

Tap **Open all** above the file list to open the visible files in display order. Folders are skipped. To choose a subset, hold one file, tap the others, then use **Open all** on the selection bar. You can also use Alt+Down. One selected file opens by itself.

- Tap a video to start there with the other videos in its folder. Tap a thumbnail, **Previous video** or **Next video** to jump. Next and Previous wrap around. Playback advances automatically and stops at the end. In landscape, tap the picture for navigation.
- **Open all** on selected videos or photos limits the thumbnail strip to those files. Inside a saved view, tapping a video or photo keeps its strip within the view.
- Mixed files bring up a choice. Play the videos together, browse the images together or pick a single file. Hold a file and choose **More → Open in system app** for an external viewer. If you choose multiple files, the Open dialog also offers **Share**. The app you pick decides whether to import or play them.

Open **Browse menu → Select by name** to match a literal part of a name, a glob like `Clip-??.mp4` or a regex like `^clip_[0-9]+\.(mov|mp4)$`. Matching ignores case. Choose **Videos** to include any video format. **Select matches** highlights files so you can adjust the selection by hand. **Preview** shows the matches without selecting them.

**Saved views** is in the Browse menu and **~/bin**. You can add **Views** to the bottom bar in Settings.

- **Save list** in the player or **More → Save list** on a selection keeps the files in their current order. Name a new list or tap an existing list to append only new files. The gallery also offers **Save image list**.
- **New folder view** checks the folder every time you open it or pull to refresh. Choose **This folder · ls** or **Subfolders too · find**. Leave the name pattern blank to include all names. These rules use folder permissions and the hidden-files setting. They never execute a shell command.
- Tap a saved view to browse it and choose **Open all**. Edit it with the pencil or remove it with the trash button. Removing a view or an item from a saved list leaves your files in place.

## Video controls

Tap a video to play it with sound alongside music or a podcast from another app. Turn sideways for edge-to-edge playback. Tap the picture for Back, or turn upright to see the filename and System viewer again. Swipe up or down on the left half for brightness or on the right for video volume. Tap the speaker to open a vertical slider. Drag it all the way down to mute the video. Tap 100% to return to normal. Orange means extra gain, up to 200% on supported audio. Brightness spans the full screen setting from 0% to 100%. On Android, the rewind and forward buttons both skip 5 seconds. Double-tap the left side of the picture to go back 5 seconds, or the right side to go forward 5 seconds. Each additional quick tap on the same side skips another 5 seconds. Tap **System viewer** under the video to open the same file in your Android viewer or iOS Quick Look. To remember that choice for future videos, tap **Settings → Default video player**. Tap the setting again to switch back. Local videos and cloud previews use the same preference.

Other files open through Android's app association or the iOS **Open In** menu, with Quick Look when iOS has no associated app. Use **Open in system app** in the file menu to choose an app, or **View in gallery** to browse nearby images.

Touch and hold a file or folder for 400 ms to select it. A short pulse confirms the selection on devices with haptics enabled. The bottom bar offers **Open** or **Open all**, **Copy**, **Cut**, **Delete**, **Rename**, and **More**. After Copy or Cut, browse to the destination and use the paste bar. **More** includes file properties, bookmarks, and ZIP compression.

## Storage

On Android, **Settings → Permissions** shows YHWH's storage and media permissions. Choose **Request missing YHWH permissions** to review the remaining Android prompts together, or tap individual rows. Android lists **All files access** separately. Location is for tools and notifications are for sign-in. You can decline either and keep browsing.

If you use VLC, choose **VLC · All files access** and allow VLC to manage shared storage. For versions without that switch, use **VLC · App info → Permissions** and allow video access. YHWH passes the filename and temporary read access to the chosen viewer. For phone-storage videos, VLC can request the original path to match its playback history. Returning to the same video also depends on VLC's history and resume settings. Private copies and files from other document providers may only support temporary playback.

On Android, press **Ctrl+L** to enter an absolute path such as `/storage/emulated/0/Download`. YHWH uses Android's permissions for each operation and displays access errors for the path you tried. When **All files access** is missing, YHWH asks for it at startup. Allow access in Android settings and return to the app. If you declined, tap **Retry** to reopen the request.

Choose **Open shell path** to give Android's system shell an expression such as `"$PWD/Download"` or `"$(pwd)/Download"`. The shell runs with YHWH's normal app permissions.

On a rooted Android device, tap **Enable root access** in **Open path** or **Settings** and approve YHWH in your superuser manager. **Open path** then uses your root session for browsing and file operations. Turn it off in Settings or the path dialog. Enable it again after restarting the app.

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

### Customize YHWH Mobile

On Welcome, tap **Connect agent**. After connecting an account, the same button opens **Agent tools**. Saved custom labels still apply. Tap it to change the app. The button returns to its original name after sign-out unless you give it your own label. Each saved tool has a switch in My snippets.

Choose **Apply with ChatGPT** to add a tool from a description. The app checks the reply before saving it. **Preview first** lets you try the result before installing it. Requests can use credits. A tool can add inputs, buttons, calculations and lists. It can only call actions the app supports. For a file list, choose a folder on your phone. The list stays local.

Open **My snippets** to edit a tool or use **Undo**. **Version history** keeps up to ten previous sets of tools on the device, depending on size and available space. **Export all** saves the current set and its values. Keep that file private. Use **Import** in the same app on another phone to restore it. The export omits older versions and sign-in details.

Try “Use large amber text for cd, call it Bookshelf, and put Bookmarked folders underneath.” Or “Add a button above the welcome question that opens my home folder.” Existing controls keep their actions. New Welcome shortcuts can open bookmarks, home or the agent, or refresh. The Summit and Night trail examples work offline. Snippet transfers include the rules and their input values. Account state is evaluated on the new phone.

The same rule can apply only when connected or disconnected, in portrait or landscape, or during the day or at night. Changes to existing controls use the ui array. Each rule names a stable target, an optional condition and the attributes to replace. Later active values win. A paired label example for Edit snippet JSON follows.

```json
{"title":"Reading room","place":"home","ui":[{"target":"places","title":"Bookshelf","subtitle":"Bookmarked folders","size":24,"subtitleSize":13,"color":"#e9c278"}]}
```

## Tools from chat

A tool can include a JavaScript function body in a `plugin` block. It gets a copy of its own saved data and the current event. It returns rows for the app to draw. Running code in a short-lived worker keeps it away from the page, Android bridge and account credentials. The app checks the first view before saving. Bad code leaves the old tool in place. Changes to app settings go through the app's own checks.

Choose a tool's location button to request approximate location, or its file button to pick a text file to read or save. Sharing opens the system chooser. Only use tools you trust with the data you give them. Use history to restore older tools. Restoring a tool cannot take back a file sent or saved outside the app. Adding a new Android capability that the app does not yet expose requires a new build.

## Release checks

Android assembles and verifies the APK, then stages it for the CEO publisher. iOS builds and publishes the unsigned device archive. Both workflows offer TypeScript and Node tests. Android diagnostics also run the playback emulator, and iOS diagnostics build the simulator and run the UI tests.

In GitHub Actions, select the platform workflow, choose **Run workflow** and check **Run … without publishing** (CLI input `diagnostics=true`). Leaving it unchecked runs the normal build and release steps on `master`.
