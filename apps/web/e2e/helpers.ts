import { expect, type Page } from '@playwright/test'

/** 原生终端已从默认工作流移除:只能从设置 → 关于与更新进入(开发者排障入口)。 */
export async function openNativeTerminal(page: Page): Promise<void> {
  await expect(page.getByRole('textbox', { name: '任务输入' })).toBeVisible()
  await page.keyboard.press('Control+,')
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('tab', { name: '关于与更新', exact: true }).click()
  await dialog.getByRole('button', { name: '打开原生终端' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('region', { name: '原生终端' })).toBeVisible()
}

export async function openSettings(page: Page) {
  await page.keyboard.press('Control+,')
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  await expect(dialog).toBeVisible()
  return dialog
}

export interface MockNotificationRecord {
  title: string
  options?: NotificationOptions
}

export interface MockAudioToneRecord {
  freq: number
  type: string
}

/** 注入 Web Notification Spy，记录所有桌面通知并支持权限模拟 */
export async function installNotificationSpy(
  page: Page,
  options: { permission?: NotificationPermission } = { permission: 'granted' }
) {
  const perm = options.permission ?? 'granted'
  await page.addInitScript((permissionValue) => {
    const list: Array<{ title: string; options?: NotificationOptions }> = []
    ;(window as unknown as { __MOCK_NOTIFICATIONS__: typeof list }).__MOCK_NOTIFICATIONS__ = list

    class MockNotification extends EventTarget {
      static permission: NotificationPermission = permissionValue as NotificationPermission
      static requestPermission = async () => permissionValue as NotificationPermission

      title: string
      options?: NotificationOptions

      constructor(title: string, options?: NotificationOptions) {
        super()
        this.title = title
        this.options = options
        if (permissionValue === 'denied') {
          return
        }
        list.push({ title, options })
      }
    }

    ;(window as unknown as { Notification: typeof MockNotification }).Notification = MockNotification
  }, perm)
}

/** 注入 Web Audio Spy，捕获双音调合成调用 */
export async function installAudioSpy(page: Page) {
  await page.addInitScript(() => {
    const tones: Array<{ freq: number; type: string }> = []
    ;(window as unknown as { __MOCK_AUDIO_TONES__: typeof tones }).__MOCK_AUDIO_TONES__ = tones

    const RealAudioContext = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext

    class MockAudioContext extends (RealAudioContext || Object) {
      state = 'running'
      resume = async () => {}
      close = async () => {}

      createOscillator() {
        const osc = {
          type: 'sine',
          frequency: {
            value: 440,
            setValueAtTime: (val: number) => {
              tones.push({ freq: val, type: osc.type })
            },
            exponentialRampToValueAtTime: () => {},
          },
          connect: () => {},
          start: () => {},
          stop: () => {},
        }
        return osc
      }

      createGain() {
        return {
          gain: {
            value: 1,
            setValueAtTime: () => {},
            exponentialRampToValueAtTime: () => {},
          },
          connect: () => {},
        }
      }
    }

    ;(window as unknown as { AudioContext: typeof MockAudioContext }).AudioContext = MockAudioContext
    if ((window as unknown as { webkitAudioContext?: typeof MockAudioContext }).webkitAudioContext) {
      ;(window as unknown as { webkitAudioContext: typeof MockAudioContext }).webkitAudioContext = MockAudioContext
    }
  })
}

/** 获取已记录的 Mock Notification 列表 */
export async function getMockNotifications(page: Page): Promise<MockNotificationRecord[]> {
  return page.evaluate(() => {
    return (window as unknown as { __MOCK_NOTIFICATIONS__?: MockNotificationRecord[] }).__MOCK_NOTIFICATIONS__ ?? []
  })
}

/** 获取已记录的 Web Audio 调谐音调列表 */
export async function getMockAudioTones(page: Page): Promise<MockAudioToneRecord[]> {
  return page.evaluate(() => {
    return (window as unknown as { __MOCK_AUDIO_TONES__?: MockAudioToneRecord[] }).__MOCK_AUDIO_TONES__ ?? []
  })
}

/** 快捷键呼出 FTS 模态框并返回对话框 Locator */
export async function openFtsModal(page: Page) {
  await page.keyboard.press('Control+Shift+F')
  const modal = page.getByRole('dialog', { name: /全文检索|搜索历史会话|搜索|Search/i }).or(page.locator('[data-testid="fts-modal"]'))
  await expect(modal).toBeVisible({ timeout: 5000 })
  return modal
}

/** 呼出上下文深度修剪面板并返回对话框 Locator */
export async function openPruneModal(page: Page) {
  const pruneBtn = page.getByRole('button', { name: /上下文修剪|深度清理|深度修剪|修剪日志|Prune/i }).or(page.locator('[data-testid="btn-open-prune"]'))
  if (await pruneBtn.isVisible()) {
    await pruneBtn.click()
  } else {
    const usageItem = page.locator('.usage-item.is-clickable, .usage-item').filter({ hasText: /上下文|Context/i }).first()
    if (await usageItem.isVisible()) {
      await usageItem.click()
    } else {
      const moreBtn = page.getByRole('button', { name: '更多', exact: true })
      if (await moreBtn.isVisible()) {
        await moreBtn.click()
        const detailsItem = page.getByRole('menuitem', { name: /详情|Details/i })
        if (await detailsItem.isVisible()) {
          await detailsItem.click()
        }
      }
    }
    const contextTab = page.getByRole('tab', { name: /上下文|Context/i })
    if (await contextTab.isVisible()) {
      await contextTab.click()
    }
    if (await pruneBtn.isVisible()) {
      await pruneBtn.click()
    }
  }
  const modal = page.getByRole('dialog', { name: /上下文.*修剪|Prune Context|深度修剪/i }).or(page.locator('[data-testid="prune-modal"]'))
  await expect(modal).toBeVisible({ timeout: 5000 })
  return modal
}

/** 便捷更新全局 Zustand store 状态 */
export async function updateStore(page: Page, partialState: Record<string, unknown>) {
  await page.evaluate((state) => {
    const store = (window as unknown as { __CCWEB_STORE__?: { setState: (s: unknown) => void } }).__CCWEB_STORE__
    if (store && typeof store.setState === 'function') {
      store.setState(state)
    }
  }, partialState)
}

/** 模拟 WebSocket 下发 session.status 消息 */
export async function dispatchWsSessionStatus(
  page: Page,
  payload: {
    sessionId: string
    status: 'idle' | 'running' | 'waiting_approval' | 'completed' | 'error'
    pendingApprovals?: number
    pendingToolName?: string
    title?: string
    seq?: number
  }
) {
  await page.evaluate((msg) => {
    const store = (window as unknown as {
      __CCWEB_STORE__?: {
        getState: () => {
          handleSessionStatus?: (m: unknown) => void
          updateSessionStatus?: (m: unknown) => void
          sessions?: Array<{ id: string; status?: string; isRunning?: boolean }>
        }
        setState: (s: unknown) => void
      }
    }).__CCWEB_STORE__

    if (store) {
      const state = store.getState()
      if (typeof state.handleSessionStatus === 'function') {
        state.handleSessionStatus(msg)
      } else if (typeof state.updateSessionStatus === 'function') {
        state.updateSessionStatus(msg)
      } else {
        const sessions = state.sessions ? [...state.sessions] : []
        const idx = sessions.findIndex((s) => s.id === msg.sessionId)
        if (idx >= 0) {
          sessions[idx] = { ...sessions[idx], ...msg, isRunning: msg.status === 'running' }
        } else {
          sessions.unshift({ id: msg.sessionId, title: msg.title ?? '会话', ...msg, isRunning: msg.status === 'running' })
        }
        store.setState({ sessions })
      }
    }
  }, { t: 'session.status', seq: payload.seq ?? Date.now(), ...payload })
}
