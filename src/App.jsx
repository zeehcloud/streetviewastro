import { useEffect, useRef, useState, useCallback } from 'react'
import { createPortal } from 'react-dom'
import SunCalc from 'suncalc'

//To change:
// If possible, fidget around with the star position tracking when fully zoomed out, seems a little stuttery / drifty
// There seems to be an issue with picking a new location while the time picker is actively playing
// Star display seems stuttery when holding down the year increment button

// Bortle → limiting magnitude lookup
const BORTLE_TO_MAG = { 1: 7.6, 2: 7.1, 3: 6.6, 4: 6.2, 5: 5.8, 6: 5.1, 7: 4.5, 8: 4.0, 9: 3.0 }

// Planet colors
const PLANETS = [
    { name: 'Mercury', body: 'Mercury', color: '#b5b5b5', size: 2 },
    { name: 'Venus', body: 'Venus', color: '#f5e06e', size: 3.5 },
    { name: 'Mars', body: 'Mars', color: '#e8614a', size: 2.5 },
    { name: 'Jupiter', body: 'Jupiter', color: '#c88b3a', size: 4 },
    { name: 'Saturn', body: 'Saturn', color: '#e4c87a', size: 3 },
    { name: 'Uranus', body: 'Uranus', color: '#7de8e8', size: 2 },
    { name: 'Neptune', body: 'Neptune', color: '#5b7fdb', size: 2 },
    { name: 'Pluto', body: 'Pluto', color: '#a0998a', size: 1.5 },
]

// ── Debounce helper ─────────────────────────────────────────────────────────
function debounce(fn, delay) {
    let timer
    return (...args) => {
        clearTimeout(timer)
        timer = setTimeout(() => fn(...args), delay)
    }
}

// ── Cloud cover color (blue = clear, white = overcast) ──────────────────────
function cloudColor(pct) {
    const r = Math.round(10 + (230 - 10) * (pct / 100))
    const g = Math.round(20 + (235 - 20) * (pct / 100))
    const b = Math.round(80 + (245 - 80) * (pct / 100))
    return `rgb(${r},${g},${b})`
}

function getSunAltitude(date, lat, lng, utcOffset) {
    const pos = SunCalc.getPosition(date, lat, lng)
    return pos.altitude * (180 / Math.PI)
}

function getSkyColor(date, lat, lng, utcOffset) {
    const alt = getSunAltitude(date, lat, lng, utcOffset)
    if (alt > 0) return '#87CEEB'
    if (alt > -6) return '#4A90D9'
    if (alt > -12) return '#2D1B69'
    if (alt > -18) return '#0a0a2e'
    return '#050510'
}

function getSkyLabel(date, lat, lng, utcOffset) {
    const alt = getSunAltitude(date, lat, lng, utcOffset)
    if (alt > 0) return { label: 'Daytime', emoji: '☀️', isDay: true }
    if (alt > -6) return { label: 'Civil twilight', emoji: '🌅', isDay: false }
    if (alt > -12) return { label: 'Nautical twilight', emoji: '🌅', isDay: false }
    if (alt > -18) return { label: 'Astronomical twilight', emoji: '🌅', isDay: false }
    return { label: 'Full darkness', emoji: '🌌', isDay: false }
}


// ── Cloud Cover Panel ───────────────────────────────────────────────────────
function CloudCoverPanel({ location }) {
    const [forecast, setForecast] = useState([])
    const [loading, setLoading] = useState(false)
    const [hoveredIdx, setHoveredIdx] = useState(null)
    const [mousePos, setMousePos] = useState({ x: 0, y: 0 })
    const [utcOffset, setUtcOffset] = useState(0)

    useEffect(() => {
        if (!location) return
        setLoading(true)
        const { lat, lng } = location
        fetch(
            `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&hourly=cloudcover,precipitation_probability&forecast_days=3&timezone=auto`
        )
            .then(r => r.json())
            .then(data => {
                const offsetSeconds = data.utc_offset_seconds
                // open-meteo returns local time strings e.g. "2026-03-11T02:00"
                // appending 'Z' makes JS parse them as UTC, but they're actually local time
                // so we convert: localTimeMs = parsedMs - offsetSeconds*1000 gives true UTC
                // then filter against real UTC now
                const nowUtcMs = Date.now()

                const hours = data.hourly.time
                    .map((t, i) => {
                        const parsedMs = new Date(t + 'Z').getTime()
                        const trueUtcMs = parsedMs - offsetSeconds * 1000
                        return {
                            time: new Date(t + 'Z'), // keep as-is for display (UTC hours = local hours)
                            trueUtcMs,
                            cloud: data.hourly.cloudcover[i],
                            precip: data.hourly.precipitation_probability[i],
                        }
                    })
                    .filter(h => h.trueUtcMs >= nowUtcMs)
                    .slice(0, 48)

                setUtcOffset(offsetSeconds)
                setForecast(hours)
                setLoading(false)
            })
            .catch(() => setLoading(false))
    }, [location?.lat, location?.lng])

    const formatHour = (date) => {
        // date was parsed as 'Z' so UTC hours = local hours from open-meteo
        const h = date.getUTCHours()
        return h === 0 ? '12am' : h < 12 ? `${h}am` : h === 12 ? '12pm' : `${h - 12}pm`
    }

    const formatDate = (date) =>
        new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
            .toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })

    const days = {}
    forecast.forEach((h, i) => {
        const key = `${h.time.getUTCFullYear()}-${h.time.getUTCMonth()}-${h.time.getUTCDate()}`
        if (!days[key]) days[key] = { label: formatDate(h.time), start: i }
    })

    return (
        <div style={panels.wrap}>
            <div style={panels.header}>
                <span style={panels.headerIcon}>☁️</span>
                <span style={panels.headerTitle}>Cloud Cover Forecast and Sky Darkness</span>
                <span style={panels.headerSub}>Next 48 hours</span>
                <a href="https://open-meteo.com" target="_blank" rel="noopener noreferrer" style={{ ...panels.headerLink, marginLeft: '6px' }}>open-meteo.com</a>
            </div>

            {loading && <div style={panels.loading}>Fetching forecast...</div>}

            {!loading && forecast.length > 0 && (
                <>
                    {/* Day labels */}
                    <div style={panels.dayLabels}>
                        {Object.values(days).map((d, i) => (
                            <div key={i} style={{
                                ...panels.dayLabel,
                                left: `${(d.start / forecast.length) * 100}%`,
                            }}>
                                {d.label}
                            </div>
                        ))}
                    </div>

                    {/* Darkness bar */}
                    <div style={{
                        display: 'flex',
                        width: '100%',
                        height: '10px',
                        borderRadius: '4px',
                        overflow: 'hidden',
                        marginBottom: '3px',
                    }}>
                        {forecast.map((h, i) => (
                            <div
                                key={i}
                                style={{
                                    flex: 1,
                                    background: getSkyColor(new Date(h.trueUtcMs), location.lat, location.lng, 0),
                                }}
                            />
                        ))}
                    </div>

                    {/* Cloud cover boxes */}
                    <div style={panels.boxRow}>
                        {forecast.map((h, i) => (
                            <div
                                key={i}
                                style={{
                                    ...panels.box,
                                    background: cloudColor(h.cloud),
                                    outline: hoveredIdx === i ? '2px solid #a78bfa' : 'none',
                                }}
                                onMouseEnter={(e) => {
                                    setHoveredIdx(i)
                                    setMousePos({ x: e.clientX, y: e.clientY })
                                }}
                                onMouseMove={(e) => setMousePos({ x: e.clientX, y: e.clientY })}
                                onMouseLeave={() => setHoveredIdx(null)}
                            />
                        ))}
                    </div>

                    {/* Hour labels — every 6 hours */}
                    <div style={panels.hourRow}>
                        {forecast.map((h, i) => (
                            <div key={i} style={panels.hourLabel}>
                                {h.time.getUTCHours() % 6 === 0 ? formatHour(h.time) : ''}
                            </div>
                        ))}
                    </div>

                    {/* Floating cursor tooltip */}
                    {hoveredIdx !== null && (() => {
                        const sky = getSkyLabel(new Date(forecast[hoveredIdx].trueUtcMs), location.lat, location.lng, 0)
                        const cloud = forecast[hoveredIdx].cloud
                        return (
                            <div style={{
                                position: 'fixed',
                                left: mousePos.x > window.innerWidth - 220 ? mousePos.x - 220 : mousePos.x + 14,
                                top: mousePos.y > window.innerHeight - 160 ? mousePos.y - 90 : mousePos.y - 10,
                                zIndex: 9999,
                                pointerEvents: 'none',
                                borderRadius: '8px',
                                padding: '10px 14px',
                                minWidth: '170px',
                                background: sky.isDay
                                    ? 'rgba(50, 50, 60, 0.95)'
                                    : cloud < 30
                                        ? 'rgba(20, 80, 40, 0.95)'
                                        : cloud < 70
                                            ? 'rgba(80, 70, 10, 0.95)'
                                            : 'rgba(80, 20, 20, 0.95)',
                                border: `1px solid ${sky.isDay ? '#888'
                                    : cloud < 30 ? '#34d399'
                                        : cloud < 70 ? '#fbbf24'
                                            : '#f87171'
                                    }`,
                                boxShadow: '0 4px 20px rgba(0,0,0,0.5)',
                                backdropFilter: 'blur(8px)',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '5px',
                                fontSize: '12px',
                                color: '#e2e8f0',
                            }}>
                                <div style={{ fontWeight: '700', marginBottom: '2px', color: '#f1f5f9', fontSize: '13px' }}>
                                    {formatDate(forecast[hoveredIdx].time)} {formatHour(forecast[hoveredIdx].time)}
                                </div>
                                <div>{sky.emoji} {sky.label}</div>
                                <div>☁️ Cloud cover: <strong>{cloud}%</strong></div>
                                <div>🌧 Precip chance: <strong>{forecast[hoveredIdx].precip}%</strong></div>
                                {!sky.isDay && (
                                    <div style={{
                                        marginTop: '2px',
                                        fontWeight: '600',
                                        color: cloud < 30 ? '#34d399'
                                            : cloud < 70 ? '#fbbf24'
                                                : '#f87171'
                                    }}>
                                        {cloud < 20 ? 'Great for stargazing!'
                                            : cloud < 50 ? 'Partly clear'
                                                : cloud < 80 ? 'Mostly cloudy'
                                                    : 'Not ideal for stargazing'}
                                    </div>
                                )}
                            </div>
                        )
                    })()}

                    {/* Legend */}
                    <div style={panels.legend}>
                        <div style={panels.legendItem}>
                            <div style={{ ...panels.legendSwatch, background: cloudColor(0) }} />
                            <span>Clear (0%)</span>
                        </div>
                        <div style={panels.legendItem}>
                            <div style={{ ...panels.legendSwatch, background: cloudColor(50) }} />
                            <span>Partly cloudy (50%)</span>
                        </div>
                        <div style={panels.legendItem}>
                            <div style={{ ...panels.legendSwatch, background: cloudColor(100) }} />
                            <span>Overcast (100%)</span>
                        </div>
                    </div>
                </>
            )}
        </div>
    )
}
// ── Light Pollution Panel ───────────────────────────────────────────────────
// ── Light Pollution Zone color table (Lorenz expanded scale) ───────────────
// Each entry: [R, G, B, zone, sqmMin, sqmMax, label, description]
const LP_COLORS = [
    [0, 0, 0, '0', 22.00, 99.0, 'Zone 0 — Pristine', 'Theoretically darkest sky, limited only by airglow and starlight.', 1],
    [55, 0, 110, '1a', 21.99, 21.93, 'Zone 1a — Excellent', 'Gegenschein visible. Zodiacal light annoyingly bright.', 1],
    [90, 0, 180, '1b', 21.93, 21.89, 'Zone 1b — Excellent', 'Faint Milky Way shadows visible on white objects. No light domes.', 2],
    [0, 60, 220, '2a', 21.89, 21.81, 'Zone 2a — Very Dark', 'Sky crowded with stars to the horizon. M33 easy with averted vision.', 2],
    [0, 100, 255, '2b', 21.81, 21.69, 'Zone 2b — Very Dark', 'Milky Way shows bulge into Ophiuchus. Low light domes on horizon.', 3],
    [0, 160, 200, '3a', 21.69, 21.51, 'Zone 3a — Rural', 'City glow visible on horizon. Clouds bright near city.', 3],
    [0, 200, 170, '3b', 21.51, 21.25, 'Zone 3b — Rural', 'Zodiacal light seen on best nights. M33 difficult.', 4],
    [0, 180, 80, '4a', 21.25, 20.91, 'Zone 4a — Rural/Suburban', 'Some dark lanes in Milky Way. Washed out near horizon. Light domes to 45°.', 4],
    [50, 210, 50, '4b', 20.91, 20.49, 'Zone 4b — Rural/Suburban', 'Milky Way visible overhead but not near horizon. Many light domes.', 5],
    [170, 230, 0, '5a', 20.49, 20.02, 'Zone 5a — Suburban', 'Milky Way washed out at zenith. Many light domes. Clouds brighter than sky.', 5],
    [230, 230, 0, '5b', 20.02, 19.50, 'Zone 5b — Suburban', 'Milky Way barely visible. M31 easily visible.', 6],
    [255, 180, 0, '6a', 19.50, 18.95, 'Zone 6a — Bright Suburban', 'Milky Way only at zenith on best nights. Sky grey up to 35°.', 6],
    [255, 120, 0, '6b', 18.95, 18.38, 'Zone 6b — Bright Suburban', 'Milky Way not visible. M31 indistinct. Sky discoloured near horizon.', 7],
    [255, 60, 0, '7a', 18.38, 17.80, 'Zone 7a — Urban Transition', 'Entire sky grayish. Familiar constellations missing stars.', 7],
    [255, 0, 0, '7b', 17.80, 17.00, 'Zone 7b — Urban Transition', 'Less than 20 stars visible over 30°. CCD imaging still possible.', 8],
    [255, 255, 255, '8', 0, 17.00, 'Zone 8 — Inner City', 'Stars weak and washed out. Sky bright and discoloured everywhere.', 9],
]

// Find closest color match using Euclidean distance in RGB space
function matchColor(r, g, b) {
    // White or near-white = Zone 8 inner city
    if (r > 200 && g > 200 && b > 200) return LP_COLORS[15]

    const maxC = Math.max(r, g, b)
    const minC = Math.min(r, g, b)

    // Pure black = Zone 0 Pristine (truly no light pollution)
    if (r === 0 && g === 0 && b === 0) return LP_COLORS[0]

    // Very dark = truly dark sky Zone 1 
    if (maxC < 40) return LP_COLORS[1]

    // Neutral grey = coastline border lines only, skip
    if ((maxC - minC) < 25 && maxC < 200) return null


    // Use hue-based matching which is more robust than RGB distance
    // Convert RGB to hue angle
    const rn = r / 255, gn = g / 255, bn = b / 255
    const max = Math.max(rn, gn, bn)
    const min = Math.min(rn, gn, bn)
    const delta = max - min

    let hue = 0
    if (delta > 0.01) {
        if (max === rn) hue = 60 * (((gn - bn) / delta) % 6)
        else if (max === gn) hue = 60 * (((bn - rn) / delta) + 2)
        else hue = 60 * (((rn - gn) / delta) + 4)
    }
    if (hue < 0) hue += 360

    const saturation = max === 0 ? 0 : delta / max
    const brightness = max

    // White/near-white = Zone 8 (inner city)
    if (saturation < 0.15 && brightness > 0.7) return LP_COLORS[15]


    // Map hue ranges to zones
    // Purple/violet (270-310) = zones 0, 1a, 1b
    if (hue >= 270 && hue < 310) {
        return brightness < 0.4 ? LP_COLORS[1] : LP_COLORS[2]
    }
    // Blue (210-270) = zones 2a, 2b
    if (hue >= 210 && hue < 270) {
        return brightness < 0.6 ? LP_COLORS[3] : LP_COLORS[4]
    }
    // Cyan/teal (170-210) = zones 3a, 3b
    if (hue >= 170 && hue < 210) {
        return brightness < 0.5 ? LP_COLORS[5] : LP_COLORS[6]
    }
    // Green (90-170) = zones 4a, 4b
    if (hue >= 90 && hue < 170) {
        return brightness < 0.5 ? LP_COLORS[7] : LP_COLORS[8]
    }
    // Yellow-green (70-90) = zones 5a, 5b
    if (hue >= 70 && hue < 90) {
        return brightness < 0.7 ? LP_COLORS[9] : LP_COLORS[10]
    }
    // Yellow (45-70) = zone 5b/6a
    if (hue >= 45 && hue < 70) {
        return LP_COLORS[11]
    }
    // Orange (20-45) = zones 6b, 7a
    if (hue >= 20 && hue < 45) {
        return brightness < 0.7 ? LP_COLORS[12] : LP_COLORS[13]
    }
    // Red (0-20 or 340-360) = zones 7b
    if (hue < 20 || hue >= 340) {
        return LP_COLORS[14]
    }

    // Fallback to RGB distance
    let best = LP_COLORS[0]
    let bestDist = Infinity
    for (const entry of LP_COLORS) {
        const dr = r - entry[0], dg = g - entry[1], db = b - entry[2]
        const dist = dr * dr + dg * dg + db * db
        if (dist < bestDist) { bestDist = dist; best = entry }
    }
    return best
}

// Continent bounding boxes [minLng, maxLng, minLat, maxLat, name, pngUrl]
const CONTINENTS = [
    [-180, -51, 7, 75, 'NorthAmerica', 'https://djlorenz.github.io/astronomy/lp2024/NorthAmerica2024.png'],
    [-93, -33, -57, 14, 'SouthAmerica', 'https://djlorenz.github.io/astronomy/lp2024/SouthAmerica2024.png'],
    [-32, 70, 34, 75, 'Europe', 'https://djlorenz.github.io/astronomy/lp2024/Europe2024.png'],
    [-26, 64, -36, 38, 'Africa', 'https://djlorenz.github.io/astronomy/lp2024/Africa2024.png'],
    [60, 180, 5, 75, 'Asia', 'https://djlorenz.github.io/astronomy/lp2024/Asia2024.png'],
    [94, 180, -48, 8, 'Australia', 'https://djlorenz.github.io/astronomy/lp2024/Australia2024.png'],
]

const CONTINENT_DOMAINS = {
    NorthAmerica: { minLng: -180, maxLng: -51, minLat: 7, maxLat: 75 },
    SouthAmerica: { minLng: -93, maxLng: -33, minLat: -57, maxLat: 14 },
    Europe: { minLng: -32, maxLng: 70, minLat: 34, maxLat: 75 },
    Africa: { minLng: -26, maxLng: 64, minLat: -36, maxLat: 38 },
    Asia: { minLng: 60, maxLng: 180, minLat: 5, maxLat: 75 },
    Australia: { minLng: 94, maxLng: 180, minLat: -48, maxLat: 8 },
}

function getContinent(lat, lng) {
    for (const c of CONTINENTS) {
        if (lng >= c[0] && lng <= c[1] && lat >= c[2] && lat <= c[3]) return c
    }
    return null
}

// ── Light Pollution Panel ───────────────────────────────────────────────────
function LightPollutionPanel({ location }) {
    const [data, setData] = useState(null)
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState(false)
    const [hoveredSegment, setHoveredSegment] = useState(null)
    const [mousePos, setMousePos] = useState({ x: 0, y: 0 })
    const canvasRef = useRef(null)

    useEffect(() => {
        if (!location) return
        const { lat, lng } = location

        const continent = getContinent(lat, lng)
        if (!continent) {
            setError(true)
            setLoading(false)
            return
        }

        setLoading(true)
        setError(false)
        setData(null)

        const [minLng, maxLng, minLat, maxLat, name, url] = continent
        const domain = CONTINENT_DOMAINS[name]

        const img = new Image()
        img.crossOrigin = 'anonymous'

        img.onload = () => {
            const canvas = canvasRef.current
            if (!canvas) return
            canvas.width = img.width
            canvas.height = img.height
            const ctx = canvas.getContext('2d')
            ctx.drawImage(img, 0, 0)

            const x = Math.round(((lng - domain.minLng) / (domain.maxLng - domain.minLng)) * img.width)
            const y = Math.round(((domain.maxLat - lat) / (domain.maxLat - domain.minLat)) * img.height)

            const samples = []
            for (let dx = -5; dx <= 5; dx++) {
                for (let dy = -5; dy <= 5; dy++) {
                    const px = ctx.getImageData(x + dx, y + dy, 1, 1).data
                    if (px[3] === 0) continue
                    samples.push([px[0], px[1], px[2]])
                }
            }


            if (samples.length === 0) {
                setError(true)
                setLoading(false)
                return
            }

            const zoneCounts = {}
            let bestZone = null
            for (const [sr, sg, sb] of samples) {
                const m = matchColor(sr, sg, sb)
                if (!m) continue
                const key = m[3]
                zoneCounts[key] = (zoneCounts[key] || 0) + 1
                if (!bestZone || zoneCounts[key] > zoneCounts[bestZone[3]]) {
                    bestZone = m
                }
            }

            if (!bestZone) {
                setError(true)
                setLoading(false)
                return
            }

            setData({
                zone: bestZone[3],
                sqmMin: bestZone[4],
                sqmMax: bestZone[5],
                label: bestZone[6],
                desc: bestZone[7],
                bortle: bestZone[8],
                color: `rgb(${bestZone[0]},${bestZone[1]},${bestZone[2]})`,
            })
            setLoading(false)
            window._bortleMag = BORTLE_TO_MAG[bestZone[8]] ?? 5.0
        }

        img.onerror = () => {
            const proxyImg = new Image()
            proxyImg.crossOrigin = 'anonymous'
            proxyImg.onload = () => {
                const canvas = canvasRef.current
                if (!canvas) return
                canvas.width = proxyImg.width
                canvas.height = proxyImg.height
                const ctx = canvas.getContext('2d')
                ctx.drawImage(proxyImg, 0, 0)
                const x = Math.round(((lng - domain.minLng) / (domain.maxLng - domain.minLng)) * proxyImg.width)
                const y = Math.round(((domain.maxLat - lat) / (domain.maxLat - domain.minLat)) * proxyImg.height)
                const pixel = ctx.getImageData(x, y, 1, 1).data
                const match = matchColor(pixel[0], pixel[1], pixel[2])
                if (!match) setError(true)
                else setData({
                    zone: match[3],
                    sqmMin: match[4],
                    sqmMax: match[5],
                    label: match[6],
                    desc: match[7],
                    bortle: match[8],
                    color: `rgb(${match[0]},${match[1]},${match[2]})`,
                    r: pixel[0], g: pixel[1], b: pixel[2],
                })
                setLoading(false)
            }
            proxyImg.onerror = () => { setError(true); setLoading(false) }
            proxyImg.src = `https://corsproxy.io/?${url}`
        }

        img.src = url
    }, [location?.lat, location?.lng])

    return (
        <div style={panels.wrap}>
            <canvas ref={canvasRef} style={{ display: 'none' }} />

            <div style={panels.header}>
                <span style={panels.headerIcon}>🌃</span>
                <span style={panels.headerTitle}>Light Pollution</span>
                <a href="https://djlorenz.github.io/astronomy/lp/" target="_blank" rel="noopener noreferrer" style={panels.headerLink}>Lorenz Atlas 2024</a>
            </div>

            {loading && <div style={panels.loading}>Loading light pollution data...</div>}

            {error && (
                <div style={panels.loading}>No data available for this location (ocean or outside map bounds).</div>
            )}

            {!loading && !error && data && (
                <div style={panels.bortleWrap}>
                    <div style={{
                        ...panels.zoneIndicator,
                        background: data.bortle === 9 ? '#2a1a1a' : data.color,
                        border: data.bortle === 9 ? '2px solid #ff6b6b' : '1px solid rgba(255,255,255,0.08)'
                    }}>
                        <div style={{ ...panels.zoneName, color: data.bortle === 9 ? '#ff6b6b' : '#fff' }}>
                            Bortle {data.bortle} — {data.label.split('—')[1].trim()}
                        </div>
                        <div style={{ ...panels.zoneDesc, color: data.bortle === 9 ? '#e2e8f0' : 'rgba(255,255,255,0.85)' }}>
                            {data.desc}
                        </div>
                        <div style={{ ...panels.zoneSqm, color: data.bortle === 9 ? '#94a3b8' : 'rgba(255,255,255,0.6)' }}>
                            Limiting magnitude: {BORTLE_TO_MAG[data.bortle]?.toFixed(1) ?? '—'}
                        </div>
                        <div style={{ ...panels.zoneSqm, color: data.bortle === 9 ? '#94a3b8' : 'rgba(255,255,255,0.6)' }}>
                            SQM: {data.sqmMin === 22 ? '> 22.00' : `${data.sqmMax.toFixed(2)} – ${data.sqmMin.toFixed(2)}`} mag/arcsec²
                        </div>
                    </div>

                    {/* Scale bar */}
                    <div style={panels.lpBar}>
                        {LP_COLORS.map((c, i) => (
                            <div
                                key={i}
                                style={{
                                    ...panels.lpSegment,
                                    background: `rgb(${c[0]},${c[1]},${c[2]})`,
                                    border: '2px solid transparent',
                                    transform: data.zone === c[3] ? 'scaleY(1.4)' : 'scaleY(1)',
                                    cursor: 'crosshair',
                                    position: 'relative',
                                }}
                                onMouseEnter={(e) => {
                                    setHoveredSegment(c)
                                    setMousePos({ x: e.clientX, y: e.clientY })
                                }}
                                onMouseMove={(e) => setMousePos({ x: e.clientX, y: e.clientY })}
                                onMouseLeave={() => setHoveredSegment(null)}
                            >
                                {data.zone === c[3] && (
                                    <div style={{
                                        position: 'absolute',
                                        top: '-8px',
                                        left: '50%',
                                        transform: 'translateX(-50%)',
                                        width: 0,
                                        height: 0,
                                        borderLeft: '4px solid transparent',
                                        borderRight: '4px solid transparent',
                                        borderTop: '6px solid #a78bfa',
                                        pointerEvents: 'none',
                                    }} />
                                )}
                            </div>
                        ))}
                    </div>

                    <div style={panels.bortleLabels}>
                        <span>← Darkest</span>
                        <span>Brightest →</span>
                    </div>
                </div>
            )}

            {/* Floating tooltip */}
            {hoveredSegment !== null && (
                <div style={{
                    position: 'fixed',
                    left: mousePos.x > window.innerWidth - 220 ? mousePos.x - 220 : mousePos.x + 14,
                    top: mousePos.y > window.innerHeight - 180
                        ? mousePos.y - 100
                        : mousePos.y - 10,
                    zIndex: 9999,
                    pointerEvents: 'none',
                    borderRadius: '8px',
                    padding: '10px 14px',
                    minWidth: '200px',
                    maxWidth: '260px',
                    background: hoveredSegment[8] <= 2
                        ? 'rgba(10, 20, 50, 0.95)'
                        : hoveredSegment[8] <= 4
                            ? 'rgba(10, 50, 30, 0.95)'
                            : hoveredSegment[8] <= 6
                                ? 'rgba(60, 55, 10, 0.95)'
                                : 'rgba(70, 15, 15, 0.95)',
                    border: `1px solid rgb(${hoveredSegment[0]},${hoveredSegment[1]},${hoveredSegment[2]})`,
                    boxShadow: '0 4px 20px rgba(0,0,0,0.5)',
                    backdropFilter: 'blur(8px)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '5px',
                    fontSize: '12px',
                    color: '#e2e8f0',
                }}>
                    <div style={{ fontWeight: '700', fontSize: '13px', color: '#f1f5f9' }}>
                        Bortle {hoveredSegment[8]} — {hoveredSegment[6].split('—')[1].trim()}
                    </div>
                    <div style={{ color: 'rgba(255,255,255,0.7)', fontSize: '11px', fontFamily: 'monospace' }}>
                        SQM: {hoveredSegment[4] === 22 ? '> 22.00' : `${hoveredSegment[5].toFixed(2)} – ${hoveredSegment[4].toFixed(2)}`} mag/arcsec²
                    </div>
                    <div style={{ color: 'rgba(255,255,255,0.85)', lineHeight: '1.5', marginTop: '2px' }}>
                        {hoveredSegment[7]}
                    </div>
                </div>
            )}
        </div>
    )
}

// ── Panel styles ────────────────────────────────────────────────────────────
const panels = {
    wrap: {
        background: 'linear-gradient(135deg, #0f0f23 0%, #0d0d1e 100%)',
        border: '1px solid rgba(139,92,246,0.2)',
        borderRadius: '12px',
        padding: '18px 20px',
        marginTop: '12px',
    },
    header: {
        display: 'flex', alignItems: 'center', gap: '10px',
        marginBottom: '14px',
        borderBottom: '1px solid rgba(139,92,246,0.15)',
        paddingBottom: '12px',
    },
    headerIcon: { fontSize: '18px' },
    headerTitle: { fontSize: '14px', fontWeight: '700', color: '#e2e8f0', letterSpacing: '0.3px' },
    headerSub: {
        fontSize: '11px', color: '#a78bfa', marginLeft: 'auto',
        background: 'rgba(139,92,246,0.1)', padding: '2px 8px',
        borderRadius: '10px', border: '1px solid rgba(139,92,246,0.2)',
    },
    headerLink: {
        fontSize: '11px', color: '#a78bfa', marginLeft: 'auto',
        background: 'rgba(139,92,246,0.1)', padding: '2px 8px',
        borderRadius: '10px', border: '1px solid rgba(139,92,246,0.2)',
        textDecoration: 'none',
        cursor: 'pointer',
    },
    loading: { fontSize: '13px', color: '#475569', padding: '10px 0' },
    dayLabels: { position: 'relative', height: '20px', marginBottom: '4px' },
    dayLabel: {
        position: 'absolute', fontSize: '11px', color: '#64748b',
        fontWeight: '600', letterSpacing: '0.3px', whiteSpace: 'nowrap',
    },
    boxRow: {
        display: 'flex', gap: '2px', height: '40px',
        borderRadius: '6px', overflow: 'hidden',
    },
    box: {
        flex: 1, borderRadius: '2px', cursor: 'crosshair',
        transition: 'transform 0.1s', minWidth: 0,
    },
    hourRow: { display: 'flex', marginTop: '4px', gap: '2px' },
    hourLabel: {
        flex: 1, fontSize: '9px', color: '#475569',
        textAlign: 'center', minWidth: 0, overflow: 'hidden',
    },
    tooltip: {
        display: 'flex', flexDirection: 'column', gap: '3px',
        marginTop: '10px', padding: '10px 14px',
        background: 'rgba(0,0,0,0.4)', borderRadius: '8px',
        border: '1px solid rgba(139,92,246,0.2)',
        fontSize: '12px', color: '#94a3b8',
    },
    legend: { display: 'flex', gap: '20px', marginTop: '12px', fontSize: '11px', color: '#475569' },
    legendItem: { display: 'flex', alignItems: 'center', gap: '6px' },
    legendSwatch: { width: '16px', height: '16px', borderRadius: '3px' },
    bortleWrap: { display: 'flex', flexDirection: 'column', gap: '10px' },
    bortleBar: { display: 'flex', gap: '3px', height: '20px', alignItems: 'center' },
    bortleSegment: {
        flex: 1, height: '100%', borderRadius: '3px',
        transition: 'transform 0.3s, opacity 0.3s',
    },
    bortleLabels: {
        display: 'flex', justifyContent: 'space-between',
        fontSize: '10px', color: '#475569', marginTop: '-4px',
    },
    bortleMain: {
        borderRadius: '10px', padding: '16px',
        border: '1px solid rgba(255,255,255,0.05)',
    },
    bortleNumber: { fontSize: '22px', fontWeight: '800', fontFamily: 'monospace', letterSpacing: '1px' },
    bortleLabel: { fontSize: '14px', fontWeight: '600', color: '#e2e8f0', marginTop: '2px' },
    bortleDesc: { fontSize: '12px', color: '#94a3b8', marginTop: '6px', lineHeight: '1.5' },
    bortleMeta: { fontSize: '11px', color: '#475569', marginTop: '8px', fontFamily: 'monospace' },
    zoneIndicator: {
        borderRadius: '10px',
        padding: '14px 16px',
        border: '1px solid rgba(255,255,255,0.08)',
    },
    zoneName: {
        fontSize: '15px',
        fontWeight: '700',
        color: '#fff',
        marginBottom: '6px',
        textShadow: '0 1px 4px rgba(0,0,0,0.8)',
    },
    zoneDesc: {
        fontSize: '12px',
        color: 'rgba(255,255,255,0.85)',
        lineHeight: '1.5',
        textShadow: '0 1px 3px rgba(0,0,0,0.8)',
    },
    zoneSqm: {
        fontSize: '11px',
        color: 'rgba(255,255,255,0.6)',
        marginTop: '8px',
        fontFamily: 'monospace',
        textShadow: '0 1px 3px rgba(0,0,0,0.8)',
    },
    lpBar: {
        display: 'flex',
        gap: '2px',
        height: '20px',
        alignItems: 'center',
        marginTop: '10px',
        overflow: 'visible',
        paddingTop: '8px',
    },
    lpSegment: {
        flex: 1,
        height: '100%',
        borderRadius: '2px',
        transition: 'transform 0.3s',
        cursor: 'default',
    },
}

// ── Stellarium-style time picker component ──────────────────────────────────
function TimeUnit({ field, value, onAdjust }) {
    const timeoutRef = useRef(null)
    const intervalRef = useRef(null)

    const stopHold = () => {
        clearTimeout(timeoutRef.current)
        clearInterval(intervalRef.current)
        timeoutRef.current = null
        intervalRef.current = null
    }

    const startHold = (delta) => {
        onAdjust(field, delta)
        timeoutRef.current = setTimeout(() => {
            intervalRef.current = setInterval(() => {
                onAdjust(field, delta)
            }, 80)
        }, 400)
    }

    useEffect(() => {
        return () => stopHold()
    }, [])

    return (
        <div style={styles.timeUnit}>
            <button
                style={styles.timeBtn}
                onMouseDown={() => startHold(1)}
                onMouseUp={stopHold}
                onMouseLeave={stopHold}
            >▲</button>
            <span style={styles.timeValue}>{value}</span>
            <button
                style={styles.timeBtn}
                onMouseDown={() => startHold(-1)}
                onMouseUp={stopHold}
                onMouseLeave={stopHold}
            >▼</button>
        </div>
    )
}

function TimePicker({ datetime, onChange, utcOffset, running, onRunningChange, speed, onSpeedChange }) {
    const intervalRef = useRef(null)

    useEffect(() => {
        if (running) {
            intervalRef.current = setInterval(() => {
                onChange(prev => new Date(prev.getTime() + (100 * speed)))
            }, 100)
        } else {
            clearInterval(intervalRef.current)
        }
        return () => clearInterval(intervalRef.current)
    }, [running, onChange, speed])

    const adjust = useCallback((field, delta) => {
        onChange(prev => {
            const d = new Date(prev)
            if (field === 'year') d.setFullYear(d.getFullYear() + delta)
            if (field === 'month') d.setMonth(d.getMonth() + delta)
            if (field === 'day') d.setDate(d.getDate() + delta)
            if (field === 'hour') d.setHours(d.getHours() + delta)
            if (field === 'minute') d.setMinutes(d.getMinutes() + delta)
            if (field === 'second') d.setSeconds(d.getSeconds() + delta)
            return d
        })
    }, [onChange])

    const resetToNow = () => {
        onChange(new Date())
        onRunningChange(false)
        onSpeedChange(1)
    }

    const pad = n => String(n).padStart(2, '0')
    const displayDate = utcOffset !== null
        ? new Date(datetime.getTime() + (utcOffset * 1000))
        : datetime
    const year = displayDate.getUTCFullYear()
    const month = pad(displayDate.getUTCMonth() + 1)
    const day = pad(displayDate.getUTCDate())
    const hour = pad(displayDate.getUTCHours())
    const min = pad(displayDate.getUTCMinutes())
    const sec = pad(displayDate.getUTCSeconds())

    return (
        <div style={styles.timePickerWrap}>
            <div style={styles.timeRow}>
                <TimeUnit field="year" value={year} onAdjust={adjust} />
                <span style={styles.timeSep}>-</span>
                <TimeUnit field="month" value={month} onAdjust={adjust} />
                <span style={styles.timeSep}>-</span>
                <TimeUnit field="day" value={day} onAdjust={adjust} />

                <div style={styles.timeControls}>
                    <button style={styles.timeControlBtn} onClick={resetToNow} title="Reset to now">⟳</button>
                    <button
                        style={{ ...styles.timeControlBtn, color: running ? '#f87171' : '#86efac' }}
                        onClick={() => onRunningChange(r => !r)}
                        title={running ? 'Pause' : 'Play'}
                    >
                        {running ? '⏸' : '▶'}
                    </button>
                </div>

                <TimeUnit field="hour" value={hour} onAdjust={adjust} />
                <span style={styles.timeSep}>:</span>
                <TimeUnit field="minute" value={min} onAdjust={adjust} />
                <span style={styles.timeSep}>:</span>
                <TimeUnit field="second" value={sec} onAdjust={adjust} />
            </div>

            {/* Speed slider */}
            <div style={{ marginTop: '10px', padding: '0 6px' }}>
                <input
                    type="range"
                    min={-4}
                    max={4}
                    step={0.01}
                    value={speed === 0 ? 0 : Math.sign(speed) * Math.log10(Math.abs(speed))}
                    onChange={e => {
                        const v = parseFloat(e.target.value)
                        onSpeedChange(v === 0 ? 0 : Math.sign(v) * Math.pow(10, Math.abs(v)))
                    }}
                    style={{ width: '100%', accentColor: '#a78bfa', cursor: 'pointer' }}
                />
                <div style={{ textAlign: 'center', fontSize: '10px', color: '#a78bfa', marginTop: '2px' }}>
                    {Math.abs(speed) < 1.5
                        ? `${speed.toFixed(1)}x`
                        : Math.abs(speed) < 100
                            ? `${Math.round(speed)}x`
                            : `${Math.round(speed).toLocaleString()}x`}
                </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '6px', padding: '0 6px' }}>
                <div style={{ flex: 1 }} />
                <div style={{ fontSize: '10px', color: '#475569', flex: 1, textAlign: 'center' }}>
                    {utcOffset !== null ? `UTC${utcOffset >= 0 ? '+' : ''}${utcOffset / 3600}` : 'UTC+0'}
                </div>
                <div style={{ flex: 1, display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                        style={{ ...styles.timeControlBtn, fontSize: '12px', fontWeight: '700', fontFamily: 'monospace' }}
                        onClick={() => onSpeedChange(1)}
                        title="Reset speed to 1×"
                    >1×</button>
                </div>
            </div>
        </div>
    )
}
// ── Main App ────────────────────────────────────────────────────────────────
export default function App() {
    const streetViewRef = useRef(null)
    const searchRef = useRef(null)
    const mapPickerRef = useRef(null)
    const panoramaRef = useRef(null)
    const mapRef = useRef(null)
    const markerRef = useRef(null)
    const locationRef = useRef(null)
    const canvasRef = useRef(null)

    const [datetime, setDatetime] = useState(new Date())
    const [location, setLocation] = useState(null)
    const [panelLocation, setPanelLocation] = useState(null)  // for cloud/LP panels — only updates on explicit location changes
    const [locationName, setLocationName] = useState('')
    const [showMapPicker, setShowMapPicker] = useState(false)
    const [isFullscreen, setIsFullscreen] = useState(false)
    const [locationUtcOffset, setLocationUtcOffset] = useState(null)
    const [pov, setPov] = useState({ heading: 0, pitch: 0, fov: 90 })
    const [showDebug, setShowDebug] = useState(false)
    // For sky overlay:
    const [overlayOpacity, setOverlayOpacity] = useState(50)
    const [showStars, setShowStars] = useState(true)
    const [showMilkyWay, setShowMilkyWay] = useState(false)
    const [showConstellations, setShowConstellations] = useState(false)
    const [showPlanets, setShowPlanets] = useState(true)
    const [showMoon, setShowMoon] = useState(true)
    const [showSun, setShowSun] = useState(true)
    const [showStarLabels, setShowStarLabels] = useState(false)
    const [showPlanetLabels, setShowPlanetLabels] = useState(true)
    const [showConstellationLabels, setShowConstellationLabels] = useState(false)
    const [limitingMag, setLimitingMag] = useState(5.0)
    const [autoMag, setAutoMag] = useState(false)
    const [autoDayNight, setAutoDayNight] = useState(false)
    const [showBelowHorizon, setShowBelowHorizon] = useState(false)
    const [showHorizonLine, setShowHorizonLine] = useState(true)
    const [showAzGrid, setShowAzGrid] = useState(false)
    const [stars, setStars] = useState([])
    const [hipMap, setHipMap] = useState({})
    const [timeRunning, setTimeRunning] = useState(false)
    const [timeSpeed, setTimeSpeed] = useState(1)
    const autoDayNightRef = useRef(autoDayNight)
    useEffect(() => { autoDayNightRef.current = autoDayNight }, [autoDayNight])

    //Update tab title
    useEffect(() => {
        if (location) {
            document.title = `${location.lat.toFixed(2)}, ${location.lng.toFixed(2)} | StreetViewAstro`
        } else {
            document.title = 'StreetViewAstro'
        }
    }, [location])

    const debouncedReverseGeocode = useRef(
        debounce((lat, lng) => {
            const geocoder = new window.google.maps.Geocoder()
            geocoder.geocode({ location: { lat, lng } }, (results, status) => {
                if (status === 'OK' && results[0]) {
                    setLocationName(results[0].formatted_address)
                }
            })
            // Fetch UTC offset for this location
            const timestamp = Math.floor(Date.now() / 1000)
            fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&hourly=temperature_2m&forecast_days=1&timezone=auto`)
                .then(r => r.json())
                .then(data => {
                    if (data.utc_offset_seconds !== undefined) {
                        setLocationUtcOffset(data.utc_offset_seconds)
                    }
                })
        }, 1000)
    ).current

    // Keep locationRef in sync so map init always has fresh coords
    useEffect(() => {
        locationRef.current = location
    }, [location])

    const goToLocation = (lat, lng) => {
        if (!panoramaRef.current) return
        const current = locationRef.current
        if (current) {
            const dist = Math.abs(current.lat - lat) + Math.abs(current.lng - lng)
            if (dist < 0.0001) return
        }

        const sv = new window.google.maps.StreetViewService()
        sv.getPanorama(
            { location: { lat, lng }, radius: 1000, preference: window.google.maps.StreetViewPreference.NEAREST, source: window.google.maps.StreetViewSource.DEFAULT },
            (data, status) => {
                if (status === window.google.maps.StreetViewStatus.OK) {
                    // Only update everything AFTER confirming coverage exists
                    locationRef.current = { lat, lng }
                    setLocation({ lat, lng })
                    setPanelLocation({ lat, lng })
                    debouncedReverseGeocode(lat, lng)
                    if (markerRef.current) markerRef.current.setPosition({ lat, lng })
                    if (mapRef.current) mapRef.current.panTo({ lat, lng })
                    panoramaRef.current.setPosition(data.location.latLng)
                } else {
                    // No coverage — snap marker back to last known good location
                    if (markerRef.current) markerRef.current.setPosition(locationRef.current)
                }
            }
        )
    }

    // Attach autocomplete + coordinate parsing to any input element
    const attachSearch = (inputEl) => {
        const autocomplete = new window.google.maps.places.Autocomplete(
            inputEl, { types: ['geocode'] }
        )
        autocomplete.addListener('place_changed', () => {
            const place = autocomplete.getPlace()
            if (!place.geometry) return
            const lat = place.geometry.location.lat()
            const lng = place.geometry.location.lng()
            setLocationName(place.formatted_address || place.name)
            goToLocation(lat, lng)
        })

        inputEl.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter') return
            const value = inputEl.value.trim()
            const coordRegex = /^(-?\d+\.?\d*)[,\s]+(-?\d+\.?\d*)$/
            const match = value.match(coordRegex)
            if (match) {
                const lat = parseFloat(match[1])
                const lng = parseFloat(match[2])
                if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
                    goToLocation(lat, lng)
                } else {
                    alert('Coordinates out of range. Lat: -90 to 90, Lng: -180 to 180.')
                }
            }
        })
    }

    // Init Street View
    useEffect(() => {
        const tryInit = () => {
            if (window.google?.maps?.StreetViewPanorama && streetViewRef.current) {
                panoramaRef.current = new window.google.maps.StreetViewPanorama(
                    streetViewRef.current,
                    {
                        pov: { heading: 165, pitch: 0 },
                        zoom: 1,
                        visible: false,
                        addressControl: false,
                        showRoadLabels: false,
                        fullscreenControl: false,
                        zoomControl: false,
                    }
                )

                // Track POV changes
                panoramaRef.current.addListener('pov_changed', () => {
                    const p = panoramaRef.current.getPov()
                    const z = panoramaRef.current.getZoom()
                    // Convert zoom level to FOV in degrees
                    const fov = Math.min(120, 180 / Math.pow(2, z))
                    setPov({ heading: p.heading, pitch: p.pitch, fov })
                })
                // Track zoom changes
                panoramaRef.current.addListener('zoom_changed', () => {
                    const p = panoramaRef.current.getPov()
                    const z = panoramaRef.current.getZoom()
                    const fov = Math.min(120, 180 / Math.pow(2, z))
                    setPov({ heading: p.heading, pitch: p.pitch, fov })
                })
                // Track position changes (user clicks road arrows to move)
                panoramaRef.current.addListener('position_changed', () => {
                    const pos = panoramaRef.current.getPosition()
                    if (!pos) return
                    const lat = pos.lat()
                    const lng = pos.lng()
                    locationRef.current = { lat, lng }
                    setLocation({ lat, lng })
                    debouncedReverseGeocode(lat, lng)
                    if (markerRef.current) markerRef.current.setPosition({ lat, lng })
                    if (mapRef.current) mapRef.current.panTo({ lat, lng })
                })
                // Hide panorama until tiles are loaded to avoid black flash
                panoramaRef.current.addListener('tiles_loaded', () => {
                    panoramaRef.current.setVisible(true)
                })

            } else {
                setTimeout(tryInit, 100)
            }
        }
        tryInit()
    }, [])

    // Canvas
    useEffect(() => {
        const el = streetViewRef.current
        if (!el) return
        const observer = new ResizeObserver(() => {
            if (canvasRef.current) {
                canvasRef.current.width = el.offsetWidth
                canvasRef.current.height = el.offsetHeight
            }
        })
        observer.observe(el)
        return () => observer.disconnect()
    }, [])

    // Init star positions
    useEffect(() => {
        fetch('/hygfull.csv')
            .then(r => r.text())
            .then(csv => {
                const lines = csv.trim().split('\n')
                const headers = lines[0].split(',')

                const raIdx = headers.indexOf('RA')
                const decIdx = headers.indexOf('Dec')
                const magIdx = headers.indexOf('Mag')
                const nameIdx = headers.indexOf('ProperName')
                const hipIdx = headers.indexOf('Hip')

                const parsed = []
                const hipMap = {}
                for (let i = 1; i < lines.length; i++) {
                    const cols = lines[i].split(',')
                    const mag = parseFloat(cols[magIdx])
                    if (isNaN(mag) || mag > 8.0) continue
                    const ra = parseFloat(cols[raIdx]) * 15  // convert hours to degrees
                    const dec = parseFloat(cols[decIdx])
                    const name = cols[nameIdx]?.trim() || ''
                    const hip = parseInt(cols[hipIdx])
                    if (!isNaN(ra) && !isNaN(dec)) {
                        parsed.push([ra, dec, mag, name])
                        if (!isNaN(hip)) hipMap[hip] = { ra, dec }
                    }
                }
                parsed.sort((a, b) => a[2] - b[2])
                setStars(parsed)
                setHipMap(hipMap)
                console.log(`Loaded ${parsed.length} stars, ${Object.keys(hipMap).length} with HIP IDs`)
            })
            .catch(err => console.error('Failed to load star catalog:', err))
    }, [])

    useEffect(() => {
        const tryAttach = () => {
            if (window.google?.maps?.places && searchRef.current) {
                attachSearch(searchRef.current)
            } else {
                setTimeout(tryAttach, 100)
            }
        }
        tryAttach()
    }, [])

    // Init fullscreen hanging time picker
    useEffect(() => {
        const handler = () => {
            const wrapper = streetViewRef.current?.parentElement
            setIsFullscreen(!!document.fullscreenElement && document.fullscreenElement === wrapper)
        }
        document.addEventListener('fullscreenchange', handler)
        return () => document.removeEventListener('fullscreenchange', handler)
    }, [])

    // Init canvas
    useEffect(() => {
        const canvas = canvasRef.current
        if (!canvas) return

        // Ensure canvas has correct dimensions
        // Always size canvas from the panorama wrapper
        const el = streetViewRef.current
        const w = el ? el.offsetWidth : canvas.width
        const h = el ? el.offsetHeight : canvas.height

        if (canvas.width !== w) canvas.width = w
        if (canvas.height !== h) canvas.height = h

        const ctx = canvas.getContext('2d')
        ctx.clearRect(0, 0, w, h)




        if (!location) return
        if (w === 0 || h === 0) return

        // Check auto day/night — only skips stars/planets, not grid/horizon
        const isDaytime = autoDayNightRef.current && locationUtcOffset !== null &&
            getSunAltitude(datetime, location.lat, location.lng, locationUtcOffset) > 0

        const rawPov = panoramaRef.current?.getPov()
        const rawZoom = panoramaRef.current?.getZoom() ?? 1
        const heading = rawPov?.heading ?? 0
        const pitch = rawPov?.pitch ?? 0
        const nominalFov = 180 / Math.pow(2, rawZoom)
        const correction = document.fullscreenElement ? 1.1350 : 1.0
        // Clamp between Street View's practical FOV range:
        // min ~10° (max zoom) and max 120° (min zoom)
        const fov = Math.min(120, Math.max(10, nominalFov * correction))

        // DEBUG
        if (showDebug) {
            ctx.font = '14px monospace'
            ctx.fillStyle = 'yellow'
            ctx.textAlign = 'left'
            ctx.fillText(`heading: ${heading.toFixed(2)}`, 10, 30)
            ctx.fillText(`pitch: ${pitch.toFixed(2)}`, 10, 50)
            ctx.fillText(`fov: ${fov.toFixed(2)}`, 10, 70)
            ctx.fillText(`w: ${w} h: ${h} ratio: ${(w / h).toFixed(2)}`, 10, 90)
            ctx.fillText(`zoom: ${rawZoom.toFixed(4)}`, 10, 110)
            ctx.fillText(`fullscreen: ${!!document.fullscreenElement}`, 10, 130)
            ctx.fillText(`opacity: ${(overlayOpacity / 100).toFixed(2)}`, 10, 150)
            if (location) {
                ctx.fillText(`location: ${location.lat.toFixed(4)}, ${location.lng.toFixed(4)}`, 10, 170)
            }
            const utcOffsetHours = locationUtcOffset !== null ? locationUtcOffset / 3600 : 0
            const localTime = new Date(datetime.getTime() + (locationUtcOffset ?? 0) * 1000)
            const pad = n => String(n).padStart(2, '0')
            const timeStr = `${pad(localTime.getUTCMonth() + 1)}-${pad(localTime.getUTCDate())}-${localTime.getUTCFullYear()} ${pad(localTime.getUTCHours())}:${pad(localTime.getUTCMinutes())}:${pad(localTime.getUTCSeconds())} UTC${utcOffsetHours >= 0 ? '+' : ''}${utcOffsetHours}`
            ctx.fillText(`time: ${timeStr}`, 10, 190)
        }
        // Convert degrees to radians
        const toRad = d => d * Math.PI / 180
        const toDeg = r => r * 180 / Math.PI

        // Project an alt/az coordinate onto the canvas
        // Returns {x, y} or null if outside the viewport
        const project = (altDeg, azDeg) => {
            if (!showBelowHorizon && altDeg < 0) return null

            const toRad = d => d * Math.PI / 180

            // Convert alt/az to a 3D unit vector (x=East, y=Up, z=North)
            const altR = toRad(altDeg)
            const azR = toRad(azDeg)
            const sx = Math.sin(azR) * Math.cos(altR)
            const sy = Math.sin(altR)
            const sz = Math.cos(azR) * Math.cos(altR)

            // Convert heading/pitch to a forward direction vector
            const hR = toRad(heading)
            const pR = toRad(pitch)
            const fx = Math.sin(hR) * Math.cos(pR)
            const fy = Math.sin(pR)
            const fz = Math.cos(hR) * Math.cos(pR)

            // Dot product — how much the star is in front of us
            const dot = sx * fx + sy * fy + sz * fz
            if (dot <= 0) return null  // behind the viewer

            // Right vector (perpendicular to forward, in horizontal plane)
            const rx = Math.cos(hR)
            const ry = 0
            const rz = -Math.sin(hR)

            // Up vector (perpendicular to both forward and right)
            const ux = -Math.sin(hR) * Math.sin(pR)
            const uy = Math.cos(pR)
            const uz = -Math.cos(hR) * Math.sin(pR)

            // Project onto camera plane
            const projR = (sx * rx + sy * ry + sz * rz) / dot
            const projU = (sx * ux + sy * uy + sz * uz) / dot

            // Scale by FOV
            const scale = w / (2 * Math.tan(toRad(fov / 2)))
            const x = w / 2 + projR * scale
            const y = h / 2 - projU * scale

            if (x < -20 || x > w + 20 || y < -20 || y > h + 20) return null
            return { x, y }
        }

        // Like project() but doesn't cull off-screen points — used for constellation
        // lines so a line isn't dropped just because one endpoint is off-screen.
        const projectUnclipped = (altDeg, azDeg) => {
            if (!showBelowHorizon && altDeg < 0) return null
            const toRad = d => d * Math.PI / 180
            const altR = toRad(altDeg), azR = toRad(azDeg)
            const sx = Math.sin(azR) * Math.cos(altR)
            const sy = Math.sin(altR)
            const sz = Math.cos(azR) * Math.cos(altR)
            const hR = toRad(heading), pR = toRad(pitch)
            const fx = Math.sin(hR) * Math.cos(pR)
            const fy = Math.sin(pR)
            const fz = Math.cos(hR) * Math.cos(pR)
            const dot = sx * fx + sy * fy + sz * fz
            if (dot <= 0) return null  // behind the viewer — still reject
            const rx = Math.cos(hR), ry = 0, rz = -Math.sin(hR)
            const ux = -Math.sin(hR) * Math.sin(pR)
            const uy = Math.cos(pR)
            const uz = -Math.cos(hR) * Math.sin(pR)
            const projR = (sx * rx + sy * ry + sz * rz) / dot
            const projU = (sx * ux + sy * uy + sz * uz) / dot
            const scale = w / (2 * Math.tan(toRad(fov / 2)))
            const x = w / 2 + projR * scale
            const y = h / 2 - projU * scale
            return { x, y }  // no viewport cull — canvas clips naturally
        }

        // Convert RA/Dec to Alt/Az for current observer/time
        const raDecToAltAz = (raDeg, decDeg) => {
            const Astronomy = window.Astronomy || null
            // Use astronomy-engine
            const date = datetime
            const lat = location.lat
            const lng = location.lng

            // LST (Local Sidereal Time)
            const jd = (date.getTime() / 86400000) + 2440587.5
            const T = (jd - 2451545.0) / 36525
            let gst = 280.46061837 + 360.98564736629 * (jd - 2451545.0) + 0.000387933 * T * T
            gst = ((gst % 360) + 360) % 360
            const lst = ((gst + lng + 360) % 360)

            const ha = ((lst - raDeg) + 360) % 360
            const haRad = toRad(ha)
            const decRad = toRad(decDeg)
            const latRad = toRad(lat)

            const sinAlt = Math.sin(decRad) * Math.sin(latRad) +
                Math.cos(decRad) * Math.cos(latRad) * Math.cos(haRad)
            const altRad = Math.asin(sinAlt)

            const cosAz = (Math.sin(decRad) - Math.sin(altRad) * Math.sin(latRad)) /
                (Math.cos(altRad) * Math.cos(latRad))
            const azRad = Math.acos(Math.max(-1, Math.min(1, cosAz)))

            const altDeg = toDeg(altRad)
            let azDeg = toDeg(azRad)
            if (Math.sin(haRad) > 0) azDeg = 360 - azDeg

            return { alt: altDeg, az: azDeg }
        }

        // ── Draw horizon line ──────────────────────────────────
        if (showHorizonLine) {
            ctx.beginPath()
            let firstPoint = true
            for (let az = 0; az <= 360; az += 1) {
                const pos = project(0, az)
                if (!pos) { firstPoint = true; continue }
                if (firstPoint) { ctx.moveTo(pos.x, pos.y); firstPoint = false }
                else ctx.lineTo(pos.x, pos.y)
            }
            ctx.strokeStyle = 'rgba(202, 99, 99, 0.7)'
            ctx.lineWidth = 1.5
            ctx.stroke()
        }

        // ── Draw azimuthal grid ────────────────────────────────
        if (showAzGrid) {
            ctx.strokeStyle = 'rgba(139, 167, 250, 0.25)'
            ctx.lineWidth = 1

            // Altitude circles (every 15°)
            const minAlt = showBelowHorizon ? -75 : 0
            for (let alt = minAlt; alt <= 75; alt += 15) {
                if (alt === 0) continue // skip horizon, drawn separately
                ctx.beginPath()
                let firstPoint = true
                for (let az = 0; az <= 360; az += 2) {
                    const pos = project(alt, az)
                    if (!pos) { firstPoint = true; continue }
                    if (firstPoint) { ctx.moveTo(pos.x, pos.y); firstPoint = false }
                    else ctx.lineTo(pos.x, pos.y)
                }
                ctx.stroke()
            }

            // Azimuth lines (every 30°) from -90° to +90° altitude
            for (let az = 0; az < 360; az += 30) {
                ctx.beginPath()
                let firstPoint = true
                const altMin = showBelowHorizon ? -85 : 0
                for (let alt = altMin; alt <= 85; alt += 2) {
                    const pos = project(alt, az)
                    if (!pos) { firstPoint = true; continue }
                    if (firstPoint) { ctx.moveTo(pos.x, pos.y); firstPoint = false }
                    else ctx.lineTo(pos.x, pos.y)
                }
                ctx.stroke()
            }

            // Zenith dot
            const zenith = project(89.9, 0)
            if (zenith) {
                ctx.beginPath()
                ctx.arc(zenith.x, zenith.y, 3, 0, Math.PI * 2)
                ctx.fillStyle = 'rgba(167, 139, 250, 0.6)'
                ctx.fill()
            }
        }




        // ── Draw Milky Way ────────────────────────────────────────────────────
        if (showMilkyWay && !isDaytime) {
            // Galactic plane (b=0) sampled at 2° intervals in galactic longitude l=0..358.
            // Coordinates derived from the IAU 1958 galactic coordinate system
            // (NGP: RA=192.859508°, Dec=27.128336°; l_NCP=122.932°).
            // Verified: l=0 → RA=266.40°, Dec=-28.94° (galactic center). ✓
            // Format: [RA_deg, Dec_deg, half_width_deg]
            // Width reflects actual visual extent: wide near galactic center/Cygnus, narrow elsewhere.
            const MILKY_WAY_PLANE = [
                [266.405, -28.936, 28], [267.577, -27.224, 28], [268.713, -25.502, 28], [269.817, -23.772, 28],
                [270.892, -22.035, 28], [271.940, -20.290, 28], [272.966, -18.539, 28], [273.970, -16.783, 28],
                [274.956, -15.022, 28], [275.926, -13.257, 28], [276.882, -11.489, 22], [277.826, -9.717, 22],
                [278.760, -7.943, 22], [279.686, -6.166, 22], [280.606, -4.388, 22], [281.522, -2.609, 22],
                [282.435, -0.829, 22], [283.347, 0.950, 22], [284.260, 2.730, 22], [285.175, 4.509, 22],
                [286.095, 6.287, 16], [287.022, 8.063, 16], [287.957, 9.837, 16], [288.901, 11.609, 16],
                [289.858, 13.377, 16], [290.829, 15.142, 16], [291.816, 16.903, 16], [292.822, 18.659, 16],
                [293.849, 20.409, 16], [294.900, 22.153, 16], [295.976, 23.890, 13], [297.082, 25.620, 13],
                [298.221, 27.341, 13], [299.395, 29.052, 16], [300.609, 30.753, 16], [301.866, 32.442, 16],
                [303.171, 34.119, 16], [304.529, 35.780, 16], [305.944, 37.426, 16], [307.423, 39.055, 16],
                [308.971, 40.664, 16], [310.595, 42.251, 16], [312.303, 43.814, 16], [314.101, 45.350, 16],
                [315.999, 46.856, 16], [318.004, 48.330, 16], [320.128, 49.766, 16], [322.380, 51.161, 16],
                [324.769, 52.510, 13], [327.307, 53.809, 13], [330.004, 55.050, 13], [332.868, 56.228, 13],
                [335.908, 57.335, 13], [339.131, 58.365, 13], [342.539, 59.309, 13], [346.131, 60.160, 9],
                [349.903, 60.908, 9], [353.842, 61.545, 9], [357.930, 62.065, 9], [2.143, 62.460, 9],
                [6.451, 62.726, 9], [10.816, 62.857, 9], [15.201, 62.852, 9], [19.563, 62.712, 9],
                [23.866, 62.438, 9], [28.071, 62.034, 9], [32.150, 61.506, 9], [36.078, 60.860, 9],
                [39.838, 60.105, 9], [43.418, 59.248, 9], [46.813, 58.298, 9], [50.023, 57.262, 9],
                [53.051, 56.150, 9], [55.904, 54.967, 9], [58.589, 53.722, 9], [61.117, 52.420, 9],
                [63.497, 51.068, 9], [65.739, 49.669, 9], [67.855, 48.230, 9], [69.853, 46.755, 9],
                [71.743, 45.246, 9], [73.535, 43.708, 9], [75.237, 42.143, 9], [76.855, 40.555, 9],
                [78.399, 38.945, 9], [79.873, 37.315, 9], [81.284, 35.668, 9], [82.638, 34.005, 9],
                [83.940, 32.328, 9], [85.194, 30.638, 9], [86.405, 28.936, 9], [87.577, 27.224, 9],
                [88.713, 25.502, 9], [89.817, 23.772, 9], [90.892, 22.035, 9], [91.940, 20.290, 9],
                [92.966, 18.539, 9], [93.970, 16.783, 9], [94.956, 15.022, 9], [95.926, 13.257, 9],
                [96.882, 11.489, 9], [97.826, 9.717, 9], [98.760, 7.943, 9], [99.686, 6.166, 9],
                [100.606, 4.388, 9], [101.522, 2.609, 9], [102.435, 0.829, 9], [103.347, -0.950, 9],
                [104.260, -2.730, 9], [105.175, -4.509, 9], [106.095, -6.287, 9], [107.022, -8.063, 9],
                [107.957, -9.837, 9], [108.901, -11.609, 9], [109.858, -13.377, 9], [110.829, -15.142, 9],
                [111.816, -16.903, 9], [112.822, -18.659, 9], [113.849, -20.409, 9], [114.900, -22.153, 9],
                [115.976, -23.890, 9], [117.082, -25.620, 9], [118.221, -27.341, 9], [119.395, -29.052, 9],
                [120.609, -30.753, 9], [121.866, -32.442, 9], [123.171, -34.119, 9], [124.529, -35.780, 9],
                [125.944, -37.426, 9], [127.423, -39.055, 9], [128.971, -40.664, 9], [130.595, -42.251, 9],
                [132.303, -43.814, 9], [134.101, -45.350, 9], [135.999, -46.856, 9], [138.004, -48.330, 9],
                [140.128, -49.766, 9], [142.380, -51.161, 9], [144.769, -52.510, 9], [147.307, -53.809, 9],
                [150.004, -55.050, 9], [152.868, -56.228, 9], [155.908, -57.335, 9], [159.131, -58.365, 9],
                [162.539, -59.309, 9], [166.131, -60.160, 9], [169.903, -60.908, 9], [173.842, -61.545, 9],
                [177.930, -62.065, 9], [182.143, -62.460, 9], [186.451, -62.726, 9], [190.816, -62.857, 16],
                [195.201, -62.852, 16], [199.563, -62.712, 16], [203.866, -62.438, 16], [208.071, -62.034, 16],
                [212.150, -61.506, 16], [216.078, -60.860, 16], [219.838, -60.105, 16], [223.418, -59.248, 16],
                [226.813, -58.298, 16], [230.023, -57.262, 22], [233.051, -56.150, 22], [235.904, -54.967, 22],
                [238.589, -53.722, 22], [241.117, -52.420, 22], [243.497, -51.068, 22], [245.739, -49.669, 22],
                [247.855, -48.230, 22], [249.853, -46.755, 22], [251.743, -45.246, 22], [253.535, -43.708, 28],
                [255.237, -42.143, 28], [256.855, -40.555, 28], [258.399, -38.945, 28], [259.873, -37.315, 28],
                [261.284, -35.668, 28], [262.638, -34.005, 28], [263.940, -32.328, 28], [265.194, -30.638, 28],
            ]

            const scale = w / (2 * Math.tan(toRad(fov / 2)))
            for (const [ra, dec, halfWidthDeg] of MILKY_WAY_PLANE) {
                const { alt, az } = raDecToAltAz(ra, dec)
                const pos = projectUnclipped(alt, az)
                if (!pos) continue

                const radiusPx = Math.max(3, (halfWidthDeg * Math.PI / 180) * scale * 0.6)
                const grd = ctx.createRadialGradient(pos.x, pos.y, 0, pos.x, pos.y, radiusPx)
                grd.addColorStop(0, 'rgba(180, 170, 255, 0.055)')
                grd.addColorStop(0.3, 'rgba(160, 150, 230, 0.035)')
                grd.addColorStop(0.7, 'rgba(140, 130, 200, 0.015)')
                grd.addColorStop(1, 'transparent')
                ctx.beginPath()
                ctx.arc(pos.x, pos.y, radiusPx, 0, Math.PI * 2)
                ctx.fillStyle = grd
                ctx.fill()
            }
        }

        // ── Draw constellation lines ────────────────────────────────────────
        if (showConstellations && !isDaytime) {
            // Official Stellarium constellation lines (constellationship.fab)
            // Format: [HIP1, HIP2, "abbreviation"]
            const CONST_LINES = [
                [98036, 97649, "Aql"], [97649, 97278, "Aql"], [97649, 95501, "Aql"], [95501, 97804, "Aql"], [99473, 97804, "Aql"], [95501, 93747, "Aql"], [93747, 93244, "Aql"], [95501, 93805, "Aql"],
                [677, 3092, "And"], [3092, 5447, "And"], [9640, 5447, "And"], [5447, 4436, "And"], [4436, 3881, "And"],
                [116231, 4577, "Scl"], [4577, 115102, "Scl"], [115102, 116231, "Scl"],
                [88714, 85792, "Ara"], [85792, 83081, "Ara"], [83081, 82363, "Ara"], [82363, 85727, "Ara"], [85727, 85267, "Ara"], [85267, 85258, "Ara"], [85258, 88714, "Ara"],
                [77853, 76333, "Lib"], [76333, 74785, "Lib"], [74785, 72622, "Lib"], [72622, 73714, "Lib"], [73714, 76333, "Lib"],
                [10324, 11484, "Cet"], [8102, 3419, "Cet"], [3419, 1562, "Cet"], [3419, 5364, "Cet"], [5364, 6537, "Cet"], [6537, 8645, "Cet"], [8645, 11345, "Cet"], [11345, 12390, "Cet"], [12390, 12770, "Cet"], [12770, 11783, "Cet"], [11783, 8102, "Cet"], [10826, 12390, "Cet"], [10826, 12387, "Cet"], [12387, 12706, "Cet"], [12706, 14135, "Cet"], [14135, 13954, "Cet"], [13954, 12828, "Cet"], [12828, 11484, "Cet"], [11484, 12093, "Cet"], [12093, 12706, "Cet"],
                [13209, 9884, "Ari"], [9884, 8903, "Ari"], [8903, 8832, "Ari"],
                [92175, 92202, "Sct"], [92202, 92814, "Sct"], [92814, 90595, "Sct"], [90595, 91117, "Sct"], [91117, 92175, "Sct"],
                [42515, 42828, "Pyx"], [42828, 43409, "Pyx"],
                [71795, 69673, "Boo"], [69673, 72105, "Boo"], [72105, 74666, "Boo"], [74666, 73555, "Boo"], [73555, 71075, "Boo"], [71075, 71053, "Boo"], [71053, 69673, "Boo"], [69673, 67927, "Boo"], [67927, 67459, "Boo"],
                [21060, 21770, "Cae"], [21770, 21861, "Cae"],
                [40702, 51839, "Cha"], [51839, 60000, "Cha"],
                [43103, 42806, "Cnc"], [42806, 40843, "Cnc"], [42806, 42911, "Cnc"], [42911, 40526, "Cnc"], [42911, 44066, "Cnc"],
                [100064, 100345, "Cap"], [100345, 104139, "Cap"], [104139, 105515, "Cap"], [105515, 106985, "Cap"], [106985, 107556, "Cap"], [105515, 105881, "Cap"], [105881, 104139, "Cap"], [100345, 102485, "Cap"], [104139, 102978, "Cap"],
                [45238, 50099, "Car"], [50099, 52419, "Car"], [52419, 52468, "Car"], [52468, 54463, "Car"], [54463, 53253, "Car"], [53253, 51232, "Car"], [51232, 50371, "Car"], [50371, 45556, "Car"], [42568, 41037, "Car"], [41037, 30438, "Car"], [45080, 45556, "Car"], [45080, 42568, "Car"], [30438, 31685, "Car"], [41037, 39429, "Car"],
                [8886, 6686, "Cas"], [6686, 4427, "Cas"], [4427, 3179, "Cas"], [3179, 746, "Cas"],
                [71683, 68702, "Cen"], [68702, 66657, "Cen"], [66657, 68002, "Cen"], [68002, 68282, "Cen"], [68282, 67472, "Cen"], [67472, 67464, "Cen"], [67464, 65936, "Cen"], [65936, 65109, "Cen"], [67464, 68933, "Cen"], [67472, 71352, "Cen"], [71352, 73334, "Cen"], [68002, 61932, "Cen"], [61932, 60823, "Cen"], [60823, 59196, "Cen"], [59196, 56480, "Cen"], [56480, 56561, "Cen"],
                [109492, 112724, "Cep"], [112724, 106032, "Cep"], [106032, 105199, "Cep"], [105199, 109492, "Cep"], [112724, 116727, "Cep"], [116727, 106032, "Cep"],
                [64241, 64394, "Com"], [64394, 60742, "Com"],
                [61317, 63125, "Cvn"],
                [28380, 28360, "Aur"], [28360, 24608, "Aur"], [24608, 23453, "Aur"], [23453, 23015, "Aur"], [25428, 23015, "Aur"], [25428, 28380, "Aur"],
                [30277, 29807, "Col"], [29807, 28199, "Col"], [28199, 27628, "Col"], [27628, 28328, "Col"], [27628, 26634, "Col"], [26634, 25859, "Col"],
                [71908, 75323, "Cir"], [71908, 74824, "Cir"],
                [53740, 54682, "Crt"], [54682, 55705, "Crt"], [55705, 55282, "Crt"], [55282, 53740, "Crt"], [55282, 55687, "Crt"], [55687, 56633, "Crt"], [56633, 58188, "Crt"], [58188, 57283, "Crt"], [57283, 55705, "Crt"],
                [91875, 92989, "CrA"], [92989, 93174, "CrA"], [93174, 93825, "CrA"], [93825, 94114, "CrA"], [94114, 94160, "CrA"], [94160, 94005, "CrA"], [94005, 93542, "CrA"], [93542, 92953, "CrA"], [91875, 90887, "CrA"],
                [76127, 75695, "CrB"], [75695, 76267, "CrB"], [76267, 76952, "CrB"], [76952, 77512, "CrB"], [77512, 78159, "CrB"], [78159, 78493, "CrB"],
                [61174, 60965, "Crv"], [60965, 59803, "Crv"], [59803, 59316, "Crv"], [59316, 59199, "Crv"], [59316, 61359, "Crv"], [61359, 60965, "Crv"],
                [61084, 60718, "Cru"], [62434, 59747, "Cru"],
                [94779, 95853, "Cyg"], [95853, 97165, "Cyg"], [97165, 100453, "Cyg"], [100453, 102098, "Cyg"], [100453, 102488, "Cyg"], [102488, 104732, "Cyg"], [104732, 107310, "Cyg"], [100453, 98110, "Cyg"], [98110, 95947, "Cyg"],
                [101421, 101769, "Del"], [101769, 101958, "Del"], [101958, 102532, "Del"], [102532, 102281, "Del"], [102281, 101769, "Del"],
                [27100, 27890, "Dor"], [27890, 26069, "Dor"], [26069, 27100, "Dor"], [26069, 21281, "Dor"], [21281, 19893, "Dor"],
                [87585, 87833, "Dra"], [87833, 85670, "Dra"], [85670, 85829, "Dra"], [85829, 87585, "Dra"], [87585, 94376, "Dra"], [94376, 97433, "Dra"], [97433, 94648, "Dra"], [94648, 89937, "Dra"], [89937, 83895, "Dra"], [83895, 80331, "Dra"], [80331, 78527, "Dra"], [78527, 75458, "Dra"], [75458, 68756, "Dra"], [68756, 61281, "Dra"], [61281, 56211, "Dra"],
                [79509, 80000, "Nor"], [80000, 80582, "Nor"], [80582, 78639, "Nor"], [78639, 80000, "Nor"], [78639, 79509, "Nor"],
                [7588, 9007, "Eri"], [9007, 10602, "Eri"], [10602, 11407, "Eri"], [11407, 12413, "Eri"], [12413, 12486, "Eri"], [12486, 13847, "Eri"], [13847, 15510, "Eri"], [15510, 17797, "Eri"], [17797, 17874, "Eri"], [17874, 20042, "Eri"], [20042, 20535, "Eri"], [20535, 21393, "Eri"], [21393, 17651, "Eri"], [17651, 16611, "Eri"], [16611, 15474, "Eri"], [15474, 14146, "Eri"], [14146, 12843, "Eri"], [12843, 13701, "Eri"], [13701, 15197, "Eri"], [15197, 16537, "Eri"], [16537, 17378, "Eri"], [17378, 21444, "Eri"], [21444, 22109, "Eri"], [22109, 22701, "Eri"], [22701, 23875, "Eri"], [23875, 23972, "Eri"], [23972, 21594, "Eri"],
                [96837, 97365, "Sge"], [97365, 96757, "Sge"], [97365, 98337, "Sge"], [98337, 98920, "Sge"],
                [13147, 14879, "For"],
                [31681, 34088, "Gem"], [34088, 35550, "Gem"], [35550, 35350, "Gem"], [35350, 32362, "Gem"], [35550, 36962, "Gem"], [36962, 37740, "Gem"], [36962, 37826, "Gem"], [36962, 36046, "Gem"], [36046, 34693, "Gem"], [34693, 36850, "Gem"], [34693, 33018, "Gem"], [34693, 32246, "Gem"], [32246, 30883, "Gem"], [32246, 30343, "Gem"], [30343, 29655, "Gem"], [29655, 28734, "Gem"],
                [16228, 18505, "Cam"], [18505, 22783, "Cam"], [16228, 17959, "Cam"], [17959, 22783, "Cam"], [17959, 25110, "Cam"],
                [33160, 34045, "CMa"], [34045, 33347, "CMa"], [33347, 32349, "CMa"], [32349, 33977, "CMa"], [33977, 34444, "CMa"], [34444, 35037, "CMa"], [35037, 35904, "CMa"], [33579, 33856, "CMa"], [33856, 34444, "CMa"], [33856, 33165, "CMa"], [33165, 31592, "CMa"], [31592, 31416, "CMa"], [31592, 30324, "CMa"], [31592, 32349, "CMa"], [33579, 32759, "CMa"], [30122, 33579, "CMa"], [33347, 33160, "CMa"],
                [67301, 65378, "UMa"], [65378, 62956, "UMa"], [62956, 59774, "UMa"], [59774, 54061, "UMa"], [54061, 53910, "UMa"], [53910, 58001, "UMa"], [58001, 59774, "UMa"], [58001, 57399, "UMa"], [57399, 54539, "UMa"], [54539, 50372, "UMa"], [54539, 50801, "UMa"], [53910, 48402, "UMa"], [48402, 46853, "UMa"], [46853, 44471, "UMa"], [46853, 44127, "UMa"], [48402, 48319, "UMa"], [48319, 41704, "UMa"], [41704, 46733, "UMa"], [46733, 54061, "UMa"],
                [114131, 110997, "Gru"], [110997, 109268, "Gru"], [109268, 112122, "Gru"], [112122, 114421, "Gru"], [114421, 114131, "Gru"], [112122, 113638, "Gru"], [112122, 112623, "Gru"], [109268, 109111, "Gru"], [109111, 108085, "Gru"],
                [86414, 87808, "Her"], [87808, 85112, "Her"], [85112, 84606, "Her"], [84606, 84380, "Her"], [84380, 81833, "Her"], [81833, 81126, "Her"], [81126, 79992, "Her"], [79992, 77760, "Her"], [81833, 81693, "Her"], [81693, 80816, "Her"], [80816, 80170, "Her"], [81693, 83207, "Her"], [83207, 85693, "Her"], [85693, 84379, "Her"], [86974, 87933, "Her"], [87933, 88794, "Her"], [83207, 84380, "Her"], [86974, 85693, "Her"],
                [19747, 12484, "Hor"], [12484, 14240, "Hor"],
                [42799, 42402, "Hya"], [42402, 42313, "Hya"], [42313, 43109, "Hya"], [43109, 43234, "Hya"], [43234, 42799, "Hya"], [43234, 43813, "Hya"], [43813, 45336, "Hya"], [45336, 46776, "Hya"], [46776, 46509, "Hya"], [46509, 46390, "Hya"], [46390, 48356, "Hya"], [48356, 49841, "Hya"], [49841, 51069, "Hya"], [51069, 52943, "Hya"], [52943, 56343, "Hya"], [56343, 57936, "Hya"], [57936, 64166, "Hya"], [64166, 64962, "Hya"],
                [2021, 17678, "Hyi"], [17678, 12394, "Hyi"], [12394, 11001, "Hyi"], [11001, 9236, "Hyi"],
                [105319, 101772, "Ind"], [101772, 103227, "Ind"], [103227, 105319, "Ind"],
                [109937, 111104, "Lac"], [111104, 111022, "Lac"], [111022, 110609, "Lac"], [110609, 110538, "Lac"], [110538, 111169, "Lac"], [111169, 111022, "Lac"],
                [29651, 30867, "Mon"], [30867, 34769, "Mon"], [34769, 30419, "Mon"], [30419, 29151, "Mon"], [34769, 39863, "Mon"], [39863, 37447, "Mon"],
                [28910, 28103, "Lep"], [28103, 27288, "Lep"], [27288, 25985, "Lep"], [25985, 24305, "Lep"], [25985, 27654, "Lep"], [27654, 27072, "Lep"], [27072, 25606, "Lep"], [25606, 23685, "Lep"], [25985, 25606, "Lep"], [24305, 24845, "Lep"], [24305, 24327, "Lep"], [23685, 24305, "Lep"], [24327, 24244, "Lep"], [24845, 24873, "Lep"],
                [57632, 54879, "Leo"], [54879, 49669, "Leo"], [49669, 49583, "Leo"], [49583, 50583, "Leo"], [50583, 54872, "Leo"], [54872, 57632, "Leo"], [50583, 50335, "Leo"], [50335, 48455, "Leo"], [48455, 47908, "Leo"], [54872, 54879, "Leo"],
                [77634, 78970, "Lup"], [78970, 78384, "Lup"], [78384, 77634, "Lup"], [78384, 76297, "Lup"], [76297, 75141, "Lup"], [75141, 75177, "Lup"], [75141, 73273, "Lup"], [76297, 76552, "Lup"], [76552, 74395, "Lup"], [74395, 71860, "Lup"], [74395, 71536, "Lup"], [71860, 70576, "Lup"], [71860, 73273, "Lup"],
                [45860, 45688, "Lyn"], [45688, 44700, "Lyn"], [44700, 44248, "Lyn"], [44248, 41075, "Lyn"], [41075, 36145, "Lyn"], [36145, 33449, "Lyn"], [33449, 30060, "Lyn"],
                [91262, 91971, "Lyr"], [91971, 92420, "Lyr"], [92420, 93194, "Lyr"], [93194, 92791, "Lyr"], [92791, 91971, "Lyr"],
                [51172, 48926, "Ant"],
                [105140, 103738, "Mic"], [103738, 102831, "Mic"],
                [62322, 57363, "Mus"], [57363, 61199, "Mus"], [61199, 61585, "Mus"], [61585, 62322, "Mus"],
                [107089, 112405, "Oct"], [112405, 70638, "Oct"], [70638, 107089, "Oct"],
                [72370, 81065, "Aps"], [81065, 81852, "Aps"],
                [86032, 86742, "Oph"], [84012, 86742, "Oph"], [86032, 83000, "Oph"], [83000, 79882, "Oph"], [79882, 81377, "Oph"], [81377, 84012, "Oph"], [84012, 85755, "Oph"],
                [26727, 26311, "Ori"], [26311, 25930, "Ori"], [28691, 29426, "Ori"], [29426, 29038, "Ori"], [29038, 27913, "Ori"], [29426, 28614, "Ori"], [28614, 27989, "Ori"], [27989, 26727, "Ori"], [26727, 27366, "Ori"], [27366, 24436, "Ori"], [24436, 25930, "Ori"], [25930, 25336, "Ori"], [25336, 26207, "Ori"], [26207, 27989, "Ori"], [25336, 22449, "Ori"], [22449, 22549, "Ori"], [22549, 22730, "Ori"], [22730, 23123, "Ori"], [22449, 22509, "Ori"], [22509, 22845, "Ori"], [29038, 28614, "Ori"],
                [100751, 105858, "Pav"], [105858, 102395, "Pav"], [102395, 99240, "Pav"], [99240, 100751, "Pav"], [99240, 98495, "Pav"], [98495, 91792, "Pav"], [91792, 93015, "Pav"], [93015, 99240, "Pav"], [93015, 92609, "Pav"], [92609, 90098, "Pav"], [90098, 88866, "Pav"], [88866, 92609, "Pav"], [88866, 86929, "Pav"],
                [1067, 113963, "Peg"], [113881, 112158, "Peg"], [112158, 109352, "Peg"], [113881, 112748, "Peg"], [112748, 112440, "Peg"], [112440, 109176, "Peg"], [109176, 107354, "Peg"], [113963, 112447, "Peg"], [112447, 112029, "Peg"], [112029, 109427, "Peg"], [109427, 107315, "Peg"], [677, 113881, "Peg"], [677, 1067, "Peg"], [113881, 113963, "Peg"],
                [32607, 27530, "Pic"], [27530, 27321, "Pic"],
                [17448, 18246, "Per"], [18246, 18614, "Per"], [18614, 18532, "Per"], [18532, 17358, "Per"], [17358, 15863, "Per"], [15863, 14328, "Per"], [14328, 13268, "Per"], [15863, 14576, "Per"], [14576, 14354, "Per"], [14354, 13254, "Per"],
                [104521, 104858, "Equ"], [104858, 105570, "Equ"], [105570, 104987, "Equ"], [104987, 104521, "Equ"],
                [37279, 36188, "CMi"],
                [53229, 51233, "LMi"], [51233, 49593, "LMi"], [49593, 46952, "LMi"], [49593, 53229, "LMi"],
                [95771, 98543, "Vul"],
                [11767, 85822, "UMi"], [85822, 82080, "UMi"], [82080, 77055, "UMi"], [77055, 79822, "UMi"], [79822, 75097, "UMi"], [75097, 72607, "UMi"], [72607, 77055, "UMi"],
                [5348, 5165, "Phe"], [5165, 2072, "Phe"], [2072, 5348, "Phe"], [5165, 7083, "Phe"], [7083, 8837, "Phe"], [8837, 5165, "Phe"], [5165, 6867, "Phe"], [6867, 2072, "Phe"], [2072, 2081, "Phe"], [2081, 765, "Phe"], [765, 2072, "Phe"],
                [4889, 5742, "Psc"], [4889, 6193, "Psc"], [6193, 5742, "Psc"], [5742, 7097, "Psc"], [7097, 8198, "Psc"], [8198, 9487, "Psc"], [9487, 8833, "Psc"], [8833, 7884, "Psc"], [7884, 7007, "Psc"], [7007, 4906, "Psc"], [4906, 3760, "Psc"], [3760, 1645, "Psc"], [1645, 118268, "Psc"], [118268, 116771, "Psc"], [116771, 116928, "Psc"], [116928, 115738, "Psc"], [115738, 114971, "Psc"], [114971, 115830, "Psc"], [115830, 116771, "Psc"],
                [113368, 111954, "PsA"], [111954, 108661, "PsA"], [108661, 107608, "PsA"], [107608, 109422, "PsA"], [109422, 111188, "PsA"], [111188, 113246, "PsA"],
                [37504, 34481, "Vol"], [34481, 39794, "Vol"], [39794, 37504, "Vol"], [39794, 35228, "Vol"], [39794, 41312, "Vol"], [41312, 44382, "Vol"], [44382, 39794, "Vol"],
                [39757, 38146, "Pup"], [38146, 35264, "Pup"], [35264, 31685, "Pup"], [31685, 32768, "Pup"], [32768, 36377, "Pup"], [36377, 39429, "Pup"], [39429, 39757, "Pup"],
                [19780, 19921, "Ret"], [19921, 18597, "Ret"], [18597, 17440, "Ret"], [17440, 19780, "Ret"],
                [89931, 90496, "Sgr"], [89642, 90185, "Sgr"], [90185, 88635, "Sgr"], [88635, 87072, "Sgr"], [88635, 89931, "Sgr"], [89931, 90185, "Sgr"], [90185, 93506, "Sgr"], [93506, 92041, "Sgr"], [92041, 89931, "Sgr"], [92041, 90496, "Sgr"], [90496, 89341, "Sgr"], [93506, 93864, "Sgr"], [93864, 92855, "Sgr"], [92855, 92041, "Sgr"], [92855, 93085, "Sgr"], [93085, 93683, "Sgr"], [93683, 94820, "Sgr"], [94820, 95168, "Sgr"], [93864, 96406, "Sgr"], [96406, 98688, "Sgr"], [98688, 98412, "Sgr"], [98412, 98032, "Sgr"], [98032, 95347, "Sgr"], [98032, 95294, "Sgr"],
                [85927, 86670, "Sco"], [86670, 87073, "Sco"], [87073, 86228, "Sco"], [86228, 84143, "Sco"], [84143, 82671, "Sco"], [82671, 82514, "Sco"], [82514, 82396, "Sco"], [82396, 81266, "Sco"], [81266, 80763, "Sco"], [80763, 78401, "Sco"], [80763, 78265, "Sco"], [80763, 78820, "Sco"],
                [77516, 77622, "Ser"], [77622, 77070, "Ser"], [77070, 76276, "Ser"], [76276, 77233, "Ser"], [77233, 78072, "Ser"], [78072, 77450, "Ser"], [77450, 77233, "Ser"], [92946, 89962, "Ser"], [89962, 86565, "Ser"], [86565, 86263, "Ser"], [86263, 84880, "Ser"],
                [51437, 49641, "Sex"],
                [25918, 21949, "Men"],
                [25428, 21881, "Tau"], [21881, 20889, "Tau"], [21421, 26451, "Tau"], [20205, 20455, "Tau"], [20205, 18724, "Tau"], [18724, 15900, "Tau"], [21421, 20889, "Tau"], [21421, 20894, "Tau"], [20894, 20205, "Tau"], [20889, 20648, "Tau"], [20648, 20455, "Tau"], [20455, 17847, "Tau"],
                [90568, 90422, "Tel"],
                [110130, 114996, "Tuc"], [114996, 1599, "Tuc"], [114996, 2484, "Tuc"],
                [10670, 10064, "Tri"], [10064, 8796, "Tri"], [8796, 10670, "Tri"],
                [82273, 74946, "Tra"], [74946, 77952, "Tra"], [77952, 82273, "Tra"],
                [106278, 109074, "Aqr"], [109074, 110395, "Aqr"], [110395, 110960, "Aqr"], [110960, 111497, "Aqr"], [111497, 112961, "Aqr"], [112961, 114855, "Aqr"], [114855, 115438, "Aqr"], [109074, 110003, "Aqr"], [110003, 109139, "Aqr"], [110003, 111123, "Aqr"], [111123, 112716, "Aqr"], [112716, 113136, "Aqr"], [113136, 114341, "Aqr"], [102618, 106278, "Aqr"],
                [57380, 60030, "Vir"], [60030, 61941, "Vir"], [61941, 65474, "Vir"], [65474, 69427, "Vir"], [69427, 69701, "Vir"], [69701, 71957, "Vir"], [65474, 66249, "Vir"], [66249, 68520, "Vir"], [68520, 72220, "Vir"], [66249, 63090, "Vir"], [63090, 63608, "Vir"], [63090, 61941, "Vir"],
                [39953, 42536, "Vel"], [42536, 42913, "Vel"], [42913, 45941, "Vel"], [45941, 48774, "Vel"], [48774, 52727, "Vel"], [52727, 51986, "Vel"], [51986, 50191, "Vel"], [50191, 46651, "Vel"], [46651, 44816, "Vel"], [44816, 39953, "Vel"],
            ]

            const CONST_NAMES = {
                Aql: 'Aquila', And: 'Andromeda', Scl: 'Sculptor', Ara: 'Ara', Lib: 'Libra',
                Cet: 'Cetus', Ari: 'Aries', Sct: 'Scutum', Pyx: 'Pyxis', Boo: 'Boötes',
                Cae: 'Caelum', Cha: 'Chamaeleon', Cnc: 'Cancer', Cap: 'Capricornus',
                Car: 'Carina', Cas: 'Cassiopeia', Cen: 'Centaurus', Cep: 'Cepheus',
                Com: 'Coma Berenices', Cvn: 'Canes Venatici', Aur: 'Auriga', Col: 'Columba',
                Cir: 'Circinus', Crt: 'Crater', CrA: 'Corona Australis', CrB: 'Corona Borealis',
                Crv: 'Corvus', Cru: 'Crux', Cyg: 'Cygnus', Del: 'Delphinus', Dor: 'Dorado',
                Dra: 'Draco', Nor: 'Norma', Eri: 'Eridanus', Sge: 'Sagitta', For: 'Fornax',
                Gem: 'Gemini', Cam: 'Camelopardalis', CMa: 'Canis Major', UMa: 'Ursa Major',
                Gru: 'Grus', Her: 'Hercules', Hor: 'Horologium', Hya: 'Hydra', Hyi: 'Hydrus',
                Ind: 'Indus', Lac: 'Lacerta', Mon: 'Monoceros', Lep: 'Lepus', Leo: 'Leo',
                Lup: 'Lupus', Lyn: 'Lynx', Lyr: 'Lyra', Ant: 'Antlia', Mic: 'Microscopium',
                Mus: 'Musca', Oct: 'Octans', Aps: 'Apus', Oph: 'Ophiuchus', Ori: 'Orion',
                Pav: 'Pavo', Peg: 'Pegasus', Pic: 'Pictor', Per: 'Perseus', Equ: 'Equuleus',
                CMi: 'Canis Minor', LMi: 'Leo Minor', Vul: 'Vulpecula', UMi: 'Ursa Minor',
                Phe: 'Phoenix', Psc: 'Pisces', PsA: 'Piscis Austrinus', Vol: 'Volans',
                Pup: 'Puppis', Ret: 'Reticulum', Sgr: 'Sagittarius', Sco: 'Scorpius',
                Ser: 'Serpens', Sex: 'Sextans', Men: 'Mensa', Tau: 'Taurus', Tel: 'Telescopium',
                Tuc: 'Tucana', Tri: 'Triangulum', Tra: 'Triangulum Australe', Aqr: 'Aquarius',
                Vir: 'Virgo', Vel: 'Vela',
            }

            // Draw lines using projectUnclipped so lines reaching off-screen are
            // not dropped — the canvas clips them naturally at the edge.
            ctx.lineWidth = 0.8
            ctx.strokeStyle = 'rgba(100, 150, 255, 0.4)'
            for (const [h1, h2] of CONST_LINES) {
                const s1 = hipMap[h1], s2 = hipMap[h2]
                if (!s1 || !s2) continue
                const a1 = raDecToAltAz(s1.ra, s1.dec)
                const a2 = raDecToAltAz(s2.ra, s2.dec)
                const p1 = projectUnclipped(a1.alt, a1.az)
                const p2 = projectUnclipped(a2.alt, a2.az)
                if (!p1 || !p2) continue
                ctx.beginPath()
                ctx.moveTo(p1.x, p1.y)
                ctx.lineTo(p2.x, p2.y)
                ctx.stroke()
            }

            // ── Constellation labels ──────────────────────────────────────
            if (showConstellationLabels) {
                // Hardcoded RA/Dec (degrees) for the visual center of each constellation.
                // These are fixed sky positions so labels never jump around.
                const CONST_CENTERS = {
                    Aql: [297.7, 2.0], And: [17.4, 38.0], Scl: [15.0, -32.0], Ara: [262.5, -56.0],
                    Lib: [231.5, -15.0], Cet: [26.0, -7.0], Ari: [28.7, 20.8], Sct: [278.5, -10.0],
                    Pyx: [130.0, -28.0], Boo: [218.0, 31.0], Cae: [68.0, -38.0], Cha: [180.0, -79.0],
                    Cnc: [130.0, 20.0], Cap: [321.0, -18.0], Car: [100.0, -60.0], Cas: [12.0, 62.0],
                    Cen: [182.0, -47.0], Cep: [340.0, 70.0], Com: [186.0, 23.0], Cvn: [194.0, 41.0],
                    Aur: [90.0, 42.0], Col: [84.0, -35.0], Cir: [230.0, -63.0], Crt: [174.0, -16.0],
                    CrA: [285.0, -41.0], CrB: [235.0, 32.0], Crv: [187.0, -18.0], Cru: [189.0, -57.5],
                    Cyg: [308.0, 41.0], Del: [309.0, 12.0], Dor: [82.0, -59.0], Dra: [260.0, 65.0],
                    Nor: [242.0, -51.0], Eri: [45.0, -28.0], Sge: [298.0, 19.5], For: [45.0, -30.0],
                    Gem: [113.0, 22.0], Cam: [90.0, 70.0], CMa: [107.0, -18.0], UMa: [168.0, 57.5],
                    Gru: [334.0, -47.0], Her: [255.0, 27.0], Hor: [45.0, -53.0], Hya: [155.0, -15.0],
                    Hyi: [35.0, -70.0], Ind: [321.0, -59.0], Lac: [338.0, 46.0], Mon: [108.0, -3.0],
                    Lep: [83.0, -20.0], Leo: [168.0, 15.0], Lup: [232.0, -43.0], Lyn: [135.0, 47.0],
                    Lyr: [284.0, 37.0], Ant: [157.0, -32.0], Mic: [309.0, -37.0], Mus: [190.0, -70.0],
                    Oct: [330.0, -85.0], Aps: [250.0, -76.0], Oph: [257.0, -5.0], Ori: [83.0, 5.0],
                    Pav: [286.0, -66.0], Peg: [340.0, 19.0], Pic: [90.0, -53.0], Per: [55.0, 45.0],
                    Equ: [318.0, 7.0], CMi: [114.0, 6.0], LMi: [159.0, 32.0], Vul: [300.0, 24.0],
                    UMi: [230.0, 78.0], Phe: [17.0, -49.0], Psc: [10.0, 13.0], PsA: [334.0, -32.0],
                    Vol: [128.0, -69.0], Pup: [113.0, -33.0], Ret: [60.0, -63.0], Sgr: [283.0, -28.0],
                    Sco: [253.0, -28.0], Ser: [240.0, 4.0], Sex: [153.0, -2.0], Men: [80.0, -77.0],
                    Tau: [63.0, 22.5], Tel: [294.0, -51.0], Tuc: [354.0, -65.0], Tri: [32.0, 32.0],
                    Tra: [252.0, -65.0], Aqr: [338.0, -12.0], Vir: [200.0, -4.0], Vel: [136.0, -47.0],
                }

                ctx.font = '11px DM Sans, sans-serif'
                ctx.textAlign = 'center'
                ctx.textBaseline = 'middle'
                ctx.letterSpacing = '1.5px'
                for (const [abbr, [ra, dec]] of Object.entries(CONST_CENTERS)) {
                    const { alt, az } = raDecToAltAz(ra, dec)
                    const pos = project(alt, az)
                    if (!pos) continue
                    const label = (CONST_NAMES[abbr] || abbr).toUpperCase()
                    ctx.fillStyle = 'rgba(0,0,0,0.5)'
                    ctx.fillText(label, pos.x + 1, pos.y + 1)
                    ctx.fillStyle = 'rgba(214, 255, 200, 0.7)'
                    ctx.fillText(label, pos.x, pos.y)
                }
                ctx.letterSpacing = '0px'
            }
        }

        // ── Draw stars ──────────────────────────────────────────────────────────
        if (showStars && !isDaytime) {
            const effectiveMag = autoMag && window._bortleMag ? window._bortleMag : limitingMag
            console.log('datetime in render:', datetime.toISOString())
            stars.forEach(([raDeg, decDeg, mag, name]) => {
                if (mag > effectiveMag) return
                const { alt, az } = raDecToAltAz(raDeg, decDeg)
                const pos = project(alt, az)
                if (!pos) return

                // Size based on magnitude — brighter = larger
                const size = Math.max(0.5, 3.5 - mag * 0.6)
                // Brighter stars are slightly more white/blue-white, dimmer ones slightly dimmer white
                const brightness = Math.round(180 + (effectiveMag - mag) * 10)
                const clamped = Math.min(255, Math.max(180, brightness))

                ctx.beginPath()
                ctx.arc(pos.x, pos.y, size, 0, Math.PI * 2)
                ctx.fillStyle = `rgb(${clamped}, ${clamped}, 255)`
                ctx.fill()

                // Star labels
                if (showStarLabels && mag < 2.5) {
                    ctx.font = '11px DM Sans, sans-serif'
                    ctx.fillStyle = 'rgba(200, 200, 255, 0.7)'
                    ctx.fillText(name, pos.x + size + 4, pos.y - size - 5)
                }
            })
        }

        // ── Draw sun ──────────────────────────────────────────────────────────
        if (showSun && window.Astronomy) {
            const Astronomy = window.Astronomy
            const observer = new Astronomy.Observer(location.lat, location.lng, 0)
            const astroDate = new Astronomy.AstroTime(datetime)

            try {
                const equ = Astronomy.Equator('Sun', astroDate, observer, true, true)
                const hor = Astronomy.Horizon(astroDate, observer, equ.ra, equ.dec, 'normal')
                const altDeg = hor.altitude
                const azDeg = hor.azimuth

                const pos = project(altDeg, azDeg)
                if (pos) {
                    // Sun's angular diameter is ~0.53°, scale to canvas using FOV
                    const sunAngularRadius = 0.265 // degrees
                    const scale = w / (2 * Math.tan(toRad(fov / 2)))
                    const sunRadius = Math.max(6, sunAngularRadius * (Math.PI / 180) * scale)

                    // Outer atmosphere glow
                    const glowOuter = ctx.createRadialGradient(pos.x, pos.y, sunRadius * 0.8, pos.x, pos.y, sunRadius * 4)
                    glowOuter.addColorStop(0, 'rgba(255, 200, 50, 0.15)')
                    glowOuter.addColorStop(1, 'transparent')
                    ctx.beginPath()
                    ctx.arc(pos.x, pos.y, sunRadius * 4, 0, Math.PI * 2)
                    ctx.fillStyle = glowOuter
                    ctx.fill()

                    // Inner corona glow
                    const glowInner = ctx.createRadialGradient(pos.x, pos.y, sunRadius * 0.5, pos.x, pos.y, sunRadius * 1.8)
                    glowInner.addColorStop(0, 'rgba(255, 220, 80, 0.6)')
                    glowInner.addColorStop(1, 'transparent')
                    ctx.beginPath()
                    ctx.arc(pos.x, pos.y, sunRadius * 1.8, 0, Math.PI * 2)
                    ctx.fillStyle = glowInner
                    ctx.fill()

                    // Sun disc
                    const discGradient = ctx.createRadialGradient(pos.x - sunRadius * 0.2, pos.y - sunRadius * 0.2, 0, pos.x, pos.y, sunRadius)
                    discGradient.addColorStop(0, '#fff7d6')
                    discGradient.addColorStop(0.4, '#ffe066')
                    discGradient.addColorStop(1, '#ffaa00')
                    ctx.beginPath()
                    ctx.arc(pos.x, pos.y, sunRadius, 0, Math.PI * 2)
                    ctx.fillStyle = discGradient
                    ctx.fill()

                    // Label
                    if (showPlanetLabels) {
                        ctx.font = 'bold 11px DM Sans, sans-serif'
                        ctx.fillStyle = '#ffe066'
                        ctx.textAlign = 'left'
                        ctx.textBaseline = 'middle'
                        ctx.fillText('Sun', pos.x + sunRadius + 6, pos.y - sunRadius - 3)
                    }
                }
            } catch (e) {
                // sun not available
            }
        }

        // ── Draw moon ──────────────────────────────────────────────────────────
        if (showMoon && window.Astronomy) {
            const Astronomy = window.Astronomy
            const observer = new Astronomy.Observer(location.lat, location.lng, 0)
            const astroDate = new Astronomy.AstroTime(datetime)

            try {
                const equ = Astronomy.Equator('Moon', astroDate, observer, true, true)
                const hor = Astronomy.Horizon(astroDate, observer, equ.ra, equ.dec, 'normal')
                const pos = project(hor.altitude, hor.azimuth)

                if (pos) {
                    const moonAngularRadius = 0.2800
                    const scale = w / (2 * Math.tan(toRad(fov / 2)))
                    const moonRadius = Math.max(8, moonAngularRadius * (Math.PI / 180) * scale)

                    const phaseAngle = Astronomy.MoonPhase(astroDate)
                    const isWaxing = phaseAngle < 180
                    // terminator offset: -1 = fully dark (new), 0 = half, +1 = fully lit (full)
                    const terminatorOffset = Math.cos(phaseAngle * Math.PI / 180)

                    // Outer glow
                    const glow = ctx.createRadialGradient(pos.x, pos.y, moonRadius * 0.7, pos.x, pos.y, moonRadius * 2.8)
                    glow.addColorStop(0, 'rgba(210, 215, 200, 0.18)')
                    glow.addColorStop(1, 'transparent')
                    ctx.beginPath()
                    ctx.arc(pos.x, pos.y, moonRadius * 2.8, 0, Math.PI * 2)
                    ctx.fillStyle = glow
                    ctx.fill()

                    // Draw moon pixel by pixel using offscreen canvas for smooth terminator
                    const size = Math.ceil(moonRadius * 2) + 4
                    const offscreen = document.createElement('canvas')
                    offscreen.width = size
                    offscreen.height = size
                    const off = offscreen.getContext('2d')
                    const imageData = off.createImageData(size, size)
                    const cx2 = size / 2
                    const cy2 = size / 2

                    for (let py = 0; py < size; py++) {
                        for (let px = 0; px < size; px++) {
                            const dx = (px - cx2) / moonRadius
                            const dy = (py - cy2) / moonRadius
                            const dist = Math.sqrt(dx * dx + dy * dy)

                            if (dist > 1.0) continue // outside moon disc

                            // Soft edge falloff
                            const edgeFade = Math.max(0, 1 - Math.pow(dist / 1.0, 6))

                            // Terminator: project x onto the lit/dark axis
                            // For waxing: lit side is on the right (+x), dark on left
                            // For waning: lit side is on the left (-x), dark on right
                            const litX = isWaxing ? dx : -dx

                            // terminatorOffset: +1=full (all lit), -1=new (all dark)
                            // smoothstep across the terminator for soft edge
                            const terminatorEdge = litX - terminatorOffset
                            const softness = 0.25
                            const litFrac = Math.max(0, Math.min(1, (terminatorEdge / softness) * 0.5 + 0.5))

                            // Surface brightness: lit side bright, dark side very dim (earthshine)
                            const litBrightness = 0.92 - dist * 0.08  // slight limb darkening
                            const darkBrightness = 0.04               // faint earthshine on dark side

                            const brightness = litBrightness * litFrac + darkBrightness * (1 - litFrac)

                            // Moon color — warm white with very slight blue tint at edges
                            const r2 = Math.round(brightness * 230 * edgeFade)
                            const g2 = Math.round(brightness * 228 * edgeFade)
                            const b2 = Math.round(brightness * 220 * edgeFade)
                            const a2 = Math.round(edgeFade * 255)

                            const idx = (py * size + px) * 4
                            imageData.data[idx] = r2
                            imageData.data[idx + 1] = g2
                            imageData.data[idx + 2] = b2
                            imageData.data[idx + 3] = a2
                        }
                    }

                    off.putImageData(imageData, 0, 0)
                    ctx.drawImage(offscreen, pos.x - size / 2, pos.y - size / 2)

                    // Label
                    if (showPlanetLabels) {
                        const phaseNames = ['New', 'Waxing Crescent', 'First Quarter', 'Waxing Gibbous',
                            'Full', 'Waning Gibbous', 'Last Quarter', 'Waning Crescent']
                        const phaseIdx = Math.round(phaseAngle / 45) % 8
                        ctx.font = 'bold 11px DM Sans, sans-serif'
                        ctx.fillStyle = '#d8d8c0'
                        ctx.textAlign = 'left'
                        ctx.textBaseline = 'middle'
                        ctx.fillText(`Moon (${phaseNames[phaseIdx]})`, pos.x + moonRadius + 6, pos.y - moonRadius - 3)
                    }
                }
            } catch (e) {
                // moon not available
            }
        }

        // ── Draw planets ──────────────────────────────────────────────────────
        if (showPlanets && !isDaytime && window.Astronomy) {
            const Astronomy = window.Astronomy
            const observer = new Astronomy.Observer(location.lat, location.lng, 0)
            const astroDate = new Astronomy.AstroTime(datetime)

            PLANETS.forEach(({ name, body, color, size }) => {
                try {
                    const equ = Astronomy.Equator(body, astroDate, observer, true, true)
                    const hor = Astronomy.Horizon(astroDate, observer, equ.ra, equ.dec, 'normal')
                    const altDeg = hor.altitude
                    const azDeg = hor.azimuth

                    const pos = project(altDeg, azDeg)
                    if (!pos) return

                    // Glow effect
                    const gradient = ctx.createRadialGradient(pos.x, pos.y, 0, pos.x, pos.y, size * 1.8)
                    gradient.addColorStop(0, color)
                    gradient.addColorStop(1, 'transparent')
                    ctx.beginPath()
                    ctx.arc(pos.x, pos.y, size * 1.8, 0, Math.PI * 2)
                    ctx.fillStyle = gradient
                    ctx.fill()

                    // Planet dot
                    ctx.beginPath()
                    ctx.arc(pos.x, pos.y, size, 0, Math.PI * 2)
                    ctx.fillStyle = color
                    ctx.fill()

                    // Label
                    if (showPlanetLabels) {
                        ctx.font = 'bold 11px DM Sans, sans-serif'
                        ctx.fillStyle = color
                        ctx.textAlign = 'left'
                        ctx.textBaseline = 'middle'
                        ctx.fillText(name, pos.x + size + 6, pos.y - size - 3)
                    }
                } catch (e) {
                    // planet not available
                }
            })
        }



        // ── Draw compass ──────────────────────────────────────────────────────
        const cx = w - 50
        const cy = 50
        const r = 28

        // Outer ring
        ctx.beginPath()
        ctx.arc(cx, cy, r, 0, Math.PI * 2)
        ctx.fillStyle = 'rgba(0, 0, 0, 0.5)'
        ctx.fill()
        ctx.strokeStyle = 'rgba(255,255,255,0.2)'
        ctx.lineWidth = 1
        ctx.stroke()

        // Cardinal labels
        const cardinals = [
            { label: 'N', angle: -heading },
            { label: 'E', angle: -heading + 90 },
            { label: 'S', angle: -heading + 180 },
            { label: 'W', angle: -heading + 270 },
        ]
        cardinals.forEach(({ label, angle }) => {
            const rad = toRad(angle)
            const lx = cx + Math.sin(rad) * (r - 10)
            const ly = cy - Math.cos(rad) * (r - 10)
            ctx.font = `bold ${label === 'N' ? '11px' : '9px'} DM Sans, sans-serif`
            ctx.fillStyle = label === 'N' ? '#f87171' : 'rgba(255,255,255,0.8)'
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            ctx.fillText(label, lx, ly)
        })

        // Center dot
        ctx.beginPath()
        ctx.arc(cx, cy, 2, 0, Math.PI * 2)
        ctx.fillStyle = 'rgba(255,255,255,0.6)'
        ctx.fill()

    }, [
        datetime, location, pov, overlayOpacity, showStars,
        showStarLabels, limitingMag, autoMag, autoDayNight,
        locationUtcOffset, showBelowHorizon, stars,
        showHorizonLine, showAzGrid, showPlanets, showPlanetLabels,
        showSun, showMoon, showDebug, setShowDebug,
        showConstellations, hipMap, showConstellationLabels,
        showMilkyWay,
    ])

    // Init map picker — only runs once when panel first opens
    useEffect(() => {
        if (!showMapPicker || !mapPickerRef.current || mapRef.current) return

        mapRef.current = new window.google.maps.Map(mapPickerRef.current, {
            center: locationRef.current || { lat: 0, lng: 0 },
            zoom: locationRef.current ? 12 : 2,
            mapTypeId: 'roadmap',
            streetViewControl: false,
            mapTypeControl: false,
            styles: darkMapStyle,
        })

        new window.google.maps.StreetViewCoverageLayer().setMap(mapRef.current)

        markerRef.current = new window.google.maps.Marker({
            position: locationRef.current || { lat: 0, lng: 0 },
            map: mapRef.current,
            draggable: true,
            title: 'Drag to pick location',
        })

        const debouncedGoTo = debounce((lat, lng) => goToLocation(lat, lng), 800)

        mapRef.current.addListener('click', e => {
            const lat = e.latLng.lat()
            const lng = e.latLng.lng()
            markerRef.current.setPosition({ lat, lng })
            debouncedGoTo(lat, lng)
        })

        markerRef.current.addListener('dragend', e => {
            debouncedGoTo(e.latLng.lat(), e.latLng.lng())
        })
    }, [showMapPicker])

    const handleDatetimeChange = useCallback((val) => {
        setDatetime(val)
    }, [])

    const useMyLocation = () => {
        if (!navigator.geolocation) {
            alert('Geolocation is not supported by your browser')
            return
        }
        navigator.geolocation.getCurrentPosition(
            (pos) => goToLocation(pos.coords.latitude, pos.coords.longitude),
            () => alert('Unable to retrieve your location')
        )
    }

    const toggleFullscreen = () => {
        const wrapper = streetViewRef.current?.parentElement
        if (!document.fullscreenElement) {
            wrapper.requestFullscreen()
        } else {
            document.exitFullscreen()
        }
    }

    return (
        <div style={styles.root}>

            {/* ── Navbar ── */}
            <nav style={styles.navbar}>
                <div style={styles.navLogo}>
                    <img src="/milky_way.png" style={{ width: '24px', height: '24px', objectFit: 'contain' }} />
                    <span style={styles.navLogoText}>StreetView<span style={styles.navLogoAccent}>Astro</span></span>
                </div>
                <div style={styles.navCenter}>
                    Explore the night sky from anywhere on Earth using Google Street View
                </div>
                <div style={styles.navRight}>
                    <span style={styles.navCoords}>
                        {location ? `${location.lat.toFixed(4)}, ${location.lng.toFixed(4)}` : 'No location selected'}
                    </span>
                </div>
            </nav>

            {/* ── Main content ── */}
            <div style={styles.main}>

                {/* ── Left column: Street View + info panels ── */}
                <div style={styles.leftCol}>

                    {/* Street View */}
                    <div style={styles.panoramaWrap}>
                        <div style={{ position: 'relative', width: '100%', height: '100%' }}>
                            <div ref={streetViewRef} style={styles.panorama} />
                            {/* Star catalog loading indicator */}
                            {stars.length === 0 && location && (
                                <div style={{
                                    position: 'absolute',
                                    top: 8, left: '50%', transform: 'translateX(-50%)',
                                    zIndex: 10, background: 'rgba(0,0,0,0.7)',
                                    color: '#a78bfa', padding: '4px 12px',
                                    borderRadius: '20px', fontSize: '12px',
                                    pointerEvents: 'none',
                                }}>
                                    Loading star catalog...
                                </div>
                            )}
                            {/* Dark overlay to dim Street View */}
                            {overlayOpacity > 0 && location && (
                                <div style={{
                                    position: 'absolute',
                                    inset: 0,
                                    background: `rgba(0, 0, 0, ${overlayOpacity / 100})`,
                                    pointerEvents: 'none',
                                    zIndex: 4,
                                }} />
                            )}
                            <canvas
                                ref={canvasRef}
                                style={{
                                    position: 'absolute',
                                    inset: 0,
                                    width: '100%',
                                    height: '100%',
                                    pointerEvents: 'none',
                                    zIndex: 5,
                                }}
                            />
                            {!location && (
                                <div style={{
                                    position: 'absolute',
                                    inset: 0,
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    background: '#080818',
                                    color: 'rgba(255,255,255)',
                                    fontSize: '16px',
                                    gap: '12px',
                                    pointerEvents: 'none',
                                }}>
                                    <div style={{ fontSize: '48px' }}>🌌</div>
                                    <div>Pick a location to get started</div>
                                </div>
                            )}
                        </div>

                        <div style={{
                            position: 'absolute',
                            bottom: '16px',
                            right: '16px',
                            display: 'flex',
                            flexDirection: 'row',
                            gap: '6px',
                            zIndex: 10,
                        }}>
                            {/* Zoom out */}
                            <button
                                style={styles.svBtn}
                                onClick={() => panoramaRef.current?.setZoom(Math.max(1, (panoramaRef.current?.getZoom() ?? 1) - 0.5))}
                                title="Zoom out"
                            >−</button>
                            {/* Reset zoom */}
                            <button
                                style={styles.svBtn}
                                onClick={() => panoramaRef.current?.setZoom(1)}
                                title="Reset zoom to 1×"
                            >
                                <span style={{ fontSize: '11px', fontWeight: '700', fontFamily: 'monospace', marginLeft: '2px' }}>1×</span>
                            </button>
                            {/* Zoom in */}
                            <button
                                style={styles.svBtn}
                                onClick={() => panoramaRef.current?.setZoom(Math.min(3, (panoramaRef.current?.getZoom() ?? 1) + 0.5))}
                                title="Zoom in"
                            >+</button>
                            {/* Fullscreen */}
                            <button style={styles.svBtn} onClick={toggleFullscreen} title="Fullscreen">⛶</button>
                        </div>

                        {isFullscreen && createPortal(
                            <div style={{
                                position: 'fixed',
                                bottom: '24px',
                                left: '24px',
                                zIndex: 2147483647,
                            }}>
                                <div style={{
                                    background: 'rgba(10,10,30,0.85)',
                                    border: '1px solid rgba(139,92,246,0.4)',
                                    borderRadius: '10px',
                                    padding: '10px',
                                    backdropFilter: 'blur(8px)',
                                }}>
                                    <TimePicker
                                        datetime={datetime}
                                        onChange={handleDatetimeChange}
                                        utcOffset={locationUtcOffset}
                                        running={timeRunning}
                                        onRunningChange={setTimeRunning}
                                        speed={timeSpeed}
                                        onSpeedChange={setTimeSpeed}
                                    />
                                </div>
                            </div>,
                            document.fullscreenElement || document.body
                        )}
                    </div>

                    {/* Info panels below panorama */}
                    <div style={styles.infoPanels}>
                        <CloudCoverPanel location={panelLocation} />
                        <LightPollutionPanel location={panelLocation} />
                    </div>

                </div>

                {/* ── Sidebar ── */}
                <aside style={styles.sidebar}>

                    <div style={styles.sidebarLocationBadge}>
                        <span style={styles.locationPin}>📍</span>
                        <span style={styles.locationNameText}>{locationName}</span>
                    </div>

                    {/* Step 1: Location */}
                    <div style={styles.sidebarSection}>
                        <div style={styles.stepHeader}>
                            <span style={styles.stepNumber}>01</span>
                            <span style={styles.stepTitle}>Location</span>
                        </div>

                        <input
                            ref={searchRef}
                            type="text"
                            placeholder="Search address or paste coordinates..."
                            style={styles.searchInput}
                        />
                        <button style={styles.myLocationBtn} onClick={useMyLocation}>
                            Use My Location
                        </button>
                        <button
                            style={styles.mapToggleBtn}
                            onClick={() => setShowMapPicker(v => !v)}
                        >
                            {showMapPicker ? 'Close Map' : 'Pick on Map'}
                        </button>

                        {showMapPicker && (
                            <div ref={mapPickerRef} style={styles.mapPicker} />
                        )}
                    </div>

                    <div style={styles.divider} />

                    {/* Step 2: Time */}
                    <div style={styles.sidebarSection}>
                        <div style={styles.stepHeader}>
                            <span style={styles.stepNumber}>02</span>
                            <span style={styles.stepTitle}>Date & Time</span>
                        </div>
                        <TimePicker
                            datetime={datetime}
                            onChange={handleDatetimeChange}
                            utcOffset={locationUtcOffset}
                            running={timeRunning}
                            onRunningChange={setTimeRunning}
                            speed={timeSpeed}
                            onSpeedChange={setTimeSpeed}
                        />
                    </div>

                    <div style={styles.divider} />

                    {/* Step 3: Sky Overlay */}
                    <div style={styles.sidebarSection}>
                        <div style={styles.stepHeader}>
                            <span style={styles.stepNumber}>03</span>
                            <span style={styles.stepTitle}>Sky Overlay</span>
                        </div>

                        {/* Master opacity */}
                        <div style={styles.overlayGroup}>
                            <div style={styles.overlayGroupLabel}>Overlay Opacity</div>
                            <input
                                type="range"
                                min={0}
                                max={100}
                                value={overlayOpacity}
                                onChange={e => setOverlayOpacity(Number(e.target.value))}
                                style={{ width: '100%', accentColor: '#a78bfa', cursor: 'pointer' }}
                            />
                            <div style={{ textAlign: 'right', fontSize: '10px', color: '#a78bfa' }}>{overlayOpacity}%</div>
                        </div>

                        <div style={styles.overlaySep} />

                        {/* Layer toggles */}
                        <div style={styles.overlayGroupLabel}>Layers</div>
                        <div style={styles.overlayToggles}>
                            {[
                                { key: 'stars', label: '⭐ Stars', state: showStars, set: setShowStars },
                                { key: 'planets', label: '🪐 Planets', state: showPlanets, set: setShowPlanets },
                                { key: 'sun', label: '☀️ Sun', state: showSun, set: setShowSun },
                                { key: 'moon', label: '🌙 Moon', state: showMoon, set: setShowMoon },
                                { key: 'constellations', label: '🌠 Constellation Lines', state: showConstellations, set: setShowConstellations },
                                { key: 'milkyWay', label: '🌌 Milky Way', state: showMilkyWay, set: setShowMilkyWay },
                                { key: 'belowHorizon', label: '🌐 Display Below Horizon', state: showBelowHorizon, set: setShowBelowHorizon },
                                { key: 'horizonLine', label: '🌅 Horizon Line', state: showHorizonLine, set: setShowHorizonLine },
                                { key: 'azGrid', label: '🌐 Azimuthal Grid', state: showAzGrid, set: setShowAzGrid },
                            ].map(({ key, label, state, set }) => (
                                <label key={key} style={styles.overlayToggle}>
                                    <input
                                        type="checkbox"
                                        checked={state}
                                        onChange={e => set(e.target.checked)}
                                        style={{ accentColor: '#a78bfa' }}
                                    />
                                    <span>{label}</span>
                                </label>
                            ))}
                        </div>

                        <div style={styles.overlaySep} />

                        {/* Label toggles */}
                        <div style={styles.overlayGroupLabel}>Labels</div>
                        <div style={styles.overlayToggles}>
                            {[
                                { key: 'starLabels', label: '⭐ Star Labels', state: showStarLabels, set: setShowStarLabels },
                                { key: 'planetLabels', label: '🪐 Planet Labels', state: showPlanetLabels, set: setShowPlanetLabels },
                                { key: 'constellationLabels', label: '🌠 Constellation Labels', state: showConstellationLabels, set: setShowConstellationLabels },
                            ].map(({ key, label, state, set }) => (
                                <label key={key} style={styles.overlayToggle}>
                                    <input
                                        type="checkbox"
                                        checked={state}
                                        onChange={e => set(e.target.checked)}
                                        style={{ accentColor: '#a78bfa' }}
                                    />
                                    <span>{label}</span>
                                </label>
                            ))}
                        </div>

                        <div style={styles.overlaySep} />

                        {/* Limiting magnitude */}
                        <div style={styles.overlayGroup}>
                            <div style={styles.overlayGroupLabel}>Limiting Magnitude</div>
                            <input
                                type="range"
                                min={1}
                                max={8}
                                step={0.1}
                                value={autoMag && window._bortleMag ? window._bortleMag : limitingMag}
                                disabled={autoMag}
                                onChange={e => setLimitingMag(Number(e.target.value))}
                                style={{ width: '100%', accentColor: '#a78bfa', cursor: autoMag ? 'not-allowed' : 'pointer', opacity: autoMag ? 0.4 : 1 }}
                            />
                            <div style={{ textAlign: 'right', fontSize: '10px', color: '#a78bfa' }}>
                                {(autoMag && window._bortleMag ? window._bortleMag : limitingMag).toFixed(1)}
                            </div>
                            <label style={styles.overlayToggle}>
                                <input
                                    type="checkbox"
                                    checked={autoMag}
                                    onChange={e => setAutoMag(e.target.checked)}
                                    style={{ accentColor: '#a78bfa' }}
                                />
                                <span>Auto-scale to light pollution</span>
                            </label>
                        </div>

                        {/* Auto day/night */}
                        <div style={styles.overlayGroup}>
                            <label style={styles.overlayToggle}>
                                <input
                                    type="checkbox"
                                    checked={autoDayNight}
                                    onChange={e => setAutoDayNight(e.target.checked)}
                                    style={{ accentColor: '#a78bfa' }}
                                />
                                <span>Hide overlay during daytime</span>
                            </label>


                            <div style={styles.overlaySep} />
                            <label style={styles.overlayToggle}>
                                <input type="checkbox" checked={showDebug} onChange={e => setShowDebug(e.target.checked)} style={{ accentColor: '#a78bfa' }} />
                                <span>Debug Overlay</span>
                            </label>



                        </div>

                    </div>

                </aside>
            </div>
        </div>
    )
}

// ── Dark map style ──────────────────────────────────────────────────────────
const darkMapStyle = [
    { elementType: 'geometry', stylers: [{ color: '#1e2a3a' }] },
    { elementType: 'labels.text.fill', stylers: [{ color: '#8ec3b9' }] },
    { elementType: 'labels.text.stroke', stylers: [{ color: '#1a3646' }] },
    { featureType: 'landscape.natural', elementType: 'geometry', stylers: [{ color: '#243447' }] },
    { featureType: 'landscape.man_made', elementType: 'geometry', stylers: [{ color: '#1e2d3d' }] },
    { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#3a4f6b' }] },
    { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#2c3e55' }] },
    { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#4a6480' }] },
    { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#060d14' }] },
    { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#3d6b8a' }] },
    { featureType: 'administrative', elementType: 'geometry.stroke', stylers: [{ color: '#4a6fa5' }, { weight: 1 }] },
    { featureType: 'poi', stylers: [{ visibility: 'off' }] },
    { featureType: 'transit', stylers: [{ visibility: 'off' }] },
]

// ── Styles ──────────────────────────────────────────────────────────────────
const styles = {
    root: {
        display: 'flex',
        flexDirection: 'column',
        height: '100vh',
        width: '100vw',
        background: '#0a0a14',
        fontFamily: "'DM Sans', 'Segoe UI', sans-serif",
        overflow: 'hidden',
        color: '#e2e8f0',
    },
    navbar: {
        height: '56px',
        background: 'linear-gradient(90deg, #0d0d1f 0%, #111128 100%)',
        borderBottom: '1px solid rgba(139,92,246,0.3)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 24px',
        flexShrink: 0,
        boxShadow: '0 2px 20px rgba(0,0,0,0.5)',
    },
    navLogo: { display: 'flex', alignItems: 'center', gap: '10px' },
    navLogoIcon: { color: '#a78bfa', fontSize: '20px' },
    navLogoText: { fontSize: '20px', fontWeight: '700', letterSpacing: '-0.5px', color: '#f1f5f9' },
    navLogoAccent: { color: '#a78bfa' },
    navCenter: { fontSize: '13px', color: '#64748b', letterSpacing: '0.5px' },
    navRight: { fontSize: '12px', color: '#a78bfa', fontFamily: 'monospace' },
    navCoords: {
        background: 'rgba(139,92,246,0.1)',
        padding: '4px 10px',
        borderRadius: '20px',
        border: '1px solid rgba(139,92,246,0.3)',
    },
    main: {
        display: 'flex',
        flex: 1,
        overflow: 'hidden',
        padding: '12px',
        gap: '12px',
    },
    // Left column — scrollable, holds panorama + info panels
    leftCol: {
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        overflowY: 'auto',
        gap: '0',
        scrollbarWidth: 'thin',
        scrollbarColor: 'rgba(139,92,246,0.3) transparent',
    },
    panoramaWrap: {
        position: 'relative',
        borderRadius: '12px',
        flexShrink: 0,
        height: '60vh',
        minHeight: '300px',
    },
    panorama: { width: '100%', height: '100%' },
    svBtn: {
        background: 'rgba(0,0,0,0.65)',
        border: '1px solid rgba(255,255,255,0.2)',
        color: '#fff',
        borderRadius: '8px',
        width: '36px',
        height: '36px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
        fontSize: '18px',
        backdropFilter: 'blur(4px)',
        padding: 0,
        flexShrink: 0,
    },
    fullscreenBtn: {
        position: 'absolute',
        bottom: '16px',
        right: '16px',
        background: 'rgba(0,0,0,0.6)',
        border: '1px solid rgba(255,255,255,0.2)',
        color: '#fff',
        borderRadius: '8px',
        padding: '8px 12px',
        cursor: 'pointer',
        fontSize: '18px',
        zIndex: 10,
        backdropFilter: 'blur(4px)',
    },
    floatingControls: {
        position: 'absolute',
        top: '16px',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 2147483647,
    },
    floatingSearch: {
        width: '340px',
        padding: '10px 16px',
        borderRadius: '8px',
        border: '1px solid rgba(139,92,246,0.5)',
        background: 'rgba(0,0,0,0.7)',
        color: '#fff',
        fontSize: '14px',
        backdropFilter: 'blur(8px)',
        outline: 'none',
    },
    infoPanels: {
        display: 'flex',
        flexDirection: 'column',
        paddingBottom: '12px',
    },
    sidebar: {
        width: '320px',
        flexShrink: 0,
        background: 'linear-gradient(180deg, #0f0f23 0%, #0d0d1e 100%)',
        borderLeft: '1px solid rgba(139,92,246,0.2)',
        overflowY: 'auto',
        borderRadius: '12px',
    },
    sidebarLocationBadge: {
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        padding: '12px 20px',
        background: 'rgba(139,92,246,0.08)',
        borderBottom: '1px solid rgba(139,92,246,0.15)',
        borderRadius: '12px 12px 0 0',
    },
    locationPin: { fontSize: '14px' },
    locationNameText: {
        fontSize: '12px',
        color: '#a78bfa',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
    },
    sidebarSection: { padding: '20px' },
    stepHeader: {
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        marginBottom: '14px',
    },
    stepNumber: {
        fontSize: '11px',
        fontWeight: '700',
        color: '#a78bfa',
        background: 'rgba(139,92,246,0.15)',
        border: '1px solid rgba(139,92,246,0.3)',
        borderRadius: '6px',
        padding: '2px 7px',
        letterSpacing: '0.5px',
        fontFamily: 'monospace',
    },
    stepTitle: { fontSize: '15px', fontWeight: '600', color: '#e2e8f0', letterSpacing: '0.3px' },
    searchInput: {
        width: '100%',
        padding: '10px 14px',
        borderRadius: '8px',
        border: '1px solid rgba(139,92,246,0.3)',
        background: 'rgba(255,255,255,0.05)',
        color: '#e2e8f0',
        fontSize: '13px',
        outline: 'none',
        boxSizing: 'border-box',
    },
    myLocationBtn: {
        marginTop: '8px',
        width: '100%',
        padding: '9px',
        borderRadius: '8px',
        border: '1px solid rgba(99,202,183,0.4)',
        background: 'rgba(99,202,183,0.08)',
        color: '#6bcab4',
        fontSize: '13px',
        cursor: 'pointer',
        fontWeight: '500',
    },
    mapToggleBtn: {
        marginTop: '8px',
        width: '100%',
        padding: '9px',
        borderRadius: '8px',
        border: '1px solid rgba(139,92,246,0.4)',
        background: 'rgba(139,92,246,0.1)',
        color: '#a78bfa',
        fontSize: '13px',
        cursor: 'pointer',
        fontWeight: '500',
    },
    mapPicker: {
        marginTop: '12px',
        width: '100%',
        height: '220px',
        borderRadius: '10px',
        overflow: 'hidden',
        border: '1px solid rgba(139,92,246,0.3)',
    },
    divider: {
        height: '1px',
        background: 'linear-gradient(90deg, transparent, rgba(139,92,246,0.3), transparent)',
        margin: '0 20px',
    },
    timePickerWrap: {
        background: 'rgba(0,0,0,0.4)',
        borderRadius: '10px',
        border: '1px solid rgba(139,92,246,0.2)',
        padding: '14px 6px',
        overflowX: 'auto',
    },
    timeRow: {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '2px',
    },
    timeUnit: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' },
    timeBtn: {
        background: 'none',
        border: 'none',
        color: '#a78bfa',
        cursor: 'pointer',
        fontSize: '10px',
        padding: '2px 6px',
        borderRadius: '4px',
        lineHeight: 1,
    },
    timeValue: {
        fontSize: '15px',
        fontWeight: '700',
        fontFamily: 'monospace',
        color: '#f1f5f9',
        minWidth: '2.2ch',
        textAlign: 'center',
        letterSpacing: '1px',
    },
    timeSep: {
        fontSize: '15px',
        fontWeight: '700',
        color: '#475569',
        fontFamily: 'monospace',
        alignSelf: 'center',
        marginBottom: '2px',
    },
    timeControls: {
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
        alignItems: 'center',
        margin: '0 6px',
    },
    timeControlBtn: {
        background: 'rgba(139,92,246,0.15)',
        border: '1px solid rgba(139,92,246,0.3)',
        borderRadius: '6px',
        color: '#a78bfa',
        cursor: 'pointer',
        fontSize: '14px',
        padding: '4px 8px',
        lineHeight: 1,
    },
    comingSoon: {
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        padding: '14px',
        background: 'rgba(0,0,0,0.3)',
        borderRadius: '10px',
        border: '1px solid rgba(255,255,255,0.06)',
        fontSize: '13px',
        color: '#64748b',
    },
    comingSoonBadge: {
        marginTop: '6px',
        alignSelf: 'flex-start',
        fontSize: '10px',
        padding: '3px 10px',
        borderRadius: '20px',
        background: 'rgba(139,92,246,0.15)',
        border: '1px solid rgba(139,92,246,0.3)',
        color: '#a78bfa',
        letterSpacing: '0.5px',
        fontWeight: '600',
    },
    overlayGroup: {
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
        marginBottom: '4px',
    },
    overlayGroupLabel: {
        fontSize: '11px',
        fontWeight: '600',
        color: '#64748b',
        letterSpacing: '0.5px',
        textTransform: 'uppercase',
        marginBottom: '2px',
    },
    overlayToggles: {
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
    },
    overlayToggle: {
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        fontSize: '13px',
        color: '#94a3b8',
        cursor: 'pointer',
    },
    overlaySep: {
        height: '1px',
        background: 'rgba(139,92,246,0.1)',
        margin: '10px 0',
    },
}
