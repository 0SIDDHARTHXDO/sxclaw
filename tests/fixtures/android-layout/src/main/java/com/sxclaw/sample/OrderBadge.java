package com.sxclaw.sample;
public final class OrderBadge extends android.widget.TextView {
  public OrderBadge(android.content.Context context, android.util.AttributeSet attrs) {
    super(context,attrs);
    setText("Order #42");
    setTextColor(0xff84efbc);
    setTextSize(30f);
    setGravity(android.view.Gravity.CENTER);
  }
}
