# 保留 AndroidX WebKit 桥接组件
-dontwarn androidx.**
-keep class androidx.webkit.** { *; }

# 保留暴露给前端 WebView 的 @JavascriptInterface 原生桥接方法，防止 R8 混淆导致调用失效
-keepattributes JavascriptInterface
-keepclassmembers class com.dsh.apextracker.MainActivity$ApexNativeBridge {
    @android.webkit.JavascriptInterface <methods>;
}
