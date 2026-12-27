// guide.js: How to Use ShiokBus, the help page (?tab=guide), and the invitation for first-time visitors.
// When a feature or the name of a button changes, change its steps here as well.
const GUIDE_SEEN_KEY = 'shiokbus_guide_seen';

// Steps and notes are HTML written here, never text from outside. <b> marks the name of something on the screen.
// `go` is what the button of a topic does: it opens the real page, and Back returns to the guide.
const GUIDE = [
  { title: 'Bus Times', topics: [
    { icon: 'fa-sign-hanging', title: 'Find a Bus Stop', steps: [
      'Tap <b>Stops</b>.',
      'Type the stop’s name, road or 5-digit code, then pick it from the list.',
      'Not sure of the name? Tap <b>Near Me</b> and allow your location to see the 10 closest stops, or pick a bus interchange or terminal from the lists below it.',
    ], button: 'Find a Stop', go: () => { clearStopSearch(); switchTab('stop'); } },
    { icon: 'fa-clock', title: 'Read the Bus Times', sample: true, steps: [
      'The coloured box is the bus: where it comes from, its number, and where it is going (→). A ↻ means it turns back there and returns.',
      'Next to it are the next three buses, in minutes. <b>Arr</b> means it is arriving now.',
      'The picture under each time shows the type of bus, and its colour shows how full it is.',
      'If the first bus is crowded and the one just behind it has room, it says <b>Next Bus Has Seats</b>.',
    ], note: 'Times update by themselves every 30 seconds.', button: 'See a Real Stop', go: () => quickLoad('75009') },
    { icon: 'fa-chevron-down', title: 'See More About a Bus', steps: [
      'On a stop page, tap the times of a bus to open it.',
      '<b>Route</b> shows every stop. <b>First / Last</b> shows the first and last bus at this stop.',
      '<b>Alert Me</b> warns you before the bus comes. <b>My Buses</b> and <b>Save</b> keep it for next time.',
      'Below them, you can see which side of the bus has more shade.',
    ], button: 'See a Real Stop', go: () => quickLoad('75009') },
    { icon: 'fa-moon', title: 'Check the Last Bus', steps: [
      'In the last hour, the bus shows its <b>Last Bus</b> time.',
      'Buses that have stopped for the day are under <b>Not Running Now</b> at the bottom of the stop page, with the time of their next first bus.',
    ] },
  ] },
  { title: 'Your Buses', topics: [
    { icon: 'fa-thumbtack', title: 'Pin Buses You Take Often', steps: [
      'Open a stop and tap the times of your bus.',
      'Tap <b>My Buses</b>, then choose <b>Going Out</b> or <b>Going Home</b>. You can add up to 10 buses to each.',
      'Their live times are now at the top of <b>Saved</b>. Tap <b>Going Out</b> or <b>Going Home</b> to switch. It opens on the one you used last, or on the one you choose in <b>Settings</b>.',
      'There, tap a stop’s name to open the stop, or a bus number to see its route from that stop.',
      'To change the order, press and hold a stop or a bus, then drag it.',
      'To remove a bus or move it to the other list, tap <b>Edit</b>.',
    ], note: 'You don’t need an account. If you sign in, your pins follow you to your other devices.', button: 'Open Saved', go: () => switchTab('favs') },
    { icon: 'fa-star', title: 'Save Stops, Buses and Trips', steps: [
      'Tap the star on a stop or a bus. For a trip, tap <b>Save Route</b> after planning it.',
      'Find them all under <b>Saved</b>. Tap one to open it.',
      'Press and hold one, then drag it to change the order. Tap its cross to remove it.',
    ], note: 'They are kept on this device. To back them up and see them on your other devices, tap the person at the top, then <b>Sign In with Google</b>.', button: 'Open Saved', go: () => switchTab('favs') },
  ] },
  { title: 'Alerts', topics: [
    { icon: 'fa-bell', title: 'Know When to Leave for the Bus', steps: [
      'Open a stop and tap the times of your bus.',
      'Tap <b>Alert Me</b> and choose 2, 5 or 10 minutes before.',
      'Keep ShiokBus open on your screen. It plays a sound when it is time.',
    ], note: 'Phones pause web pages in the background, so the alert only works while ShiokBus is open. On an iPhone, notifications also need ShiokBus on your home screen.' },
    { icon: 'fa-person-walking', title: 'See Your Time to Leave', steps: [
      'Add your bus to <b>My Buses</b>, then open <b>Saved</b>.',
      'Tap <b>Show Time to Leave</b> and allow your location.',
      'Under each bus you will see when to set off to catch it. If you can’t reach the first one, it counts down to the one after.',
    ], note: 'Walking times are estimates, so leave a little early. Your location stays on your phone. Turn it off in <b>Settings</b>.', button: 'Open Saved', go: () => switchTab('favs') },
    { icon: 'fa-person-walking-arrow-right', title: 'Know When to Get Off', steps: [
      'On the bus, tap <b>Buses</b> and type its number.',
      'Check that the direction at the top is right.',
      'Tap the stop where you want to get off, then <b>Alight Alert</b>. Allow your location.',
      'Keep ShiokBus open and the sound on. It tells you two stops before.',
    ], note: 'Your location stays on your phone. Signals can be weak in tunnels, so keep an eye on the stops too.', button: 'Open a Bus', go: () => goToService('14') },
  ] },
  { title: 'Routes and Trips', topics: [
    { icon: 'fa-bus', title: 'See Where a Bus Goes', steps: [
      'Tap <b>Buses</b> and type the bus number, or pick it from the list.',
      'Tap the other direction at the top to switch. A bus with <b>↻</b> goes round and comes back.',
      'Tap any stop to see its live times.',
      'Tap <b>Details</b> for the operating hours and how often the bus comes.',
    ], button: 'Open Bus 14', go: () => goToService('14') },
    { icon: 'fa-location-crosshairs', title: 'See Buses on a Live Map', steps: [
      'Open a bus from <b>Buses</b>.',
      'Tap <b>Live</b> to see its route and where the buses are now.',
      'Tap a bus to see how full it is and its next stop.',
    ], note: 'On a stop page, the map pin at the top shows the stop and the buses coming to it.', button: 'Open Bus 14', go: () => goToService('14') },
    { icon: 'fa-sun', title: 'Find the Shady Side', steps: [
      'Open a bus from <b>Buses</b> and tap <b>Seating</b>.',
      'Choose where you get on under <b>Board At</b> and off under <b>Alight At</b>.',
      'You will see whether to sit on the left or right, and where the sun is strong along the way.',
      'Going later? Drag <b>Boarding Time</b> to see how the sun moves. Tap <b>Now</b> to go back.',
    ], note: 'In a hurry? Open a bus on a stop page for the better side over its next stops.', button: 'Open Bus 14', go: () => goToService('14') },
    { icon: 'fa-route', title: 'Plan a Trip', steps: [
      'Tap <b>Plan</b>.',
      'Type where you start and where you are going, and pick each one from the list.',
      'Tap <b>Find Route</b>, then tap a route to see its steps.',
      'Tap <b>Save Route</b> to keep the trip for next time. This needs an account.',
    ], button: 'Plan a Trip', go: () => switchTab('plan') },
    { icon: 'fa-graduation-cap', title: 'NTU, NUS and Sentosa Buses', steps: [
      'Tap <b>Buses</b> and type <b>NTU</b>, <b>NUS</b> or <b>Sentosa</b>.',
      'Pick a bus. It works like any other: times, stops and route.',
      'NTU and NUS buses also have a <b>Live</b> map.',
    ], note: 'Times for Sentosa buses are estimated from their schedule.', button: 'Open Buses', go: () => { clearServiceSearch(); switchTab('service'); } },
  ] },
  { title: 'Changes and Disruptions', topics: [
    { icon: 'fa-triangle-exclamation', title: 'Know When a Bus Changes', steps: [
      'Look for the yellow notice on a bus or stop page. Tap it for the details.',
      'If a bus skips your stop today, its row says <b>Skips This Stop</b>.',
      'Tap the newspaper at the top for all bus news, with your saved buses first.',
      'There, tap <b>See Poster on LTA’s Website</b> for the full details.',
    ], button: 'Open News', go: () => switchTab('news') },
    { icon: 'fa-train-subway', title: 'Train Delays and the MRT Map', steps: [
      'When a train line has a problem, a banner shows at the top. Tap it for the affected stations and free buses.',
      'Tap the train at the top to open the MRT map. Pinch to zoom in for the names, and tap a station to see its bus stops.',
    ], button: 'Open the MRT Map', go: () => { switchTab('service'); openMrtMap(); } },
  ] },
  { title: 'Make It Yours', topics: [
    { icon: 'fa-gear', title: 'Change the Settings', steps: [
      'Tap the person at the top.',
      'Choose the page ShiokBus opens on, a dark or light look, and whether to show train alerts.',
    ], button: 'Open Settings', go: () => openSettings() },
    { icon: 'fa-mobile-screen', title: 'Add ShiokBus to Your Home Screen', steps: [
      '<b>iPhone:</b> open ShiokBus in Safari, tap Share, then Add to Home Screen.',
      '<b>Android:</b> tap the person at the top, then <b>Add ShiokBus to Home Screen</b>. If you don’t see it, use Add to Home Screen in your browser’s menu.',
    ] },
    { icon: 'fa-share-nodes', title: 'Share a Stop or Bus', steps: [
      'Open the stop or bus.',
      'Tap the share button next to its name. The link opens the same page for your friend.',
    ] },
    { icon: 'fa-wifi', title: 'When You Have No Signal', steps: [
      '<b>Saved</b> keeps the last times of My Buses and shows how old they are.',
      'If you open ShiokBus without a connection, you still see them for up to an hour.',
    ], note: 'Everything comes back by itself when you are online again.' },
  ] },
];

// An example of a bus row, drawn by the same code as the real ones
function guideSampleHtml() {
  const colours = { full: 'var(--green)', some: '#FF8C00', none: '#FF3333' };
  const row = busCardHtml({ id: 'guide', svc: '14', stop: '', plate: { cls: 'op-sbs', text: '14' }, from: 'Bedok Int', to: headTo('Clementi Int'),
    times: [[3, 'DD', 'full'], [11, 'SD', 'some'], [20, 'BD', 'none']].map(([m, type, load]) => ({ ...arrivalText(m), icon: busTypeIcon(type, true, colours[load]) })) });
  const legend = [[busTypeIcon('SD', true, 'var(--muted)'), 'Single deck'], [busTypeIcon('DD', true, 'var(--muted)'), 'Double deck'],
    [busTypeIcon('BD', true, 'var(--muted)'), 'Long bus with a bend in the middle'], [busTypeIcon('SD', true, colours.full), 'Green: seats available'],
    [busTypeIcon('SD', true, colours.some), 'Orange: standing room'], [busTypeIcon('SD', true, colours.none), 'Red: nearly full']];
  return { row: `<div class="guide-sample" inert aria-hidden="true">${row}</div>`,
    legend: `<dl class="guide-legend">${legend.map(([icon, text]) => `<dt>${icon}</dt><dd>${text}</dd>`).join('')}</dl>` };
}

function guideTopicHtml(t, id) {
  const sample = t.sample ? guideSampleHtml() : { row: '', legend: '' };
  return `<details class="guide-topic" id="guide-${id}">
    <summary><i class="fa-solid ${t.icon}"></i><span>${t.title}</span><i class="fa-solid fa-chevron-down"></i></summary>
    <div class="guide-body">${sample.row}
      <ol class="guide-steps">${t.steps.map(s => `<li>${s}</li>`).join('')}</ol>
      ${sample.legend}${t.note ? `<p class="guide-note">${t.note}</p>` : ''}
      ${t.go ? `<button class="secondary-btn" onclick="tryGuide('${id}')">${t.button}</button>` : ''}
    </div></details>`;
}

let _guideScroll = 0; // where the reader was when leaving the guide with one of its buttons
function tryGuide(id) {
  const [g, t] = id.split('-').map(Number);
  _guideScroll = window.scrollY;
  GUIDE[g].topics[t].go();
  if (currentTab !== 'guide') window.scrollTo(0, 0);
}

function openGuide() {
  _guideScroll = 0;
  switchTab('guide');
}

// Called by switchTab. The page is drawn once, so topics stay open for people who come back from trying something.
function showGuide(on) {
  if (!on) return;
  const box = document.getElementById('mode-guide');
  if (!box.innerHTML) {
    box.innerHTML = `<div class="guide">
      <div class="page-head"><h1>How to Use ShiokBus</h1><button class="icon-btn" onclick="closePage()" title="Close" aria-label="Close Guide"><i class="fa-solid fa-xmark"></i></button></div>
      <p>New here? These three steps are all you need to start.</p>
      <ol class="guide-steps">
        <li>Tap <b>Stops</b>, then type your bus stop’s name or tap <b>Near Me</b>.</li>
        <li>Pick your stop to see the next buses and how full they are.</li>
        <li>Tap the times of a bus, then <b>My Buses</b>, to see it first next time.</li>
      </ol>
      <button class="secondary-btn" onclick="tryGuide('0-0')">Find a Stop</button>
      ${GUIDE.map((g, i) => `<section><h2>${g.title}</h2>${g.topics.map((t, j) => guideTopicHtml(t, `${i}-${j}`)).join('')}</section>`).join('')}
    </div>`;
  }
  closeGuideInvite();
  requestAnimationFrame(() => window.scrollTo(0, _guideScroll));
}

// ── INVITATION ──
// Shown on the first visits, until the guide is opened or the invitation closed. People who have used ShiokBus before
// (anything pinned or looked up) never see it.
function inviteToGuide() {
  let seen = true;
  try { seen = localStorage.getItem(GUIDE_SEEN_KEY) || localStorage.getItem(HISTORY_KEY_STOPS) || localStorage.getItem(HISTORY_KEY_SERVICES); } catch(e) { logError('reading the guide setting', e); }
  if (!seen && !PINS.length && currentTab !== 'guide') document.getElementById('guide-invite').hidden = false;
}
function closeGuideInvite() {
  const el = document.getElementById('guide-invite');
  if (el) el.hidden = true;
  try { localStorage.setItem(GUIDE_SEEN_KEY, '1'); } catch(e) { logError('saving the guide setting', e); }
}
