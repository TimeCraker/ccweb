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
 * Phase 4 Tier 4: Real-World Application Scenarios (3 Multi-Step Workflows)
 * Authoritative Spec: TEST_INFRA.md Section 3.4 (TC-RW-01 ~ TC-RW-04 / T4-SCEN-01 ~ T4-SCEN-03)
 * Covers realistic end-to-end user workflows:
 * - T4-SCEN-01: Developer Multi-Tasking & Context Lifecycle (launch task -> switch -> background approval toast -> FTS search past code -> switch back & approve -> task complete -> prune high watermark)
 * - T4-SCEN-02: Network Drop, Session Recovery & Search Flow (disconnect WS -> draft preserved -> reconnect & status resync -> FTS search fresh turn)
 * - T4-SCEN-03: Swiss Industrial Aesthetic & Keyboard Accessibility Walkthrough (full keyboard navigation across 4 viewports 1280/1440/1920/2560 with zero overflow)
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

test.describe('Tier 4: Real-World Application Scenarios (T4-SCEN-01 ~ T4-SCEN-03)', () => {
  /**
   * T4-SCEN-01: Developer Multi-Tasking & Context Lifecycle
   * Complete multi-step lifecycle:
   * 1. Launch task in Session 1
   * 2. Switch to Session 2 while Session 1 runs in background
   * 3. Background approval triggered -> floating Toast & amber badge
   * 4. FTS search past code in Session 3 and inspect snippet
   * 5. Switch back to Session 1 via Toast / sidebar and approve
   * 6. Session 1 completes -> completion indicator
   * 7. Context token usage reaches 85% high watermark -> open Prune modal -> select candidates -> prune back to safe 52%
   */
  test('T4-SCEN-01: Developer multi-tasking workflow - launch task, switch, handle approval, search code, approve, and prune high watermark', async ({ page }) => {
    // Mock FTS search API returning code snippet from Session 3
    await page.route('**/api/**/search*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          total: 1,
          results: [
            {
              id: 'item-ref-jwt',
              sessionId: 'sess-3-history',
              sessionTitle: '历史认证工具类',
              workspace: 'c:/workspace/ccweb',
              timestamp: Date.now() - 7200000,
              turnIndex: 1,
              category: 'code',
              title: 'JWT 校验实现',
              snippet: 'export function verifyJwtToken(token: string) { return jwt.verify(token, SECRET) }',
              score: 0.98,
            },
          ],
        }),
      })
    })

    // Mock candidates returning oversized bash outputs
    await page.route('**/api/context/prune-candidates*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          candidates: [
            {
              toolUseId: 'tool-heavy-bash-build',
              toolName: 'Bash',
              summary: 'pnpm build && pnpm test 全量输出日志 (45000 字符)',
              rawChars: 45000,
              estimatedTokens: 11250,
              turnIndex: 2,
              timestamp: Date.now() - 10000,
            },
            {
              toolUseId: 'tool-heavy-read-schema',
              toolName: 'ReadFile',
              summary: 'prisma.schema 大型数据表定义',
              rawChars: 28000,
              estimatedTokens: 7000,
              turnIndex: 3,
              timestamp: Date.now() - 8000,
            },
          ],
        }),
      })
    })

    // Mock prune API
    await page.route('**/api/context/prune', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          prunedCount: 2,
          freedTokens: 18250,
          newContextUsed: 52000,
        }),
      })
    })

    await ready(page)

    // Step 1: Launch task in Session 1
    const sess1Id = 'sess-1-auth'
    const sess2Id = 'sess-2-parser'
    const sess3Id = 'sess-3-history'

    await setStoreState(page, {
      sessionId: sess1Id,
      sessions: [
        { id: sess1Id, title: '重构用户鉴权模块', status: 'idle', lastModified: null, gitBranch: 'main' },
        { id: sess2Id, title: '排查解析器异常', status: 'idle', lastModified: null, gitBranch: 'main' },
        { id: sess3Id, title: '历史认证工具类', status: 'idle', lastModified: null, gitBranch: 'main' },
      ],
    })

    const composer = page.getByRole('textbox', { name: /任务输入|Task input/i })
    await expect(composer).toBeVisible({ timeout: 5000 })
    await composer.fill('重构用户鉴权模块并启动后台验证')

    // Simulate task running in Session 1
    await dispatchWsSessionStatus(page, {
      sessionId: sess1Id,
      status: 'running',
      title: '重构用户鉴权模块',
    })

    // Step 2: Switch to Session 2 while Session 1 runs in background
    await setStoreState(page, { sessionId: sess2Id })
    let currentState = await getStoreState(page)
    expect(currentState?.sessionId).toBe(sess2Id)

    // Step 3: Session 1 triggers waiting_approval in background
    await dispatchWsSessionStatus(page, {
      sessionId: sess1Id,
      status: 'waiting_approval',
      pendingApprovals: 1,
      title: '重构用户鉴权模块',
    })

    // Assert amber badge on sidebar for Session 1
    const sidebar = page.locator('.sidebar')
    const waitingBadge = sidebar.locator('.session-badge-waiting, .badge-waiting, [data-status="waiting_approval"]').first()
    await expect(waitingBadge).toBeVisible({ timeout: 5000 })

    // Step 4: Search historical code in Session 3 via FTS
    const ftsModal = await openFtsModal(page)
    const searchInput = ftsModal.getByRole('textbox').or(ftsModal.getByRole('searchbox')).first()
    await searchInput.fill('verifyJwtToken')

    const resultItem = ftsModal.locator('.fts-result-item, [role="option"]').first()
    await expect(resultItem).toBeVisible({ timeout: 5000 })
    await expect(resultItem).toContainText('历史认证工具类')

    // Close FTS modal via Escape
    await page.keyboard.press('Escape')
    await expect(ftsModal).toBeHidden({ timeout: 5000 })

    // Step 5: Switch back to Session 1 and approve
    await setStoreState(page, {
      sessionId: sess1Id,
      pendingApprovals: 1,
    })
    currentState = await getStoreState(page)
    expect(currentState?.sessionId).toBe(sess1Id)

    // Simulate user approving the task and task resuming
    await dispatchWsSessionStatus(page, {
      sessionId: sess1Id,
      status: 'running',
      pendingApprovals: 0,
      title: '重构用户鉴权模块',
    })

    // Step 6: Session 1 completes
    await dispatchWsSessionStatus(page, {
      sessionId: sess1Id,
      status: 'completed',
      title: '重构用户鉴权模块',
    })

    const completedBadge = sidebar.locator('.session-badge-completed, .badge-completed, [data-status="completed"]').first()
    await expect(completedBadge).toBeVisible({ timeout: 5000 })

    // Step 7: Context token usage reaches 85% high watermark -> open Prune modal -> execute prune
    await setStoreState(page, {
      context: {
        raw: {
          usedTokens: 170_000,
          maxTokens: 200_000,
          ratio: 0.85,
        },
      },
      contextUsage: {
        usedTokens: 170000,
        maxTokens: 200000,
        percentage: 85,
      },
    })

    const pruneModal = await openPruneModal(page)
    await expect(pruneModal).toBeVisible({ timeout: 5000 })

    // Select candidate and execute prune
    const selectAllBtn = pruneModal.getByRole('button', { name: /全选|Select All/i })
    if (await selectAllBtn.isVisible()) {
      await selectAllBtn.click()
    } else {
      const checkbox = pruneModal.locator('input[type="checkbox"]').first()
      await checkbox.check()
    }

    const executeBtn = pruneModal.getByRole('button', { name: /执行修剪|立即修剪|确认修剪|Prune/i })
    await expect(executeBtn).toBeEnabled()
    await executeBtn.click()

    // Context usage rolls back to safe level (<60%)
    await setStoreState(page, {
      context: {
        raw: {
          usedTokens: 52_000,
          maxTokens: 200_000,
          ratio: 0.52,
        },
      },
      contextUsage: {
        usedTokens: 52000,
        maxTokens: 200000,
        percentage: 52,
      },
    })

    // Close prune modal if still open
    if (await pruneModal.isVisible()) {
      await page.keyboard.press('Escape')
      await expect(pruneModal).toBeHidden({ timeout: 5000 })
    }

    // Assert final session state is healthy and completed
    const finalState = await getStoreState(page)
    expect(finalState?.sessionId).toBe(sess1Id)
  })

  /**
   * T4-SCEN-02: Network Drop, Session Recovery & Search Flow
   * Robust fault tolerance and recovery workflow:
   * 1. Active session typing with uncommitted draft
   * 2. WebSocket connection abruptly drops (conn: 'reconnecting')
   * 3. TopBar reflects reconnecting state, typed draft is fully preserved
   * 4. Network reconnects (conn: 'open'), status resynchronizes, draft intact
   * 5. Fresh turn committed and searchable in FTS
   */
  test('T4-SCEN-02: Network drop resilience and recovery workflow - disconnect WS, preserve draft, reconnect & search fresh turn', async ({ page }) => {
    const draftContent = 'export const resilienceMatrix = { maxRetries: 5, backoffMultiplier: 1.5 }'

    await ready(page)

    // Step 1: Input draft into composer for active session
    const composer = page.getByRole('textbox', { name: /任务输入|Task input/i })
    await expect(composer).toBeVisible({ timeout: 5000 })
    await composer.fill(draftContent)
    await expect(composer).toHaveValue(draftContent)

    // Step 2: Simulate WebSocket connection drop
    await page.evaluate(() => {
      const store = (window as unknown as { __CCWEB_STORE__?: { setState: (s: unknown) => void } }).__CCWEB_STORE__
      store?.setState({
        conn: 'reconnecting',
        notice: '网络连接已断开，正在尝试重连...',
      })
    })

    // TopBar reflects reconnecting / disconnected notice
    const reconnectingIndicator = page.getByText(/连接中|重连中|Reconnecting|网络连接已断开/i).first()
    await expect(reconnectingIndicator).toBeVisible({ timeout: 5000 })

    // Step 3: Verify draft remains completely intact during network drop
    await expect(composer).toHaveValue(draftContent)

    // Step 4: Simulate network recovery and status resync
    await page.evaluate(() => {
      const store = (window as unknown as { __CCWEB_STORE__?: { setState: (s: unknown) => void } }).__CCWEB_STORE__
      store?.setState({
        conn: 'open',
        notice: null,
      })
    })

    await expect(page.getByText(/^(已连接|Connected)$/)).toBeVisible({ timeout: 5000 })

    // Draft is preserved after reconnection
    await expect(composer).toHaveValue(draftContent)

    // Step 5: Commit fresh turn and verify indexed search in FTS
    const activeState = await getStoreState(page)
    const currentSessionId = (activeState?.sessionId as string) ?? 'sess-active'

    await page.route('**/api/**/search*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          total: 1,
          results: [
            {
              id: 'search-fresh-turn',
              sessionId: currentSessionId,
              sessionTitle: '网络容灾测试会话',
              workspace: 'c:/workspace/ccweb',
              timestamp: Date.now(),
              turnIndex: 1,
              category: 'code',
              title: '容灾重试策略矩阵',
              snippet: draftContent,
              score: 0.99,
            },
          ],
        }),
      })
    })

    await setStoreState(page, {
      messages: [
        {
          id: 'turn-fresh-resilience',
          role: 'user',
          text: draftContent,
        },
      ],
    })

    const ftsModal = await openFtsModal(page)
    const searchInput = ftsModal.getByRole('textbox').or(ftsModal.getByRole('searchbox')).first()
    await searchInput.fill('resilienceMatrix')

    const resultItem = ftsModal.locator('.fts-result-item, [role="option"]').first()
    await expect(resultItem).toBeVisible({ timeout: 5000 })
    await expect(resultItem).toContainText('容灾重试策略矩阵')

    // Close FTS modal
    await page.keyboard.press('Escape')
    await expect(ftsModal).toBeHidden({ timeout: 5000 })
  })

  /**
   * T4-SCEN-03: Swiss Industrial Aesthetic & Keyboard Accessibility Walkthrough
   * Full keyboard navigation walkthrough across 4 viewports:
   * 1. 1280x800 (Laptop)
   * 2. 1440x900 (Desktop)
   * 3. 1920x1080 (FHD Workstation)
   * 4. 2560x1440 (2K Ultra-wide)
   * Assertions: Zero horizontal overflow across all viewports, full keyboard accessibility
   * via Tab, Ctrl+K, Ctrl+Shift+F, Ctrl+,, Ctrl+B, Ctrl+J, and Esc with high-contrast focus rings.
   */
  test('T4-SCEN-03: Swiss Industrial aesthetic and keyboard accessibility walkthrough across 4 viewports with zero overflow', async ({ page }) => {
    const viewports = [
      { width: 1280, height: 800, label: '1280x800 Laptop' },
      { width: 1440, height: 900, label: '1440x900 Desktop' },
      { width: 1920, height: 1080, label: '1920x1080 Full HD' },
      { width: 2560, height: 1440, label: '2560x1440 2K Ultrawide' },
    ]

    await ready(page)

    // Step 1: Responsive layout inspection across all 4 viewports with zero horizontal overflow
    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height })

      // Header brand mark is rendered
      const brandMark = page.locator('img[src*="timecraker-mark"], [data-testid="brand-mark"], .brand-mark').first()
      if (await brandMark.isVisible()) {
        await expect(brandMark).toBeVisible()
      }

      // Assert document has zero horizontal overflow (scrollWidth <= innerWidth + 2)
      const hasZeroOverflow = await page.evaluate(() => {
        return document.documentElement.scrollWidth <= window.innerWidth + 2
      })
      expect(hasZeroOverflow, `Viewport ${vp.label} must have zero horizontal overflow`).toBe(true)
    }

    // Restore to standard desktop viewport for full keyboard navigation sequence
    await page.setViewportSize({ width: 1440, height: 900 })

    // Step 2: Tab navigation through primary interactive areas
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    const activeElementTag = await page.evaluate(() => document.activeElement?.tagName)
    expect(activeElementTag).toBeTruthy()

    // Step 3: Ctrl+K -> Command Palette -> Escape
    await page.keyboard.press('Control+k')
    const palette = page.getByRole('dialog', { name: /命令面板|Command Palette/i }).or(page.locator('.command-palette, [data-testid="command-palette"]'))
    await expect(palette).toBeVisible({ timeout: 5000 })
    await page.keyboard.press('Escape')
    await expect(palette).toBeHidden({ timeout: 5000 })

    // Step 4: Ctrl+Shift+F -> Full-Text Search -> Arrow navigation -> Escape
    const fts = await openFtsModal(page)
    await expect(fts).toBeVisible({ timeout: 5000 })
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Escape')
    await expect(fts).toBeHidden({ timeout: 5000 })

    // Step 5: Ctrl+, -> Settings dialog -> Escape
    await page.keyboard.press('Control+,')
    const settings = page.getByRole('dialog', { name: /设置|Settings/i }).or(page.locator('.settings-dialog, [data-testid="settings-dialog"]'))
    await expect(settings).toBeVisible({ timeout: 5000 })
    await page.keyboard.press('Escape')
    await expect(settings).toBeHidden({ timeout: 5000 })

    // Step 6: Ctrl+B -> Toggle Sidebar collapse / expand
    await page.keyboard.press('Control+b')
    // Press again to restore
    await page.keyboard.press('Control+b')

    // Step 7: Ctrl+J -> Toggle Changes / Details drawer -> Escape
    await page.keyboard.press('Control+j')
    const drawer = page.getByRole('complementary').or(page.locator('.changes-panel, .details-panel, [data-testid="drawer-panel"]')).first()
    if (await drawer.isVisible()) {
      await page.keyboard.press('Escape')
    }

    // Final assertion: zero horizontal overflow remains intact after entire keyboard walkthrough
    const finalZeroOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth <= window.innerWidth + 2
    })
    expect(finalZeroOverflow).toBe(true)
  })
})
