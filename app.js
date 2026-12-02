const SPEED_LIMIT = 60; // km/h

// 1. Free OpenStreetMap (Zero API Key, Zero Watermarks)
const map = L.map('map', { zoomControl: false }).setView([22.7950, 86.1850], 13);
L.control.zoom({ position: 'topright' }).addTo(map);

L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  attribution: '&copy; OpenStreetMap contributors',
  maxZoom: 19
}).addTo(map);

// 2. Fleet Data
let buses = [
  {
    id: 'BUS-01',
    name: 'Bus #01 • Sakchi → Bistupur → Campus',
    color: '#facc15',
    riders: 42,
    capacity: 50,
    crowd: 'Seats Available',
    status: 'On schedule • Moving smoothly',
    speedKmh: 42,
    overspeedAlerts: 0,
    holdTimer: 0,
    progress: 0.1,
    step: 0.004,
    stops: [
      { name: 'Sakchi Golchakkar', coords: [22.8046, 86.2029] },
      { name: 'Bistupur Main Road', coords: [22.7925, 86.1842] },
      { name: 'Adityapur Toll Bridge', coords: [22.7850, 86.1650] },
      { name: 'University Main Gate', coords: [22.7710, 86.1480] }
    ]
  },
  {
    id: 'BUS-04',
    name: 'Bus #04 • Mango Dimna → Agrico → Campus',
    color: '#38bdf8',
    riders: 14,
    capacity: 50,
    crowd: 'Seats Available',
    status: 'On schedule • Moving smoothly',
    speedKmh: 38,
    overspeedAlerts: 0,
    holdTimer: 0,
    progress: 0.35,
    step: 0.0035,
    stops: [
      { name: 'Mango Dimna Chowk', coords: [22.8365, 86.2245] },
      { name: 'Mango Bridge', coords: [22.8180, 86.2110] },
      { name: 'Agrico Signal', coords: [22.8020, 86.2180] },
      { name: 'University Main Gate', coords: [22.7710, 86.1480] }
    ]
  },
  {
    id: 'BUS-09',
    name: 'Bus #09 • Telco Colony → Golmuri → Campus',
    color: '#a78bfa',
    riders: 16,
    capacity: 50,
    crowd: 'Seats Available',
    status: 'Light traffic near Golmuri',
    speedKmh: 34,
    overspeedAlerts: 0,
    holdTimer: 0,
    progress: 0.2,
    step: 0.0038,
    stops: [
      { name: 'Telco Plaza', coords: [22.7835, 86.2450] },
      { name: 'Golmuri Market', coords: [22.7960, 86.2240] },
      { name: 'Sakchi Depot', coords: [22.8046, 86.2029] },
      { name: 'University Main Gate', coords: [22.7710, 86.1480] }
    ]
  }
];

let isSimRunning = true;
let selectedBusId = 'BUS-01';
let selectedStopIndex = 1;
let smartAlarmActive = false;
let lockedRole = null;
const busLayers = {};

function showToast(msg) {
  const toast = document.getElementById('toastNotification');
  toast.textContent = msg;
  toast.classList.remove('hidden');
  setTimeout(() => toast.classList.add('hidden'), 4000);
}

function addFeedLog(msg, isDanger = false) {
  const feed = document.getElementById('alertFeed');
  const item = document.createElement('div');
  item.className = `feed-item ${isDanger ? 'alert-danger' : ''}`;
  item.textContent = `${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} — ${msg}`;
  feed.prepend(item);
}

function switchRole(role, lockMode = false) {
  lockedRole = lockMode ? role : null;

  document.querySelectorAll('.role-section').forEach((s) => s.classList.remove('active'));
  document.getElementById(`${role}-panel`).classList.add('active');

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.role === role);
    if (lockMode) {
      btn.classList.toggle('hidden-tab', btn.dataset.role !== role);
    } else {
      btn.classList.remove('hidden-tab');
    }
  });

  const labels = {
    student: 'Student QR Pass',
    driver: 'Driver QR Console',
    admin: 'Transport Admin'
  };
  document.getElementById('activeRoleBadge').textContent = labels[role] || role;
}

function generateTwoQRCodes() {
  const baseUrl = window.location.href.split('#')[0];
  const sBox = document.getElementById('studentQrCanvas');
  const dBox = document.getElementById('driverQrCanvas');
  sBox.innerHTML = '';
  dBox.innerHTML = '';

  new QRCode(sBox, { text: `${baseUrl}#role=student`, width: 115, height: 115 });
  new QRCode(dBox, { text: `${baseUrl}#role=driver`, width: 115, height: 115 });
}

// 3. Draw Rapido-Style Routes & Rotating Bus Markers
function initMapObjects() {
  buses.forEach((bus) => {
    const latlngs = bus.stops.map((s) => s.coords);

    // Outer glow + inner dashed Rapido route line
    const glowLine = L.polyline(latlngs, { color: bus.color, weight: 7, opacity: 0.22 }).addTo(map);
    const polyline = L.polyline(latlngs, {
      color: bus.color,
      weight: 3.5,
      opacity: 0.9,
      dashArray: '8, 6'
    }).addTo(map);

    const stopMarkers = bus.stops.map((stop, i) => {
      const isDest = i === bus.stops.length - 1;
      return L.circleMarker(stop.coords, {
        radius: isDest ? 8 : 5,
        color: '#111827',
        weight: 2,
        fillColor: isDest ? '#10b981' : '#ffffff',
        fillOpacity: 1
      })
        .bindPopup(`<b>${stop.name}</b><br>${bus.name}`)
        .addTo(map);
    });

    const icon = L.divIcon({
      className: 'custom-rapido-bus',
      html: `
        <div class="rapido-bus-marker">
          <div id="pin-${bus.id}" class="bus-arrow" style="background:${bus.color}">▲</div>
          <span class="bus-tag">${bus.id}</span>
        </div>`,
      iconSize: [50, 50],
      iconAnchor: [25, 25]
    });

    const marker = L.marker(latlngs[0], { icon }).addTo(map);
    busLayers[bus.id] = { glowLine, polyline, stopMarkers, marker };
  });
}

function getPositionAndBearing(stops, progress) {
  const totalSegments = stops.length - 1;
  const scaled = progress * totalSegments;
  const index = Math.min(Math.floor(scaled), totalSegments - 1);
  const segProgress = scaled - index;

  const start = stops[index].coords;
  const end = stops[index + 1].coords;

  const lat = start[0] + (end[0] - start[0]) * segProgress;
  const lng = start[1] + (end[1] - start[1]) * segProgress;

  // Calculate compass heading angle so arrow points along road
  const dLat = end[0] - start[0];
  const dLng = end[1] - start[1];
  const angleDeg = (Math.atan2(dLng, dLat) * 180) / Math.PI;

  return { coords: [lat, lng], angleDeg };
}

function getDistanceKm(c1, c2) {
  const dLat = (c2[0] - c1[0]) * 111;
  const dLng = (c2[1] - c1[1]) * 102;
  return Math.sqrt(dLat * dLat + dLng * dLng);
}

function populateSelectors() {
  const busSelect = document.getElementById('busSelect');
  const driverSelect = document.getElementById('driverBusSelect');
  busSelect.innerHTML = '';
  driverSelect.innerHTML = '';

  buses.forEach((bus) => {
    busSelect.innerHTML += `<option value="${bus.id}">${bus.name}</option>`;
    driverSelect.innerHTML += `<option value="${bus.id}">${bus.name}</option>`;
  });

  busSelect.value = selectedBusId;
  updateStopDropdown();
}

function updateStopDropdown() {
  const bus = buses.find((b) => b.id === selectedBusId);
  const stopSelect = document.getElementById('stopSelect');
  stopSelect.innerHTML = '';
  bus.stops.forEach((stop, idx) => {
    stopSelect.innerHTML += `<option value="${idx}">${stop.name}</option>`;
  });
  stopSelect.value = Math.min(selectedStopIndex, bus.stops.length - 1);
}

function updateAdminDashboard() {
  document.getElementById('totalBusesStat').textContent = buses.length;
  const totalAlerts = buses.reduce((sum, b) => sum + b.overspeedAlerts, 0);
  document.getElementById('overspeedCountStat').textContent = totalAlerts;

  const list = document.getElementById('adminFleetList');
  list.innerHTML = '';
  buses.forEach((b) => {
    const isOver = b.speedKmh > SPEED_LIMIT;
    list.innerHTML += `
      <div class="feed-item ${isOver ? 'alert-danger' : ''}">
        <strong>${b.id}</strong> • ${b.speedKmh} km/h ${isOver ? '🚨 OVERSPEED' : '✅'} (${b.riders}/${b.capacity})
      </div>`;
  });

  const lowLoad = buses.filter((b) => b.riders < 20);
  const mergeText = document.getElementById('mergeSuggestionText');
  mergeText.textContent =
    lowLoad.length >= 2
      ? `💡 ${lowLoad[0].id} (${lowLoad[0].riders}) & ${lowLoad[1].id} (${lowLoad[1].riders}) under 40% load. Merge recommended!`
      : `✅ All active buses running at healthy capacity.`;
}

function triggerOverspeed(bus, kmh) {
  bus.speedKmh = kmh;
  bus.overspeedAlerts += 1;
  bus.status = `🚨 OVERSPEED (${kmh} km/h > ${SPEED_LIMIT} km/h limit)`;
  addFeedLog(`OVERSPEED: ${bus.id} hit ${kmh} km/h!`, true);
  showToast(`🚨 Overspeed Alert! ${bus.id} at ${kmh} km/h`);
  updateAdminDashboard();
}

// 4. Live Animation Loop
setInterval(() => {
  if (!isSimRunning) return;

  buses.forEach((bus) => {
    if (bus.holdTimer > 0) {
      bus.holdTimer -= 0.5;
      bus.speedKmh = 0;
      return;
    }

    bus.progress += bus.step;
    if (bus.progress >= 1) bus.progress = 0;

    if (bus.speedKmh <= SPEED_LIMIT) {
      const jitter = Math.floor(Math.random() * 5) - 2;
      bus.speedKmh = Math.max(25, Math.min(55, bus.speedKmh + jitter));
    }

    const { coords, angleDeg } = getPositionAndBearing(bus.stops, bus.progress);
    busLayers[bus.id].marker.setLatLng(coords);

    const pin = document.getElementById(`pin-${bus.id}`);
    if (pin) {
      pin.style.transform = `rotate(${angleDeg}deg)`;
      pin.classList.toggle('overspeed-pin', bus.speedKmh > SPEED_LIMIT);
    }
  });

  updateRapidoCardAndSpeeds();
}, 500);

function updateRapidoCardAndSpeeds() {
  const bus = buses.find((b) => b.id === selectedBusId);
  if (!bus) return;

  const stop = bus.stops[selectedStopIndex] || bus.stops[0];
  const busPos = busLayers[bus.id].marker.getLatLng();
  const distKm = getDistanceKm([busPos.lat, busPos.lng], stop.coords);
  const etaMins = Math.max(1, Math.round((distKm / Math.max(15, bus.speedKmh)) * 60));

  document.getElementById('rapidoBusTitle').textContent = bus.name;
  document.getElementById('liveEta').textContent = `${etaMins} min`;
  document.getElementById('routeProgressBar').style.width = `${Math.round(bus.progress * 100)}%`;
  document.getElementById('busStatusText').textContent =
    bus.holdTimer > 0 ? `⏳ Holding at stop for you (${Math.ceil(bus.holdTimer)}s)` : bus.status;

  const badge = document.getElementById('crowdBadge');
  badge.textContent = bus.crowd;
  badge.className = `badge ${bus.crowd.includes('Full') ? 'red' : 'green'}`;

  const isOver = bus.speedKmh > SPEED_LIMIT;
  const sSpeed = document.getElementById('studentSpeedText');
  sSpeed.textContent = `${bus.speedKmh} km/h ${isOver ? '🚨' : ''}`;
  sSpeed.className = `speed-tag ${isOver ? 'overspeed' : ''}`;

  const dBus = buses.find((b) => b.id === document.getElementById('driverBusSelect').value) || bus;
  const dOver = dBus.speedKmh > SPEED_LIMIT;
  const dSpeed = document.getElementById('driverSpeedText');
  dSpeed.textContent = `${dBus.speedKmh} km/h ${dOver ? '🚨 OVER LIMIT' : '• Safe'}`;
  dSpeed.className = `speed-tag ${dOver ? 'overspeed' : ''}`;

  if (smartAlarmActive && etaMins <= 5) {
    smartAlarmActive = false;
    document.getElementById('smartAlarmBtn').textContent = '⏰ Arm "5-Min Before" Alarm';
    showToast(`🔔 WAKE UP! ${bus.id} is ${etaMins} min away from ${stop.name}!`);
    addFeedLog(`Smart Alarm triggered for ${stop.name}`);
  }
}

// 5. Event Listeners
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (lockedRole) return showToast(`🔒 Locked to ${lockedRole.toUpperCase()} QR pass`);
    switchRole(btn.dataset.role, false);
  });
});

document.getElementById('qrModalBtn').addEventListener('click', () => {
  generateTwoQRCodes();
  document.getElementById('qrModal').classList.remove('hidden');
});

document.getElementById('closeQrBtn').addEventListener('click', () => {
  document.getElementById('qrModal').classList.add('hidden');
});

document.getElementById('launchStudentQrBtn').addEventListener('click', () => {
  window.location.hash = 'role=student';
  switchRole('student', true);
  document.getElementById('qrModal').classList.add('hidden');
  showToast('🎓 Student QR Mode Active');
});

document.getElementById('launchDriverQrBtn').addEventListener('click', () => {
  window.location.hash = 'role=driver';
  switchRole('driver', true);
  document.getElementById('qrModal').classList.add('hidden');
  showToast('🚌 Driver QR Mode Active');
});

document.getElementById('unlockAllRolesBtn').addEventListener('click', () => {
  window.location.hash = '';
  switchRole('student', false);
  document.getElementById('qrModal').classList.add('hidden');
  showToast('🔓 All tabs unlocked');
});

document.getElementById('busSelect').addEventListener('change', (e) => {
  selectedBusId = e.target.value;
  selectedStopIndex = 0;
  updateStopDropdown();
  map.flyTo(busLayers[selectedBusId].marker.getLatLng(), 14);
});

document.getElementById('stopSelect').addEventListener('change', (e) => {
  selectedStopIndex = Number(e.target.value);
});

document.getElementById('ridingTodayToggle').addEventListener('change', (e) => {
  const bus = buses.find((b) => b.id === selectedBusId);
  bus.riders += e.target.checked ? 1 : -1;
  updateAdminDashboard();
  showToast(e.target.checked ? '✅ Marked Riding Today' : '❌ Opted out for today');
});

document.getElementById('smartAlarmBtn').addEventListener('click', () => {
  smartAlarmActive = !smartAlarmActive;
  document.getElementById('smartAlarmBtn').textContent = smartAlarmActive
    ? '✅ Alarm Armed (≤5 mins)'
    : '⏰ Arm "5-Min Before" Alarm';
  showToast(smartAlarmActive ? '⏰ Smart Alarm activated!' : 'Alarm turned off');
});

document.getElementById('holdBusBtn').addEventListener('click', () => {
  const bus = buses.find((b) => b.id === selectedBusId);
  bus.holdTimer = 15;
  showToast(`🏃‍♂️ Hold request sent to ${bus.id} driver!`);
  addFeedLog(`Student requested 60s hold on ${bus.id}`);
  document.getElementById('driverAlerts').innerHTML = `<div class="feed-item">⚠️ Student 2 mins away! Holding bus...</div>`;
});

// Driver Controls
document.getElementById('btnSeats').addEventListener('click', () => {
  const bus = buses.find((b) => b.id === document.getElementById('driverBusSelect').value);
  bus.crowd = 'Seats Available';
  updateAdminDashboard();
  showToast(`${bus.id}: Seats Available`);
});

document.getElementById('btnFull').addEventListener('click', () => {
  const bus = buses.find((b) => b.id === document.getElementById('driverBusSelect').value);
  bus.crowd = 'Bus Full';
  addFeedLog(`${bus.id} reported: Bus is FULL`);
  updateAdminDashboard();
  showToast(`${bus.id}: Bus Full`);
});

document.getElementById('btnTraffic').addEventListener('click', () => {
  const bus = buses.find((b) => b.id === document.getElementById('driverBusSelect').value);
  bus.speedKmh = 14;
  bus.status = '⚠️ Heavy traffic jam — +10 mins delay';
  addFeedLog(`ALERT: ${bus.id} stuck in traffic`);
  showToast(`Traffic delay broadcasted for ${bus.id}`);
});

document.getElementById('btnTestOverspeed').addEventListener('click', () => {
  const bus = buses.find((b) => b.id === document.getElementById('driverBusSelect').value);
  triggerOverspeed(bus, 78);
});

document.getElementById('btnRealGps').addEventListener('click', () => {
  if (!navigator.geolocation) return showToast('Geolocation not supported');
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const busId = document.getElementById('driverBusSelect').value;
      const bus = buses.find((b) => b.id === busId);
      const coords = [pos.coords.latitude, pos.coords.longitude];
      busLayers[busId].marker.setLatLng(coords);
      if (pos.coords.speed !== null && !Number.isNaN(pos.coords.speed)) {
        const kmh = Math.round(pos.coords.speed * 3.6);
        bus.speedKmh = kmh;
        if (kmh > SPEED_LIMIT) triggerOverspeed(bus, kmh);
      }
      map.flyTo(coords, 15);
      showToast(`📍 Live GPS locked onto ${busId}!`);
    },
    () => showToast('⚠️ Location permission denied')
  );
});

document.getElementById('executeMergeBtn').addEventListener('click', () => {
  const lowLoad = buses.filter((b) => b.riders < 20);
  if (lowLoad.length < 2) return showToast('No low-load buses to merge right now.');

  const primary = lowLoad[0];
  const secondary = lowLoad[1];
  primary.riders += secondary.riders;
  primary.name = `${primary.id} + ${secondary.id} (Merged Route)`;
  primary.stops = [...primary.stops.slice(0, 2), ...secondary.stops];

  map.removeLayer(busLayers[secondary.id].marker);
  map.removeLayer(busLayers[secondary.id].polyline);
  map.removeLayer(busLayers[secondary.id].glowLine);
  busLayers[secondary.id].stopMarkers.forEach((m) => map.removeLayer(m));

  buses = buses.filter((b) => b.id !== secondary.id);
  selectedBusId = primary.id;

  populateSelectors();
  updateAdminDashboard();
  addFeedLog(`ADMIN MERGE: ${secondary.id} combined into ${primary.id}`);
  showToast(`🚀 Merged ${secondary.id} into ${primary.id}!`);
});

document.getElementById('toggleSimBtn').addEventListener('click', (e) => {
  isSimRunning = !isSimRunning;
  e.target.textContent = isSimRunning ? '⏸️' : '▶️';
});

function checkInitialHashRole() {
  const hash = window.location.hash;
  if (hash === '#role=student') switchRole('student', true);
  else if (hash === '#role=driver') switchRole('driver', true);
}

initMapObjects();
populateSelectors();
updateAdminDashboard();
checkInitialHashRole();
addFeedLog('CampusPulse Rapido-Style Fleet Online');