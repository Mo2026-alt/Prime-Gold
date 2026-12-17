PRIME GOLD FOR INTERNET - Android app project
==============================================

WHAT THIS IS
An Android Studio project. It wraps the customer app (app/src/main/assets/index.html)
so it installs like a normal Android app. Phone numbers open the dialer, WhatsApp
buttons open WhatsApp, and the app works offline (fonts load when online).

BUILD THE APK (Windows, one time, about 30 minutes the first time)
1. Install Android Studio (free): https://developer.android.com/studio
2. Open Android Studio > Open > choose this folder (PrimeGold). Wait for "Gradle sync" to finish.
   Say yes if it asks to install an SDK platform or update the wrapper.
3. Menu: Build > Build Bundle(s) / APK(s) > Build APK(s).
4. When it says "APK(s) generated", click "locate". The file is
   app\build\outputs\apk\debug\app-debug.apk
5. Send that APK file to customers (WhatsApp, Telegram, a download link).
   On their phone: open the file > allow "install unknown apps" for that app > Install.

SIGNED APK FOR SHARING / PLAY STORE (recommended once it works)
Build > Generate Signed Bundle / APK > APK > create a new keystore (keep the .jks file and
passwords safe, you need the same keystore for every future update) > release.
Google Play also needs a developer account (one-time USD 25) and an .aab bundle.

CHANGE THE DEFAULT PLANS, RESELLERS, PHONES
Easiest: inside the app, Home > "App admin". Create a PIN, then add or edit plans,
resellers, news and phone numbers. These edits are saved on THAT phone only.
To change what every customer sees, edit the defaults at the top of
app/src/main/assets/index.html (the DEFAULTS block), then build a new APK
and raise versionCode in app/build.gradle.

UPDATE ALL CUSTOMERS WITHOUT A NEW APK (optional)
1. In the app admin, press "Copy settings" and save the text as prime-gold.json.
2. Upload that file anywhere public over https (for example a GitHub repository,
   use the "raw" link).
3. Paste the link into REMOTE_URL near the top of the script in assets/index.html,
   build the APK one more time. From then on, edit the JSON file and customers get the
   new plans next time they open the app.

LOGO
Replace the PNG files in app/src/main/res/mipmap-*/ic_launcher.png with your logo
(48, 72, 96, 144 and 192 px squares).
