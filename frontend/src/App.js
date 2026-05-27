import React, { useEffect, useState, useMemo } from "react";
import { MapContainer, TileLayer, Marker, Popup, useMapEvents, useMap, Polyline } from "react-leaflet";
import { io } from "socket.io-client";
import L from "leaflet";
import "leaflet.heat";
import "./App.css";

window.L = L;

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png'
});

const socket = io("http://localhost:5000");

function HeatmapLayer({ dataPoints }) {
  const map = useMap();
  useEffect(() => {
    if (!window.L.heatLayer) return;
    const heatData = dataPoints.map(pt => [pt.lat, pt.lng, pt.pedestrians]);
    const heat = window.L.heatLayer(heatData, {
      radius: 35, blur: 20, maxZoom: 15, max: 100,
      gradient: { 0.2: 'blue', 0.5: 'lime', 0.8: 'yellow', 1.0: 'red' }
    }).addTo(map);

    return () => map.removeLayer(heat);
  }, [dataPoints, map]);
  return null;
}

function MapInteraction({ appMode, setZones, routeWaypoints, setRouteWaypoints }) {
  useMapEvents({
    click(e) {
      if (appMode === "tracking") {
        const newZone = {
          id: Date.now().toString(),
          lat: e.latlng.lat,
          lng: e.latlng.lng,
          trafficVariance: parseFloat((Math.random() * 1.5 + 0.3).toFixed(2))
        };
        setZones(prev => [...prev, newZone]);
      } else if (appMode === "routing") {
        if (routeWaypoints.length < 2) {
          setRouteWaypoints(prev => [...prev, {lat: e.latlng.lat, lng: e.latlng.lng}]);
        } else {
          // If a 3rd click happens, reset and start a new route from that tap
          setRouteWaypoints([{lat: e.latlng.lat, lng: e.latlng.lng}]);
        }
      }
    },
  });
  return null;
}

function MapFlyController({ flyCoords }) {
  const map = useMap();
  useEffect(() => {
    if (flyCoords) {
      map.flyTo(flyCoords, 16, { animate: true, duration: 1.5 });
    }
  }, [flyCoords, map]);
  return null;
}

function detectAnomaly(pedestrians) {
  if (pedestrians > 80) return "Crowd Surge Alert";
  if (pedestrians < 5) return "Low Pedestrian Activity";
  return "Normal";
}

function App() {
  const [baseData, setBaseData] = useState({ pedestrians: 0 });
  const [flyCoords, setFlyCoords] = useState(null);
  
  // Intelligent Modes
  const [appMode, setAppMode] = useState("tracking"); // 'tracking' or 'routing'
  const [routeWaypoints, setRouteWaypoints] = useState([]);
  const [calculatedRoutes, setCalculatedRoutes] = useState(null);
  const [isCalculating, setIsCalculating] = useState(false);

  const [zones, setZones] = useState([
    { id: "default-zone", lat: 28.61, lng: 77.23, trafficVariance: 1.0 }
  ]);

  useEffect(()=>{
    socket.on("pedestrianData", (msg) => setBaseData(msg));
  }, []);

  // Compute Live Zone Map Math
  const liveZonesData = useMemo(() => {
    return zones.map(zone => {
      const generated = Math.floor(baseData.pedestrians * zone.trafficVariance);
      return { ...zone, pedestrians: generated, alert: detectAnomaly(generated) };
    });
  }, [zones, baseData]);

  // Network Fetching for Safe Routes!
  useEffect(() => {
    if (routeWaypoints.length === 2 && appMode === "routing") {
      setIsCalculating(true);
      const [wp1, wp2] = routeWaypoints;
      
      // Hit public OSRM server requesting walking paths with multiple alternatives
      const url = `https://router.project-osrm.org/route/v1/foot/${wp1.lng},${wp1.lat};${wp2.lng},${wp2.lat}?alternatives=3&geometries=geojson&overview=full`;
      
      fetch(url)
        .then(res => res.json())
        .then(data => {
          if (data.code === "Ok" && data.routes) {
            let safestIdx = 0;
            let lowestScore = Infinity;
            
            const processed = data.routes.map((rt, i) => {
              // Convert LongLat to LatLong per Leaflet specifications
              const positions = rt.geometry.coordinates.map(c => [c[1], c[0]]);
              
              // Mathematically simulate crowd volumes along this precise route segment
              let totalCrowd = 0;
              positions.forEach(pos => {
                const seed = Math.abs(pos[0] * pos[1]);
                totalCrowd += (seed % 15); // Pseudo-random street density based identically on coordinates
              });
              
              // Danger ranking: average people per km of walking
              const distanceKm = rt.distance / 1000;
              const dangerScore = distanceKm > 0 ? (totalCrowd / distanceKm) : 0;
              
              if (dangerScore < lowestScore) {
                lowestScore = dangerScore;
                safestIdx = i;
              }
              
              return {
                id: i,
                positions,
                distance: distanceKm.toFixed(2),
                timeMins: Math.round(rt.duration / 60),
                dangerScore,
                totalCrowd: Math.round(totalCrowd)
              };
            });
            
            // Flag the golden route
            processed.forEach((p, i) => {
               p.isSafest = (i === safestIdx);
            });
            
            setCalculatedRoutes(processed);
          }
        })
        .finally(() => setIsCalculating(false));
    } else if (routeWaypoints.length < 2) {
      setCalculatedRoutes(null);
    }
  }, [routeWaypoints, appMode]);

  // HUD aggregations
  const totalZones = liveZonesData.length;
  const totalPedestrians = liveZonesData.reduce((sum, z) => sum + z.pedestrians, 0);
  const activeAlerts = liveZonesData.filter(z => z.alert !== "Normal").length;

  const handleRemoveZone = (id) => setZones(prev => prev.filter(z => z.id !== id));

  const locateMe = () => {
    if ("geolocation" in navigator) {
      navigator.geolocation.getCurrentPosition((position) => {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        setFlyCoords([lat, lng]);
        
        if (appMode === "tracking") {
          const newZone = { id: `gps-${Date.now()}`, lat: lat, lng: lng, trafficVariance: parseFloat((Math.random() * 1.5 + 0.3).toFixed(2)) };
          setZones(prev => [...prev.filter(z => z.id !== "default-zone"), newZone]);
        }
      }, (err) => alert("GPS disabled or permission denied."));
    } else {
      alert("Geolocation is not supported by your browser.");
    }
  };

  return (
    <div className="app-container">
      <div className="map-wrapper">
        <MapContainer center={[28.61,77.23]} zoom={13} style={{ height: "100%", width: "100%" }}>
          <TileLayer
            url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
            attribution='&copy; <a href="https://carto.com/">CARTO</a>'
          />
          <MapInteraction appMode={appMode} setZones={setZones} routeWaypoints={routeWaypoints} setRouteWaypoints={setRouteWaypoints} />
          <MapFlyController flyCoords={flyCoords} />
          
          {/* Hide Heatmap if actively utilizing UI to hunt routing lines for better visual clarity */}
          {appMode === "tracking" && <HeatmapLayer dataPoints={liveZonesData} />}

          {appMode === "tracking" && liveZonesData.map(zone => (
            <Marker key={zone.id} position={[zone.lat, zone.lng]}>
              <Popup>
                <strong>ID:</strong> {zone.id.substring(0,6)}<br/>
                <strong>Traffic:</strong> {zone.pedestrians} | <strong>Status:</strong> {zone.alert}
              </Popup>
            </Marker>
          ))}

          {appMode === "routing" && routeWaypoints.map((wp, i) => (
            <Marker key={i} position={[wp.lat, wp.lng]}>
              <Popup>{i === 0 ? "Start Position" : "Destination Target"}</Popup>
            </Marker>
          ))}

          {appMode === "routing" && calculatedRoutes && calculatedRoutes.map(route => (
            <Polyline 
               key={route.id}
               positions={route.positions}
               pathOptions={{ 
                 color: route.isSafest ? '#4ade80' : '#ef4444', 
                 weight: route.isSafest ? 7 : 4,
                 opacity: route.isSafest ? 1 : 0.3,
                 dashArray: route.isSafest ? null : '5, 10'
               }} 
            />
          ))}
        </MapContainer>
      </div>

      <header className="dashboard-header">
        <div className="title-section">
          <h1>Guardian</h1>
          <p>Global Analytics Network</p>
        </div>
        
        <div className="metrics-section">
          <div className="metric-card">
            <span className="metric-label">Mode Active</span>
            <span className="metric-value" style={{color: appMode==='tracking'?'#38bdf8':'#4ade80'}}>
              {appMode.toUpperCase()}
            </span>
          </div>
          {appMode === "tracking" && (
            <>
              <div className="metric-card">
                <span className="metric-label">Global Traffic</span>
                <span className="metric-value">{totalPedestrians}</span>
              </div>
              <div className="metric-card">
                <span className="metric-label">Zone Status</span>
                <span className={`metric-value ${activeAlerts === 0 ? 'alert-normal' : 'alert-warning'}`}>
                  {activeAlerts === 0 ? "All Clear" : `${activeAlerts} Warning`}
                </span>
              </div>
            </>
          )}
        </div>
      </header>

      <aside className="zone-sidebar">
        <div className="sidebar-header">
          <div className="mode-switcher">
            <button className={`mode-btn ${appMode === 'tracking' ? 'active' : ''}`} onClick={() => setAppMode('tracking')}>
              Surveillance
            </button>
            <button className={`mode-btn ${appMode === 'routing' ? 'active' : ''}`} onClick={() => setAppMode('routing')}>
              Safest Route
            </button>
          </div>
        </div>

        <div className="sidebar-content">
          {appMode === 'tracking' && (
            liveZonesData.length === 0 ? (
              <div style={{color: '#64748b', textAlign: 'center', marginTop: '2rem'}}>No Zones Deployed.<br/>Click Map to Add.</div>
            ) : (
              liveZonesData.map(zone => (
                <div key={zone.id} className="zone-card">
                  <span className="zone-uuid">ID: {zone.id.substring(0,8)}</span>
                  <div className="zone-stats">
                    <span className="zone-pedestrians">{zone.pedestrians} ppl</span>
                    <span className={zone.alert === 'Normal' ? 'alert-normal' : 'alert-warning'} style={{fontSize: '0.8rem', fontWeight: 'bold'}}>
                      {zone.alert === 'Normal' ? 'Stable' : '! SURGE !'}
                    </span>
                  </div>
                  <button className="btn-remove" onClick={() => handleRemoveZone(zone.id)}>Terminate Node</button>
                </div>
              ))
            )
          )}

          {appMode === 'routing' && (
             <div className="routing-panel">
                <div className={`route-step ${routeWaypoints.length >= 1 ? 'active-step' : ''}`}>
                   1. Click Start Location
                </div>
                <div className={`route-step ${routeWaypoints.length >= 2 ? 'active-step' : ''}`}>
                   2. Click Destination
                </div>

                {isCalculating && <div style={{textAlign: 'center', marginTop: '1rem', color: '#38bdf8'}}>Scanning path networks...</div>}

                {calculatedRoutes && (
                  <div className="safe-route-stats">
                    <h3>✅ Safest Path Locked</h3>
                    {calculatedRoutes.find(r => r.isSafest) && (() => {
                      const best = calculatedRoutes.find(r => r.isSafest);
                      const avoidedCrashes = calculatedRoutes.reduce((sum, r)=>sum+(r.isSafest?0:r.totalCrowd), 0);
                      return (
                         <div style={{fontSize: '0.85rem', color: '#f8fafc', marginTop: '0.5rem', lineHeight: '1.4'}}>
                           Distance: {best.distance} km<br/>
                           Est Time: {best.timeMins} mins walking<br/><br/>
                           <strong style={{color: '#4ade80'}}>Avoiding {avoidedCrashes} potential pedestrians on alt routes!</strong>
                         </div>
                      );
                    })()}
                    <button className="btn-remove" style={{marginTop: '1rem', width: '100%'}} onClick={()=>{setRouteWaypoints([]); setCalculatedRoutes(null);}}>
                      Clear Route Tracker
                    </button>
                  </div>
                )}
             </div>
          )}
        </div>
      </aside>

      <button className="btn-locate" onClick={locateMe} title="Find My Location">📍</button>

    </div>
  );
}

export default App;