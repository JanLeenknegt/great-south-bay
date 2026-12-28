# Great South Bay

Wind, tide, LIRR and ferry for today and tomorrow, as an installable web app.
## Run it on this computer
Double-click `start.cmd`, then open http://localhost:8080. It uses Node if installed, otherwise the copy inside VS Code. There are no packages to install.

    .\node.cmd --test                   (tests)
    .\node.cmd scripts/build-data.mjs   (refetch ferry and train schedules)

## Put it on a phone
Phones only install web apps from an `https://` address. `.github/workflows/publish.yml` hosts it free on GitHub Pages:

1. Create a GitHub repository and push this folder to its `main` branch. (With a free account the repository must be public.)
2. In the repository: Settings > Pages > Source: **GitHub Actions**.
3. Actions > "Refresh schedules and publish" > Run workflow. The address appears on the finished run.
4. Open it on the phone. iPhone: Share > Add to Home Screen. Android: menu > Install app.

It then refetches ferry schedules, service alerts and train times every hour from early morning to evening, New York time. GitHub emails you if a source stops working; the app keeps the last good copy.

## Where things are
- `site/` is the whole app. `site/lib/` holds the rules: `ferry.js` (page parser), `plan.js` (connections), `conditions.js` (wind, rain, tide).
- `scripts/build-data.mjs` fetches the ferry pages and LIRR feed into `site/data/schedules.json`. Those two sites block calls from a browser; the app fetches wind and tide directly.
- `test/fixtures/live-*.html` are the real ferry pages from 26 Dec 2026.

## Settled against the live sources (26 Dec 2026)
- **Ferry notes**: arrows on the page say which direction a note applies to, and the parser follows them. Cancelled trips are dropped. Unknown notes or footnotes show as "Check ferry note" on the card.
- **LIRR**: almost no train runs Penn to Bay Shore directly, so one change at Jamaica or Babylon is allowed: 5 minutes, or less where the LIRR times the connection. Penn Station only, not Grand Central.
- **Service alerts**: the ferry company's own banner is shown at the top of both days, with the time it was last checked. The boats stay listed: the app does not work out which ones an alert affects.
- **Return trains**: waits run from the ferry's departure. The first train from Bay Shore after 45 minutes is listed. If it leaves within 60 minutes, the next train from Babylon is listed too, as a fallback. If it leaves after more than 90, the first train from Babylon after 60 minutes is listed too.
- **Wind**: HRRR 3 km at 40.66, -73.20 (mid-bay). It covered both full days, so there is no "fine data ends" marker.
- **Rain dot**: probability of 50% or more, or at least 0.5 mm forecast in that hour (`RAIN_PROB`, `RAIN_MM`).
- **Tide**: NOAA 8515102 is "Bayshore, Long Island". Its predictions are for the Bay Shore side, not Fire Island.
- The lists show the whole day, including boats that have already left, so a picture saved after sailing keeps its ferry arrows.
