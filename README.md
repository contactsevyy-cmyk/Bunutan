# Bunutan — Christmas Secret Santa

A tiny, mobile-friendly Secret Santa app built with plain HTML, CSS, and JavaScript. It has no build step. Supabase's free tier provides the database, anonymous participant access through protected database functions, and organizer sign-in.

## 1. Set up Supabase

1. Go to [supabase.com](https://supabase.com), create a free account, then click **New project**. Pick a project name, create a strong database password, and choose a nearby region. Wait until the project says it is ready.
2. In your project, open **SQL Editor** in the left menu, choose **New query**, open `supabase/schema.sql` from this folder, and copy/paste the whole file into the query. Replace the one `ADMIN_EMAIL_HERE` value in the SQL with the exact email you will use as organizer. Click **Run**. If you already ran an earlier version of this schema, run this updated file again to add the invite-code support and replace the old participant functions.
3. If the SQL Editor says the `pgcrypto` extension cannot be installed in the `extensions` schema, open **Database > Extensions**, enable **pgcrypto**, then run the SQL again.
4. For the backup automatic draw, open **Database > Extensions**, search for **pg_cron**, and enable it. Then open **SQL Editor > New query** and run:

   ```sql
   select cron.schedule(
     'bunutan-draw-every-minute',
     '* * * * *',
     $$select public.run_draw_if_due();$$
   );
   ```

   The lazy trigger also runs when the app checks status or a participant uses a public action, so the draw does not depend on cron. The cron job is a backup and checks every minute.
5. Open **Authentication > Users**, click **Add user** (or **Create new user**), and create an account with the same organizer email used in the SQL and a strong password. There is no public admin sign-up page.
6. To use the organizer dashboard, open `admin.html` at your deployed site and sign in with that email and password.
7. In **Registration**, set a group invite code before opening registration. Use at least 16 random characters if possible. Copy or write it down before saving; the app stores only a salted hash, so the original code cannot be recovered. Send the code privately to your friends along with the site link. Anyone who wants to join, edit, or see a result must enter the current code. Changing it immediately invalidates the old code.

## 2. Add your project keys

In Supabase, open **Project Settings > API** (sometimes shown as **Project Settings > Data API**). Copy **Project URL** and the **anon/public** key into `config.js`:

```js
window.BUNUTAN_CONFIG = {
  SUPABASE_URL: "https://your-project.supabase.co",
  SUPABASE_ANON_KEY: "your-anon-public-key"
};
```

The anon key is designed to be public. Row Level Security and the database functions protect the data. **Never put your `service_role` key in this app or in a public website.**

## 3. Deploy free and share the link

### Netlify Drop (quickest)

1. Save all files, including the `supabase` folder, in one folder on your computer.
2. Visit [app.netlify.com/drop](https://app.netlify.com/drop) and sign in or create a free Netlify account.
3. Drag the whole app folder onto the Drop area. Wait for the upload to finish; Netlify shows your public website link.
4. Open the link on your phone to check it. Share that link in the family group chat. The organizer dashboard is the same address with `/admin.html` at the end.
5. When you change files later, drag the updated folder onto the site's deploy area in Netlify.

### GitHub Pages (alternative)

1. Sign in to GitHub and create a **Public** repository.
2. Click **Add file > Upload files**, upload the app files and the `supabase` directory, then click **Commit changes**.
3. Open the repository **Settings > Pages**. Under **Build and deployment**, choose **Deploy from a branch**, select `main` and `/ (root)`, then click **Save**.
4. Wait for the Pages link to appear on that screen. Share it in the family chat; the organizer page is `/admin.html`.

## 4. Test with a short deadline

1. Sign in at `/admin.html`, open **Registration**, set an invite code, enter `0.033` hours (about 2 minutes), and click **Open / extend registration**.
2. In a private/incognito browser window or on a phone, open the public link, enter the invite code, and add four dummy participants with different names and PINs. (Use the organizer's **People** tab to add participants instead if preferred; the app generates a PIN for each admin-added participant.)
3. Wait until the deadline passes. The app checks status every 30 seconds; reload the page or wait for the backup cron check to see the draw.
4. Test each participant's result with their name and PIN. Confirm the recipient is different for each giver, and each participant appears once as a recipient.
5. Return to the organizer page, choose **Registration > Reset everything…**, confirm twice, then open the real registration period (normally 48 hours).

## 5. Participant instructions

Send this message in your group chat:

> 🎄 Christmas Bunutan is open! Join here: **[paste your public link]**  
> Tap **Join**, enter our invite code: **[paste code privately]**, enter your name, make a 4-digit PIN you can remember, and add a few gift ideas. Keep both the invite code and your PIN safe! You can edit your wish list until registration closes. After the countdown, come back, tap **See my result**, and enter the same invite code, name, and PIN to see who you’re giving a gift to. 🎁

## Privacy and safety notes

- Participants use only the public functions. They cannot directly read any table or see anyone else's wish list or assignment.
- The site link itself is public, but joining, editing, and viewing results require the organizer's current group invite code. The invite code is checked on the server and stored only as a salted hash. Share it privately; anyone who learns the code can use those participant actions.
- Only the one organizer email configured in `schema.sql` can read the complete history or use organizer actions. Choose a strong Supabase Auth password.
- PINs are stored as salted `pgcrypto` hashes, not plain text. An organizer-created or reset PIN is returned once so it can be given to the participant.
- Five incorrect invite-code or PIN attempts for a name lock that name's participant actions for five minutes.
- Names are trimmed and unique regardless of capitalization. The draw is one randomly shuffled cycle: no one draws themselves, and everyone gives to and receives from exactly one person.
- If fewer than three participants have joined at the deadline, registration closes without a draw. The organizer dashboard explains this; extend registration to let more people join.
- The database uses Supabase server time for deadlines. The browser countdown is only a display.
