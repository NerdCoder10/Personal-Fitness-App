# Turning on "Sign in with Google"

Physique AI saves each user's plan and weigh-ins to **their own Google Drive**,
in a hidden app-data folder that only this app can read. There is no server or
database to run, and no cost. You only need a free Google OAuth client ID.

Until you add one, the sign-in button stays hidden and the app saves data only
on each device.

## 1. Host the app on HTTPS

Google sign-in only works from `https://` sites (or `http://localhost` for testing).
The simplest option is GitHub Pages. The repo already has a workflow
(`.github/workflows/pages.yml`) that runs the tests and publishes the site on every push to
`main`. Turn it on once: in the repo, go to **Settings → Pages → Build and deployment**, set
**Source** to *GitHub Actions*, then re-run the workflow from the **Actions** tab (or push to `main`).
Your site will be at `https://<your-username>.github.io/<repo-name>/`.

## 2. Create the Google client ID (about 5 minutes)

1. Open <https://console.cloud.google.com/> and create a project (e.g. "Physique AI").
2. Go to **APIs & Services → Library**, search for **Google Drive API**, and click **Enable**.
3. Go to **Google Auth Platform** (also called **OAuth consent screen**):
   - **Branding:** set the app name, a support email, and your site's URL.
   - **Audience:** choose **External**. While the app is in *Testing*, only the
     Google accounts you add under **Test users** (up to 100) can sign in.
   - **Data access:** add these scopes: `.../auth/drive.appdata`, `openid`, `email`, `profile`.
4. Go to **Clients → Create client**:
   - Application type: **Web application**
   - **Authorized JavaScript origins:** add your site's origin, e.g.
     `https://<your-username>.github.io`, and `http://localhost:8080` for local testing.
     (Origins only, no paths. No redirect URIs are needed.)
5. Copy the **Client ID**. It looks like `1234567890-abc...apps.googleusercontent.com`.

## 3. Put the client ID in the app

Edit `js/config.js`:

```js
export const GOOGLE_CLIENT_ID = '1234567890-abc123.apps.googleusercontent.com';
```

Commit and push. A client ID is public by design, so it is safe to commit.
Reload the site and a **Sign in** button appears in the header.

## 4. Open it to everyone

When you're ready for anyone to sign in, go to **Audience** and click **Publish app**.
Google may ask you to verify the app (for example, to confirm your domain and
privacy policy) before users outside your test list can sign in without a warning
screen. Follow the steps the console shows.

## How it works for users

- **Sign in:** a Google popup appears. The app reads the user's name and email, then
  loads their saved data. If the device already holds data, the user chooses whether
  to combine it with the account data or use only the account data.
- **Auto-save:** every change is saved to the user's Drive a moment later. The header
  shows *Saving…* then *Saved ✓*.
- **Other devices:** signing in anywhere loads the same plan and weigh-ins. Weigh-ins
  from different devices are combined by date, and deletions carry over.
- **Session expiry:** Google tokens last about an hour. When one expires, the header
  shows **Resume sync**; one click continues. Nothing is lost, because data is always
  kept on the device too.
- **Sign out:** the user can keep the data on the device or clear it (recommended on
  shared computers). **Delete all my data** in the footer can also delete the copy
  stored in their Google account.
- Users can remove the app's access at any time from
  <https://myaccount.google.com/permissions>.
