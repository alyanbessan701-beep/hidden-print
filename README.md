<div dir="rtl">

# بصمة خفيّة

[افتح التطبيق](https://alyanbessan701-beep.github.io/hidden-print/)

تطبيق يخفي نصاً أو صوراً أو فيديو أو ملفات داخل صورة أو فيديو أو صوت أو نص أو أي ملف، بكلمة سر، ثم يستخرجها. يعمل في المتصفح ويمكن تثبيته على اللابتوب والهاتف، بالعربية والإنجليزية. كل شيء يتم على جهازك، ولا يُرسل أي ملف إلى أي خادم.

- **صورة عادية:** تتسع لنحو 3 كيلوبايت، ومصممة لتتحمل ضغط تطبيقات المراسلة.
- **كملف:** تتسع لأكثر (حتى 200 ميغابايت)، وترسل كـ«مستند» فقط، لأن الضغط يمسح المخفي.
- لا يمكن استرجاع المحتوى إذا نُسيت كلمة السر.

</div>

# Hidden Print

[Open the app](https://alyanbessan701-beep.github.io/hidden-print/)

Hides text, pictures, videos or files inside a picture, video, audio clip, text or any file, with a password, and extracts them again. Runs in the browser and can be installed on laptops and phones, in Arabic and English. Everything happens on the device; no file is sent to a server.

- **As a normal photo:** holds about 3 KB and is designed to survive messaging-app compression.
- **As a file:** holds more (up to 200 MB); send it only as a document, because compression destroys the hidden content.
- The content cannot be recovered if the password is forgotten.

## How it works

- Encryption: AES-256-GCM, with a key made from the password by PBKDF2-SHA-256 (600,000 rounds), using the browser's WebCrypto.
- Hiding: pixel colours (PNG), low-frequency picture detail with error correction (JPEG), invisible characters (text), or a block that players skip (video, audio and other files).
- Encryption protects the content. Hiding is not proof against forensic analysis: a specialist may be able to tell that something was added.

## Run and test

Needs Node.js. There is nothing to install.

```
npm start   # http://localhost:8123
npm test
```

The app itself is the `app` folder.
