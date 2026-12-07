# Codenames Cup: setup guide

This takes about 20 minutes. You need your Google account (vasikyx@gmail.com) and a GitHub account.

## What each file does

| File | What it is |
|---|---|
| `index.html` + `app.js` | The public site: register a team, request a slot, groups, playoffs, rules |
| `admin.html` + `admin.js` | Your organiser page: approve requests, book/cancel, results, disqualify, settings |
| `shared.js` | Helpers both pages use (time slots, group tables, results) |
| `firebase.js` | Connects the site to your database. **The only file you must edit** |
| `style.css` | How everything looks |
| `firestore.rules` | Who may change what in the database. You paste it into Firebase |

---

## 1. Make the Firebase project

1. Go to https://console.firebase.google.com and sign in with **vasikyx@gmail.com**.
2. Click **Create a project** (or Add project). Name it e.g. `codenames-cup`. You can turn Google Analytics off.
3. On the project page, click the **web icon `</>`** ("Add app" → Web). Give it a nickname, don't tick Firebase Hosting, click **Register app**.
4. You now see a block called `firebaseConfig`. Copy the values into **`firebase.js`**, replacing the `PASTE_...` lines. It should look like this (with your own values):

   ```js
   const firebaseConfig = {
     apiKey: "AIza...",
     authDomain: "codenames-cup-12345.firebaseapp.com",
     projectId: "codenames-cup-12345",
     appId: "1:1234567890:web:abc123",
   };
   ```
   Extra lines Firebase gives you (storageBucket, messagingSenderId…) can stay, they don't hurt.
   This config is not a password: everyone can see it. The real protection is the rules in step 2.

## 2. Make the database

1. In the left menu open **Databases & Storage → Firestore** (older menus call it Build → Firestore Database).
2. Click **Create database**. If it asks for an edition, pick **Standard**. Location: one in **Europe**. Start in **production mode**. Click **Create**.
3. Open the **Rules** tab, delete everything there, paste the whole content of **`firestore.rules`**, and click **Publish**.

## 3. Turn on the admin login

1. In the left menu open **Authentication** (it may be under Security or Build) → **Get started**.
2. **Sign-in method** tab → **Google** → switch on **Enable** → choose your email as support email → **Save**.
3. **Settings** tab → **Authorized domains** → **Add domain** → type `YOURGITHUBNAME.github.io` (your real GitHub username) → Add.

## 4. Put the website online (GitHub Pages)

1. Go to https://github.com and sign in (or make a free account).
2. Click **+ → New repository**. Name: `codenames-cup`. Choose **Public**. Click **Create repository**.
3. Click **uploading an existing file**. Drag in all the files: `index.html`, `admin.html`, `app.js`, `admin.js`, `shared.js`, `firebase.js` (the one with your config), `style.css`. Click **Commit changes**.
4. Open the repository's **Settings → Pages**. Under "Build and deployment" choose **Deploy from a branch**, branch **main**, folder **/ (root)**, then **Save**.
5. Wait 1–2 minutes. Your site is at
   **https://YOURGITHUBNAME.github.io/codenames-cup/**
   and your organiser page at
   **https://YOURGITHUBNAME.github.io/codenames-cup/admin.html**

## 5. First start

1. Open the organiser page and click **Sign in with Google** (use vasikyx@gmail.com). The first time, it saves the default settings by itself. Teams can't register before this happens.
2. Under **Settings**, paste your WhatsApp/Discord group link, check the days and hours, and click **Save settings**.
3. Click **Turn on notifications** and allow them.
4. Send the public link to the group chat.

---

## Running the tournament

1. **Registration.** Teams register on the public page (max 14). When everyone is in, untick "Registration open" in Settings.
2. **Groups.** In **Teams**, click **Draw groups at random** (or set each team's group by hand).
3. **Matches.** Click **Create group matches + playoffs**. Every team now has its group matches, plus empty semifinals and a final.
4. **Booking.** Teams press **Request** on a free slot in the schedule and pick their match. You see it under **Booking requests**: press **Approve** (the match is booked) or **Decline**.
   You can also book directly with the time dropdown next to each match, and **Cancel booking** any time.
5. **Results.** After a match, pick the result in its dropdown (for example "Red Herrings wins 2–1"). The group tables update by themselves.
6. **Cheating.** In **Teams**, press **Disqualify**. All of that team's matches count as 0–2 losses. You can undo it.
7. **Playoffs.** When the groups are done, press **Put the top 2 of each group into the semifinals**. If two teams are tied, change the semifinal teams by hand in the dropdowns. The final fills itself with the semifinal winners.

## Good to know

- **Notifications** only work while the organiser page is open in your browser (a tab is enough on a laptop; on a phone the browser may pause it in the background). The page title also shows the number of waiting requests, e.g. "(2) Organiser".
- **Changing the admin email:** change it in `firebase.js` **and** in `firestore.rules` (then publish the rules again).
- **Changing the rules text:** it's plain text in `index.html`, in the "Rules" section.
- **Updating a file on GitHub:** open the file in the repository → pencil icon → edit → Commit. The site updates in about a minute (refresh with Ctrl+F5).
- **Testing on your own laptop:** opening `index.html` by double-click won't work (browsers block modules from files). Run `python -m http.server` in the folder and open http://localhost:8000.
- **Cost:** free. Firebase's free Spark plan allows 20,000 database writes per day; this tournament uses a few hundred.
