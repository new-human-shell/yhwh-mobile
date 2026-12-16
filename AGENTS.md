# YHWH mobile

Markdown opens in Live Preview. Use the same rendered blocks in Reading and
Live Preview. A tap edits the block in its real source range inside the draft.
Keep the heading typography at the caret and expose its Markdown markers.
Use Source for whole-file edits and selections across blocks. Keep draft and
save behavior the same when switching views. Run `npm run typecheck` and
`node --experimental-strip-types --test test/*.test.mjs` after editor changes.

Use the same file-open route for Browse, the drawer, recents, search, paths,
and the keyboard. Read bounded bytes from the original file to decide if it
can use the text editor. Do not require a text filename or MIME allowlist.
Default plain text to Source and compare its saved bytes before writing a
draft in its original encoding. Open image files in the swipeable gallery by
default from every file-open route. Include all images in the file's parent directory, respect the current
sort and hidden-file setting, and keep the tappable thumbnail strip visible.
Keep explicit Open in available for images. Send other non-text files to
Android's associated app or iOS Open In, with Quick Look as the iOS fallback.

Keep note-relative images working independently of the configured search
roots. Read the image environment from the platform and let the Image paths
settings supply overrides when a launcher has no shell environment. Resolve
configured paths when a note opens or its working folder changes. Use
nonempty semantics for IMAGE_PATH_IS_RECURSIVE, with 1 as its default.
Center the same image component in Reading and Live Preview.

On Android the explicit shell-path action evaluates user input in the system
shell as the app's normal user. Leave document destinations and image search
roots as path data. Use the existing folder grants on iOS.
