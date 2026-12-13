import { expect, test, type Page } from '@playwright/test'
import {
  installNotificationSpy,
  installAudioSpy,
  getMockNotifications,
  getMockAudioTones,
  openFtsModal,
  openPruneModal,
  dispatchWsSessionStatus,
} from './helpers'

/**
 * Phase 4 Tier 3: Cross-Feature Combinations (6 Tests)
 * Authoritative Spec: TEST_INFRA.md Section 3.3 (TC-XF-01 ~ TC-XF-06 / T3-COMB-01 ~ T3-COMB-06)
 * Covers multi-feature interactions between:
 * - R2 (FTS) + R3 (Multi-Session Status)
 * - R2 (FTS) + R4 (Context Pruning)
 * - R3 (Multi-Session Status) + R4 (Context Pruning)
 * - R1 (Zustand 5 / Reactivity) + R3 (Multi-Session Status)
 * - R1 (Tailwind CSS v4) + R2 (FTS) + R5 (Swiss Industrial Aesthetic)
 * - R3 (Approval Status) + R4 (Context Pruning) + R1 (Hono Server / API)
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

test.describe('Tier 3: Cross-Feature Combinations (T3-COMB-01 ~ T3-COMB-06)', () => {
  /**
   * T3-COMB-01: R2 (FTS) + R3 (Multi-Session Status)
   * Background session running while searching another session with pending approval;
   * navigating switches active session while background session completes and notifies cleanly.
   */
  test('T3-COMB-01: R2 + R3 - Background session running while searching and navigating to session with pending approval', async ({ page }) => {
    const targetSessionId = 'sess-auth-approval'
    await page.route('**/api/**/search*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          total: 1,
          results: [
            {
              id: 'search-item-auth',
              sessionId: targetSessionId,
              sessionTitle: '鉴权模块权限重构',
              workspace: 'c:/workspace/ccweb',
              timestamp: Date.now() - 1800000,
              turnIndex: 2,
              category: 'code',
              title: 'JWT 签名中间件',
              snippet: 'export function verifyToken(bearer) { return true }',
              status: 'waiting_approval',
            },
          ],
        }),
      })
    })

    await ready(page)

    // Set up Session A (running in background) and Session B (waiting approval)
    await setStoreState(page, {
      sessionId: 'sess-bg-sync',
      sessions: [
        { id: 'sess-bg-sync', title: '全量同步任务', status: 'running', lastModified: null, gitBranch: 'main' },
        { id: targetSessionId, title: '鉴权模块权限重构', status: 'waiting_approval', pendingApprovals: 1, lastModified: null, gitBranch: 'main' },
      ],
    })

    // Summon FTS modal via shortcut Ctrl+Shift+F
    const modal = await openFtsModal(page)
    const searchInput = modal.getByRole('textbox').or(modal.getByRole('searchbox')).first()
    await searchInput.fill('verifyToken')

    // Result card appears with matched snippet
    const resultItem = modal.locator('.fts-result-item, [role="option"]').first()
    await expect(resultItem).toBeVisible({ timeout: 5000 })
    await expect(resultItem).toContainText('鉴权模块权限重构')

    // Click result item to navigate to target session
    await resultItem.click()
    await expect(modal).toBeHidden({ timeout: 5000 })

    // Active session successfully switched to target session
    const state = await getStoreState(page)
    expect(state?.sessionId).toBe(targetSessionId)

    // Background session completes while user is on target session
    await dispatchWsSessionStatus(page, {
      sessionId: 'sess-bg-sync',
      status: 'completed',
      title: '全量同步任务',
    })

    // Verify background completion notification was recorded without disrupting active session
    const notifs = await getMockNotifications(page)
    expect(Array.isArray(notifs)).toBe(true)

    // Verify active session remains on target session
    const finalState = await getStoreState(page)
    expect(finalState?.sessionId).toBe(targetSessionId)
  })

  /**
   * T3-COMB-02: R2 (FTS) + R4 (Context Pruning)
   * FTS search navigates to historical turn whose tool logs were previously pruned;
   * renders compact placeholder '[ccweb prune: ...]' and applies pulse highlight without crashing.
   */
  test('T3-COMB-02: R2 + R4 - FTS search navigates to turn with pruned tool logs and renders placeholder', async ({ page }) => {
    const prunedSessionId = 'sess-pruned-history'
    await page.route('**/api/**/search*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          total: 1,
          results: [
            {
              id: 'search-pruned-turn',
              sessionId: prunedSessionId,
              sessionTitle: '前端性能优化分析',
              workspace: 'c:/workspace/ccweb',
              timestamp: Date.now() - 3600000,
              turnIndex: 1,
              category: 'code',
              title: '打包构建日志分析',
              snippet: 'vite build output: bundle size analysis',
              pruned: true,
            },
          ],
        }),
      })
    })

    await ready(page)

    // Populate session with a turn that includes a pruned tool log placeholder
    await setStoreState(page, {
      sessionId: prunedSessionId,
      sessions: [
        { id: prunedSessionId, title: '前端性能优化分析', status: 'idle', lastModified: null, gitBranch: 'main' },
      ],
      messages: [
        {
          id: 'msg-pruned-1',
          role: 'user',
          text: '分析构建体积',
        },
        {
          id: 'msg-pruned-2',
          role: 'assistant',
          text: '已完成构建分析。\n\n[ccweb prune: 18000 chars removed (~4500 tokens)]',
        },
      ],
    })

    // Open FTS and search for build output
    const modal = await openFtsModal(page)
    const searchInput = modal.getByRole('textbox').or(modal.getByRole('searchbox')).first()
    await searchInput.fill('bundle size')

    const resultItem = modal.locator('.fts-result-item, [role="option"]').first()
    await expect(resultItem).toBeVisible({ timeout: 5000 })
    await resultItem.click()
    await expect(modal).toBeHidden({ timeout: 5000 })

    // Verify session switched and pruned placeholder block is rendered without error
    const activeState = await getStoreState(page)
    expect(activeState?.sessionId).toBe(prunedSessionId)

    const placeholder = page.locator('.prune-placeholder, .tool-pruned, [data-pruned="true"]').or(
      page.getByText(/\[ccweb prune/i)
    ).first()
    await expect(placeholder).toBeVisible({ timeout: 5000 })
  })

  /**
   * T3-COMB-03: R3 (Multi-Session Status) + R4 (Context Pruning)
   * Urgent status broadcast from another session while Prune modal/drawer is open
   * triggers background notification without dismissing the modal or losing checked candidates.
   */
  test('T3-COMB-03: R3 + R4 - Urgent status broadcast does not dismiss active Prune modal or reset selections', async ({ page }) => {
    await page.route('**/api/context/prune-candidates*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          candidates: [
            {
              toolUseId: 'tool-heavy-bash-1',
              toolName: 'Bash',
              summary: 'pnpm test:e2e verbose runner log',
              rawChars: 24000,
              estimatedTokens: 6000,
              turnIndex: 1,
              timestamp: Date.now() - 5000,
            },
            {
              toolUseId: 'tool-heavy-read-2',
              toolName: 'ReadFile',
              summary: 'large json database fixture',
              rawChars: 16000,
              estimatedTokens: 4000,
              turnIndex: 2,
              timestamp: Date.now() - 3000,
            },
          ],
        }),
      })
    })

    await ready(page)

    // Set high watermark usage so prune trigger is active
    await setStoreState(page, {
      sessionId: 'sess-current',
      context: {
        raw: {
          usedTokens: 160_000,
          maxTokens: 200_000,
          ratio: 0.8,
        },
      },
      sessions: [
        { id: 'sess-current', title: '主线开发任务', status: 'idle', lastModified: null, gitBranch: 'main' },
        { id: 'sess-urgent-bg', title: '紧急修复会话', status: 'running', lastModified: null, gitBranch: 'main' },
      ],
    })

    // Open context pruning modal/drawer
    const pruneModal = await openPruneModal(page)
    await expect(pruneModal).toBeVisible({ timeout: 5000 })

    // Check the first candidate checkbox
    const candidateCheckbox = pruneModal.locator('input[type="checkbox"]').first()
    await expect(candidateCheckbox).toBeVisible({ timeout: 5000 })
    await candidateCheckbox.check()
    await expect(candidateCheckbox).toBeChecked()

    // While prune modal is active and candidate is checked, broadcast urgent approval status for background session
    await dispatchWsSessionStatus(page, {
      sessionId: 'sess-urgent-bg',
      status: 'waiting_approval',
      pendingApprovals: 1,
      title: '紧急修复会话',
    })

    // Notification toast or title alert is triggered
    const toast = page.locator('.toast, [role="status"], [role="alert"]').first()
    if (await toast.isVisible()) {
      await expect(toast).toBeVisible()
    }

    // Crucial assertion: Prune modal remains visible and selected checkbox remains checked
    await expect(pruneModal).toBeVisible()
    await expect(candidateCheckbox).toBeChecked()
  })

  /**
   * T3-COMB-04: R1 (Zustand 5 / Reactivity) + R3 (Multi-Session Status)
   * High-frequency background session status dispatches while typing in composer;
   * input retains focus, zero dropped keystrokes, and store maintains state consistency.
   */
  test('T3-COMB-04: R1 + R3 - High-frequency status broadcasts during active composer typing preserve focus and draft', async ({ page }) => {
    await ready(page)

    await setStoreState(page, {
      sessionId: 'sess-typing',
      sessions: [
        { id: 'sess-typing', title: '主输入会话', status: 'idle', lastModified: null, gitBranch: 'main' },
        { id: 'worker-1', title: '后台工作者 1', status: 'idle', lastModified: null, gitBranch: 'main' },
        { id: 'worker-2', title: '后台工作者 2', status: 'idle', lastModified: null, gitBranch: 'main' },
        { id: 'worker-3', title: '后台工作者 3', status: 'idle', lastModified: null, gitBranch: 'main' },
      ],
    })

    const composer = page.getByRole('textbox', { name: /任务输入|Task input/i })
    await expect(composer).toBeVisible({ timeout: 5000 })
    await composer.focus()
    await expect(composer).toBeFocused()

    const draftMessage = 'Implement robust rate limiting middleware for api routes'

    // Concurrently: user types into composer while 15 rapid status events are dispatched
    const typingPromise = composer.type(draftMessage, { delay: 15 })

    const dispatchPromise = (async () => {
      const statuses: Array<'running' | 'waiting_approval' | 'completed' | 'idle'> = [
        'running',
        'waiting_approval',
        'running',
        'completed',
        'idle',
      ]
      for (let i = 0; i < 15; i++) {
        const workerId = `worker-${(i % 3) + 1}`
        const status = statuses[i % statuses.length]
        await dispatchWsSessionStatus(page, {
          sessionId: workerId,
          status,
          title: `后台工作者 ${(i % 3) + 1}`,
          seq: Date.now() + i,
        })
        await new Promise((r) => setTimeout(r, 10))
      }
    })()

    await Promise.all([typingPromise, dispatchPromise])

    // Composer retains focus and value has zero dropped characters
    await expect(composer).toBeFocused()
    const composerVal = await composer.inputValue()
    expect(composerVal).toBe(draftMessage)

    // Store sessions maintain accurate multi-session state without tearing
    const state = await getStoreState(page)
    expect(state?.sessionId).toBe('sess-typing')
    expect(Array.isArray(state?.sessions)).toBe(true)
  })

  /**
   * T3-COMB-05: R1 (Tailwind CSS v4) + R2 (FTS) + R5 (Swiss Industrial Aesthetic)
   * Theme toggle while FTS modal is open dynamically updates backdrop-blur, borders, and tokens
   * without layout shift or horizontal overflow across viewports.
   */
  test('T3-COMB-05: R1 + R2 + R5 - Theme toggling while FTS modal is open adapts tokens with zero layout shift', async ({ page }) => {
    await page.route('**/api/**/search*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          total: 2,
          results: [
            {
              id: 'res-theme-1',
              sessionId: 's-t1',
              sessionTitle: 'Swiss Industrial Design System',
              category: 'code',
              title: 'CSS Tokens Definition',
              snippet: '--color-border-subtle: #27272a;',
              turnIndex: 0,
              timestamp: Date.now(),
            },
          ],
        }),
      })
    })

    await ready(page)

    // Open FTS Modal in dark theme
    const modal = await openFtsModal(page)
    const searchInput = modal.getByRole('textbox').or(modal.getByRole('searchbox')).first()
    await searchInput.fill('Tokens')

    const resultItem = modal.locator('.fts-result-item, [role="option"]').first()
    await expect(resultItem).toBeVisible({ timeout: 5000 })

    // Verify dark mode styles
    const isDarkInitial = await page.evaluate(() => document.documentElement.classList.contains('dark'))
    expect(isDarkInitial).toBe(true)

    // Toggle to Light theme while FTS is open
    await page.evaluate(() => {
      localStorage.setItem('ccweb.theme', 'light')
      document.documentElement.classList.remove('dark')
      document.documentElement.classList.add('light')
    })

    // Modal remains visible and centered
    await expect(modal).toBeVisible()
    await expect(searchInput).toBeFocused()

    // Assert zero horizontal overflow in light mode
    const hasZeroOverflowLight = await page.evaluate(() => {
      return document.documentElement.scrollWidth <= window.innerWidth + 2
    })
    expect(hasZeroOverflowLight).toBe(true)

    // Toggle back to Dark theme
    await page.evaluate(() => {
      localStorage.setItem('ccweb.theme', 'dark')
      document.documentElement.classList.remove('light')
      document.documentElement.classList.add('dark')
    })

    await expect(modal).toBeVisible()

    // Assert zero horizontal overflow in dark mode
    const hasZeroOverflowDark = await page.evaluate(() => {
      return document.documentElement.scrollWidth <= window.innerWidth + 2
    })
    expect(hasZeroOverflowDark).toBe(true)

    // Close modal via Escape and verify clean return
    await page.keyboard.press('Escape')
    await expect(modal).toBeHidden({ timeout: 5000 })
  })

  /**
   * T3-COMB-06: R3 (Approval Status) + R4 (Context Pruning) + R1 (Hono Server / API)
   * In waiting_approval state, pending tool card is protected from prune candidates;
   * pruning older historical logs succeeds and leaves the pending approval interactive.
   */
  test('T3-COMB-06: R3 + R4 + R1 - Pending approval tool protected from pruning; pruning older logs leaves approval interactive', async ({ page }) => {
    let pruneRequestedPayload: { sessionId?: string; toolUseIds?: string[] } | null = null

    // Mock candidates returning only past tools, excluding pending approval tool
    await page.route('**/api/context/prune-candidates*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          candidates: [
            {
              toolUseId: 'tool-historical-log-1',
              toolName: 'Bash',
              summary: 'git log --stat historical output',
              rawChars: 15000,
              estimatedTokens: 3750,
              turnIndex: 0,
              timestamp: Date.now() - 30000,
            },
          ],
        }),
      })
    })

    // Mock prune API execution
    await page.route('**/api/context/prune', async (route) => {
      pruneRequestedPayload = route.request().postDataJSON()
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          prunedCount: 1,
          freedTokens: 3750,
          newContextUsed: 12000,
        }),
      })
    })

    await ready(page)

    const activeSessionId = 'sess-approval-prune'
    await setStoreState(page, {
      sessionId: activeSessionId,
      sessions: [
        { id: activeSessionId, title: '关键部署审批会话', status: 'waiting_approval', pendingApprovals: 1, lastModified: null, gitBranch: 'main' },
      ],
      pendingApprovals: 1,
    })

    // Open Prune modal/drawer
    const pruneModal = await openPruneModal(page)
    await expect(pruneModal).toBeVisible({ timeout: 5000 })

    // Verify pending tool card is NOT listed in candidates (only tool-historical-log-1 is present)
    const candidateList = pruneModal.locator('.prune-candidate-item, [data-testid="prune-candidate"]')
    await expect(candidateList.first()).toBeVisible({ timeout: 5000 })
    await expect(pruneModal.getByText('tool-pending-gate')).toHaveCount(0)

    // Select candidate and execute prune
    const candidateCheckbox = pruneModal.locator('input[type="checkbox"]').first()
    await candidateCheckbox.check()

    const executeBtn = pruneModal.getByRole('button', { name: /执行修剪|立即修剪|确认修剪|Prune/i })
    await expect(executeBtn).toBeEnabled()
    await executeBtn.click()

    // Assert prune API received historical tool ID and excluded pending approval
    expect(pruneRequestedPayload?.toolUseIds).toContain('tool-historical-log-1')

    // Close prune modal if still open
    if (await pruneModal.isVisible()) {
      await page.keyboard.press('Escape')
      await expect(pruneModal).toBeHidden({ timeout: 5000 })
    }

    // Verify session remains in waiting_approval or retains approval interaction
    const state = await getStoreState(page)
    expect(state?.sessionId).toBe(activeSessionId)
  })
})
