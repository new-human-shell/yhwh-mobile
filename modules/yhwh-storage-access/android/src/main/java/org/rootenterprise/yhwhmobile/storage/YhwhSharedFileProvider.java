package org.rootenterprise.yhwhmobile.storage;

import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;

import androidx.core.content.FileProvider;

import java.io.File;
import java.io.IOException;

/** Only serves files beneath the external-path in yhwh_shared_file_paths.xml. */
public final class YhwhSharedFileProvider extends FileProvider {
    static final String VLC = "org.videolan.vlc";

    // VLC queries just _data to look up a video in its playback history. Android
    // checks the individual URI grant before query(). VLC still needs its own
    // storage access to read that path, or it can play the granted descriptor.
    @Override
    @SuppressWarnings("deprecation")
    public Cursor query(Uri uri, String[] projection, String selection, String[] args, String sort) {
        if (projection != null && projection.length == 1 &&
                MediaStore.MediaColumns.DATA.equals(projection[0]) && VLC.equals(getCallingPackage())) {
            String path = uri.getPath();
            String prefix = "/phone-storage/";
            if (path != null && path.startsWith(prefix)) {
                try {
                    File root = Environment.getExternalStorageDirectory().getCanonicalFile();
                    File file = new File(root, path.substring(prefix.length())).getCanonicalFile();
                    // Require an exact round trip. Never return a different path after
                    // traversal, symlink replacement, or a change of provider roots.
                    if (file.getPath().startsWith(root.getPath() + File.separator) &&
                            file.isFile() && file.canRead() &&
                            uri.equals(getUriForFile(getContext(), uri.getAuthority(), file)) &&
                            getType(uri).startsWith("video/")) {
                        MatrixCursor result = new MatrixCursor(projection, 1);
                        result.addRow(new Object[] { file.getPath() });
                        return result;
                    }
                } catch (IOException | IllegalArgumentException | SecurityException ignored) {
                    // Preserve FileProvider's checks and normal metadata fallback.
                }
            }
        }
        return super.query(uri, projection, selection, args, sort);
    }
}
