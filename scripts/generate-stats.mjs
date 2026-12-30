import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const USERNAME = 'pranjal-is-afk'
const EXCLUDED_LANG_REPOS = new Set([USERNAME.toLowerCase(), `${USERNAME.toLowerCase()}.github.io`])

process.chdir(fileURLToPath(new URL('../', import.meta.url)))

const headers = {
  Accept: 'application/vnd.github+json',
  'User-Agent': `${USERNAME}-profile-stats`,
}
if (process.env.GITHUB_TOKEN) {
  headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`
}

async function api(path) {
  for (let i = 0; i < 3; i++) {
    try {
      const response = await fetch(`https://api.github.com/${path}`, {
        headers,
        signal: AbortSignal.timeout(20000),
      })
      if (!response.ok) throw new Error(`${path} returned ${response.status}`)
      return await response.json()
    } catch (err) {
      if (i === 2) throw err
      await delay(1500 * (i + 1))
    }
  }
}

async function fetchPublicCommits(login) {
  if (!process.env.GITHUB_TOKEN) return null
  try {
    const query = `query($login: String!) {
      user(login: $login) {
        contributionsCollection {
          totalCommitContributions
        }
      }
    }`
    const response = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables: { login } }),
      signal: AbortSignal.timeout(20000),
    })
    if (!response.ok) return null
    const payload = await response.json()
    const count = payload?.data?.user?.contributionsCollection?.totalCommitContributions
    return Number.isSafeInteger(count) && count >= 0 ? count : null
  } catch {
    return null
  }
}

function escapeXml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

// Fetch only owned, public, non-fork repositories.
const repos = []
for (let page = 1; ; page++) {
  const data = await api(`users/${USERNAME}/repos?type=owner&per_page=100&sort=full_name&page=${page}`)
  assert(Array.isArray(data))
  for (const r of data) {
    assert(r.owner.login.toLowerCase() === USERNAME.toLowerCase() && r.private === false)
    if (!r.fork) repos.push(r)
  }
  if (data.length < 100) break
}

assert(repos.length > 0, 'Expected at least one public repository')

const stars = repos.reduce((sum, r) => sum + (r.stargazers_count || 0), 0)
const forks = repos.reduce((sum, r) => sum + (r.forks_count || 0), 0)
const originalRepos = repos.filter((r) => !EXCLUDED_LANG_REPOS.has(r.name.toLowerCase())).length
const commitsThisYear = await fetchPublicCommits(USERNAME)

// Aggregate public language byte counts.
const langBytes = new Map()
for (const r of repos) {
  if (EXCLUDED_LANG_REPOS.has(r.name.toLowerCase()) || !r.language) continue
  const languages = await api(`repos/${USERNAME}/${encodeURIComponent(r.name)}/languages`)
  if (!languages || Array.isArray(languages)) continue
  for (const [lang, count] of Object.entries(languages)) {
    if (Number.isSafeInteger(count) && count > 0) {
      langBytes.set(lang, (langBytes.get(lang) || 0) + count)
    }
  }
}

const totalBytes = [...langBytes.values()].reduce((a, b) => a + b, 0)
assert(totalBytes > 0, 'Expected non-zero language bytes across public repositories')

const sorted = [...langBytes.entries()].sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
const top = sorted.slice(0, 5)
const otherBytes = totalBytes - top.reduce((sum, [, n]) => sum + n, 0)
const langItems = top.map(([name, bytes]) => ({
  name,
  bytes,
  pct: (bytes / totalBytes) * 100,
}))
if (otherBytes > 0) {
  langItems.push({
    name: 'Other',
    bytes: otherBytes,
    pct: (otherBytes / totalBytes) * 100,
  })
}

const THEMES = {
  dark: {
    bg: '#1e2531',
    border: '#344052',
    stitch: '#445268',
    accent: '#9fc0de',
    ink: '#efe9dc',
    muted: '#a4b2c4',
    dotRed: '#d79687',
    dotYellow: '#e6c37d',
    dotGreen: '#86bfb2',
    barTrack: '#293342',
    series: ['#7ea6cc', '#e6c37d', '#86bfb2', '#a9a7d4', '#d79687', '#7f8ea3'],
    robotStroke: '#7f6954',
    robotHead: '#efe4cc',
    robotAccent: '#e6c37d',
    robotVisor: '#232a36',
    robotEye: '#f3d184',
  },
  light: {
    bg: '#f6f8fb',
    border: '#cfd8e3',
    stitch: '#b8c6d6',
    accent: '#42688a',
    ink: '#2c394b',
    muted: '#5d6d82',
    dotRed: '#c78377',
    dotYellow: '#c99b4f',
    dotGreen: '#599688',
    barTrack: '#e3eaf2',
    series: ['#4f7da6', '#c49547', '#4a8f82', '#7476a8', '#b87366', '#8393a8'],
    robotStroke: '#8d735b',
    robotHead: '#fbf5e8',
    robotAccent: '#d6ae65',
    robotVisor: '#2b3544',
    robotEye: '#f5cf7a',
  },
}

const SANS = '-apple-system,BlinkMacSystemFont,Segoe UI,Helvetica,Arial,sans-serif'
const MONO = 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace'

function cardShell(t, inner) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="440" height="196" viewBox="0 0 440 196" font-family="${SANS}">
  <rect x="1" y="1" width="438" height="194" rx="22" fill="${t.bg}" stroke="${t.border}" stroke-width="1"/>
  <rect x="9" y="9" width="422" height="178" rx="16" fill="none" stroke="${t.stitch}" stroke-width="1.2" stroke-dasharray="4 5" stroke-linecap="round"/>
  <g opacity="0.8">
    <circle cx="384" cy="36" r="4" fill="${t.dotRed}"/>
    <circle cx="398" cy="36" r="4" fill="${t.dotYellow}"/>
    <circle cx="412" cy="36" r="4" fill="${t.dotGreen}"/>
  </g>
${inner}
</svg>
`
}

function buildSummaryCard(t) {
  const thirdLabel = commitsThisYear !== null ? 'Commits (yr)' : 'Forks'
  const thirdValue = commitsThisYear !== null ? commitsThisYear : forks

  const inner = `  <text x="30" y="42" font-size="19" font-weight="700" fill="${t.accent}">Overview</text>
  <line x1="30" y1="54" x2="274" y2="54" stroke="${t.stitch}" stroke-width="1" opacity="0.65"/>

  <g transform="translate(30, 82)">
    <path transform="translate(9, -5)" d="M0 -8L2.4 -2.5L8.2 -2.2L3.8 1.6L5.1 7.4L0 4.3L-5.1 7.4L-3.8 1.6L-8.2 -2.2L-2.4 -2.5Z" fill="${t.dotYellow}" stroke="${t.dotYellow}" stroke-width="1" stroke-linejoin="round"/>
    <text x="28" y="0" font-size="15" font-weight="500" fill="${t.muted}">Stars earned</text>
    <text x="244" y="0" font-size="17" font-weight="700" text-anchor="end" font-family="${MONO}" fill="${t.ink}">${stars.toLocaleString('en-US')}</text>
  </g>

  <g transform="translate(30, 118)">
    <path transform="translate(9, -5)" d="M-6.5 6V-6Q-6.5 -8.5 -4 -8.5H6V4.5H-4Q-7.5 4.5 -6 7.5H6M-2.5 -4.5V0.5" fill="none" stroke="${t.accent}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
    <text x="28" y="0" font-size="15" font-weight="500" fill="${t.muted}">Public repos</text>
    <text x="244" y="0" font-size="17" font-weight="700" text-anchor="end" font-family="${MONO}" fill="${t.ink}">${originalRepos.toLocaleString('en-US')}</text>
  </g>

  <g transform="translate(30, 154)">
    <circle cx="9" cy="-5" r="5" fill="${t.dotGreen}" opacity="0.22"/>
    <circle cx="9" cy="-5" r="3" fill="${t.dotGreen}"/>
    <text x="28" y="0" font-size="15" font-weight="500" fill="${t.muted}">${escapeXml(thirdLabel)}</text>
    <text x="244" y="0" font-size="17" font-weight="700" text-anchor="end" font-family="${MONO}" fill="${t.ink}">${thirdValue.toLocaleString('en-US')}</text>
  </g>

  <!-- Minimal cozy desk-robot companion matching the 3D banner -->
  <g transform="translate(310, 72) rotate(5 42 40)" stroke="${t.robotStroke}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round">
    <path d="M42 2v-15"/>
    <circle cx="42" cy="-16" r="5.5" fill="${t.robotAccent}"/>
    <rect x="-5" y="18" width="94" height="22" rx="10" fill="${t.robotAccent}"/>
    <rect x="2" y="2" width="80" height="58" rx="18" fill="${t.robotHead}"/>
    <rect x="13" y="13" width="58" height="28" rx="10" fill="${t.robotVisor}" stroke="none"/>
    <rect x="27" y="21" width="6.5" height="11" rx="3.2" fill="${t.robotEye}" stroke="none"/>
    <rect x="50.5" y="21" width="6.5" height="11" rx="3.2" fill="${t.robotEye}" stroke="none"/>
    <rect x="22" y="62" width="40" height="24" rx="11" fill="${t.robotHead}"/>
    <circle cx="42" cy="74" r="3.5" fill="${t.dotGreen}" stroke="none" opacity="0.75"/>
  </g>`

  return cardShell(t, inner)
}

function buildLanguagesCard(t, suffix) {
  const barX = 30
  const barY = 70
  const barW = 380
  const barH = 16
  const clipId = `langBar-${suffix}`

  let cursor = barX
  const segments = langItems
    .map((item, idx) => {
      const segW = idx === langItems.length - 1 ? barX + barW - cursor : (barW * item.bytes) / totalBytes
      const color = t.series[idx % t.series.length]
      const rect = `    <rect x="${cursor.toFixed(2)}" y="${barY}" width="${Math.max(segW, 0).toFixed(2)}" height="${barH}" fill="${color}"/>`
      cursor += segW
      return rect
    })
    .join('\n')

  // 2 columns x 3 rows grid for up to 6 entries (ultra crisp, airy spacing)
  const legend = langItems
    .map((item, idx) => {
      const col = idx % 2
      const row = Math.floor(idx / 2)
      const x = col === 0 ? 30 : 228
      const y = 116 + row * 25
      const pctX = col === 0 ? 202 : 410
      const color = t.series[idx % t.series.length]
      const displayName = item.name.length > 11 ? `${item.name.slice(0, 10)}.` : item.name
      return `  <circle cx="${x + 5}" cy="${y - 4.5}" r="4.8" fill="${color}"/>
  <text x="${x + 17}" y="${y}" font-size="13.5" font-weight="500" fill="${t.muted}">${escapeXml(displayName)}</text>
  <text x="${pctX}" y="${y}" font-size="13.5" font-weight="600" text-anchor="end" font-family="${MONO}" fill="${t.ink}">${item.pct.toFixed(1)}%</text>`
    })
    .join('\n')

  const inner = `  <text x="30" y="42" font-size="19" font-weight="700" fill="${t.accent}">Languages</text>
  <text x="364" y="40" font-size="11" font-weight="600" text-anchor="end" letter-spacing="0.6" font-family="${MONO}" fill="${t.muted}">BY SIZE</text>
  <line x1="30" y1="54" x2="410" y2="54" stroke="${t.stitch}" stroke-width="1" opacity="0.65"/>

  <defs>
    <clipPath id="${clipId}">
      <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="8"/>
    </clipPath>
  </defs>
  <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="8" fill="${t.barTrack}"/>
  <g clip-path="url(#${clipId})">
${segments}
  </g>

${legend}`

  return cardShell(t, inner)
}

for (const [suffix, theme] of Object.entries(THEMES)) {
  writeFileSync(`assets/summary-${suffix}.svg`, buildSummaryCard(theme))
  writeFileSync(`assets/languages-${suffix}.svg`, buildLanguagesCard(theme, suffix))
}

console.log(
  `Updated profile SVGs for ${USERNAME}: ${originalRepos} repos, ${stars} stars, ${
    commitsThisYear ?? 'n/a'
  } commits, ${langItems.map((l) => `${l.name} ${l.pct.toFixed(1)}%`).join(', ')}`
)
