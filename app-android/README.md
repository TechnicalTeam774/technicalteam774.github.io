# Kashier FinOps — Android app (APK)

The app is the live portal (https://technicalteam774.github.io/tools/) in a
Trusted Web Activity: Chrome opens it full screen, with Google sign-in as in
the browser. No portal code and no data are inside the APK, so a change that
goes live on the site reaches the app at once. Rebuild only to change the
icon, name or version.

Build (needs JDK 17+, Android SDK platform 35, Gradle 8.x):

    export ANDROID_HOME=/path/to/android-sdk
    export KFO_KEYSTORE=/path/to/kfo-release.jks KFO_KEY_ALIAS=kfo KFO_KEYSTORE_PASS=...
    gradle assembleRelease      # → app/build/outputs/apk/release/app-release.apk

The signing key is never in this repo. Its SHA-256 fingerprint is listed in
/.well-known/assetlinks.json; if it does not match, the app still works but
shows a browser address bar. Raise versionCode in app/build.gradle for each
new build.
