# 🚌 ShiokBus

> **Ride comfortable, every time.**

A mobile-first Singapore bus app with real-time arrivals, full route exploration, private bus services, and a **sun seat recommendation** — so you always know which side of the bus to sit on to stay in the shade.

**Live at → [shiokbus.web.app](https://shiokbus.web.app)**

---

## Screenshots

| Arrivals | Seat advice | Live buses | Route |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/stop-arrivals.jpg" width="230" alt="Stop page with a pill for each bus, its next three times and how full it is"> | <img src="docs/screenshots/seat-advice.jpg" width="230" alt="An opened bus advising the right side for shade, with a seat map"> | <img src="docs/screenshots/live-map.jpg" width="230" alt="Live map of service 291 with its buses along the route"> | <img src="docs/screenshots/route-page.jpg" width="230" alt="Route page of service 14 with one stop opened"> |
| **Seating** | **Trip planner** | **My Buses (light theme)** | **Campus shuttles** |
| <img src="docs/screenshots/seating.jpg" width="230" alt="A trip on service 851 on a map, with a slider for the boarding time and the side to sit on"> | <img src="docs/screenshots/trip-planner.jpg" width="230" alt="Three routes from Tampines to Orchard, with the first one opened"> | <img src="docs/screenshots/my-buses-light.jpg" width="230" alt="Pinned buses at three stops, with where they go, live times, bus types and crowd levels"> | <img src="docs/screenshots/campus-shuttles.jpg" width="230" alt="NTU Brown and Red shuttles listed with public bus 179"> |

*Taken from the live site on 27 December 2026.*

## Video demo

https://github.com/user-attachments/assets/290bc199-fff0-4d6c-9874-3f6874a04950

*1 min 43 s, with sound and captions. Made on 27 December 2026 with live data from that morning.*

---

## Features

### Finding your way around
| Page | What it is for |
| :--- | :--- |
| **Saved** | My Buses (pinned buses with live times), and saved stops, buses and trips |
| **Buses** | Every service, searchable by number, with its route |
| **Stops** | Arrivals at a stop, found by name, road, code, **Near Me** or bus interchange |
| **Plan** | Trips from one stop to another |

The four pages are at the bottom of the screen on phones and at the top on wider screens. **News**, the **MRT Map** and **Settings** are in the header.

### Real-time arrivals
- One row per bus: a pill in the operator's colour with where it comes from, its number and where it is going, then the next three times. The icon under each time shows the bus type (single deck, double deck, bendy) and its colour shows the crowd (green for seats, orange for standing, red for limited standing)
- Times refresh every 30 seconds, with their age shown. Anything you have opened stays open
- Tap a row for its actions: **Route**, **Alert Me**, **My Buses**, **First / Last** and **Save**, plus which side to sit on
- When the first bus is standing room only and one with seats is close behind, a line says **Next Bus Has Seats** and how many minutes later it comes
- In the last hour a row says when the **Last Bus** is. Buses that are not running are listed under **Not Running Now**, with their next first bus. On days when a notice changes the hours, it says so instead of giving the usual time
- A rain badge appears on a stop when the data.gov.sg 2-hour forecast expects rain nearby
- At an interchange with a berth plan (Punggol, Sengkang, Toa Payoh, Hougang Central, Ang Mo Kio, Clementi, Bedok, Serangoon, Jurong East, Bukit Batok, Pasir Ris, Woodlands, Eunos, Yio Chu Kang, Sembawang, Bishan and Boon Lay so far), each service says which **Berth** it leaves from, and a map button shows where the berths are. Yishun, Choa Chu Kang, Bukit Panjang, Tengah, Jurong Town Hall, Bukit Merah, HarbourFront, Joo Koon, Buangkok, Woodleigh, Punggol Coast, Tampines North and Tampines Concourse have no layout map yet, so their button shows the berth list only

### My Buses and arrival alerts
- Two lists, **Going Out** and **Going Home**, each with up to 10 buses at the stops where you take them. A tap switches. It opens on the list used last on that device, or always on the one chosen in **Settings > My Buses Opens On**. Press and hold a stop, or one of several buses at a stop, to drag it to another place. **Edit** removes a bus or moves it to the other list
- Their live times, bus types and crowd levels are the first thing on the Saved page. No account needed: pins are kept on the device, and synced between devices for people who are signed in
- **Time to Leave** (off until you turn it on) counts down to when you have to set off for the first bus you can still catch, from the walk to its stop. The location stays on the phone
- **Alert Me** warns you 2, 5 or 10 minutes before a bus arrives, with a sound, vibration and notification where the device allows them. It follows that one bus as its time changes
- **Alight Alert**, on any stop of a route page, follows your location on the bus and tells you two stops before. The location stays on the phone
- For both alerts ShiokBus must stay open, because phones pause web pages in the background
- Without a connection, My Buses keeps the last times and says how old they are, also on the offline page (for up to an hour)

### Service changes and bus news
- Diversions, skipped stops and changed hours appear on the services and stops they affect, from 14 days before. A bus that skips the stop you are looking at today says so on its own row
- The **News** page lists all current and coming changes, with those affecting your favourites first. No account needed
- Mostly automatic, from LTA's announcements and nightly route data (see [Bus news](#bus-news))

### Private & scheduled bus services
Coverage beyond LTA's public network — fully integrated alongside public buses with the same UI:

| Network | Type | Services |
| :--- | :--- | :--- |
| **PBS** (Private Bus Services) | Scheduled timetable | 550, 555, 560, 565, 593, 722, 728, 736, 740, 742, 753, 762, 767, 776, LCS2 and more |
| **Sentosa Island Buses** | Frequency-based | Bus A (Beach Station loop), Bus B (Sentosa Cove loop), Bus D (to HarbourFront: Fri/Sat/Sun evenings, longer on holidays), RWS8. Hours and frequencies are in `Headways` in `sentosa-services.json`; last checked 24 Dec 2026 |
| **NTU Campus Rider** | Live (ETAs + bus positions) | Blue, Brown, Green, Grey, Red |
| **NUS Internal Shuttles** | Live (ETAs + bus positions) | A1, A2, D1, D2, K, P, R1, R2 |

Scheduled services show synthesised arrival times computed from timetable data. Frequency-based services (Sentosa buses) compute upcoming arrivals from headway and per-stop travel offsets, including buses already mid-route.

### NTU Campus Rider shuttles
The five NTU campus loops (Blue, Brown, Green, Grey, Red) sit alongside public buses in search, stop view, route view and favourites.

- **Live ETAs** — next two buses per route at every stop, on stop cards and inside expanded stops in the route view
- **Crowd levels** — each ETA carries the same seats / standing / limited icon and colours as public buses
- **Live map** — a **Live** button on each NTU route opens a map with the loop drawn along the road, one marker per active bus (colour ring = crowd level), refreshed every 15 s while the map is open
- **Tap a stop for arrivals** — every stop on the live map opens a popup with the next two buses for each NTU route calling there, plus public bus arrivals when the stop is a real LTA stop
- **Timetable awareness** — first/last bus from NTU's term timetable; when there is no ETA the card says why ("First bus 07:30", "Service ended · last bus 23:00", "No service today") instead of showing a blank. Green runs on weekdays only and Brown covers weekends and public holidays
- **Loop-aware planning** — NTU routes show as `first ↻ last`, and in *Seating* you can board anywhere and alight at any other stop on the loop, including stops before the board stop (the bus simply keeps circling)
- **NTU styling** — pills use the route colour with an NTU-orange ring; operator shown as *NTU (ComfortDelGro)*, category as *Campus Rider*

### NUS Internal Shuttles
The eight NUS campus routes (A1, A2, D1, D2, K, P, R1, R2) are integrated the same way as NTU's, so they appear in search, stop view, route view and favourites next to public buses.

- **Live ETAs** — up to three upcoming buses per route at every stop, on stop cards and inside expanded stops in the route view
- **Crowd levels** — each ETA carries the same seats / standing / limited icon and colours as public buses
- **Live map** — a **Live** button on each NUS route opens a map with the route drawn along the road and one marker per active bus (colour ring = crowd level, arrow = heading, tooltip shows passengers / capacity), refreshed every 15 s while the map is open
- **Tap a stop for arrivals** — every stop on the live map opens a popup with arrivals for all NUS routes calling at that stop, plus public bus arrivals at stops shared with LTA
- **Timetable awareness** — first/last bus from NUS's published timetable; when there is no ETA the card says why ("First bus 07:15", "Service ended · last bus 23:00", "No service today"). K does not run on Sundays, and P, R1 and R2 are weekdays only
- **Loops and point-to-point routes** — A1, A2, D1, D2, K and P are loops (`first ↻ last`, with loop-mode planning in *Seating*); R1 and R2 are one-way routes (`first → last`) and are planned like ordinary linear routes
- **NUS styling** — pills use each route's official colour with a matching text colour (dark text on the yellow A2 and grey P)

### Sun Seat Recommendation
The reason this project exists. Two modes:

**On a stop page** — works out which side faces the sun over the next 10 stops of each bus's route and recommends left or right (so it also works for buses still waiting at an interchange), with a seat map under *Show Seats*. Takes into account bus type (upper deck of a double-decker gets a separate recommendation).

**Seating (whole trip)** — choose where you board and alight on a route page. The app scores every road segment along your journey by `perpendicular_sun_component × altitude_factor × segment_distance`, then recommends the shadier side for the full trip. The trip map is coloured by sun intensity, from none to strong. A live sun marker and direction ray are drawn on the map. Drag **Boarding Time** from sunrise to sunset to see the sun move, the route change colour and the better side switch.

For night rides or when the sun is below 3° altitude the app returns "any seat is fine."

### Route pages
- Every stop in order, with a direction switch. Open a stop for live arrivals, first and last buses, and its location
- **Seating**, **Details** (first and last bus for each day, and how often it runs through the day) and **Live** sit under the service number
- Loop services show the stop they turn around at. Services with two loops, such as 291, show both, and each visit to a shared stop is labelled correctly
- Operator colours: SBS Transit (purple), SMRT (red), Tower Transit (green), Go-Ahead (gold), other private operators (navy)

### Live bus map
- **Live** on every public, NTU and NUS route page shows the route, its stops and the buses on it now, in the direction you picked
- Tap a bus for its crowd level, type and next stop, or a stop for its arrivals. Public buses update every 20 seconds and campus buses every 15
- The location button on a stop page shows where the next buses to that stop are
- LTA has no list of the buses on a route, only the next three for each stop. The app asks up to 25 stops along the route and joins reports of the same bus, so a bus can occasionally be missing. Buses that have not left the interchange have no position

### Finding stops
- Search by stop name, road or code
- **Near Me** lists the 10 closest stops with walking times
- Shortcuts to every bus interchange and terminal in Singapore, grouped by area with dots for the MRT and LRT lines there, taken from LTA's stop list so that openings and closures show by themselves. Stations come from the stop's name, or from `STATIONS_BY_STOP` in `mrt-names.js` for places such as Tuas Ter (EW33). Woodlands Int has two codes, 46009 and 46008, which share one page (`BERTHS` in `core.js`)
- Stops near an MRT or LRT station carry its line and number

### MRT map
All MRT and LRT stations and lines, drawn on OneMap. Pinch or scroll to zoom, and tap a station to see its bus stops. A link opens LTA's official map. Station positions are in `public/assets/mrt-positions.json`: the middle of the exits in [LTA MRT Station Exit](https://data.gov.sg/datasets/d_b39d3a0871985372d7e1637193335da5/view) (Singapore Open Data Licence), so a new station needs a line there. Lines follow the real tracks, from URA's Master Plan 2025 rail line layer on data.gov.sg (`assets/mrt-lines.json`). A new station without a track there is joined by a straight line. Where two lines share a corridor, they are drawn side by side.

### Journey planner
- Point-to-point routing via OneMap API with multiple itinerary options
- Each bus leg in the itinerary shows a sun seat pill — which side to sit on for that specific leg's geometry and current sun position
- Save frequently used origin–destination pairs as favourite plans

### Saved stops, buses and trips
- Save stops, services and planned trips without an account: they are kept on the device
- Sign in with Google to back them up and see them on all your devices. What was saved on the device joins the account, and nothing in the account is replaced
- Shown as cards on the Saved page. Tap one to open it; press and hold (or drag on a computer) to change the order

### Train service alerts
- LTA train disruptions, checked every 2 minutes
- A banner at the top while a line is disrupted, and a warning on stops near affected stations
- Tap it for the affected stations, free buses and shuttles. The banner can be turned off in Settings

### Links, sharing and installing
- Every stop, service and page has its own address (`?stop=09048`, `?service=14`, `?tab=plan`), so links can be shared and the Back button works
- Can be added to the home screen. Without a connection it shows a short offline page; live times are never stored. The app's own files are kept by the browser until they change, so later visits download very little and a new version still reaches people the next time they open it

### How to Use ShiokBus
A guide inside the app with steps for every feature and buttons that open the real thing. It is in Settings and at the bottom of every page, and first-time visitors are invited to it once. **When a feature or a button name changes, update `public/scripts/guide.js` too.**

### Settings
- Start page (Buses, Stops, Plan or Saved), the list My Buses opens on, Time to Leave, dark or light theme, and train alerts on or off
- Google sign-in

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| Frontend | Vanilla HTML / CSS / JavaScript |
| Fonts | Encode Sans Semi Condensed (numbers and headings, `public/assets/fonts/`), Barlow (Google Fonts) |
| Maps | Leaflet.js + OneMap tiles + OSRM road geometry |
| Backend Proxy | Cloudflare Workers |
| Static Data Storage | Cloudflare R2 |
| Reading LTA posters | Cloudflare Workers AI (PDF to text) and plain rules, for bus news only |
| Authentication | Firebase Auth (Google Sign-In) |
| Database | Firestore (per-user favourites & order) |
| Hosting | Firebase Hosting |
| Public bus data | LTA DataMall API |
| NTU shuttle data | NTU Omnibus (unofficial, undocumented — see [NTU caveats](#caveats)) |
| NUS shuttle data | NUS shuttle ETA and bus-tracking feeds (unofficial — see [NUS caveats](#caveats-1)) |
| Journey planning | OneMap Routing API |
| Rain forecast | data.gov.sg 2-hour forecast API |
| Road geometry | OSRM public routing API |

---

## Architecture

```
Browser (index.html served from Firebase Hosting)
    │
    ├── Static data (stops, routes, services, MRT stations)
    │       └──► Cloudflare Worker ──► Cloudflare R2
    │               (nightly cron syncs full LTA dataset)
    │
    ├── Real-time arrivals
    │       └──► Cloudflare Worker ──► LTA DataMall BusArrival v3
    │
    ├── Journey planning
    │       └──► Cloudflare Worker ──► OneMap Routing API
    │               (OneMap token cached in-worker, refreshed every ~3 days)
    │
    ├── Bus news (service-changes.json, lta-news.json)
    │       └──► Cloudflare Worker ──► Cloudflare R2
    │               (built by cron: nightly route comparison, LTA announcements read 5 times a day)
    │
    ├── Train service alerts
    │       └──► Cloudflare Worker ──► LTA DataMall TrainServiceAlerts
    │
    ├── Rain forecast ──────────────────► data.gov.sg (direct from browser)
    │
    ├── Road geometry ──────────────────► OSRM public API (direct from browser)
    │
    ├── Private bus timetables ─────────► ./assets/ (pbs-services.json,
    │                                       sentosa-services.json)
    │
    ├── NTU campus shuttles
    │       ├── routes, stops, timetable ─► ./assets/ntu-shuttle.json, ntu-paths.json
    │       └── live ETAs + bus positions ► Cloudflare Worker ──► NTU Omnibus (unofficial)
    │               (stop/route allowlist, 30 s edge cache, anonymous session handled in-worker)
    │
    ├── NUS campus shuttles
    │       ├── routes, stops, timetable ─► ./assets/nus-shuttle.json, nus-paths.json
    │       └── live ETAs + bus positions ► Cloudflare Worker ──► NUS shuttle feeds (unofficial)
    │               (one ETA call per stop returns every route calling there)
    │
    └── Auth + Favourites ──────────────► Firebase Auth + Firestore
```

### Cloudflare Worker security
- **CORS origin check** — only `shiokbus.web.app` and `shiokbus.firebaseapp.com` are allowed; preflight OPTIONS requests are validated before any other processing
- **LTA API key** — stored only in Worker environment variables, never exposed to the browser
- **Rate limiting** — 1000 requests per minute per IP, as many people can share one (campus Wi-Fi, phone networks), and 60 for trip planning, counted by Cloudflare's rate limiting; a batch arrivals request counts as 1 per 5 stops
- **Input validation** — service numbers, stop codes and NTU stop/route pairs are validated before anything is forwarded upstream
- **Static file allowlist** — `endpoint=static` only serves named data files, so sync state in R2 is not readable

> The origin check is a CORS control for browsers, not authentication: a non-browser client can omit the `Origin` header. The rate limit and input validation are what protect the upstream APIs.

### Worker endpoints

| Mode | Endpoint param | Description |
| :--- | :--- | :--- |
| Static | `static` | Streams a file directly from R2 (stops, services, routes, MRT stations, bus news) |
| Route | `route` | Filters `bus-routes.json` by service number; result cached 5 hours in-worker |
| Arrivals | `BusArrival` | Live pass-through to LTA DataMall BusArrival v3 |
| Batch arrivals | `BusArrivals` | Arrivals for up to 25 stops in one request (`stops=54009,54011`); a stop that fails comes back as `null`. Used by the Live map and My Buses |
| First and last buses | `StopTimes` | First and last bus of every service at a stop (`BusStopCode=54009`), from the nightly timetable; used for **Last Bus** and **Not Running Now** |
| Route lines | `RouteLine` | Road-following line for a public service, built with OSRM and stored in R2; drawn on the Live map |
| Journey | `onemap` | Proxies OneMap routing API with cached auth token |
| Alerts | `TrainServiceAlerts` | Live pass-through to LTA DataMall train alerts |
| NTU ETAs | `NtuShuttle` | Next two ETAs for one NTU stop and route (`BusStopCode` = NTU stop name, `RouteCode` = Blue/Brown/Green/Grey/Red); only allowlisted pairs reach NTU; cached 30 s |
| NTU buses | `NtuBuses` | Active buses on an NTU route (`RouteCode`) with position and crowd level; polled by the live map and crowd icons |
| NUS ETAs | `NusShuttle` | Live ETAs for one NUS stop (`BusStopName` = NUS stop name, e.g. `KRB`); the response lists every NUS route calling there with up to three ETAs in seconds |
| NUS buses | `NusBuses` | Active buses on an NUS route (`RouteCode` = A1/A2/D1/D2/K/P/R1/R2) with position, heading, crowd level and load; polled by the live map and crowd icons |

### R2 data sync (cron Worker)
The bus data syncs nightly across four staggered cron triggers (02:00–02:45 SGT), and a fifth checks for LTA announcements during the day. Each nightly trigger fetches up to 30 pages (500 records each) and stores progress in R2, allowing the full LTA dataset to be accumulated across multiple runs without hitting Worker CPU limits.

| Cron (UTC) | SGT | Dataset |
| :--- | :--- | :--- |
| `0 18 * * *` | 02:00 | `bus-routes.json` |
| `15 18 * * *` | 02:15 | `bus-routes.json` (continuation if needed) |
| `30 18 * * *` | 02:30 | `bus-services.json` |
| `45 18 * * *` | 02:45 | `stops.json`, then `service-changes.json` and `lta-news.json` |
| `0 0,4,8,12 * * *` | 08:00, 12:00, 16:00, 20:00 | `lta-news.json` |

### Private service architecture
Private services (PBS, Sentosa) are loaded from local JSON assets at startup and injected into the same `ALL_SERVICES` map as LTA data. A `PRIVATE_STOP_INDEX` is built at inject time mapping each bus stop code to all private service stop entries that call there — enabling O(1) lookup when expanding a stop in the route view, regardless of how many services share that stop.

Two arrival synthesis modes:
- **Scheduled** (`DepartureTimes` present) — per-stop `Timings` objects map each departure to its arrival time at that stop; upcoming arrivals within a ±2–45 minute window are shown
- **Frequency-based** (`DepartureTimes` empty) — headway and `StopOffsetMins` per stop compute the next three arrivals from the current time and operating hours. The synthesiser walks back enough intervals to include buses already en route, so mid-route stops correctly show the approaching bus rather than only the next departure from origin

---

## Campus Shuttle Integration

Campus shuttles are not in LTA DataMall, so NTU and NUS are each integrated as their own source and made to look like any other service in the app.

- Routes, stops, colours and timetables are generated into a static JSON file (`ntu-shuttle.json`, `nus-shuttle.json`) and merged into `ALL_SERVICES` at startup
- Code both campuses need lives in `scripts/campus.js` (timetable status, crowd ranking, request caching, stop cards and rows, live map base, bus markers, stop popup). `ntu.js` and `nus.js` hold only what is specific to each upstream. All three load before the rest of the app, and services are treated through flags (`_isNtu`, `_isNus`)
- Live ETAs and bus positions go through the Cloudflare Worker, never straight from the browser
- A stop shared with public buses keeps its real LTA code and gets campus cards appended; campus-only stops get a synthetic code (`NTU-…`, `NUS-<n>`) and skip LTA. Live lookups use the campus **stop name**, never the code
- The **Live** button opens a shared map modal; tapping a stop opens a popup with campus arrivals, plus public bus arrivals at stops shared with LTA
- Crowd uses the same levels as public buses (`SEA`, `SDA`, `LSD`) and never blocks an ETA

| | NTU | NUS |
| :--- | :--- | :--- |
| Routes | Blue, Brown, Green, Grey, Red (all loops) | A1, A2, D1, D2, K, P (loops), R1, R2 (one-way) |
| Client script | `scripts/ntu.js` (on `campus.js`) | `scripts/nus.js` (on `campus.js`) |
| ETA lookup | One call per stop and route | One call per stop, covers every route there |
| Worker endpoints | `NtuShuttle`, `NtuBuses` | `NusShuttle`, `NusBuses` |
| Bus markers | No vehicle id, matched by distance | Per-bus id, with heading arrows |

### NTU

- **Data** — `assets/ntu-shuttle.json` (routes, stops, first/last bus) and optional `assets/ntu-paths.json` (road polylines for the live map; falls back to straight lines). Generated from NTU's own pickup-point responses so the app data and the Worker's `NTU_PAIRS` allowlist cannot drift apart. See `helper_scripts/ntu/README.md`
- **Client** — `ntu.js` queries NTU's feeds and maps ETAs onto routes; stop cards, route rows, timetable status, live map and popup come from `campus.js`. The rest of the app calls into it by name and switches the Board/Alight planner into loop mode
- **Worker** — `NtuShuttle` only accepts allowlisted `(stop, route)` pairs, caches 30 s, and performs the same anonymous session handshake as NTU's own app. If NTU's app version changes it returns 503 until `NTU_MODULE_VERSION` and `NTU_API_VERSION` are updated (copy them from the `ActionGetETAAndNextETA_FMS` request in DevTools)
- **Requests** — ETAs cached 20 s per stop and route, bus positions 10 s; the live map polls every 15 s only while open and visible, and greys out markers after 90 s without fresh data
- **Crowd** — estimated: each active bus is snapped to its nearest stop on the loop and ranked by stops to go, so it is approximate where the loop doubles back

#### Caveats
- The NTU endpoint is **undocumented and unofficial**, and ShiokBus is not affiliated with or endorsed by NTU or ComfortDelGro
- Please do not shorten the cache times or remove the allowlist
- Grey has no term timetable data, so it shows no first/last bus times

### NUS

- **Data** — `assets/nus-shuttle.json` (routes, stops, colours, first/last bus) and optional `assets/nus-paths.json` (road polylines; falls back to straight lines, closed for loops). Generated by `build_nus_assets.py`. Each stop has an `NusStopName` (the lookup key, e.g. `KRB`) and a display `Description`
- **Client** — `nus.js` is the counterpart of `ntu.js`, built on the same `campus.js` helpers. Loops show `first ↻ last` and R1/R2 show `first → last` and are planned as ordinary linear routes
- **Worker** — `NusShuttle` returns every NUS route at a stop with up to three ETAs in seconds; `NusBuses` returns the active buses on a route (position, heading, crowd, passengers / capacity)
- **Requests** — ETAs cached 20 s per stop, so a stop served by A1 + D1 + R1 costs one request. Minutes are computed at render time from the feed's own timestamp (falling back to the response time if that looks wrong), so cached responses never show stale times. Positions are cached 10 s and polled every 15 s while the live map is open
- **Stop popup** — lists every NUS route calling at the stop (not just the one being viewed), with the next two ETAs and crowd bars, then public bus arrivals at stops with a real LTA code
- **Crowd** — estimated the same way as NTU, except that on R1/R2 a bus that has already passed the stop is dropped

#### Caveats
- The NUS feeds are **unofficial and undocumented**, and ShiokBus is not affiliated with or endorsed by NUS
- K has no Sunday service, and P, R1 and R2 are weekdays only, so they show "No service today" outside those days

---

## Design considerations

### General

**No build step.** Vanilla HTML, CSS and JavaScript served as static files keeps the project easy to run and change: a local HTTP server is all that is needed. The cost is large hand-maintained files, which is why newer, self-contained features (NTU, NUS) go in their own script.

**The Worker is a thin, strict proxy.** API keys stay server-side. The Worker never takes a hostname or URL from the client; service numbers, stop codes, NTU stop/route pairs and static file names are validated or allowlisted before anything is fetched.

**Cache at every layer.** Slow-changing data comes from R2 (synced nightly) and is cached in the Worker for hours. Live data is cached for seconds at the edge and again in the browser. This keeps the app fast and the upstream APIs lightly loaded.

**One service model.** Private, NTU and NUS services are merged into the same `ALL_SERVICES` map as LTA services, so search, route view, favourites and the sun planner work on them without special screens. Source-specific behaviour hangs off flags (`_isPrivate`, `_isScheduled`, `_isNtu`, `_isNus`) rather than separate code paths.

**Sun maths runs in the browser.** The seat recommendation needs only the time, the route geometry and the sun's position, so no server round-trip is needed and nothing about the user's trip leaves the device.

**Optional layers fail soft.** Crowd levels, road-following paths and stop coordinates are enhancements. If any are missing, the feature degrades (neutral icon, straight lines, "not enough location data") instead of breaking the page.

### NTU-specific

**Treat an unofficial upstream politely.** The integration only works through an undocumented service, so it is built to be a good citizen: an allowlist of the 56 valid stop and route pairs, a 30 s shared cache, short-lived error caching, an honest `User-Agent`, and low per-user rate limits. It reproduces the anonymous session that every visitor to NTU's own app gets, and nothing more.

**Fail visibly, not silently.** A version change returns a specific 503 and a clear message rather than empty data, and the UI says when live times are unavailable or why a route has no ETA.

**Generated data, single source.** The app's route data and the Worker allowlist are produced by the same script from the same input, so a renamed stop cannot be present in one and missing from the other. Stop names must match NTU's exactly because they are the lookup key.

**Display labels are mapped, data is not renamed.** Values such as `Operator: 'NTU'` and `Category: 'CAMPUS'` stay as they are because logic matches on them; "NTU (ComfortDelGro)" and "Campus Rider" are applied only when rendering.

**Loops are circular, not linear.** A shuttle that keeps circling has no "after" or "before": any other stop is reachable. The planner therefore treats NTU routes as cycles. A trip from stop 12 to stop 3 rides 12, 13, 1, 2, 3, the sun calculation includes the closing leg (last stop back to the first), and elapsed time keeps counting across the wrap so the sun position is right for the later part of the ride.

**Say when a number is an estimate.** The crowd level for NTU is inferred from bus positions, so the code and these docs describe it as approximate, and it is never allowed to block the ETA.

**Do not guess times.** Where NTU gives no live ETA the app does not fall back to a made-up schedule estimate; it shows the timetable status instead.

### NUS-specific

**One request per stop, not per route.** NUS's ETA feed answers per stop and lists every route there, so the client asks once and slices the answer per route. A busy stop costs the same as a quiet one, and the stop popup and stop cards share the same cached response.

**Seconds in, minutes out, computed late.** The feed returns seconds from its own timestamp. Minutes are computed at render time from that base rather than stored, so a cached response never shows stale times, and a skewed device clock is ignored in favour of the arrival time of the response.

**Not every route is a loop.** R1 and R2 are one-way, so the code checks `_isLoop` rather than assuming circular routes: loop routes wrap around for crowd ranking, labels (`↻` vs `→`) and planning, while R1 and R2 drop buses that have already passed the stop.

**Shared code, per-campus data layer.** Everything the two campuses do the same way (live map, bus markers, stop popup, cards, timetable status, crowd ranking) lives once in `campus.js` and one set of `campus-*` styles, so a fix applies to both. Only how each upstream is queried and parsed stays in `ntu.js` / `nus.js`.

**Same rules as NTU for estimates and missing data.** Crowd on an ETA is labelled as approximate and never blocks the ETA, and a route with no live ETA shows its timetable status instead of a guessed time.

---

## Sun seat algorithm

Computed entirely client-side in two modes:

**Stop page (one bus):**
1. Take the GPS coordinates of the next arriving bus and the one behind it
2. Derive the bus's current bearing
3. Compute the sun's azimuth for Singapore at the current time using the USNO solar position algorithm
4. Calculate which side of the bus the sun is on; recommend the opposite side

**Seating (whole trip):**
1. Fetch road-snapped geometry for the journey segment via OSRM
2. For each road segment compute bearing, length, and the sun's perpendicular component relative to the bus
3. Score each segment: `perpendicular_component × sin(altitude) × distance_metres`
4. Sum scores per side; recommend the side with the lower cumulative score
5. Colour the route line by sun intensity, from none to strong
6. Draw a live sun marker and bearing ray on the map

For night rides or sun altitude below 3°, the recommendation is suppressed.

---

## Project structure

```
shiokbus/
├── firebase.json               # Firebase Hosting config (serves public/)
├── dist/                       # Data synced from LTA (stops, routes, services, MRT stations)
├── public/                     # Deployed site
│   ├── index.html              # HTML structure and entry point
│   ├── manifest.json, sw.js, offline.html  # Home screen install and offline page (nothing else is cached)
│   ├── styles.css              # All application styles
│   ├── assets/
│   │   ├── pbs-services.json       # PBS timetable data (hand-curated)
│   │   ├── sentosa-services.json   # Sentosa bus service data
│   │   ├── ntu-shuttle.json        # NTU routes, stops, timetable (generated)
│   │   ├── ntu-paths.json          # NTU road-following route polylines (generated)
│   │   ├── nus-shuttle.json        # NUS routes, stops, timetable (generated)
│   │   ├── nus-paths.json          # NUS road-following route polylines
│   │   ├── loop-midpoints.json     # Better known names for loop turnarounds (LTA's data decides what is a loop)
│   │   ├── loop-desc-clear.json    # Services to suppress loop labels for
│   │   ├── dual-loops.json         # Dual-loop service metadata (265, 291, 293, 358, 359, 811, 812, 911–913)
│   │   ├── news.json               # Stops the Worker cannot read from a poster (see below)
│   │   ├── berth-plans.json        # Which berth each service uses at an interchange, and where the berths are (by hand)
│   │   ├── leaflet.css
│   │   ├── mrt-positions.json      # Where the MRT and LRT stations are
│   │   └── logo-*.svg, favicon.svg, icon-*.png, share-card.jpg
│   └── scripts/
│       ├── utils.js            # Shared helpers (error logging, distance, time, escaping); loads first
│       ├── campus.js           # Shared NTU/NUS shuttle helpers (cards, live map, stop popup, crowd)
│       ├── ntu.js              # NTU shuttle upstream: ETAs and bus positions
│       ├── nus.js              # NUS shuttle upstream: ETAs and bus positions
│       ├── mrt-map.js          # MRT map, matching stops to stations
│       ├── nav.js              # Addresses (?stop=, ?service=, ?tab=), Back button, share links
│       ├── core.js             # App state, startup, sun position
│       ├── search.js           # Tabs, search history, service list and search
│       ├── route.js            # Route view, sun seat analysis, trip map
│       ├── data.js             # Stop search, live arrivals, stops/services data, loop labels
│       ├── stop-view.js        # Near Me, stop arrivals, private timetables, public holidays
│       ├── favourites.js       # Favourites, stop location map
│       ├── news.js             # News page and change notices on services, stops and favourites
│       ├── berth-plans.js      # Berth plans: the Berth line on arrivals and the map of where the berths are
│       ├── my-buses.js         # Pinned buses panel, arrival alerts, installing the site
│       ├── bus-hints.js        # Hints under a bus: seats on the next one, time to leave
│       ├── mrt-names.js        # Stop names and MRT pills
│       ├── planner.js          # Journey planner search
│       ├── plan-results.js     # Journey planner results
│       ├── alerts.js           # Train service alerts
│       ├── settings.js         # Settings drawer, theme, preferences
│       ├── weather.js          # Rain forecast
│       ├── public-live.js      # Live map of a public service
│       ├── firebase.js         # Firebase auth + Firestore (ES module)
│       └── leaflet.js          # Leaflet (self-hosted)
├── docs/screenshots/           # Images in this README
├── tests/                      # Automated tests (npm test); also run on GitHub on every push
├── version-files.js            # Writes file versions into index.html (runs before each deploy)
├── firestore.rules             # Firestore rules (deploy with --only firestore:rules)
├── worker/                     # Cloudflare Worker (proxy + cron R2 sync)  *
└── helper_scripts/             # Data tooling: LTA fetch, NTU and NUS asset builds   *
    ├── ntu/                    #   NTU build scripts and data (see its README)
    └── nus/                    #   NUS asset build script (build_nus_assets.py)
```

\* Listed in `.gitignore`, so these folders are not tracked in this repository.

---

## Local development

1. Serve from a local HTTP server:
   ```bash
   python3 -m http.server 8000
   ```
2. Add `http://localhost:8000` to the `ALLOWED_ORIGINS` array in `worker.js`
3. No build step required

### Bus news

The News page combines three sources:

- **`lta-news.json`** (automatic). The Worker reads LTA's public transport announcements page and publishes current and upcoming bus changes. Dates, titles and links come straight from LTA's tables; plain rules find the affected services and stops in the poster's text, checked against LTA's route data. A Workers AI language model writes a short description, which is published only if every number and place name in it is also in the poster, and is marked "Summary by AI". The operator of a new service comes from the hotline and website on its poster. The model is also asked for the stops when the rules find none, and its answer is used only where the poster and route data confirm it. Some posters are drawings without text; the app then refers to the poster. It needs a Workers AI binding named `AI`, and runs with the nightly sync and on any extra cron trigger. This relies on LTA's permission, as its website terms do not allow reuse without it.
- **`service-changes.json`** (automatic). After the nightly sync, the Worker compares LTA's route data with the previous night and records new services, withdrawn services and changed stops. The first night only stores a starting point.
- **`public/assets/news.json`** (by hand, optional). Only stops, for a poster whose stops the Worker cannot read (a drawing, or a table in an odd layout). Everything the card says (title, dates, description, operator) is the Worker's. Set `poster` to the poster's file name and list the stops, checked against LTA's route data:

```json
[{ "poster": "Svc_858_temporary_amendment.pdf",
   "stops": [{ "code": "46481", "name": "Aft W'lands Ind Pk E6", "change": "skipped" }] }]
```

- `change` is `skipped`, `removed`, `added` or `moved` (which also needs `to`, the new location). A stop can have its own `services`, and a start time such as `"from": "9pm"`. Stops the Worker did read are not replaced.

The News page is open to everyone. Notices also appear on service and stop pages for everyone, and on favourite cards, from 14 days before a change. `npm test` checks the format.

### Berth plans

LTA's data does not say which berth a service leaves from, so `public/assets/berth-plans.json` is written by hand. Each interchange is keyed by its bus stop code and holds its services by berth, where the berths are drawn (`layout`), when it was last `checked` and where the berths came from (`source`). Punggol Interchange comes from [Land Transport Guru](https://landtransportguru.net/punggol-bus-interchange/) and was checked against LTA's route data: all 24 services at the stop have a berth. Sengkang Interchange comes from [Land Transport Guru](https://landtransportguru.net/sengkang-bus-interchange/). Toa Payoh Interchange comes from [Land Transport Guru](https://landtransportguru.net/toa-payoh-bus-interchange/), with the layout taken from SBS Transit's berth notice; Hougang Central likewise ([Land Transport Guru](https://landtransportguru.net/hougang-central-bus-interchange/) and SBS Transit's May 2024 notice), and Ang Mo Kio from SBS Transit's May 2025 notice. A service that boards at two berths, one for each way it goes (265 at Ang Mo Kio), is named under `split`, and its badge shows both berths. Clementi, Bedok and Serangoon come from SBS Transit's latest berth notices (December, December and July 2026), which each carry a map. Jurong East and Bukit Batok come from Tower Transit's posters (March 2026 and November 2025), and Punggol's and Pasir Ris's drawings follow Go-Ahead Singapore's posters (June 2024 and December 2025). Woodlands follows SMRT's 2021 opening layout; its two stop codes (46009, 46008) share one plan, and `atCode` says which berth each code's loop of 911, 912 and 913 uses. Bishan follows a photo of SBS Transit's own layout sign at the interchange. Boon Lay's berths come from [Land Transport Guru](https://landtransportguru.net/boon-lay-bus-interchange/) (changes up to 28 November 2026), drawn from the interchange's own brochure layout; its berths move often while it is upgraded. Only interchanges with an official layout map are drawn. Yishun, Choa Chu Kang, Bukit Panjang, Tengah, Jurong Town Hall, Bukit Merah, HarbourFront, Joo Koon, Buangkok, Woodleigh, Punggol Coast, Tampines North and Tampines Concourse have berths from Land Transport Guru (checked against LTA) but no numbered layout map, so their plans leave out `layout` and show as a list. The drawings are redrawn, not copied. Berths change, so each plan says when it was checked. `npm test` checks that every berth has a box and no service is on two berths.

### Tests

```bash
npm test
```

Browsers keep the scripts, styles and data files for a year, so `index.html` names a version of each, taken from its contents. `version-files.js` writes them. `firebase deploy` runs it, and `npm test` fails if a file was changed without running `node version-files.js`.

Needs Node 22 or later and nothing to install. The tests cover public holidays, operating hours, sun seat advice, bus news, pinned buses and alerts, links, the live map and page wiring. The scripts share one global scope and load in the order listed in `index.html`, so a new file must be added there. The Worker has its own tests in `worker/`.

---

## Cloudflare Worker setup

### Environment variables

| Variable | Description |
| :--- | :--- |
| `LTA_KEY` | LTA DataMall API key |
| `ONEMAP_EMAIL` | OneMap account email (for token auth) |
| `ONEMAP_PASSWORD` | OneMap account password (for token auth) |
| `NTU_MODULE_VERSION` | NTU Omnibus `moduleVersion` (copied from DevTools; update when NTU redeploys) |
| `NTU_API_VERSION` | NTU Omnibus `apiVersion` for the ETA action (same) |

### Bindings

| Binding | Type | Description |
| :--- | :--- | :--- |
| `BUS_BUCKET` | R2 Bucket | Stores static bus data JSON files and sync state |
| `VISITOR_LIMIT`, `PLANNER_LIMIT` | Rate limiting | Requests per IP, for everything and for trip planning |
| `AI` | Workers AI | Reads LTA's posters for bus news |

### Cron triggers
Four triggers are required for the bus data, and a fifth keeps bus news up to date — see the R2 data sync table above.

---

## Firebase setup

1. Create a Firebase project and enable **Google Sign-In** under Authentication
2. Enable **Firestore** — favourites stored at `users/{uid}/favourites/{key}`, preferences and order at `users/{uid}/preferences/{ui|favOrder}`. The security rules are in `firestore.rules`: publish them with `firebase deploy --only firestore:rules`
3. Add your deployment domain to Firebase Authentication → Authorised Domains

---

## Data sources

| Data | Source |
| :--- | :--- |
| Public bus stops, services, routes | [LTA DataMall](https://datamall.lta.gov.sg) |
| Real-time bus arrivals | LTA DataMall BusArrival v3 |
| Train service alerts | LTA DataMall TrainServiceAlerts |
| Journey planning | [OneMap Routing API](https://www.onemap.gov.sg) |
| Road-snapped geometry | [OSRM](http://project-osrm.org) |
| Rain forecast | [data.gov.sg](https://data.gov.sg) 2-hour forecast |
| Bus news | [LTA public transport announcements](https://www.lta.gov.sg/content/ltagov/en/map/announcement.html) and LTA DataMall route data |
| PBS timetables | City Bus, MyBus, Diamond Coach, Ren Quan operator PDFs (hand-curated) |
| Sentosa bus schedules | [Sentosa](https://www.sentosa.com.sg/en/getting-around/) |
| NTU shuttle routes, stops, timetable, live ETAs and bus positions | NTU Omnibus (unofficial; not affiliated with or endorsed by NTU) |
| NUS shuttle routes, stops, timetable, live ETAs and bus positions | NUS's published timetable and unofficial shuttle ETA / bus-tracking feeds (not affiliated with or endorsed by NUS) |

---

## Privacy

What the app stores, why and how to delete it is in [`public/privacy.html`](https://shiokbus.web.app/privacy.html). Signed-in users can remove their account and everything saved with it under **Settings > Delete My Data**. Update that page, and its date, whenever the app starts to store or send something new.

ShiokBus is not an official app of, or endorsed by, LTA, any bus operator, NTU or NUS.

---

## Acknowledgements

- [LTA DataMall](https://datamall.lta.gov.sg) for Singapore public bus data
- [Leaflet.js](https://leafletjs.com) for maps
- [OSRM](http://project-osrm.org) for road-snapped routing geometry
- [OneMap](https://www.onemap.gov.sg) for map tiles and journey planning
- [Barlow](https://fonts.google.com/specimen/Barlow) font by Jeremy Tribby
- [Encode Sans](https://fonts.google.com/specimen/Encode+Sans+Semi+Condensed) font by Impallari Type (SIL Open Font License 1.1)

*Built with ❤ for Singapore commuters who are tired of sitting in the sun.*
