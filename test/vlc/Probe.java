package app.yhwh.playbackcheck;

import android.app.Activity;
import android.content.*;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.*;
import android.provider.OpenableColumns;
import android.util.Log;
import android.widget.TextView;
import java.io.*;

public final class Probe extends Activity {
    static final Uri VIDEO = Uri.parse("content://app.yhwh.playbackcheck.clip/one");
    static final String TITLE = "Summer Day 27.mp4";
    static final String TAG = "YhwhPlayCheck";
    static final int CODE = 6534;
    TextView view;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        view = new TextView(this);
        view.setText("Waiting for player");
        setContentView(view);
        if (state != null) return;
        File f = new File(getFilesDir(), "one.mp4");
        if (!f.exists()) {
            try (InputStream input=getAssets().open("clip.mp4"); OutputStream output=new FileOutputStream(f)) {
                byte[] buf=new byte[8192];
                for (int n;(n=input.read(buf))>0;) output.write(buf,0,n);
            } catch(IOException e) { throw new IllegalStateException(e); }
        }
        // Request an initial seek. On subsequent launches use only the value
        // returned from the last playback, even after both processes restart.
        long start = getPreferences(0).getLong("one", 25000L);
        Intent i = new Intent(Intent.ACTION_VIEW).setPackage("org.videolan.vlc")
                .setDataAndType(VIDEO,"video/mp4").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        i.setClipData(ClipData.newRawUri(TITLE, VIDEO));
        i.putExtra("title",TITLE).putExtra(Intent.EXTRA_TITLE,TITLE).putExtra("position",start);
        Log.i(TAG, "request " + start);
        startActivityForResult(i,CODE);
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request,result,data);
        if(request!=CODE || data==null) {Log.i(TAG, "No response " + result);return;}
        long ms=data.getLongExtra("extra_position",-1L), length=data.getLongExtra("extra_duration",-1L);
        Log.i(TAG,"result " + result + " " + data.getAction() + " " + ms + " " + length);
        if (result==RESULT_OK && length>0 && ms>=0 && ms<=length)
            getPreferences(0).edit().putLong("one", length-ms<2000?0:ms).apply();
        view.setText("Player finished");
    }

    // Represents a single read-only grant, with no direct filesystem path.
    public static final class Clip extends ContentProvider {
        @Override public boolean onCreate(){return true;}
        @Override public String getType(Uri uri){return "video/mp4";}
        @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
            if (!VIDEO.equals(uri)||!"r".equals(mode)) throw new FileNotFoundException();
            return ParcelFileDescriptor.open(new File(getContext().getFilesDir(),"one.mp4"), ParcelFileDescriptor.MODE_READ_ONLY);
        }
        @Override public Cursor query(Uri uri,String[] projection,String where,String[] args,String order) {
            MatrixCursor c=new MatrixCursor(new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE});
            if(VIDEO.equals(uri))c.addRow(new Object[]{"one.mp4",new File(getContext().getFilesDir(),"one.mp4").length()});
            return c;
        }
        @Override public Uri insert(Uri u, ContentValues v){throw new UnsupportedOperationException();}
        @Override public int update(Uri u,ContentValues v,String s,String[] a){throw new UnsupportedOperationException();}
        @Override public int delete(Uri u,String s,String[] a){throw new UnsupportedOperationException();}
    }
}
