package com.sxclaw.qa.powerlab;

import android.app.Activity;
import android.os.Bundle;
import android.os.SystemClock;
import android.widget.Button;

/** A short foreground workload with no dependencies or permissions. */
public final class MainActivity extends Activity {
    private Button button;
    private volatile boolean running;
    private volatile int checksum;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        button = new Button(this);
        button.setAllCaps(false);
        button.setText("Start 30-second memory and CPU sample");
        button.setOnClickListener(view -> {
            if (!button.isEnabled()) return;
            running = true;
            button.setEnabled(false);
            button.setText("Processing 16 MiB of sample data");
            new Thread(this::process, "PowerLab").start();
        });
        setContentView(button);
    }

    private void process() {
        long end = SystemClock.elapsedRealtime() + 30000;
        byte[] data = new byte[16 * 1024 * 1024];
        int value = 7;
        while (running && SystemClock.elapsedRealtime() < end) {
            for (int i = 0; i < data.length; i += 64) {
                data[i] = (byte)(value * 31 + i);
                value += data[i];
            }
            checksum = value;
            SystemClock.sleep(4);
        }
        runOnUiThread(() -> {
            running = false;
            button.setText("Run again");
            button.setEnabled(true);
        });
    }

    @Override protected void onPause() {
        running = false;
        super.onPause();
    }
}
