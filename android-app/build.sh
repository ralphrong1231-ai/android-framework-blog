#!/bin/bash
set -e
export JAVA_HOME=$HOME/workspace/android-tools/jdk17
export PATH=$JAVA_HOME/bin:$PATH
SDK=$HOME/workspace/android-tools/sdk
BT=$SDK/build-tools/34.0.0
ANDROID_JAR=$SDK/platforms/android-34/android.jar
APP=$HOME/workspace/android-app
BUILD=$APP/build
rm -rf $BUILD && mkdir -p $BUILD/gen $BUILD/classes $BUILD/dex

echo "[1/6] aapt2 compile"
$BT/aapt2 compile --dir $APP/res -o $BUILD/compiled.zip

echo "[2/6] aapt2 link"
$BT/aapt2 link -I $ANDROID_JAR \
  --manifest $APP/AndroidManifest.xml \
  -A $APP/assets \
  --java $BUILD/gen \
  -o $BUILD/unsigned.apk \
  $BUILD/compiled.zip

echo "[3/6] javac"
find $APP/src $BUILD/gen -name "*.java" > $BUILD/sources.txt
javac -encoding UTF-8 -source 8 -target 8 -bootclasspath $ANDROID_JAR \
  -d $BUILD/classes @$BUILD/sources.txt 2>/dev/null || \
javac -encoding UTF-8 --release 8 -cp $ANDROID_JAR \
  -d $BUILD/classes @$BUILD/sources.txt

echo "[4/6] d8"
$BT/d8 --lib $ANDROID_JAR --min-api 24 --output $BUILD/dex \
  $(find $BUILD/classes -name "*.class")

echo "[5/6] package + zipalign"
cd $BUILD/dex && zip -q $BUILD/unsigned.apk classes.dex
$BT/zipalign -f -p 4 $BUILD/unsigned.apk $BUILD/aligned.apk

echo "[6/6] sign"
if [ ! -f $APP/rablog.keystore ]; then
  keytool -genkeypair -keystore $APP/rablog.keystore -alias rablog \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass rablog2026 -keypass rablog2026 \
    -dname "CN=RalpRong, OU=RA, O=RA Blog, L=Shenzhen, ST=Guangdong, C=CN"
fi
$BT/apksigner sign --ks $APP/rablog.keystore \
  --ks-pass pass:rablog2026 --key-pass pass:rablog2026 \
  --out $APP/RA-blog.apk $BUILD/aligned.apk

echo "DONE: $APP/RA-blog.apk"
ls -lh $APP/RA-blog.apk
