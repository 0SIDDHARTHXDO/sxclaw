package com.sxclaw.sample

import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.runtime.*
import androidx.compose.foundation.text.BasicText
import androidx.compose.ui.Modifier
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.sp

@Preview
@Composable
fun OrderCounter() {
    var count by remember { mutableStateOf(0) }
    BasicText("Orders $count", Modifier.fillMaxSize().clickable { count++ }, style = TextStyle(fontSize = 48.sp))
}
