# Permanent Android Keystore Setup (1-Minute One-Time Guide)

To allow Android to install new **Brotherhood'S** APK updates smoothly over existing versions (preserving all user data and preventing `Failed to install (-7)` / `INSTALL_FAILED_UPDATE_INCOMPATIBLE`), every GitHub Release must be signed with the **exact same keystore**.

## 1. Generate Your Keystore Once

Run this single command on your computer (requires Java `keytool`):

```bash
keytool -genkeypair -v -keystore brotherhoods-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias brotherhoods
```

Keep `brotherhoods-release.jks` and the password safe forever (never commit `.jks` files to GitHub — `.gitignore` already blocks them).

## 2. Convert the Keystore to Base64

- **macOS / Linux:**
  ```bash
  base64 -w 0 brotherhoods-release.jks
  ```
  *(On macOS without `-w`, run `base64 -i brotherhoods-release.jks | tr -d '\n'`)*

- **Windows (PowerShell):**
  ```powershell
  [Convert]::ToBase64String([IO.File]::ReadAllBytes("brotherhoods-release.jks"))
  ```

## 3. Add the 4 GitHub Secrets

Open your repo on GitHub → **Settings → Secrets and variables → Actions → New repository secret**, and add:

| Secret Name | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Full single-line Base64 output from Step 2 |
| `ANDROID_KEYSTORE_PASSWORD` | The keystore password you entered in Step 1 |
| `ANDROID_KEY_ALIAS` | `brotherhoods` |
| `ANDROID_KEY_PASSWORD` | The key password (same as keystore password if you pressed Enter) |

Once saved, push any change to `main` (or trigger **Actions → Build & Release Android APK → Run workflow**). Every future release will automatically verify and print the identical **Signing SHA-256** fingerprint so updates overwrite smoothly in-place.

> **Note:** If you previously installed an unsigned/debug APK before setting up this keystore, uninstall it **once** before installing the first permanently signed release APK. After that, all future updates install cleanly over the previous version.
