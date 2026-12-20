package cc.cd.noteaa.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;

import com.google.androidbrowserhelper.trusted.LauncherActivity;

/**
 * LauncherActivity TWA Noteaa dengan pengaman tambahan saat start.
 *
 * Library android-browser-helper menjalankan langkah pendukung (misalnya
 * mengaktifkan ManageDataLauncherActivity) di dalam onCreate()/launchTwa().
 * Bila langkah tersebut atau inisialisasi lain gagal, kegagalan ditangkap di
 * sini dan pengguna dialihkan ke browser agar aplikasi tidak force close.
 */
public class NoteaaLauncherActivity extends LauncherActivity {
    private static final String TAG = "NoteaaLauncher";
    private static final String FALLBACK_URL = "https://noteaa.cc.cd";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        try {
            super.onCreate(savedInstanceState);
        } catch (RuntimeException error) {
            Log.e(TAG, "Gagal memulai Noteaa; membuka di browser.", error);
            openBrowserFallback();
        }
    }

    @Override
    protected void launchTwa() {
        try {
            super.launchTwa();
        } catch (RuntimeException error) {
            Log.e(TAG, "Gagal meluncurkan Trusted Web Activity; membuka di browser.", error);
            openBrowserFallback();
        }
    }

    private void openBrowserFallback() {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(FALLBACK_URL));
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            startActivity(intent);
        } catch (ActivityNotFoundException | SecurityException error) {
            Log.e(TAG, "Tidak ada browser yang dapat membuka Noteaa.", error);
        } finally {
            finish();
        }
    }
}
