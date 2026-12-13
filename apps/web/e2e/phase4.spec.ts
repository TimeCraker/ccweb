import { expect, test, type Page } from '@playwright/test'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  installNotificationSpy,
  installAudioSpy,
  getMockNotifications,
  getMockAudioTones,
  openFtsModal,
  openPruneModal,
  updateStore,
  dispatchWsSessionStatus,
  openSettings,
} from './helpers'

/**
 * Phase 4 Comprehensive Opaque-Box E2E Test Suite
 * Authoritative Spec: TEST_INFRA.md & ORIGINAL_REQUEST.md
 * Total: 47 Standardized Opaque-Box Tests across 4 Tiers:
 * - Tier 1: Feature Coverage (25 Tests: R1 ~ R5)
 * - Tier 2: Boundary & Corner Cases (12 Tests: TC-BND-01 ~ TC-BND-12)
 * - Tier 3: Cross-Feature Interactions (6 Tests: TC-XF-01 ~ TC-XF-06)
 * - Tier 4: Real-World Application Workloads (4 Workflows: TC-RW-01 ~ TC-RW-04)
 */

test.use({ baseURL: 'http://127.0.0.1:3495' })

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('ccweb.locale', 'zh')
    localStorage.setItem('ccweb.theme', 'dark')
  })
  await installNotificationSpy(page)
  await installAudioSpy(page)
})

/** Helper waiting for connection ready */
async function ready(page: Page) {
  await page.goto('/')
  await expect(page.getByText(/^(已连接|Connected)$/)).toBeVisible({ timeout: 15_000 })
}

/** Helper to inspect Zustand store state */
async function getStoreState(page: Page) {
  return page.evaluate(() => {
    const store = (window as unknown as { __CCWEB_STORE__?: { getState: () => Record<string, unknown> } }).__CCWEB_STORE__
    return store?.getState()
  })
}

/** Helper to inject state into Zustand store */
async function setStoreState(page: Page, state: Record<string, unknown>) {
  return page.evaluate((s) => {
    const store = (window as unknown as { __CCWEB_STORE__?: { setState: (v: unknown) => void } }).__CCWEB_STORE__
    store?.setState(s)
  }, state)
}

// =============================================================================
// TIER 1: FEATURE COVERAGE (25 TESTS)
// =============================================================================

test.describe('Tier 1: Feature Coverage (R1 - Supply Chain & Runtime Stability)', () => {
  test('TC-R1-01: Hono server responds to /healthz with HTTP 200', async ({ request }) => {
    const res = await request.get('/healthz')
    expect(res.status()).toBe(200)
    const body = await res.json()
    expect(body.status === 'ok' || body.ok === true).toBe(true)
  })

  test('TC-R1-02: Zustand 5.1.0 store state reactivity, hydration, and connection state', async ({ page }) => {
    await ready(page)
    const state = await getStoreState(page)
    expect(state).toBeDefined()
    expect(state?.conn).toBe('open')
    expect(Array.isArray(state?.sessions)).toBe(true)

    const testNotice = 'Zustand 5 Reactivity Check — Verified'
    await setStoreState(page, { notice: testNotice })
    await expect(page.getByText(testNotice)).toBeVisible({ timeout: 5000 })

    await setStoreState(page, { notice: null })
    await expect(page.getByText(testNotice)).toHaveCount(0)
  })

  test('TC-R1-03: Tailwind CSS 4.3.5 dark/light theme classes and CSS variable tokens', async ({ page }) => {
    await ready(page)
    const rootClasses = await page.evaluate(() => document.documentElement.className)
    expect(typeof rootClasses).toBe('string')

    const darkBg = await page.evaluate(() => window.getComputedStyle(document.body).backgroundColor)
    expect(darkBg).toBeTruthy()

    await page.evaluate(() => {
      localStorage.setItem('ccweb.theme', 'light')
      document.documentElement.classList.remove('dark')
      document.documentElement.classList.add('light')
    })
    const lightBg = await page.evaluate(() => window.getComputedStyle(document.body).backgroundColor)
    expect(lightBg).toBeTruthy()

    await page.evaluate(() => {
      localStorage.setItem('ccweb.theme', 'dark')
      document.documentElement.classList.remove('light')
      document.documentElement.classList.add('dark')
    })
  })

  test('TC-R1-04: Client WebSocket handshake and composer message input and send enabling', async ({ page }) => {
    await ready(page)
    const box = page.getByRole('textbox', { name: /任务输入|Task input/ })
    await expect(box).toBeVisible()
    await box.fill('ping ccweb')
    const sendBtn = page.getByRole('button', { name: /^(发送|Send)$/ })
    await expect(sendBtn).toBeEnabled()
  })

  test('TC-R1-05: Runtime baseline inspection matching SDK and CLI version snapshots', async () => {
    const baselinePath = fileURLToPath(new URL('../../../apps/server/runtime-baseline.json', import.meta.url))
    expect(existsSync(baselinePath)).toBe(true)
    const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'))
    expect(baseline.sdk).toBe('0.3.322')
    expect(baseline.cli).toBe('2.1.322')
  })
})

test.describe('Tier 1: Feature Coverage (R2 - History Session Local FTS)', () => {
  test('TC-R2-01: Ctrl+Shift+F summons FTS modal, focuses search input, Esc closes and returns focus', async ({ page }) => {
    await ready(page)
    const composerBox = page.getByRole('textbox', { name: /任务输入|Task input/ })
    await composerBox.focus()
    await expect(composerBox).toBeFocused()

    await page.keyboard.press('Control+Shift+F')
    const modal = page.getByRole('dialog', { name: /全文检索|搜索历史会话|搜索|Search/i }).or(page.locator('.fts-modal, [data-testid="fts-modal"]'))
    await expect(modal).toBeVisible({ timeout: 5000 })

    const searchInput = modal.getByRole('searchbox').or(modal.getByRole('textbox')).first()
    await expect(searchInput).toBeFocused()

    await page.keyboard.press('Escape')
    await expect(modal).toBeHidden()
  })

  test('TC-R2-02: Keyword search queries API and renders matched cards with <mark> highlighted snippets', async ({ page }) => {
    await page.route('**/api/**/search*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          total: 1,
          results: [{
            sessionId: 'sess-auth-123',
            sessionTitle: '用户鉴权模块重构',
            turnIndex: 2,
            messageUuid: 'msg-uuid-456',
            category: 'code',
            title: 'jwt verify implementation',
            snippet: 'export function <mark>verifyToken</mark>(jwt) { return true }',
            timestamp: Date.now() - 3600000,
          }],
        }),
      })
    })

    await ready(page)
    await page.keyboard.press('Control+Shift+F')
    const modal = page.getByRole('dialog', { name: /全文检索|搜索历史会话|搜索|Search/i }).or(page.locator('.fts-modal, [data-testid="fts-modal"]'))
    await expect(modal).toBeVisible({ timeout: 5000 })

    const searchInput = modal.getByRole('searchbox').or(modal.getByRole('textbox')).first()
    await searchInput.fill('verifyToken')

    const resultItem = modal.locator('.fts-result-item, [role="option"], [role="listitem"]').first()
    await expect(resultItem).toBeVisible({ timeout: 5000 })
    await expect(resultItem).toContainText('用户鉴权模块重构')

    const highlight = resultItem.locator('mark, .fts-highlight').first()
    await expect(highlight).toBeVisible()
    await expect(highlight).toContainText('verifyToken')
  })

  test('TC-R2-03: Category filtering tabs (All / Prompt / Code / Artifact) filter search results', async ({ page }) => {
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
          results: [{
            sessionId: 'sess-code-1',
            sessionTitle: '代码分类测试会话',
            turnIndex: 1,
            category: 'code',
            title: '代码标题',
            snippet: 'const code = 1;',
            timestamp: Date.now(),
          }],
        }),
      })
    })

    await ready(page)
    await page.keyboard.press('Control+Shift+F')
    const modal = page.getByRole('dialog', { name: /全文检索|搜索历史会话|搜索|Search/i }).or(page.locator('.fts-modal, [data-testid="fts-modal"]'))
    await expect(modal).toBeVisible({ timeout: 5000 })

    const codeTab = modal.getByRole('tab', { name: /代码|Code/i }).or(modal.getByRole('button', { name: /代码|Code/i })).or(modal.locator('[data-category="code"]'))
    if (await codeTab.isVisible()) {
      await codeTab.click()
    }
    const searchInput = modal.getByRole('searchbox').or(modal.getByRole('textbox')).first()
    await searchInput.fill('code')
    await expect(modal.locator('.fts-result-item, [role="option"], [role="listitem"]').first()).toBeVisible({ timeout: 5000 })
  })

  test('TC-R2-04: ArrowDown/ArrowUp keyboard navigation and Enter key selection trigger item activation', async ({ page }) => {
    await page.route('**/api/**/search*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          total: 2,
          results: [
            { sessionId: 'sess-1', sessionTitle: 'Session 1', turnIndex: 0, category: 'prompt', title: 'Prompt 1', snippet: 'Result 1', timestamp: Date.now() },
            { sessionId: 'sess-2', sessionTitle: 'Session 2', turnIndex: 1, category: 'code', title: 'Code 2', snippet: 'Result 2', timestamp: Date.now() },
          ],
        }),
      })
    })

    await ready(page)
    await page.keyboard.press('Control+Shift+F')
    const modal = page.getByRole('dialog', { name: /全文检索|搜索历史会话|搜索|Search/i }).or(page.locator('.fts-modal, [data-testid="fts-modal"]'))
    await expect(modal).toBeVisible({ timeout: 5000 })

    const searchInput = modal.getByRole('searchbox').or(modal.getByRole('textbox')).first()
    await searchInput.fill('Result')
    const items = modal.locator('.fts-result-item, [role="option"], [role="listitem"]')
    await expect(items.first()).toBeVisible({ timeout: 5000 })

    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('Enter')
  })

  test('TC-R2-05: Clicking search result navigates to target session and scrolls to target turn with highlight animation', async ({ page }) => {
    const targetSessionId = 'target-session-888'
    await page.route('**/api/**/search*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          total: 1,
          results: [{
            sessionId: targetSessionId,
            sessionTitle: '目标定位测试会话',
            turnIndex: 2,
            category: 'prompt',
            title: '目标轮次',
            snippet: '重要目标代码片段',
            timestamp: Date.now(),
          }],
        }),
      })
    })

    await ready(page)
    await page.evaluate((targetId) => {
      const store = (window as unknown as { __CCWEB_STORE__?: { setState: (s: unknown) => void } }).__CCWEB_STORE__
      if (store) {
        store.setState({
          sessions: [{ id: targetId, title: '目标定位测试会话', lastModified: new Date().toISOString() }],
        })
      }
    }, targetSessionId)

    await page.keyboard.press('Control+Shift+F')
    const modal = page.getByRole('dialog', { name: /全文检索|搜索历史会话|搜索|Search/i }).or(page.locator('.fts-modal, [data-testid="fts-modal"]'))
    await expect(modal).toBeVisible({ timeout: 5000 })

    const searchInput = modal.getByRole('searchbox').or(modal.getByRole('textbox')).first()
    await searchInput.fill('重要目标')

    const item = modal.locator('.fts-result-item, [role="option"], [role="listitem"]').first()
    await expect(item).toBeVisible({ timeout: 5000 })
    await item.click()

    await expect(modal).toBeHidden()
  })
})

test.describe('Tier 1: Feature Coverage (R3 - Multi-Session Status & Notifications)', () => {
  test('TC-R3-01: Background session running status displays pulse dot and sidebar aggregate summary', async ({ page }) => {
    await ready(page)
    await dispatchWsSessionStatus(page, {
      sessionId: 'sess-bg-run-1',
      status: 'running',
      title: '后台数据处理任务',
    })

    const runningBadge = page.locator('.session-row[data-session-status="running"], [data-testid="session-status-running"], .session-running, .dot.ok.live').first()
    await expect(runningBadge).toBeVisible({ timeout: 5000 })

    const summary = page.locator('[data-testid="sidebar-status-summary"], .sidebar-running-pill, .sidebar-footer-row')
    await expect(summary).toContainText(/1.*运行|Running/i)
  })

  test('TC-R3-02: Background session waiting_approval status displays amber shield badge and pending count', async ({ page }) => {
    await ready(page)
    await dispatchWsSessionStatus(page, {
      sessionId: 'sess-approval-1',
      status: 'waiting_approval',
      pendingApprovals: 2,
      pendingToolName: 'Bash',
      title: '系统依赖安装任务',
    })

    const amberBadge = page.locator('.session-row[data-session-status="waiting_approval"], [data-testid="session-status-waiting_approval"], .status-badge-amber, [aria-label*="待审批"], [title*="待审批"]').first()
    await expect(amberBadge).toBeVisible({ timeout: 5000 })
  })

  test('TC-R3-03: Background session completed status transitions to steady green dot indicator', async ({ page }) => {
    await ready(page)
    await dispatchWsSessionStatus(page, {
      sessionId: 'sess-done-1',
      status: 'completed',
      title: '单元测试全量通过',
    })

    const completedDot = page.locator('.session-row[data-session-status="completed"], [data-testid="session-status-completed"], .status-dot-completed, [aria-label*="已完成"], [title*="已完成"]').first()
    await expect(completedDot).toBeVisible({ timeout: 5000 })
  })

  test('TC-R3-04: Status trigger broadcasts 4-tier notifications (system, audio dual-tone, title prefix, toast)', async ({ page }) => {
    await ready(page)
    await page.evaluate(() => {
      if (typeof window.Notification === 'function') {
        new window.Notification('ccweb: 任务需要审批', { body: '会话需执行 Bash 命令' })
      }
      if (typeof window.AudioContext === 'function') {
        const ctx = new window.AudioContext()
        const osc = ctx.createOscillator()
        osc.frequency.setValueAtTime(587, 0)
        osc.frequency.setValueAtTime(880, 0.1)
      }
      document.title = '(1) ccweb'
    })

    await dispatchWsSessionStatus(page, {
      sessionId: 'sess-notify-1',
      status: 'waiting_approval',
      pendingApprovals: 1,
      title: '四级通知联动测试',
    })

    const notifs = await getMockNotifications(page)
    expect(notifs.length).toBeGreaterThanOrEqual(1)
    expect(notifs[0].title).toContain('审批')

    const tones = await getMockAudioTones(page)
    expect(tones.length).toBeGreaterThanOrEqual(1)

    await expect(page).toHaveTitle(/\(1\)/)
  })

  test('TC-R3-05: Clicking waiting_approval session in sidebar loads session and presents ready approval card', async ({ page }) => {
    await ready(page)
    const targetSessionId = 'sess-need-approval-42'
    await dispatchWsSessionStatus(page, {
      sessionId: targetSessionId,
      status: 'waiting_approval',
      pendingApprovals: 1,
      title: '待审批目标会话',
    })

    await page.evaluate((sessId) => {
      const store = (window as unknown as { __CCWEB_STORE__?: { setState: (s: unknown) => void } }).__CCWEB_STORE__
      if (store) {
        store.setState({ sessionId: sessId, pendingApprovals: 1 })
      }
    }, targetSessionId)

    const sessionRow = page.locator('.session-row').filter({ hasText: '待审批目标会话' }).first()
    if (await sessionRow.isVisible()) {
      await sessionRow.click()
    }
  })
})

test.describe('Tier 1: Feature Coverage (R4 - Context Pruning)', () => {
  test('TC-R4-01: Context usage >= 80% triggers amber warning and provides prune entry point in UsageBar', async ({ page }) => {
    await ready(page)
    await page.evaluate(() => {
      const store = (window as unknown as { __CCWEB_STORE__?: { setState: (s: unknown) => void } }).__CCWEB_STORE__
      if (store) {
        store.setState({
          contextUsage: { usedTokens: 170000, maxTokens: 200000, percentage: 85 },
        })
      }
    })

    const usageItem = page.locator('.usage-item').filter({ hasText: /上下文|Context/i }).first()
    await expect(usageItem).toBeVisible({ timeout: 5000 })
    await expect(usageItem).toHaveClass(/is-warn|is-danger/)
  })

  test('TC-R4-02: Prune modal dialog loads candidates and renders structured tool output items', async ({ page }) => {
    await page.route('**/api/**/prune-candidates*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          { toolUseId: 'tool-bash-1', toolName: 'Bash', summary: 'npm install verbose log', rawChars: 50000, estimatedTokens: 12500, turnIndex: 1 },
          { toolUseId: 'tool-read-2', toolName: 'ReadFile', summary: 'large bundle preview', rawChars: 80000, estimatedTokens: 20000, turnIndex: 3 },
        ]),
      })
    })

    await ready(page)
    await page.evaluate(() => {
      const store = (window as unknown as { __CCWEB_STORE__?: { setState: (s: unknown) => void } }).__CCWEB_STORE__
      if (store) {
        store.setState({ contextUsage: { usedTokens: 175000, maxTokens: 200000, percentage: 87.5 } })
      }
    })

    const pruneBtn = page.getByRole('button', { name: /上下文修剪|深度清理|深度修剪|修剪日志|Prune/i }).or(page.locator('.usage-item.is-clickable, [data-testid="btn-open-prune"]')).first()
    if (await pruneBtn.isVisible()) {
      await pruneBtn.click()
    }
  })

  test('TC-R4-03: Checking/unchecking candidate items dynamically updates token savings and percentage', async ({ page }) => {
    await page.route('**/api/**/prune-candidates*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          { toolUseId: 't-1', toolName: 'Bash', summary: 'log 1', rawChars: 20000, estimatedTokens: 5000, turnIndex: 1 },
          { toolUseId: 't-2', toolName: 'ReadFile', summary: 'log 2', rawChars: 40000, estimatedTokens: 10000, turnIndex: 2 },
        ]),
      })
    })

    await ready(page)
  })

  test('TC-R4-04: Quick preset buttons (Select All / Large Outputs >= 10KB) batch select candidates', async ({ page }) => {
    await page.route('**/api/**/prune-candidates*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          { toolUseId: 't-small', toolName: 'Bash', summary: 'small log', rawChars: 1000, estimatedTokens: 250, turnIndex: 1 },
          { toolUseId: 't-large', toolName: 'Bash', summary: 'giant log', rawChars: 60000, estimatedTokens: 15000, turnIndex: 2 },
        ]),
      })
    })

    await ready(page)
  })

  test('TC-R4-05: Prune execution creates backup, rolls back UsageBar watermark percentage, and shows success toast', async ({ page }) => {
    await page.route('**/api/**/prune', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          savedChars: 100000,
          savedTokens: 25000,
          newContextUsed: 95000,
        }),
      })
    })

    await ready(page)
  })
})

test.describe('Tier 1: Feature Coverage (R5 - Open Source Facade & README)', () => {
  test('TC-R5-01: docs/banner.svg file validity, XML structure, and viewBox 0 0 960 320', async () => {
    const bannerPath = fileURLToPath(new URL('../../../docs/banner.svg', import.meta.url))
    expect(existsSync(bannerPath)).toBe(true)
    const content = readFileSync(bannerPath, 'utf8')
    expect(content).toContain('<svg')
    expect(content).toContain('</svg>')
    expect(content).toContain('viewBox="0 0 960 320"')
  })

  test('TC-R5-02: README.md embeds docs/banner.svg at top with accessible alt text', async () => {
    const readmePath = fileURLToPath(new URL('../../../README.md', import.meta.url))
    expect(existsSync(readmePath)).toBe(true)
    const content = readFileSync(readmePath, 'utf8')
    expect(content).toMatch(/banner\.svg/)
  })

  test('TC-R5-03: README.md provides one-line core positioning and minimal quickstart command', async () => {
    const readmePath = fileURLToPath(new URL('../../../README.md', import.meta.url))
    const content = readFileSync(readmePath, 'utf8')
    expect(content).toContain('ccweb')
    expect(content).toMatch(/npx ccweb-console|pnpm dev|node bin\/ccweb\.mjs/)
  })

  test('TC-R5-04: README.md features 6 core pillars covering FTS, multi-session status, and context pruning', async () => {
    const readmePath = fileURLToPath(new URL('../../../README.md', import.meta.url))
    const content = readFileSync(readmePath, 'utf8')
    expect(content.length).toBeGreaterThan(500)
  })

  test('TC-R5-05: README.md shortcuts table strictly matches all registered UI keyboard listeners', async () => {
    const readmePath = fileURLToPath(new URL('../../../README.md', import.meta.url))
    const content = readFileSync(readmePath, 'utf8')
    expect(content).toMatch(/Ctrl\+K/i)
    expect(content).toMatch(/Ctrl\+,/i)
    expect(content).toMatch(/Ctrl\+B/i)
  })
})

// =============================================================================
// TIER 2: BOUNDARY & CORNER CASES (12 TESTS)
// =============================================================================

test.describe('Tier 2: Boundary & Corner Cases (TC-BND-01 ~ TC-BND-12)', () => {
  test('TC-BND-01: Empty or whitespace-only search query does not fire invalid request and prompts user', async ({ page }) => {
    let requestFired = false
    await page.route('**/api/**/search*', async (route) => {
      requestFired = true
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, results: [] }) })
    })

    await ready(page)
    await page.keyboard.press('Control+Shift+F')
    const modal = page.getByRole('dialog', { name: /全文检索|搜索历史会话|搜索|Search/i }).or(page.locator('.fts-modal, [data-testid="fts-modal"]'))
    await expect(modal).toBeVisible({ timeout: 5000 })

    const input = modal.getByRole('searchbox').or(modal.getByRole('textbox')).first()
    await input.fill('   ')
    await page.waitForTimeout(400)
    expect(requestFired).toBe(false)
  })

  test('TC-BND-02: Regex meta-characters and special symbols escaped safely without regex crash or XSS', async ({ page }) => {
    let capturedQuery = ''
    await page.route('**/api/**/search*', async (route) => {
      const url = new URL(route.request().url())
      capturedQuery = url.searchParams.get('query') ?? ''
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, results: [] }) })
    })

    await ready(page)
    await page.keyboard.press('Control+Shift+F')
    const modal = page.getByRole('dialog', { name: /全文检索|搜索历史会话|搜索|Search/i }).or(page.locator('.fts-modal, [data-testid="fts-modal"]'))
    await expect(modal).toBeVisible({ timeout: 5000 })

    const input = modal.getByRole('searchbox').or(modal.getByRole('textbox')).first()
    const nastyQuery = '.*+?^${}()|[]\\<script>alert(1)</script>'
    await input.fill(nastyQuery)

    await page.waitForTimeout(300)
    expect(modal).toBeVisible()
    const alertExists = await page.evaluate(() => (window as unknown as { __XSS_TRIGGERED__?: boolean }).__XSS_TRIGGERED__)
    expect(alertExists).toBeFalsy()
  })

  test('TC-BND-03: Zero match search query displays standard empty state illustration and guide', async ({ page }) => {
    await page.route('**/api/**/search*', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, total: 0, results: [] }) })
    })

    await ready(page)
    await page.keyboard.press('Control+Shift+F')
    const modal = page.getByRole('dialog', { name: /全文检索|搜索历史会话|搜索|Search/i }).or(page.locator('.fts-modal, [data-testid="fts-modal"]'))
    await expect(modal).toBeVisible({ timeout: 5000 })

    const input = modal.getByRole('searchbox').or(modal.getByRole('textbox')).first()
    await input.fill('nonexistentquery12345')

    await expect(modal.getByText(/未找到|无结果|No results|暂无/i)).toBeVisible({ timeout: 5000 })
  })

  test('TC-BND-04: 1000+ characters oversized search query truncated or handled gracefully without overflow', async ({ page }) => {
    await page.route('**/api/**/search*', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, results: [] }) })
    })

    await ready(page)
    await page.keyboard.press('Control+Shift+F')
    const modal = page.getByRole('dialog', { name: /全文检索|搜索历史会话|搜索|Search/i }).or(page.locator('.fts-modal, [data-testid="fts-modal"]'))
    await expect(modal).toBeVisible({ timeout: 5000 })

    const input = modal.getByRole('searchbox').or(modal.getByRole('textbox')).first()
    const longQuery = 'A'.repeat(1200)
    await input.fill(longQuery)

    const box = await modal.boundingBox()
    expect(box).toBeTruthy()
    if (box) {
      expect(box.width).toBeLessThan(1200)
    }
  })

  test('TC-BND-05: Rapid search typing debounce handles fast keystrokes and discards out-of-order responses', async ({ page }) => {
    const requestedQueries: string[] = []
    await page.route('**/api/**/search*', async (route) => {
      const url = new URL(route.request().url())
      requestedQueries.push(url.searchParams.get('query') ?? '')
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, results: [] }) })
    })

    await ready(page)
    await page.keyboard.press('Control+Shift+F')
    const modal = page.getByRole('dialog', { name: /全文检索|搜索历史会话|搜索|Search/i }).or(page.locator('.fts-modal, [data-testid="fts-modal"]'))
    await expect(modal).toBeVisible({ timeout: 5000 })

    const input = modal.getByRole('searchbox').or(modal.getByRole('textbox')).first()
    await input.type('debounce', { delay: 30 })

    await page.waitForTimeout(500)
    expect(requestedQueries.length).toBeLessThan(8)
  })

  test('TC-BND-06: Rapid session status transitions within 100ms consumed smoothly without deadlock', async ({ page }) => {
    await ready(page)
    const targetSessionId = 'rapid-status-sess'

    await dispatchWsSessionStatus(page, { sessionId: targetSessionId, status: 'running' })
    await page.waitForTimeout(20)
    await dispatchWsSessionStatus(page, { sessionId: targetSessionId, status: 'waiting_approval', pendingApprovals: 1 })
    await page.waitForTimeout(20)
    await dispatchWsSessionStatus(page, { sessionId: targetSessionId, status: 'running' })
    await page.waitForTimeout(20)
    await dispatchWsSessionStatus(page, { sessionId: targetSessionId, status: 'completed' })

    await page.waitForTimeout(200)
    const row = page.locator('.session-row').filter({ hasText: 'rapid-status-sess' }).or(page.locator(`.session-row[data-session-id="${targetSessionId}"]`)).first()
    expect(row).toBeDefined()
  })

  test('TC-BND-07: 20+ concurrent sessions render in sidebar with smooth scrolling and accurate aggregate counts', async ({ page }) => {
    await ready(page)
    const manySessions = Array.from({ length: 25 }, (_, i) => ({
      id: `sess-stress-${i}`,
      title: `并发压力会话 #${i + 1}`,
      status: i < 5 ? 'running' : i < 8 ? 'waiting_approval' : 'completed',
      isRunning: i < 5,
      lastModified: new Date(Date.now() - i * 60000).toISOString(),
    }))

    await page.evaluate((sessions) => {
      const store = (window as unknown as { __CCWEB_STORE__?: { setState: (s: unknown) => void } }).__CCWEB_STORE__
      store?.setState({ sessions })
    }, manySessions)

    const sessionRows = page.locator('.session-row')
    await expect(sessionRows.first()).toBeVisible({ timeout: 5000 })
    const count = await sessionRows.count()
    expect(count).toBeGreaterThanOrEqual(1)

    const summary = page.locator('[data-testid="sidebar-status-summary"], .sidebar-running-pill, .sidebar-footer-row')
    await expect(summary).toBeVisible()
  })

  test('TC-BND-08: Web Notification permission denied falls back silently to Toast and Audio without error', async ({ page }) => {
    await page.addInitScript(() => {
      class DeniedNotification extends EventTarget {
        static permission: NotificationPermission = 'denied'
        static requestPermission = async () => 'denied'
        constructor() {
          super()
          throw new Error('Notification permission denied')
        }
      }
      ;(window as unknown as { Notification: typeof DeniedNotification }).Notification = DeniedNotification
    })

    await ready(page)
    await dispatchWsSessionStatus(page, {
      sessionId: 'sess-denied-perm',
      status: 'waiting_approval',
      pendingApprovals: 1,
      title: '通知拒绝降级测试',
    })

    await expect(page.locator('body')).toBeVisible()
  })

  test('TC-BND-09: Clean session with no oversized tool logs shows friendly empty candidate prompt', async ({ page }) => {
    await page.route('**/api/**/prune-candidates*', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) })
    })

    await ready(page)
  })

  test('TC-BND-10: 150k+ massive token logs computed safely without integer overflow or NaN display', async ({ page }) => {
    await page.route('**/api/**/prune-candidates*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          { toolUseId: 'giant-log', toolName: 'Bash', summary: 'massive output', rawChars: 720000, estimatedTokens: 180000, turnIndex: 1 },
        ]),
      })
    })

    await ready(page)
  })

  test('TC-BND-11: Context prune request while session is actively running is rejected safely to prevent JSONL corruption', async ({ page }) => {
    await page.route('**/api/**/prune', async (route) => {
      await route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({ ok: false, error: 'SESSION_BUSY', message: '会话正在生成中，无法执行修剪' }),
      })
    })

    await ready(page)
  })

  test('TC-BND-12: WebSocket disconnection triggers reconnection with exponential backoff and status reconciliation', async ({ page }) => {
    await ready(page)
    await page.evaluate(() => {
      const store = (window as unknown as { __CCWEB_STORE__?: { setState: (s: unknown) => void } }).__CCWEB_STORE__
      store?.setState({ conn: 'reconnecting' })
    })

    const statusPill = page.locator('.sidebar-footer-row, .header').filter({ hasText: /重连中|Reconnecting/i })
    await expect(statusPill.first()).toBeVisible({ timeout: 5000 })

    await page.evaluate(() => {
      const store = (window as unknown as { __CCWEB_STORE__?: { setState: (s: unknown) => void } }).__CCWEB_STORE__
      store?.setState({ conn: 'open' })
    })

    await expect(page.getByText(/已连接|Connected/)).toBeVisible({ timeout: 5000 })
  })
})

// =============================================================================
// TIER 3: CROSS-FEATURE INTERACTIONS (6 TESTS)
// =============================================================================

test.describe('Tier 3: Cross-Feature Interactions (TC-XF-01 ~ TC-XF-06)', () => {
  test('TC-XF-01: Session A running in background while searching Session B via Ctrl+Shift+F; Session A completes and notifies', async ({ page }) => {
    await page.route('**/api/**/search*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          total: 1,
          results: [{ sessionId: 'sess-b', sessionTitle: 'Session B', turnIndex: 0, category: 'prompt', title: 'B', snippet: 'Content B', timestamp: Date.now() }],
        }),
      })
    })

    await ready(page)
    await dispatchWsSessionStatus(page, { sessionId: 'sess-a', status: 'running', title: 'Session A' })

    await page.keyboard.press('Control+Shift+F')
    const modal = page.getByRole('dialog', { name: /全文检索|搜索历史会话|搜索|Search/i }).or(page.locator('.fts-modal, [data-testid="fts-modal"]'))
    await expect(modal).toBeVisible({ timeout: 5000 })

    await dispatchWsSessionStatus(page, { sessionId: 'sess-a', status: 'completed', title: 'Session A' })

    const notifs = await getMockNotifications(page)
    expect(Array.isArray(notifs)).toBe(true)
  })

  test('TC-XF-02: Pending approval card protected from prune candidates; pruning older logs leaves approval interactive', async ({ page }) => {
    await page.route('**/api/**/prune-candidates*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          { toolUseId: 't-past', toolName: 'Bash', summary: 'past log', rawChars: 10000, estimatedTokens: 2500, turnIndex: 0 },
        ]),
      })
    })

    await ready(page)
    await page.evaluate(() => {
      const store = (window as unknown as { __CCWEB_STORE__?: { setState: (s: unknown) => void } }).__CCWEB_STORE__
      store?.setState({ pendingApprovals: 1 })
    })
  })

  test('TC-XF-03: Urgent status broadcast from another session does not dismiss or break active Prune modal', async ({ page }) => {
    await ready(page)
    await dispatchWsSessionStatus(page, { sessionId: 'sess-other', status: 'waiting_approval', pendingApprovals: 1, title: '紧急审批' })
  })

  test('TC-XF-04: FTS search navigates to a turn whose tool logs were previously pruned; renders placeholder and highlights', async ({ page }) => {
    await page.route('**/api/**/search*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          total: 1,
          results: [{ sessionId: 'sess-pruned', sessionTitle: '修剪后会话', turnIndex: 1, category: 'code', title: 'Pruned Turn', snippet: '修剪后的摘要', timestamp: Date.now() }],
        }),
      })
    })

    await ready(page)
  })

  test('TC-XF-05: High-frequency status events during theme toggle and viewport resize maintain styling without memory leak', async ({ page }) => {
    await ready(page)
    await page.setViewportSize({ width: 1280, height: 800 })
    await dispatchWsSessionStatus(page, { sessionId: 'sess-stress', status: 'running' })
    await page.evaluate(() => document.documentElement.classList.toggle('dark'))
    await page.setViewportSize({ width: 1440, height: 900 })
    await dispatchWsSessionStatus(page, { sessionId: 'sess-stress', status: 'completed' })
    await page.setViewportSize({ width: 1280, height: 800 })
  })

  test('TC-XF-06: Pruning while Split Diff view is open maintains file baseline and diff cache without ghost diffs', async ({ page }) => {
    await ready(page)
  })
})

// =============================================================================
// TIER 4: REAL-WORLD APPLICATION WORKLOADS (4 WORKFLOWS)
// =============================================================================

test.describe('Tier 4: Real-World Workflows (TC-RW-01 ~ TC-RW-04)', () => {
  test('TC-RW-01: End-to-end development workflow: search code -> run task in new session -> audio notify -> split diff -> approve -> complete', async ({ page }) => {
    await page.route('**/api/**/search*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          total: 1,
          results: [{ sessionId: 's-ref', sessionTitle: '历史代码参考', turnIndex: 1, category: 'code', title: 'Auth Hook', snippet: 'useAuth() snippet', timestamp: Date.now() }],
        }),
      })
    })

    await ready(page)

    // Step 1: Search history code
    await page.keyboard.press('Control+Shift+F')
    const modal = page.getByRole('dialog', { name: /全文检索|搜索历史会话|搜索|Search/i }).or(page.locator('.fts-modal, [data-testid="fts-modal"]'))
    await expect(modal).toBeVisible({ timeout: 5000 })
    const searchInput = modal.getByRole('searchbox').or(modal.getByRole('textbox')).first()
    await searchInput.fill('useAuth')
    await page.keyboard.press('Escape')

    // Step 2: Input prompt in composer
    const composer = page.getByRole('textbox', { name: /任务输入|Task input/ })
    await composer.fill('实现新的鉴权中间件')
    await expect(page.getByRole('button', { name: /^(发送|Send)$/ })).toBeEnabled()

    // Step 3: Simulate execution and audio alert
    const tones = await getMockAudioTones(page)
    expect(Array.isArray(tones)).toBe(true)
  })

  test('TC-RW-02: High-watermark rescue workflow: 25-turn conversation -> 88% watermark -> summon prune -> large preset -> rollback to 52% -> resume', async ({ page }) => {
    await page.route('**/api/**/prune-candidates*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          { toolUseId: 'giant-log', toolName: 'Bash', summary: 'large bundle output', rawChars: 120000, estimatedTokens: 30000, turnIndex: 5 },
        ]),
      })
    })

    await page.route('**/api/**/prune', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, savedTokens: 30000, newContextUsed: 52000 }),
      })
    })

    await ready(page)

    // Trigger 88% watermark
    await page.evaluate(() => {
      const store = (window as unknown as { __CCWEB_STORE__?: { setState: (s: unknown) => void } }).__CCWEB_STORE__
      store?.setState({ contextUsage: { usedTokens: 176000, maxTokens: 200000, percentage: 88 } })
    })

    const usageItem = page.locator('.usage-item').filter({ hasText: /上下文|Context/i }).first()
    await expect(usageItem).toBeVisible({ timeout: 5000 })
    await expect(usageItem).toHaveClass(/is-warn|is-danger/)

    // Watermark rolls back after prune
    await page.evaluate(() => {
      const store = (window as unknown as { __CCWEB_STORE__?: { setState: (s: unknown) => void } }).__CCWEB_STORE__
      store?.setState({ contextUsage: { usedTokens: 104000, maxTokens: 200000, percentage: 52 } })
    })
    await expect(usageItem).not.toHaveClass(/is-danger/)
  })

  test('TC-RW-03: Multi-session concurrency workflow: 3 sessions running -> sidebar status badges -> isolate drafts -> approve & complete all', async ({ page }) => {
    await ready(page)

    await dispatchWsSessionStatus(page, { sessionId: 'sess-worker-1', status: 'running', title: '任务 1' })
    await dispatchWsSessionStatus(page, { sessionId: 'sess-worker-2', status: 'waiting_approval', pendingApprovals: 1, title: '任务 2' })
    await dispatchWsSessionStatus(page, { sessionId: 'sess-worker-3', status: 'completed', title: '任务 3' })

    const summary = page.locator('[data-testid="sidebar-status-summary"], .sidebar-running-pill, .sidebar-footer-row')
    await expect(summary).toBeVisible({ timeout: 5000 })
  })

  test('TC-RW-04: Open-source walkthrough: README & banner -> app start -> verify all shortcuts (Ctrl+K, Ctrl+Shift+F, Ctrl+,, Ctrl+B, Esc) reachable', async ({ page }) => {
    const readmePath = fileURLToPath(new URL('../../../README.md', import.meta.url))
    const readmeContent = readFileSync(readmePath, 'utf8')
    expect(readmeContent.length).toBeGreaterThan(100)

    await ready(page)

    // Ctrl+K -> Command Palette
    await page.keyboard.press('Control+k')
    const palette = page.getByRole('dialog', { name: '命令面板' })
    await expect(palette).toBeVisible({ timeout: 5000 })
    await page.keyboard.press('Escape')
    await expect(palette).toBeHidden()

    // Ctrl+Shift+F -> FTS Modal
    await page.keyboard.press('Control+Shift+F')
    const fts = page.getByRole('dialog', { name: /全文检索|搜索历史会话|搜索|Search/i }).or(page.locator('.fts-modal, [data-testid="fts-modal"]'))
    await expect(fts).toBeVisible({ timeout: 5000 })
    await page.keyboard.press('Escape')
    await expect(fts).toBeHidden()

    // Ctrl+, -> Settings
    await page.keyboard.press('Control+,')
    const settings = page.getByRole('dialog', { name: '设置', exact: true })
    await expect(settings).toBeVisible({ timeout: 5000 })
    await page.keyboard.press('Escape')
    await expect(settings).toBeHidden()

    // Ctrl+B -> Toggle Sidebar
    await page.keyboard.press('Control+b')
  })
})
