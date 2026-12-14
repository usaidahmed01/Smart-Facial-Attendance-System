# Put SmartFace online (free)

The app runs on **Hugging Face Spaces** (free, 16 GB RAM, enough for the face
models) and the database runs on **Neon** (free PostgreSQL). You get a
permanent link like `https://yourname-smartface.hf.space`.

You need about 30 minutes. Steps 1 to 3 are done in the browser.

## 1. Create the database (Neon)

1. Sign up at https://neon.tech (the free plan is enough).
2. Create a project:
   - Name: `smartface`
   - Postgres version: the newest offered
   - Region: **AWS US East (N. Virginia)**, close to the Hugging Face servers, which keeps the app fast.
3. On the project dashboard, click **Connect**.
   - Turn **Connection pooling OFF** (SmartFace uses locks that need a direct connection).
   - Copy the connection string. It looks like
     `postgresql://neondb_owner:xxxx@ep-xxxx.us-east-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require`

You don't need to create any tables. SmartFace creates them on first start.

## 2. Create the Space (Hugging Face)

1. Sign up at https://huggingface.co.
2. Click your profile picture → **New Space**.
   - Space name: `smartface`
   - SDK: **Docker**, template **Blank**
   - Hardware: **CPU basic (free)**
   - Visibility: **Public**
3. In the new Space open **Settings → Variables and secrets → New secret**, and add two secrets:

| Name | Value |
|---|---|
| `DATABASE_URL` | the Neon connection string from step 1 |
| `SMARTFACE_JWT_SECRET` | a long random text, made with the command below |

To make the secret, run this in PowerShell and copy what it prints:

```powershell
-join ((48..57)+(65..90)+(97..122) | Get-Random -Count 60 | ForEach-Object {[char]$_})
```

## 3. Create an upload token

Go to https://huggingface.co/settings/tokens → **Create new token** → type
**Write** → create it, then copy the token. Treat it like a password.

## 4. Upload the project

In PowerShell, inside the `Smart-Facial-Attendance-System` folder, run (replace
`yourname` with your Hugging Face username):

```powershell
powershell -ExecutionPolicy Bypass -File deploy\push_to_huggingface.ps1 -Space yourname/smartface
```

When a sign-in window appears, enter your Hugging Face **username**, and paste
the **token** as the password.

## 5. Open it

Hugging Face now builds the app. Watch the **Logs** tab on the Space page. The
first build takes 10 to 15 minutes. When it shows **Running**, open:

**https://yourname-smartface.hf.space**

Use this direct link, not the huggingface.co/spaces page: the camera and
sign-in don't work inside that page's embedded frame. Create the first teacher
account and you're live.

## Good to know

- **Sleeping:** a free Space sleeps after 48 hours with no visitors. Opening the
  link wakes it, which takes 1 to 2 minutes.
- **Face photos and backup files** are kept on the Space's disk, which is wiped
  when the Space restarts. Recognition keeps working, because the face data it
  uses is saved in the database. Only the photo previews on the enrollment page
  disappear. Download any backup you want to keep.
- **Updating:** after you change the code, run the step 4 command again.
- **Local use is unchanged:** `start_smartface.ps1` and `npm run dev` work as before.
