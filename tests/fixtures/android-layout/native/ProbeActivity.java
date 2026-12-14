package com.sxclaw.sample;

import android.app.Activity;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

// Disposable debug APK only. The runner reads this app's own result file.
public final class ProbeActivity extends Activity {
  private InvoiceView findInvoice(View view) {
    if (view instanceof InvoiceView) return (InvoiceView)view;
    if (view instanceof ViewGroup) {
      ViewGroup group=(ViewGroup)view;
      for (int i=0; i<group.getChildCount(); i++) {
        InvoiceView found=findInvoice(group.getChildAt(i));
        if (found!=null) return found;
      }
    }
    return null;
  }

  @Override public void onCreate(Bundle state) {
    super.onCreate(state);
    setContentView(R.layout.invoice);
    InvoiceView invoice=findInvoice(getWindow().getDecorView());
    if (invoice==null) throw new IllegalStateException("Invoice view missing");
    invoice.postOnAnimation(() -> invoice.post(() -> {
      if (!invoice.isShown() || invoice.getWidth()<1 || invoice.getHeight()<1 ||
          !"JNI subtotal: 42".contentEquals(invoice.getText())) return;
      String result="42 "+System.getProperty("os.arch");
      try (FileOutputStream out=openFileOutput("verified.txt",MODE_PRIVATE)) {
        out.write(result.getBytes(StandardCharsets.UTF_8));
      } catch(IOException error) {
        throw new IllegalStateException(error);
      }
    }));
  }
}
