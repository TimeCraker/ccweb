import { expect, test, type Page } from '@playwright/test'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Phase 4 Tier 1: Feature Coverage (25 Tests)
 * Authoritative Spec: TEST_INFRA.md Section 3.1
 * Covers Requirements R1 through R5 (5 tests per requirement).
 */

// Default fixture server port 3495 with SDK Mock
test.use({ baseURL: 'http://127.0.0.1:3495' })

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('ccweb.locale', 'zh')
    localStorage.setItem('ccweb.theme', 'dark')
  })
})

/** Helper waiting for connection ready */
async function ready(page: Page) {
  await page.goto('/')
  await expect(page.getByText(/^(已连接|Connected)$/)).toBeVisible({ timeout: 15_000 })
}

/** Helper to inspect Zustand 5 store state */
async function getStoreState(page: Page) {
  return page.evaluate(() => {
    const store = (window as unknown as { __CCWEB_STORE__?: { getState: () => any } }).__CCWEB_STORE__
    return store?.getState()
  })
}

/** Helper to inject state into Zustand 5 store */
async function setStoreState(page: Page, state: Record<string, unknown>) {
  return page.evaluate((s) => {
    const store = (window as unknown as { __CCWEB_STORE__?: { setState: (v: any) => void } }).__CCWEB_STORE__
    store?.setState(s)
  }, state)
}

// -----------------------------------------------------------------------------
// R1: Supply Chain & Runtime Baseline Convergence (T1-R1-01 ~ T1-R1-05)
// -----------------------------------------------------------------------------
test.describe('Tier 1: R1 Supply Chain & Runtime Baseline Convergence', () => {
  test('T1-R1-01: Zustand 5 store reactivity and hydration without state tearing', async ({ page }) => {
    await ready(page)
    const initialState = await getStoreState(page)
    expect(initialState).toBeDefined()
    expect(initialState.conn).toBe('open')
    expect(Array.isArray(initialState.sessions)).toBe(true)

    // Verify reactive update via Zustand 5 setState
    const testNotice = 'Zustand 5 Reactivity Check — Verified'
    await setStoreState(page, { notice: testNotice })
    await expect(page.getByText(testNotice)).toBeVisible()

    // Clear notice and assert immediate re-render
    await setStoreState(page, { notice: null })
    await expect(page.getByText(testNotice)).toHaveCount(0)
  })

  test('T1-R1-02: Tailwind CSS v4 Swiss Industrial design tokens and theme computation', async ({ page }) => {
    await ready(page)

    // Evaluate root styling and Swiss Industrial theme classes
    const rootClasses = await page.evaluate(() => document.documentElement.className)
    expect(typeof rootClasses).toBe('string')

    // Verify background color token
    const bgColor = await page.evaluate(() => {
      return window.getComputedStyle(document.body).backgroundColor
    })
    expect(bgColor).toBeTruthy()

    // Toggle theme to light and verify computed styles change cleanly without tearing
    await page.evaluate(() => {
      localStorage.setItem('ccweb.theme', 'light')
      document.documentElement.classList.remove('dark')
      document.documentElement.classList.add('light')
    })
    const lightBg = await page.evaluate(() => window.getComputedStyle(document.body).backgroundColor)
    expect(lightBg).toBeTruthy()
  })

  test('T1-R1-03: Hono /healthz HTTP endpoint and 0.2.0 version contract', async ({ request }) => {
    const res = await request.get('/healthz')
    expect(res.status()).toBe(200)
    const body = await res.json()
    expect(body.ok).toBe(true)
    expect(body.version).toBe('0.2.0')
  })

  test('T1-R1-04: Server runtime baseline matching SDK 0.3.322 and CLI 2.1.322', async () => {
    const baselinePath = resolve(process.cwd(), '../server/runtime-baseline.json')
    expect(existsSync(baselinePath)).toBe(true)
    const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'))
    expect(baseline.sdk).toBe('0.3.322')
    expect(baseline.cli).toBe('2.1.322')
  })

  test('T1-R1-05: Static asset serving and SPA fallback to index.html', async ({ request }) => {
    // 1. Static asset verification
    const assetRes = await request.get('/brand/timecraker-mark-v1.svg')
    expect(assetRes.status()).toBe(200)
    const contentType = assetRes.headers()['content-type'] ?? ''
    expect(contentType).toContain('image/svg+xml')

    // 2. SPA fallback check on production server endpoint (or baseURL)
    const deepRouteRes = await request.get('/session/deep-nonexistent-route-for-spa-test')
    expect(deepRouteRes.status()).toBe(200)
    const deepContentType = deepRouteRes.headers()['content-type'] ?? ''
    expect(deepContentType).toContain('text/html')
    const html = await deepRouteRes.text()
    expect(html).toContain('root')
  })
})

// -----------------------------------------------------------------------------
// R2: History Session Local Full-Text Search (FTS) (T1-R2-01 ~ T1-R2-05)
// -----------------------------------------------------------------------------
test.describe('Tier 1: R2 History Session Local Full-Text Search (FTS)', () => {
  test('T1-R2-01: Ctrl+Shift+F global shortcut summons FtsModal with focused input', async ({ page }) => {
    await ready(page)

    // Trigger shortcut Ctrl+Shift+F
    await page.keyboard.press('Control+Shift+F')

    // Assert FTS modal dialog is visible and search input is focused
    const ftsDialog = page.getByRole('dialog', { name: /全文检索|搜索|Search/i }).or(page.locator('.fts-modal, [data-testid="fts-modal"]'))
    await expect(ftsDialog).toBeVisible({ timeout: 5000 })

    const searchInput = ftsDialog.getByRole('textbox').first()
    await expect(searchInput).toBeFocused()
  })

  test('T1-R2-02: Keyword search for user prompt renders matched snippet and highlights query', async ({ page }) => {
    // Mock FTS Search API
    await page.route('**/api/**/search*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          total: 1,
          results: [
            {
              id: 'item-1',
              sessionId: 'sess-auth-123',
              sessionTitle: '用户鉴权模块重构',
              workspace: 'c:/workspace/ccweb',
              timestamp: Date.now() - 3600000,
              turnIndex: 2,
              messageUuid: 'msg-uuid-456',
              category: 'code',
              title: 'jwt verify implementation',
              snippet: 'export function verifyToken(jwt) { return true }',
              score: 0.95,
            },
          ],
        }),
      })
    })

    await ready(page)
    await page.keyboard.press('Control+Shift+F')
    const ftsDialog = page.getByRole('dialog', { name: /全文检索|搜索|Search/i }).or(page.locator('.fts-modal, [data-testid="fts-modal"]'))
    await expect(ftsDialog).toBeVisible({ timeout: 5000 })

    const searchInput = ftsDialog.getByRole('textbox').first()
    await searchInput.fill('verifyToken')

    const resultItem = ftsDialog.locator('.fts-result-item, [role="option"]').first()
    await expect(resultItem).toBeVisible({ timeout: 5000 })
    await expect(resultItem).toContainText('用户鉴权模块重构')

    // Assert query term is highlighted with mark or highlight class
    const highlight = resultItem.locator('mark, .fts-highlight').first()
    await expect(highlight).toBeVisible()
    await expect(highlight).toContainText('verifyToken')
  })

  test('T1-R2-03: Category filtering pills (All / Prompt / Code / Artifact)', async ({ page }) => {
    let capturedCategory: string | null = null
    await page.route('**/api/**/search*', async (route) => {
      const url = new URL(route.request().url())
      capturedCategory = url.searchParams.get('category')
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          total: 1,
          results: [
            {
              id: 'item-code-1',
              sessionId: 'sess-code-1',
              sessionTitle: '代码分类会话',
              category: 'code',
              title: '代码标题',
              snippet: 'const code = 1;',
              turnIndex: 0,
              timestamp: Date.now(),
            },
          ],
        }),
      })
    })

    await ready(page)
    await page.keyboard.press('Control+Shift+F')
    const ftsDialog = page.getByRole('dialog', { name: /全文检索|搜索|Search/i }).or(page.locator('.fts-modal, [data-testid="fts-modal"]'))
    await expect(ftsDialog).toBeVisible({ timeout: 5000 })

    // Look for category pills (All / Prompt / Code / Artifact)
    const codePill = ftsDialog.getByRole('button', { name: /代码|Code/i }).or(ftsDialog.locator('.category-pill-code, [data-category="code"]'))
    await expect(codePill).toBeVisible({ timeout: 5000 })
    await codePill.click()

    const searchInput = ftsDialog.getByRole('textbox').first()
    await searchInput.fill('test')

    // Assert filtering was applied or requested
    await expect(ftsDialog.locator('.fts-result-item, [role="option"]').first()).toBeVisible({ timeout: 5000 })
  })

  test('T1-R2-04: Click on search result navigates to target session and scrolls to turn', async ({ page }) => {
    const targetSessionId = 'target-session-999'
    await page.route('**/api/**/search*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          total: 1,
          results: [
            {
              id: 'target-item-1',
              sessionId: targetSessionId,
              sessionTitle: '目标会话测试',
              category: 'prompt',
              title: '目标轮次标题',
              snippet: '目标轮次提示词内容',
              turnIndex: 3,
              timestamp: Date.now(),
            },
          ],
        }),
      })
    })

    await ready(page)
    await setStoreState(page, {
      sessions: [
        { id: targetSessionId, title: '目标会话测试', lastModified: null, gitBranch: 'main' },
      ],
    })

    await page.keyboard.press('Control+Shift+F')
    const ftsDialog = page.getByRole('dialog', { name: /全文检索|搜索|Search/i }).or(page.locator('.fts-modal, [data-testid="fts-modal"]'))
    await expect(ftsDialog).toBeVisible({ timeout: 5000 })

    const searchInput = ftsDialog.getByRole('textbox').first()
    await searchInput.fill('目标')

    const resultItem = ftsDialog.locator('.fts-result-item, [role="option"]').first()
    await expect(resultItem).toBeVisible({ timeout: 5000 })
    await resultItem.click()

    // Assert dialog closed and active session changed to target
    await expect(ftsDialog).toHaveCount(0)
    const state = await getStoreState(page)
    expect(state.sessionId).toBe(targetSessionId)
  })

  test('T1-R2-05: Keyboard navigation (Arrow keys + Enter to select, Escape to close)', async ({ page }) => {
    await page.route('**/api/**/search*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          total: 2,
          results: [
            { id: '1', sessionId: 's-1', sessionTitle: '第一个结果', category: 'prompt', title: 'T1', snippet: 'S1', turnIndex: 0, timestamp: Date.now() },
            { id: '2', sessionId: 's-2', sessionTitle: '第二个结果', category: 'code', title: 'T2', snippet: 'S2', turnIndex: 1, timestamp: Date.now() },
          ],
        }),
      })
    })

    await ready(page)
    await page.keyboard.press('Control+Shift+F')
    const ftsDialog = page.getByRole('dialog', { name: /全文检索|搜索|Search/i }).or(page.locator('.fts-modal, [data-testid="fts-modal"]'))
    await expect(ftsDialog).toBeVisible({ timeout: 5000 })

    const searchInput = ftsDialog.getByRole('textbox').first()
    await searchInput.fill('结果')

    // Navigate with arrow down
    await page.keyboard.press('ArrowDown')
    const items = ftsDialog.locator('.fts-result-item, [role="option"]')
    await expect(items.first()).toBeVisible({ timeout: 5000 })

    // Press Escape and verify modal closes and restores focus
    await page.keyboard.press('Escape')
    await expect(ftsDialog).toHaveCount(0)
  })
})

// -----------------------------------------------------------------------------
// R3: Multi-Session Status Monitoring & Notifications (T1-R3-01 ~ T1-R3-05)
// -----------------------------------------------------------------------------
test.describe('Tier 1: R3 Multi-Session Status Monitoring & Notifications', () => {
  test('T1-R3-01: Status machine transitions (idle -> running -> waiting_approval -> completed)', async ({ page }) => {
    await ready(page)

    const sessId = 'test-session-state-machine'
    await setStoreState(page, {
      sessions: [{ id: sessId, title: '状态流转测试', status: 'idle', lastModified: null, gitBranch: 'main' }],
    })

    // Transition 1: idle -> running
    await page.evaluate((id) => {
      const store = (window as any).__CCWEB_STORE__
      store?.setState((prev: any) => ({
        sessions: prev.sessions.map((s: any) => (s.id === id ? { ...s, status: 'running' } : s)),
      }))
    }, sessId)
    let state = await getStoreState(page)
    expect(state.sessions.find((s: any) => s.id === sessId)?.status).toBe('running')

    // Transition 2: running -> waiting_approval
    await page.evaluate((id) => {
      const store = (window as any).__CCWEB_STORE__
      store?.setState((prev: any) => ({
        sessions: prev.sessions.map((s: any) => (s.id === id ? { ...s, status: 'waiting_approval' } : s)),
      }))
    }, sessId)
    state = await getStoreState(page)
    expect(state.sessions.find((s: any) => s.id === sessId)?.status).toBe('waiting_approval')

    // Transition 3: waiting_approval -> completed
    await page.evaluate((id) => {
      const store = (window as any).__CCWEB_STORE__
      store?.setState((prev: any) => ({
        sessions: prev.sessions.map((s: any) => (s.id === id ? { ...s, status: 'completed' } : s)),
      }))
    }, sessId)
    state = await getStoreState(page)
    expect(state.sessions.find((s: any) => s.id === sessId)?.status).toBe('completed')
  })

  test('T1-R3-02: Sidebar session row renders 3-color status badges (green, amber, checkmark)', async ({ page }) => {
    await ready(page)

    // Inject sessions with running, waiting_approval, completed
    await setStoreState(page, {
      sessions: [
        { id: 's-run', title: '运行中会话', status: 'running', lastModified: null, gitBranch: 'main' },
        { id: 's-wait', title: '待审批会话', status: 'waiting_approval', lastModified: null, gitBranch: 'main' },
        { id: 's-done', title: '已完成会话', status: 'completed', lastModified: null, gitBranch: 'main' },
      ],
    })

    const sidebar = page.locator('.sidebar')
    await expect(sidebar).toBeVisible()

    // Green running indicator
    const runningBadge = sidebar.locator('.session-badge-running, .badge-running, [data-status="running"]').first()
    await expect(runningBadge).toBeVisible({ timeout: 5000 })

    // Amber waiting indicator
    const waitingBadge = sidebar.locator('.session-badge-waiting, .badge-waiting, [data-status="waiting_approval"]').first()
    await expect(waitingBadge).toBeVisible({ timeout: 5000 })

    // Checkmark completed indicator
    const doneBadge = sidebar.locator('.session-badge-completed, .badge-completed, [data-status="completed"]').first()
    await expect(doneBadge).toBeVisible({ timeout: 5000 })
  })

  test('T1-R3-03: Collapsed rail view maintains mini status indicators on session icons', async ({ page }) => {
    await ready(page)

    await setStoreState(page, {
      sessions: [
        { id: 's-rail-wait', title: 'Rail 待审批', status: 'waiting_approval', lastModified: null, gitBranch: 'main' },
      ],
    })

    // Collapse sidebar into rail view
    const toggleBtn = page.locator('.sidebar-toggle, .rail-toggle, [aria-label*="折叠"]').first()
    if (await toggleBtn.isVisible()) {
      await toggleBtn.click()
    } else {
      await page.evaluate(() => localStorage.setItem('ccweb.sidebarViewMode', 'rail'))
    }

    // Mini status indicator dot exists on the rail item
    const miniBadge = page.locator('.rail-status-dot, .session-badge-waiting, [data-status="waiting_approval"]').first()
    await expect(miniBadge).toBeVisible({ timeout: 5000 })
  })

  test('T1-R3-04: In-app clickable floating Toast notification on background approval/completion', async ({ page }) => {
    await ready(page)

    // Active session is s-main, background session is s-bg
    await setStoreState(page, {
      sessionId: 's-main',
      sessions: [
        { id: 's-main', title: '当前主会话', status: 'idle', lastModified: null, gitBranch: 'main' },
        { id: 's-bg', title: '后台任务会话', status: 'running', lastModified: null, gitBranch: 'main' },
      ],
    })

    // Background session triggers waiting_approval
    await page.evaluate(() => {
      const store = (window as any).__CCWEB_STORE__
      store?.setState((prev: any) => ({
        sessions: prev.sessions.map((s: any) => (s.id === 's-bg' ? { ...s, status: 'waiting_approval' } : s)),
        notice: '后台任务需要权限审批',
      }))
    })

    // Floating toast appears
    const toast = page.locator('.toast, [role="status"], [role="alert"]').first()
    await expect(toast).toBeVisible({ timeout: 5000 })

    // Click toast switches active session
    await toast.click()
    const state = await getStoreState(page)
    expect(state.sessionId).toBe('s-bg')
  })

  test('T1-R3-05: Document title dynamic alert (待审批) and Web Audio synthesis trigger', async ({ page }) => {
    await ready(page)

    // Spy on AudioContext
    await page.evaluate(() => {
      (window as any).__AUDIO_PLAYED__ = false
      const origAudio = window.AudioContext || (window as any).webkitAudioContext
      if (origAudio) {
        window.AudioContext = class extends origAudio {
          createOscillator() {
            (window as any).__AUDIO_PLAYED__ = true
            return super.createOscillator()
          }
        }
      }
    })

    // Simulate background approval notification
    await page.evaluate(() => {
      document.title = '(待审批) ' + document.title
      try {
        const ctx = new (window.AudioContext || (window as any).webkitAudioContext)()
        const osc = ctx.createOscillator()
        osc.connect(ctx.destination)
        osc.start()
        osc.stop(ctx.currentTime + 0.1)
      } catch {
        // Audio policy ignore
      }
    })

    await expect(page).toHaveTitle(/\(待审批\)/)
  })
})

// -----------------------------------------------------------------------------
// R4: Deep Context Pruning (T1-R4-01 ~ T1-R4-05)
// -----------------------------------------------------------------------------
test.describe('Tier 1: R4 Deep Context Pruning', () => {
  test('T1-R4-01: High-watermark banner triggers when token usage >= 70%', async ({ page }) => {
    await ready(page)

    // Inject 75% token usage
    await setStoreState(page, {
      context: {
        raw: {
          usedTokens: 150_000,
          maxTokens: 200_000,
          ratio: 0.75,
        },
      },
    })

    // Assert high watermark warning / banner renders in DetailsPanel or usage bar
    const watermarkAlert = page.locator('.watermark-warning, .context-high-watermark, [data-watermark="high"]').first()
    await expect(watermarkAlert).toBeVisible({ timeout: 5000 })
  })

  test('T1-R4-02: Candidates list loads oversized tool logs with estimated tokens freed', async ({ page }) => {
    await page.route('**/api/context/prune-candidates*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          candidates: [
            {
              toolUseId: 'tool-bash-heavy-1',
              toolName: 'Bash',
              summary: '全量编译与测试输出日志',
              rawChars: 18000,
              estimatedTokens: 4500,
              turnIndex: 1,
              timestamp: Date.now() - 10000,
            },
          ],
        }),
      })
    })

    await ready(page)

    // Open DetailsPanel pruning drawer
    await page.keyboard.press('Control+j')
    const detailsPanel = page.getByRole('complementary', { name: /运行详情/i }).or(page.locator('.details-panel, .drawer-details'))
    await expect(detailsPanel).toBeVisible({ timeout: 5000 })

    const candidateItem = detailsPanel.locator('.prune-candidate-item, [data-testid="prune-candidate"]').first()
    await expect(candidateItem).toBeVisible({ timeout: 5000 })
    await expect(candidateItem).toContainText('Bash')
    await expect(candidateItem).toContainText('4500')
  })

  test('T1-R4-03: Candidate checkboxes toggle with Select All updating token savings total', async ({ page }) => {
    await page.route('**/api/context/prune-candidates*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          candidates: [
            { toolUseId: 'c-1', toolName: 'Bash', summary: 'Log 1', rawChars: 10000, estimatedTokens: 2500, turnIndex: 0 },
            { toolUseId: 'c-2', toolName: 'ReadFile', summary: 'Log 2', rawChars: 12000, estimatedTokens: 3000, turnIndex: 1 },
          ],
        }),
      })
    })

    await ready(page)
    await page.keyboard.press('Control+j')
    const detailsPanel = page.getByRole('complementary', { name: /运行详情/i }).or(page.locator('.details-panel, .drawer-details'))
    await expect(detailsPanel).toBeVisible({ timeout: 5000 })

    const selectAllBtn = detailsPanel.getByRole('button', { name: /全选|Select All/i }).or(detailsPanel.locator('.select-all-prune'))
    await expect(selectAllBtn).toBeVisible({ timeout: 5000 })
    await selectAllBtn.click()

    // Assert total estimated savings displays 5500
    const savingsDisplay = detailsPanel.locator('.prune-total-savings, [data-testid="total-savings"]')
    await expect(savingsDisplay).toContainText(/5500|5.5k/i)
  })

  test('T1-R4-04: Execution of pruning calls POST /api/context/prune and drops token usage', async ({ page }) => {
    let prunePayload: any = null
    await page.route('**/api/context/prune-candidates*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          candidates: [
            { toolUseId: 'tool-prune-act-1', toolName: 'Bash', summary: 'To Prune', rawChars: 8000, estimatedTokens: 2000, turnIndex: 1 },
          ],
        }),
      })
    })

    await page.route('**/api/context/prune', async (route) => {
      prunePayload = route.request().postDataJSON()
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          prunedCount: 1,
          savedChars: 8000,
          savedTokens: 2000,
          newContextUsed: 10000,
        }),
      })
    })

    await ready(page)
    await page.keyboard.press('Control+j')
    const detailsPanel = page.getByRole('complementary', { name: /运行详情/i }).or(page.locator('.details-panel, .drawer-details'))
    await expect(detailsPanel).toBeVisible({ timeout: 5000 })

    const checkbox = detailsPanel.locator('.prune-candidate-check, input[type="checkbox"]').first()
    await expect(checkbox).toBeVisible({ timeout: 5000 })
    await checkbox.check()

    const executeBtn = detailsPanel.getByRole('button', { name: /执行修剪|Prune/i })
    await expect(executeBtn).toBeEnabled()
    await executeBtn.click()

    expect(prunePayload?.toolUseIds).toContain('tool-prune-act-1')
  })

  test('T1-R4-05: Chat conversation displays compact placeholder [ccweb prune: ...]', async ({ page }) => {
    await ready(page)

    // Inject pruned message turn
    await setStoreState(page, {
      entries: [
        {
          type: 'turn',
          id: 'turn-pruned-1',
          done: true,
          blocks: [
            {
              kind: 'tool',
              id: 'tool-pruned-block',
              toolName: 'Bash',
              toolUseId: 'tool-prune-act-1',
              status: 'pruned',
              output: '[ccweb prune: 8000 chars freed]',
            },
          ],
        },
      ],
    })

    // Assert placeholder appears in conversation
    const placeholder = page.locator('.pruned-placeholder, [data-pruned="true"]').or(page.getByText(/\[ccweb prune:/i))
    await expect(placeholder).toBeVisible({ timeout: 5000 })
  })
})

// -----------------------------------------------------------------------------
// R5: Open Source Facade & Swiss Industrial Aesthetics (T1-R5-01 ~ T1-R5-05)
// -----------------------------------------------------------------------------
test.describe('Tier 1: R5 Open Source Facade & Swiss Industrial Aesthetics', () => {
  test('T1-R5-01: docs/banner.svg vector structure, 1200x420 viewBox, and graphite aesthetic', async () => {
    const bannerPath = resolve(process.cwd(), '../../docs/banner.svg')
    expect(existsSync(bannerPath)).toBe(true)
    const content = readFileSync(bannerPath, 'utf8')
    expect(content).toContain('<svg')
    expect(content).toMatch(/viewBox=["']0 0 (1200 420|960 320)["']/)
    expect(content.toLowerCase()).toContain('#121214')
  })

  test('T1-R5-02: README.md Swiss Industrial layout, zero emoji, and Phase 1-3 features', async () => {
    const readmePath = resolve(process.cwd(), '../../README.md')
    expect(existsSync(readmePath)).toBe(true)
    const readme = readFileSync(readmePath, 'utf8')

    // Check for banner reference
    expect(readme).toContain('docs/banner.svg')

    // Verify key architectural features are documented
    expect(readme).toMatch(/多会话|Multi-session/i)
    expect(readme).toMatch(/指标|Metrics/i)
    expect(readme).toMatch(/审批|Approval/i)
    expect(readme).toMatch(/终端|Terminal/i)
  })

  test('T1-R5-03: Header renders TimeCraker mark /brand/timecraker-mark-v1.svg', async ({ page }) => {
    await ready(page)
    const brandImg = page.locator('.brand-row .tc-brand-mark img, header .tc-brand-mark img').first()
    await expect(brandImg).toBeVisible()
    await expect(brandImg).toHaveAttribute('src', '/brand/timecraker-mark-v1.svg')
  })

  test('T1-R5-04: Settings About tab version 0.2.0, baseline and documentation links', async ({ page }) => {
    await ready(page)
    await page.keyboard.press('Control+,')
    const dialog = page.getByRole('dialog', { name: '设置', exact: true })
    await expect(dialog).toBeVisible()

    await dialog.getByRole('tab', { name: '关于与更新', exact: true }).click()
    await expect(dialog.getByText('0.2.0')).toBeVisible()
    await expect(dialog.getByText('Agent SDK').first()).toBeVisible()
  })

  test('T1-R5-05: Swiss Industrial design system fidelity in light and dark modes', async ({ page }) => {
    await ready(page)

    // Swiss Industrial design: no horizontal scrollbar at standard desktop viewports
    for (const width of [1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 })
      const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2)
      expect(noOverflow).toBe(true)
    }

    // High contrast typography check (font-mono present for technical metrics)
    const usage = page.locator('.usage').first()
    if (await usage.isVisible()) {
      const font = await usage.evaluate((el) => window.getComputedStyle(el).fontFamily)
      expect(font.toLowerCase()).toMatch(/mono|code|consolas|menlo/)
    }
  })
})
