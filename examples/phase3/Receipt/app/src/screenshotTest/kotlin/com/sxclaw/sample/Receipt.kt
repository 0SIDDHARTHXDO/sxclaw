package com.sxclaw.sample
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.runtime.Composable
import androidx.compose.foundation.text.BasicText
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.sp
import com.android.tools.screenshot.PreviewTest

@PreviewTest
@Preview(name="Receipt", widthDp=320, heightDp=100, showBackground=true, backgroundColor=0xFFFFEEBB)
@Composable
fun Receipt() { BasicText("Order received", style = TextStyle(fontSize = 24.sp)) }
