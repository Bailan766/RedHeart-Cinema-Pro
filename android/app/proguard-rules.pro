-keepattributes *Annotation*
-keep class com.redheart.cinemapro.MainActivity { *; }
-keep class com.redheart.cinemapro.MainActivity$* { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-dontwarn org.json.**
