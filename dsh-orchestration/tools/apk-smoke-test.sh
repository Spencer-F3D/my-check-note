#!/bin/bash
# 最小 APK 建置煙霧測試:先確認這台機器真的能把 APK 做出來,
# 再投入正式版。全部用 build-tools 直接呼叫,不依賴 gradle(未安裝)。
set -u

SDK=/c/Users/user/Android/Sdk
BT=$SDK/build-tools/35.0.0
PLATFORM=$SDK/platforms/android-35/android.jar
OUT=/c/Users/user/Desktop/test/_apk_smoke

rm -rf "$OUT"
mkdir -p "$OUT/src/t/com/smoke" "$OUT/gen" "$OUT/classes" "$OUT/assets"

cat > "$OUT/AndroidManifest.xml" <<'XML'
<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="com.smoke">
  <uses-sdk android:minSdkVersion="24" android:targetSdkVersion="35" />
  <application android:label="Smoke" />
</manifest>
XML

cat > "$OUT/src/t/com/smoke/Main.java" <<'JAVA'
package t.com.smoke;
public class Main {
  public static int answer() { return 42; }
}
JAVA

echo '<html><body>smoke</body></html>' > "$OUT/assets/index.html"

set -e
echo "--- javac ---"
# JDK 21 只在 -source/-target 8 時才允許 -bootclasspath(Android 的 android.jar)。
# source 11 會直接報 "option --boot-class-path not allowed with target 11"。
javac -source 8 -target 8 -bootclasspath "$PLATFORM" -d "$OUT/classes" \
  "$OUT/src/t/com/smoke/Main.java" 2>&1 | grep -v "bootstrap class path" || true

echo "--- d8 ---"
java -cp "$BT/lib/d8.jar" com.android.tools.r8.D8 \
  --min-api 24 --output "$OUT" \
  $(find "$OUT/classes" -name '*.class')

echo "--- aapt2 link ---"
"$BT/aapt2.exe" link -o "$OUT/base.apk" -I "$PLATFORM" \
  --manifest "$OUT/AndroidManifest.xml" -A "$OUT/assets" \
  --min-sdk-version 24 --target-sdk-version 35

echo "--- add dex ---"
cd "$OUT" && cp base.apk unaligned.apk && \
  "$BT/aapt.exe" add unaligned.apk classes.dex >/dev/null

echo "--- zipalign + sign ---"
"$BT/zipalign.exe" -f 4 unaligned.apk aligned.apk
if [ ! -f debug.keystore ]; then
  keytool -genkeypair -keystore debug.keystore -storepass android -keypass android \
    -alias debug -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=Smoke, O=Test, C=TW" >/dev/null 2>&1
fi
java -jar "$BT/lib/apksigner.jar" sign --ks debug.keystore \
  --ks-pass pass:android --key-pass pass:android --out smoke.apk aligned.apk

echo "--- verify ---"
java -jar "$BT/lib/apksigner.jar" verify --print-certs smoke.apk | head -5
"$BT/aapt.exe" dump badging smoke.apk | head -4
ls -l smoke.apk
echo "SMOKE_OK"
