# Testing Kaarjoo on a Mac

Kaarjoo's macOS app is built and checked automatically on GitHub's Mac machines, but nobody has used
it on a real Mac yet. This guide is for the first testers. A test takes about an hour.

## What is already checked automatically (CI, every change)

`scripts/mac-app-check.sh` runs on a GitHub-hosted Apple Silicon Mac after each build:

- the disk image opens and holds the app;
- the app, its Node runtime and the local-AI library exist for both Apple Silicon and Intel;
- the whole app carries a valid ad-hoc signature;
- with the app's own Node, the engine answers, reads two synthetic résumés (PDF and Word) and loads
  the local-AI library, on Apple Silicon and on Intel code through Rosetta;
- the app opens and stays open on both, with its engine running, and creates its database.

`scripts/webkit-screens.mjs` takes pictures of the main screens in WebKit (the engine of the Mac
window) and Chromium, in English and Persian, and flags pages wider than the window.

What CI cannot check: macOS's first-open prompt for a downloaded app, a real GPU (GitHub's Macs have
none), Chrome or Edge driven by the app, and how the app feels in use.

## Before you start

- macOS 11 (Big Sur) or later, Apple Silicon (M1–M4) or Intel. *Apple menu > About This Mac* says which.
- About 3 GB free for the AI models (about 2 GB on an 8 GB Mac, which uses the small model).
- Google Chrome or Microsoft Edge, for the form-filling test.
- A résumé to try, ideally your own (it never leaves the Mac).

## Installing

1. Open `Kaarjoo_1.0.0_universal.dmg` and drag **Kaarjoo** into **Applications**.
2. Open Kaarjoo from Applications. The app is not signed with an Apple Developer ID yet, so macOS stops it:
   - **macOS 15 (Sequoia) and later:** macOS says it could not verify Kaarjoo. Click **Done**, open
     *System Settings > Privacy & Security*, scroll down, and click **Open Anyway** next to Kaarjoo.
     Confirm with your password.
   - **macOS 14 and earlier:** right-click Kaarjoo in Applications, choose **Open**, then **Open** again.
3. If macOS says the app **is damaged and can't be opened**, that is a bug to report (the app's
   signature should prevent it). As a workaround, run `xattr -dr com.apple.quarantine /Applications/Kaarjoo.app`
   in Terminal and open it again.

## What to try

| # | Step | What should happen |
|---|------|--------------------|
| 1 | Open the app | The Today screen appears within a few seconds; the app stays open. |
| 2 | Upload a résumé (PDF, Word or a photo) | Name, experience, education and skills are filled in. |
| 3 | In Settings, download the model marked "Recommended for this computer" and BGE-M3 | Both finish; on an 8 GB Mac the recommended one is Qwen2.5 1.5B, and larger models say the Mac has too little memory. |
| 4 | Continue to preferences, then search | Jobs appear and are scored; the numbers on the search screen count up. |
| 5 | Open a job | The posting, the match explanation and the company appear. |
| 6 | Make a tailored résumé and cover letter | Both appear; nothing in them is invented. |
| 7 | Fill an application in Review mode | Chrome or Edge opens, fields are filled, and it stops before sending. |
| 8 | Switch to Persian (Settings) | Everything reads right to left, in the Vazirmatn font. |
| 9 | Switch between light and dark | Both look right. |
| 10 | Press ⌘K | The command palette opens. |
| 11 | Quit and open the app again | Your profile and jobs are still there. |

## What to send back

- Your Mac's chip (Apple M1–M4 or Intel) and macOS version.
- For anything that went wrong: a screenshot (⇧⌘4) and what you did just before.
- The app's log, from Finder: *Go > Go to Folder…*, paste
  `~/Library/Application Support/com.kaarjoo.desktop/logs`, and send the newest `kaarjoo.*.log`.
  The log holds no résumé text.
- Anything that looked different from the Windows app, or out of place in Persian.
