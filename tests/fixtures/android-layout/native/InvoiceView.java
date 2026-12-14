package com.sxclaw.sample;
public final class InvoiceView extends android.widget.TextView {
  static { System.loadLibrary("invoice"); }
  private static native int subtotal();
  public InvoiceView(android.content.Context context, android.util.AttributeSet attrs) {
    super(context,attrs);
    if (subtotal()!=42) throw new IllegalStateException("Incorrect invoice subtotal");
    setText("JNI subtotal: " + subtotal());
    setTextColor(0xffffffff);
    setTextSize(24f);
    setGravity(android.view.Gravity.CENTER);
    setBackgroundColor(0xff22614b);
  }
}
