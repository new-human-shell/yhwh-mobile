package org.yhwh.mixprobe;

import android.app.Activity;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.media.MediaMetadataRetriever;
import android.os.Bundle;
import android.os.Handler;
import android.util.Log;
import android.widget.TextView;

/** Separate application and UID, used only on the disposable emulator. */
public class Probe extends Activity {
    private static final String TAG = "AudioMixProbe";
    private final Handler handler = new Handler();
    private AudioTrack track;
    private AudioFocusRequest focus;
    private final Runnable reportPosition = new Runnable() {
        @Override public void run() {
            Log.i(TAG, "position " + track.getPlaybackHeadPosition());
            handler.postDelayed(this, 500);
        }
    };

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        TextView label = new TextView(this);
        label.setText("Background audio stream");
        setContentView(label);
        AudioAttributes attrs = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(attrs).setWillPauseWhenDucked(true)
                .setOnAudioFocusChangeListener(change -> Log.i(TAG, "focus-change " + change)).build();
        int result = getSystemService(AudioManager.class).requestAudioFocus(focus);
        if (result != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) throw new IllegalStateException("Audio focus denied");
        Log.i(TAG, "focus granted");
        int sampleRate = 16000;
        short[] tone = new short[sampleRate];
        for (int i = 0; i < tone.length; i++) tone[i] = (short)(800 * Math.sin(2 * Math.PI * 330 * i / sampleRate));
        track = new AudioTrack.Builder().setAudioAttributes(attrs)
                .setAudioFormat(new AudioFormat.Builder().setSampleRate(sampleRate)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO).setEncoding(AudioFormat.ENCODING_PCM_16BIT).build())
                .setTransferMode(AudioTrack.MODE_STATIC).setBufferSizeInBytes(tone.length * 2).build();
        if (track.write(tone, 0, tone.length) != tone.length || track.setLoopPoints(0, tone.length, -1) != AudioTrack.SUCCESS)
            throw new IllegalStateException("Could not initialize stream");
        track.play();
        handler.post(reportPosition);
    }

    @Override public void onDestroy() {
        handler.removeCallbacks(reportPosition);
        if (track != null) track.release();
        if (focus != null) getSystemService(AudioManager.class).abandonAudioFocusRequest(focus);
        super.onDestroy();
    }

    public static class Viewer extends Activity {
        @Override public void onCreate(Bundle saved) {
            super.onCreate(saved);
            Intent view = getIntent();
            if (!Intent.ACTION_VIEW.equals(view.getAction()) || view.getData() == null
                    || !"content".equals(view.getData().getScheme())) throw new IllegalArgumentException("Missing content grant");
            MediaMetadataRetriever media = new MediaMetadataRetriever();
            try {
                media.setDataSource(this, view.getData());
                if (!"yes".equals(media.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO))
                        || !"yes".equals(media.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_VIDEO)))
                    throw new IllegalStateException("Incomplete video");
                TextView label = new TextView(this);
                label.setText("System viewer read the video and audio tracks");
                setContentView(label);
            } finally {
                try { media.release(); } catch (java.io.IOException e) { throw new RuntimeException(e); }
            }
        }
    }
}
