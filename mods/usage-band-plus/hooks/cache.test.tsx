import { expect, test } from 'claude-code/testing'

const NOW = 10_000_000
const BAND = {
  plugin: 'usage-band-plus',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 20,
    bodyColumns: 120,
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

const seed = (cacheAgoMs: number | null) => ({
  snapshot: {
    contextPercent: 6,
    contextTokens: 59_000,
    contextWindow: 1_000_000,
    limits: [
      { kind: 'five_hour', percentUsed: 20, resetsAt: new Date(NOW + (3 * 60 + 54) * 60_000).toISOString() },
      { kind: 'seven_day', percentUsed: 51, resetsAt: new Date(NOW + (2 * 24 + 16) * 3_600_000).toISOString() },
    ],
  },
  cacheAt: cacheAgoMs === null ? null : NOW - cacheAgoMs,
  cacheTtl: '1h',
  logoGen: 7,
})

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const setup = (on: (...args: any[]) => unknown, cacheAgoMs: number | null) => {
  const values: Record<string, unknown> = seed(cacheAgoMs)
  on('clock.now', () => ({ value: NOW }))
  on('state.get', (_: unknown, e: { key: string }, next: (e: unknown) => unknown) => {
    const key = e.key
    return key in values ? { value: { value: values[key], version: 1 } } : next(e)
  })
}

// 칸 하나의 내용이 왼쪽·오른쪽 여백이 같은지: 마지막 칸(Cache)을 잘라 본다.
const lastCell = (line: string): string => {
  const parts = line.split('│')
  return parts[parts.length - 2] ?? ''
}

const balanced = (cell: string): boolean => {
  const left = cell.length - cell.trimStart().length
  const right = cell.length - cell.trimEnd().length
  return left === right
}

test('Cache 칸: 남은 시간과 배터리가 칸 가운데에 그려진다', async ($, on) => {
  setup(on, (7 * 60 + 50) * 1000)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })

  const title = (await ui.find({ type: 'Text', text: /Cache/ }))?.text ?? ''
  const time = (await ui.find({ type: 'Text', text: /^\s*52m 10s\s*$/ }))?.text ?? ''

  expect(lastCell(title)).toBe('   Cache   ')
  expect(time).toBe('  52m 10s  ')
  expect(balanced(time)).toBe(true)

  // 배터리는 따로 도는 그림 칸(battery-<세대>)이다. 87% -> 위 칸 6단계(▆), 아래 칸 꽉 참(▀ 두 색).
  const battery = JSON.stringify(await ui.drawn({ in: 'battery-7' }))
  expect(battery.includes('▆▆▆')).toBe(true)
  expect(battery.includes('▀▀▀')).toBe(true)
  expect(battery.split('▐').length - 1).toBe(2)
  await ui.unmount()
})

test('Cache 칸: 1시간이 지나면 Expired, 응답 전에는 –', async ($, on) => {
  setup(on, 61 * 60 * 1000)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const time = (await ui.find({ type: 'Text', text: /^\s*Expired\s*$/ }))?.text ?? ''
  expect(time).toBe('  Expired  ')
  await ui.unmount()
})

test('Context, 5-hour, Weekly 칸은 폭 12로 같고 Resets 글자가 없다', async ($, on) => {
  setup(on, (7 * 60 + 50) * 1000)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const lines = (await ui.findAll({ type: 'Text' }))
    .map(f => f.text ?? '')
    .filter(t => t.split('│').length > 3)
  const title = lines.find(t => t.includes('Context')) ?? ''
  const subs = lines.find(t => t.includes('3h 54m')) ?? ''

  expect(title.split('│').slice(2, 5)).toEqual(['  Context   ', '   5-hour   ', '   Weekly   '])
  expect(subs.split('│').slice(0, 3)).toEqual(['  59k / 1M  ', '   3h 54m   ', '   2d 16h   '])
  expect(subs.includes('Resets')).toBe(false)
  await ui.unmount()
})

test('로고 칸 이름은 세대 번호를 따라 바뀐다 (내려간 로고가 다시 만들어지도록)', async ($, on) => {
  setup(on, 0)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const logo = await ui.find({ type: 'Client' })
  expect(logo?.key).toBe('logo-7')
  await ui.unmount()
})

test('로고는 칸마다 색을 따로 칠한다 (색 물결)', async ($, on) => {
  setup(on, 0)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const tree = JSON.stringify(await ui.drawn({ in: 'logo-7' }))
  const colors: string[] = tree.match(/#[0-9a-f]{6}/g) ?? []

  expect(colors.length).toBe(29)
  expect(colors.includes('#d97757')).toBe(true)
  await ui.unmount()
})

test('좁은 화면: 막대·로고 없이 2열 표, 칸마다 약어 한 줄(31칸)로 줄여 그린다', async ($, on) => {
  setup(on, (7 * 60 + 50) * 1000)
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns: 35 }, surface: 'terminal' })
  const lines = (await ui.findAll({ type: 'Text' })).map(f => f.text ?? '')
  const table = lines.filter(t => /^[│┌├└]/.test(t) && t.length > 1)

  expect(table.every(t => t.length === 31)).toBe(true)
  expect(table).toEqual([
    '┌──────────────┬──────────────┐',
    '│Cx   6% 59k/1M│5h  20%  3h54m│',
    '│Wk  51%  2d16h│Ca  87%  52:10│',
    '└──────────────┴──────────────┘',
  ])
  expect(await ui.find({ type: 'Client' })).toBe(undefined)
  expect(lines.some(t => t.includes('█'))).toBe(false)
  await ui.unmount()
})

test('더 좁은 화면: 왼쪽에 사용량을 한 줄씩 쌓고 오른쪽에 Cache를 세로로 둔다(24칸)', async ($, on) => {
  setup(on, (7 * 60 + 50) * 1000)
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns: 30 }, surface: 'terminal' })
  const lines = (await ui.findAll({ type: 'Text' })).map(f => f.text ?? '')
  const table = lines.filter(t => /^[│┌├└]/.test(t) && t.length > 1)

  expect(table.every(t => t.length === 24)).toBe(true)
  expect(table).toEqual([
    '┌──────────────┬───────┐',
    '│Cx   6% 59k/1M│ Cache │',
    '│5h  20%  3h54m│  87%  │',
    '│Wk  51%  2d16h│ 52:10 │',
    '└──────────────┴───────┘',
  ])
  await ui.unmount()
})

test('중간 폭 화면: 시간 단위를 띄어 쓴 넓은 2열 표(39칸)로 그린다', async ($, on) => {
  setup(on, (7 * 60 + 50) * 1000)
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns: 48 }, surface: 'terminal' })
  const lines = (await ui.findAll({ type: 'Text' })).map(f => f.text ?? '')
  const table = lines.filter(t => /^[│┌├└]/.test(t) && t.length > 1)

  expect(table.every(t => t.length === 39)).toBe(true)
  expect(table).toEqual([
    '┌──────────────────┬──────────────────┐',
    '│ Cx   6% 59k / 1M │ 5h  20%   3h 54m │',
    '│ Wk  51%   2d 16h │ Ca  87%  52m 10s │',
    '└──────────────────┴──────────────────┘',
  ])
  await ui.unmount()
})

test('퍼센트 색: 사용량은 50 미만 초록·80 미만 주황·그 이상 빨강, Cache 이름은 진보라', async ($, on) => {
  setup(on, (35 * 60) * 1000)
  for (const bodyColumns of [120, 48]) {
    const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns }, surface: 'terminal' })
    const nodes = await ui.findAll({ type: 'Text' })
    const colorOf = (text: string) => nodes.find(f => (f.text ?? '').trim() === text)?.props?.color
    expect(colorOf('6%')).toBe('#98C379')
    expect(colorOf('20%')).toBe('#98C379')
    expect(colorOf('51%')).toBe('#F08C3A')
    // Cache 퍼센트(남은 42%)는 2열 표에만 글자로 나온다: 20 초과~50이라 주황.
    if (bodyColumns === 48) expect(colorOf('42%')).toBe('#F08C3A')
    expect(colorOf(bodyColumns === 120 ? 'Cache' : 'Ca')).toBe('#8E5CE6')
    await ui.unmount()
  }
})

test('데스크톱 앱: 창 폭과 상관없이 39칸 2열 표를 고정폭 Box에 그린다', async ($, on) => {
  setup(on, (7 * 60 + 50) * 1000)
  for (const bodyColumns of [120, 30]) {
    const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns }, surface: 'desktop' })
    const lines = (await ui.findAll({ type: 'Text' })).map(f => f.text ?? '')
    const table = lines.filter(t => /^[│┌├└]/.test(t) && t.length > 1)
    expect(table).toEqual([
      '┌──────────────────┬──────────────────┐',
      '│ Cx   6% 59k / 1M │ 5h  20%   3h 54m │',
      '│ Wk  51%   2d 16h │ Ca  87%  52m 10s │',
      '└──────────────────┴──────────────────┘',
    ])
    const boxes = await ui.findAll({ type: 'Box' })
    expect(boxes.some(b => b.props?.mono === true)).toBe(true)
    await ui.unmount()
  }
})
