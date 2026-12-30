import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const USERNAME = 'pranjal-is-afk'
const OUT_DIR = process.env.SNAKE_OUT_DIR || 'dist'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))

const LEVEL_MAP = {
  NONE: 0,
  FIRST_QUARTILE: 1,
  SECOND_QUARTILE: 2,
  THIRD_QUARTILE: 3,
  FOURTH_QUARTILE: 4,
}

async function fetchCalendar() {
  if (process.env.CONTRIB_JSON_PATH) {
    return JSON.parse(readFileSync(process.env.CONTRIB_JSON_PATH, 'utf8')).data.user
      .contributionsCollection.contributionCalendar
  }
  const token = process.env.GITHUB_TOKEN
  assert(token, 'GITHUB_TOKEN is required (or set CONTRIB_JSON_PATH)')
  const query = `query($login: String!) {
    user(login: $login) {
      contributionsCollection {
        contributionCalendar {
          totalContributions
          weeks {
            contributionDays {
              date
              contributionCount
              contributionLevel
            }
          }
        }
      }
    }
  }`
  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/vnd.github+json',
      'User-Agent': `${USERNAME}-snake-generator`,
    },
    body: JSON.stringify({ query, variables: { login: USERNAME } }),
    signal: AbortSignal.timeout(20000),
  })
  if (!response.ok) {
    throw new Error(`GraphQL API returned ${response.status}`)
  }
  const payload = await response.json()
  assert(!payload.errors, JSON.stringify(payload.errors))
  return payload.data.user.contributionsCollection.contributionCalendar
}

function manhattanPath(start, end) {
  const pts = []
  let [x, y] = start
  const [tx, ty] = end
  while (x !== tx) {
    x += tx > x ? 1 : -1
    pts.push([x, y])
  }
  while (y !== ty) {
    y += ty > y ? 1 : -1
    pts.push([x, y])
  }
  return pts
}

function buildSnakeRoute(cols, rows, activeCells) {
  // Start gracefully on the left, weave through every real active cell (sorted nicely), exit right.
  const route = [[0, 3]]
  let cur = [0, 3]

  const targets =
    activeCells.length > 0
      ? [...activeCells].sort((a, b) => a.col - b.col || (a.col % 2 === 0 ? a.row - b.row : b.row - a.row))
      : [{ col: Math.floor(cols / 2), row: 3 }]

  // Add a calm scenic waypoint early on so the snake traverses the left half smoothly
  const scenic = [
    [6, 1],
    [12, 5],
    [19, 2],
    [25, 4],
  ].filter(([c]) => c < Math.max(targets[0].col - 2, 0))

  for (const pt of scenic) {
    route.push(...manhattanPath(cur, pt))
    cur = pt
  }

  for (const t of targets) {
    const dest = [t.col, t.row]
    if (cur[0] === dest[0] && cur[1] === dest[1]) continue
    route.push(...manhattanPath(cur, dest))
    cur = dest
  }

  // Exit calmly to the far right edge and sweep once back to keep the loop lively
  const exitPt = [cols - 1, Math.min(rows - 1, cur[1])]
  if (cur[0] !== exitPt[0] || cur[1] !== exitPt[1]) {
    route.push(...manhattanPath(cur, exitPt))
  }
  return route
}

const THEMES = {
  dark: {
    bg: '#1e2531',
    border: '#344052',
    stitch: '#445268',
    muted: '#a4b2c4',
    accent: '#9fc0de',
    dots: ['#273140', '#314962', '#446687', '#618ab2', '#91b8dc'],
    snake: '#e6c37d',
    snakeHead: '#f2d89f',
    eye: '#252d3a',
    dotTrack: '#293342',
  },
  light: {
    bg: '#f6f8fb',
    border: '#cfd8e3',
    stitch: '#b8c6d6',
    muted: '#5d6d82',
    accent: '#42688a',
    dots: ['#e6ecf3', '#c8d9ea', '#9ab9d6', '#6e97bd', '#42688a'],
    snake: '#c49547',
    snakeHead: '#b58434',
    eye: '#fcfdff',
    dotTrack: '#e3eaf2',
  },
}

function generateSvg(calendar, theme, mode) {
  const weeks = calendar.weeks
  const cols = weeks.length
  const rows = 7
  const cell = 11
  const gap = 4
  const step = cell + gap
  const padX = 24
  const padY = 26
  const gridW = cols * cell + (cols - 1) * gap
  const gridH = rows * cell + (rows - 1) * gap
  const width = padX * 2 + gridW
  const height = padY + gridH + 40

  const grid = []
  const activeCells = []
  for (let c = 0; c < cols; c++) {
    const days = weeks[c].contributionDays || []
    for (let r = 0; r < days.length && r < rows; r++) {
      const level = LEVEL_MAP[days[r].contributionLevel] ?? 0
      grid.push({ col: c, row: r, level, count: days[r].contributionCount, date: days[r].date })
      if (level > 0) activeCells.push({ col: c, row: r, level })
    }
  }

  const route = buildSnakeRoute(cols, rows, activeCells)
  const durationSec = Math.max(10, Math.min(24, Number((route.length * 0.16).toFixed(1))))
  const eatTime = new Map()
  route.forEach(([c, r], idx) => {
    const k = `${c},${r}`
    if (!eatTime.has(k)) eatTime.set(k, idx)
  })

  // CSS keyframes for each active cell being eaten and gently resetting on loop
  const cellCss = []
  const cellRects = grid.map((d) => {
    const x = padX + d.col * step
    const y = padY + d.row * step
    if (d.level === 0) {
      return `    <rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="3.2" fill="${theme.dots[0]}"/>`
    }
    const key = `${d.col},${d.row}`
    const eatIdx = eatTime.get(key)
    const baseFill = theme.dots[d.level]
    if (eatIdx === undefined) {
      return `    <rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="3.2" fill="${baseFill}"/>`
    }
    const pct = (eatIdx / Math.max(route.length - 1, 1)) * 90
    const cls = `c-${mode}-${d.col}-${d.row}`
    const pBefore = Math.max(0, pct - 0.5).toFixed(2)
    const pEat = Math.min(92, pct + 0.3).toFixed(2)
    cellCss.push(
      `@keyframes k-${cls}{0%,${pBefore}%{fill:${baseFill};}${pEat}%,95%{fill:${theme.dots[0]};}100%{fill:${baseFill};}}` +
        `.${cls}{animation:k-${cls} ${durationSec}s linear infinite;}`
    )
    return `    <rect class="${cls}" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="3.2" fill="${baseFill}"/>`
  })

  // Build snake segment keyframes (5 smooth rounded segments)
  const snakeLen = 5
  const snakeCss = []
  const snakeEls = []
  const sampleIndices = []
  const maxSamples = 64
  const stride = Math.max(1, Math.floor((route.length - 1) / maxSamples))
  for (let i = 0; i < route.length; i += stride) sampleIndices.push(i)
  if (sampleIndices[sampleIndices.length - 1] !== route.length - 1) {
    sampleIndices.push(route.length - 1)
  }

  for (let s = snakeLen - 1; s >= 0; s--) {
    const isHead = s === 0
    const size = isHead ? cell + 1 : Math.max(7, cell - s * 1.1)
    const offset = (cell - size) / 2
    const opacity = isHead ? 1 : Number((0.92 - s * 0.14).toFixed(2))
    const frames = sampleIndices
      .map((idx) => {
        const ptIdx = Math.max(0, idx - s)
        const [c, r] = route[ptIdx]
        const tx = padX + c * step + offset
        const ty = padY + r * step + offset
        const pct = ((idx / Math.max(route.length - 1, 1)) * 90).toFixed(2)
        return `${pct}%{transform:translate(${tx.toFixed(1)}px,${ty.toFixed(1)}px);opacity:${idx >= s ? opacity : 0.0};}`
      })
      .join('')
    const [sc, sr] = route[0]
    const lastTx = padX + sc * step + offset
    const lastTy = padY + sr * step + offset
    const kfName = `snk-${mode}-${s}`
    snakeCss.push(
      `@keyframes ${kfName}{${frames}96%{opacity:0;transform:translate(${(
        padX +
        route[route.length - 1][0] * step +
        offset
      ).toFixed(1)}px,${(padY + route[route.length - 1][1] * step + offset).toFixed(1)}px);}97%{opacity:0;transform:translate(${lastTx.toFixed(
        1
      )}px,${lastTy.toFixed(1)}px);}100%{opacity:${isHead ? 1 : 0};transform:translate(${lastTx.toFixed(
        1
      )}px,${lastTy.toFixed(1)}px);}}` +
        `.${kfName}{animation:${kfName} ${durationSec}s linear infinite;}`
    )
    if (isHead) {
      snakeEls.push(
        `    <g class="${kfName}" style="transform:translate(${lastTx.toFixed(1)}px,${lastTy.toFixed(1)}px)">
      <rect width="${size}" height="${size}" rx="4.2" fill="${theme.snakeHead}"/>
      <circle cx="${(size * 0.68).toFixed(1)}" cy="${(size * 0.34).toFixed(1)}" r="1.25" fill="${theme.eye}"/>
      <circle cx="${(size * 0.68).toFixed(1)}" cy="${(size * 0.68).toFixed(1)}" r="1.25" fill="${theme.eye}"/>
    </g>`
      )
    } else {
      snakeEls.push(
        `    <rect class="${kfName}" width="${size.toFixed(1)}" height="${size.toFixed(1)}" rx="${(
          size * 0.36
        ).toFixed(1)}" fill="${theme.snake}" opacity="${opacity}" style="transform:translate(${lastTx.toFixed(
          1
        )}px,${lastTy.toFixed(1)}px)"/>`
      )
    }
  }

  // Bottom legend & eaten progress dots
  const legendY = height - 18
  const totalContrib = calendar.totalContributions ?? activeCells.length
  const orderedActive = [...activeCells].sort((a, b) => (eatTime.get(`${a.col},${a.row}`) ?? 0) - (eatTime.get(`${b.col},${b.row}`) ?? 0))
  const barW = Math.min(260, gridW - 260)
  const barX = width - padX - barW
  const barEls = []
  if (orderedActive.length > 0 && barW > 40) {
    const segW = barW / orderedActive.length
    orderedActive.forEach((cellInfo, i) => {
      const eatIdx = eatTime.get(`${cellInfo.col},${cellInfo.row}`) ?? 0
      const pct = (eatIdx / Math.max(route.length - 1, 1)) * 90
      const cls = `b-${mode}-${i}`
      const col = theme.dots[cellInfo.level]
      const pBefore = Math.max(0, pct - 0.5).toFixed(2)
      const pShow = Math.min(92, pct + 0.4).toFixed(2)
      cellCss.push(
        `@keyframes k-${cls}{0%,${pBefore}%{fill:${theme.dotTrack};}${pShow}%,95%{fill:${col};}100%{fill:${theme.dotTrack};}}` +
          `.${cls}{animation:k-${cls} ${durationSec}s linear infinite;}`
      )
      barEls.push(
        `      <rect class="${cls}" x="${(barX + i * segW).toFixed(2)}" y="${legendY - 7}" width="${Math.max(
          segW - 1.5,
          2
        ).toFixed(2)}" height="6" rx="3" fill="${theme.dotTrack}"/>`
      )
    })
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Helvetica,Arial,sans-serif">
  <style>
${cellCss.join('\n')}
${snakeCss.join('\n')}
  </style>
  <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="22" fill="${theme.bg}" stroke="${theme.border}" stroke-width="1"/>
  <rect x="9" y="9" width="${width - 18}" height="${height - 18}" rx="16" fill="none" stroke="${theme.stitch}" stroke-width="1.2" stroke-dasharray="4 5" stroke-linecap="round"/>
  <g>
${cellRects.join('\n')}
  </g>
  <g>
${snakeEls.join('\n')}
  </g>
  <text x="${padX}" y="${legendY}" font-size="11.5" font-weight="500" fill="${theme.muted}">${totalContrib.toLocaleString('en-US')} contributions in the last year</text>
  <g>
${barEls.join('\n')}
  </g>
</svg>
`
}

const calendar = await fetchCalendar()
mkdirSync(OUT_DIR, { recursive: true })
writeFileSync(`${OUT_DIR}/github-snake.svg`, generateSvg(calendar, THEMES.light, 'light'))
writeFileSync(`${OUT_DIR}/github-snake-dark.svg`, generateSvg(calendar, THEMES.dark, 'dark'))
console.log(
  `Generated light & dark calm-blue snake SVGs in ${OUT_DIR}/ (${calendar.totalContributions} contributions)`
)
