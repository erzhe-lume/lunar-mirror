import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import type {
  DrawnCard,
  JournalEntry,
  PrivateCard,
  Settings,
} from './types'
import { setBgmVolume, startBgm, stopBgm } from './lib/bgm'
import { detectSafetyConcern, type SafetyKind } from './lib/crisis'
import { applyTheme } from './lib/theme'
import { unlockSpeechAudio } from './lib/speech'
import {
  clearPrivateCard,
  loadPrivateCard,
  privateCardEligible,
  savePrivateCard,
} from './lib/private-card'
import {
  clearNavigation,
  clearReadingSnapshot,
  deleteEntry,
  listEntries,
  loadNavigation,
  loadSettings,
  saveEntries,
  saveEntry,
  saveNavigation,
  saveSettings,
} from './lib/storage'
import Background from './components/Background'
import Intro from './components/Intro'
import PosterFrame from './components/PosterFrame'
import SafetyGate from './components/SafetyGate'
import SealMark from './components/SealMark'
import HomeView from './views/HomeView'
import PrivateCardModal from './components/PrivateCardModal'
import './App.css'
import './visual-polish.css'
import './model-manager.css'
import './ring-timeline.css'
import './ring-ritual.css'
import './theme.css'
import './visual-refresh.css'
import './moon-silver.css'

const SettingsModal = lazy(() => import('./components/SettingsModal'))
const DrawView = lazy(() => import('./views/DrawView'))
const ReadingView = lazy(() => import('./views/ReadingView'))
const JournalView = lazy(() => import('./views/JournalView'))
const MirrorView = lazy(() => import('./views/MirrorView'))

type View = 'home' | 'draw' | 'reading' | 'journal' | 'mirror'

const VIEWS: View[] = ['home', 'draw', 'reading', 'journal', 'mirror']

const hashFor = (view: View) => `#/${view}`

const INTRO_SEEN_KEY = 'lunar-mirror.intro-seen'

function introSeen(): boolean {
  try {
    return localStorage.getItem(INTRO_SEEN_KEY) === '1'
  } catch {
    return false
  }
}

function viewFromHash(): View | null {
  const value = window.location.hash.replace(/^#\/?/, '').split('/')[0]
  return VIEWS.includes(value as View) ? (value as View) : null
}

interface Draft {
  question: string
  snapshot?: string
  querent?: string
}

interface Session extends Draft {
  cards: DrawnCard[]
}

export default function App() {
  const [restored] = useState(() => loadNavigation())
  const [initialHash] = useState(() => window.location.hash)
  const [initialRoute] = useState<View | null>(() => viewFromHash())
  const initialView = (() => {
    if (initialHash && !initialRoute) return 'home'
    if (initialRoute === 'reading' && !restored?.session) return 'home'
    if (initialRoute === 'draw' && !restored?.draft) return 'home'
    return initialRoute ?? restored?.view ?? 'home'
  })()
  const [view, setView] = useState<View>(initialView)
  const [settings, setSettings] = useState<Settings>(() => loadSettings())
  const [entries, setEntries] = useState<JournalEntry[]>([])
  const [entriesReady, setEntriesReady] = useState(false)
  const [privateCard, setPrivateCard] = useState<PrivateCard | null>(() =>
    loadPrivateCard(),
  )
  const [privateOpen, setPrivateOpen] = useState(false)
  const [draft, setDraft] = useState<Draft | null>(
    () => restored?.draft ?? null,
  )
  const [session, setSession] = useState<Session | null>(
    () => restored?.session ?? null,
  )
  const [readingSaved, setReadingSaved] = useState(
    () => restored?.readingSaved ?? false,
  )
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [safetyGate, setSafetyGate] = useState<{
    querent?: string
    kind: SafetyKind
  } | null>(null)
  const [introOpen, setIntroOpen] = useState(() => {
    if (initialHash) return false
    if (introSeen()) return false
    return initialView === 'home'
  })
  const [entered, setEntered] = useState(() => !introOpen)
  const firstHistoryRef = useRef(true)
  const skipHistoryRef = useRef(false)
  const viewRef = useRef(view)
  const navStateRef = useRef({ session, draft })
  const bgmVolumeRef = useRef(settings.bgmVolume)

  useEffect(() => {
    const unlock = () => unlockSpeechAudio()
    window.addEventListener('pointerdown', unlock, { once: true, passive: true })
    window.addEventListener('keydown', unlock, { once: true })
    return () => {
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('keydown', unlock)
    }
  }, [])

  useEffect(() => {
    viewRef.current = view
  }, [view])

  useEffect(() => {
    navStateRef.current = { session, draft }
  }, [session, draft])

  useEffect(() => {
    const hash = hashFor(view)
    if (firstHistoryRef.current) {
      firstHistoryRef.current = false
      if (window.location.hash.startsWith(hash)) {
        window.history.replaceState(
          { ...(window.history.state ?? {}), view },
          '',
          window.location.hash,
        )
      } else {
        window.history.replaceState({ view }, '', hash)
      }
      return
    }
    if (skipHistoryRef.current) {
      skipHistoryRef.current = false
      return
    }
    const hashMatchesView =
      window.location.hash === hash ||
      window.location.hash.startsWith(`${hash}/`)
    if (window.history.state?.view === view && hashMatchesView) {
      return
    }
    window.history.pushState({ view }, '', hash)
  }, [view])

  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      const target =
        VIEWS.includes(event.state?.view as View)
          ? (event.state.view as View)
          : viewFromHash()
      if (!target) return
      let next = target
      if (next === 'reading' && !navStateRef.current.session) next = 'home'
      if (next === 'draw' && !navStateRef.current.draft) next = 'home'
      skipHistoryRef.current = true
      if (next !== target) {
        window.history.replaceState({ view: next }, '', hashFor(next))
      }
      if (next !== viewRef.current) {
        setView(next)
      } else {
        skipHistoryRef.current = false
      }
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  useEffect(() => {
    void listEntries()
      .then((list) => {
        setEntries(list)
        setEntriesReady(true)
      })
      .catch(() => {
        setEntries([])
        setEntriesReady(true)
      })
  }, [])

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [view])

  useEffect(() => {
    if (view === 'home') {
      clearNavigation()
      return
    }
    saveNavigation({
      version: 1,
      view,
      draft,
      session,
      readingSaved,
    })
  }, [view, draft, session, readingSaved])

  useEffect(() => {
    if (!settings.bgmEnabled) {
      stopBgm()
      return
    }
    startBgm(bgmVolumeRef.current)
    const unlock = () => startBgm(bgmVolumeRef.current)
    window.addEventListener('pointerdown', unlock, { once: true })
    return () => {
      window.removeEventListener('pointerdown', unlock)
      stopBgm()
    }
  }, [settings.bgmEnabled])

  useEffect(() => {
    bgmVolumeRef.current = settings.bgmVolume
    setBgmVolume(settings.bgmVolume)
  }, [settings.bgmVolume])

  useEffect(() => {
    applyTheme(settings.theme)
  }, [settings.theme])

  useEffect(() => {
    const titles: Record<View, string> = {
      home: '月鉴 · 塔罗自省',
      draw: '抽牌 · 月鉴',
      reading: '照见 · 月鉴',
      journal: '时间线 · 月鉴',
      mirror: '镜面 · 月鉴',
    }
    document.title = titles[view]
  }, [view])

  const confirmLeaveReading = (): boolean => {
    if (view !== 'reading' || readingSaved) return true
    return window.confirm(
      '这次对话还没有生成自省记录。离开后仍可返回；如果开始新的抽牌，它将不会保存。确定离开吗？',
    )
  }

  const goHome = () => {
    if (!confirmLeaveReading()) return
    setView('home')
  }

  const openJournal = () => {
    if (!confirmLeaveReading()) return
    setView('journal')
  }

  const openJournalEntry = (id: string) => {
    if (!confirmLeaveReading()) return
    window.history.pushState(
      { view: 'journal', entryId: id },
      '',
      `#/journal/${encodeURIComponent(id)}`,
    )
    setView('journal')
  }

  const openMirror = () => {
    if (!confirmLeaveReading()) return
    setView('mirror')
  }

  const beginDraw = (question: string, snapshot?: string, querent?: string) => {
    const concern = detectSafetyConcern(question)
    if (concern) {
      setSafetyGate({ querent, kind: concern })
      return
    }
    clearReadingSnapshot()
    setSession(null)
    setReadingSaved(false)
    setDraft({ question, snapshot, querent })
    setView('draw')
  }

  const completeDraw = (cards: DrawnCard[]) => {
    if (!draft) {
      setView('home')
      return
    }
    setSession({ ...draft, cards })
    setReadingSaved(false)
    setView('reading')
  }

  const handleSaved = (entry: JournalEntry) => {
    setReadingSaved(true)
    setEntries((previous) => [entry, ...previous.filter((item) => item.id !== entry.id)])
    void saveEntry(entry).catch(() => {
      window.alert('记录保存失败，请检查浏览器的存储空间。')
    })
  }

  const persistPrivateCard = (next: PrivateCard | null) => {
    setPrivateCard(next)
    if (next) {
      if (!savePrivateCard(next)) {
        window.alert('第79张写入失败，请检查浏览器存储空间。')
      }
    } else {
      clearPrivateCard()
    }
  }

  const handleCreatePrivateCard = (card: PrivateCard) => {
    persistPrivateCard({ ...card, pending: true })
  }

  const handlePrivateShown = () => {
    if (privateCard?.pending) {
      persistPrivateCard({ ...privateCard, pending: false })
    }
  }

  const handleDeletePrivateCard = () => {
    persistPrivateCard(null)
    setPrivateOpen(false)
  }

  const canCreatePrivate = !privateCard && privateCardEligible(entries)

  const handleUpdateEntry = async (entry: JournalEntry) => {
    await saveEntry(entry)
    setEntries((previous) =>
      previous.map((item) => (item.id === entry.id ? entry : item)),
    )
  }

  const handleDeleteEntry = async (id: string) => {
    await deleteEntry(id)
    setEntries((previous) => previous.filter((item) => item.id !== id))
  }

  const handleImportEntries = async (
    imported: JournalEntry[],
    importedPrivateCard: PrivateCard | null,
  ) => {
    const existing = new Set(entries.map((entry) => entry.id))
    const added = imported.filter((entry) => !existing.has(entry.id)).length
    await saveEntries(imported)
    setEntries((previous) => {
      const merged = new Map(previous.map((entry) => [entry.id, entry]))
      imported.forEach((entry) => merged.set(entry.id, entry))
      return [...merged.values()].sort((a, b) => b.createdAt - a.createdAt)
    })
    let privateStatus: 'restored' | 'kept' | 'none' = 'none'
    if (importedPrivateCard) {
      if (privateCard) {
        privateStatus = 'kept'
      } else {
        persistPrivateCard(importedPrivateCard)
        privateStatus = 'restored'
      }
    }
    return { added, updated: imported.length - added, privateCard: privateStatus }
  }

  const persistSettings = (next: Settings) => {
    setSettings(next)
    if (!saveSettings(next)) {
      window.alert('设置已应用，但浏览器存储写入失败；刷新后可能会丢失。')
    }
    applyTheme(next.theme)
  }

  const handleSaveSettings = (next: Settings) => {
    persistSettings(next)
    setSettingsOpen(false)
  }

  const closeSettings = () => {
    applyTheme(settings.theme)
    setSettingsOpen(false)
  }

  const finishIntro = useCallback(() => {
    try {
      localStorage.setItem(INTRO_SEEN_KEY, '1')
    } catch {
      // 存储不可用时仅影响下次是否重播。
    }
    setEntered(true)
    setIntroOpen(false)
  }, [])

  return (
    <div className={`app ${introOpen ? 'is-intro' : 'is-entered'}`}>
      <Background />
      {!introOpen && <PosterFrame />}
      {entered && (
        <div className="app-inner">
        <header className="site-head">
          <button type="button" className="brand" onClick={goHome} aria-label="回到月鉴首页">
            <span className="brand-mark" aria-hidden="true">
              <SealMark />
            </span>
            <span className="brand-text">
              <strong>月鉴</strong>
              <em>LUNAR MIRROR</em>
            </span>
          </button>
          <nav className="site-nav" aria-label="主导航">
            <button
              type="button"
              className={`nav-btn ${view === 'mirror' ? 'is-active' : ''}`}
              onClick={openMirror}
            >
              镜面
            </button>
            <button
              type="button"
              className={`nav-btn ${view === 'journal' ? 'is-active' : ''}`}
              onClick={openJournal}
            >
              时间线
            </button>
            <button
              type="button"
              className="nav-btn"
              onClick={() => setSettingsOpen(true)}
            >
              设置
            </button>
          </nav>
        </header>

        <main className="view-shell" key={view}>
          <Suspense fallback={<div className="view-loading" aria-hidden="true" />}>
          {view === 'home' && (
            <HomeView
              settings={settings}
              entries={entries}
              privateCard={privateCard}
              privateEligible={canCreatePrivate}
              onOpenPrivateCard={() => setPrivateOpen(true)}
              onStart={beginDraw}
              onOpenJournal={openJournal}
              onOpenEntry={openJournalEntry}
              onOpenSettings={() => setSettingsOpen(true)}
            />
          )}
          {view === 'draw' && draft && (
            <DrawView
              question={draft.question}
              querent={draft.querent}
              soundEnabled={settings.soundEnabled}
              privateCard={privateCard}
              onPrivateShown={handlePrivateShown}
              onBack={goHome}
              onComplete={completeDraw}
            />
          )}
          {view === 'reading' && session && (
            <ReadingView
              settings={settings}
              question={session.question}
              querent={session.querent}
              snapshot={session.snapshot}
              cards={session.cards}
              privateCard={privateCard}
              privateEligible={canCreatePrivate}
              onOpenPrivateCard={() => setPrivateOpen(true)}
              onSaved={handleSaved}
              onHome={goHome}
              onJournal={openJournal}
            />
          )}
          {view === 'journal' && (
            <JournalView
              entries={entries}
              entriesReady={entriesReady}
              settings={settings}
              onBack={goHome}
              onUpdate={handleUpdateEntry}
              onDelete={handleDeleteEntry}
            />
          )}
          {view === 'mirror' && (
            <MirrorView
              entries={entries}
              privateCard={privateCard}
              onBack={goHome}
              onOpenJournal={openJournal}
              onOpenPrivateCard={() => setPrivateOpen(true)}
              onImport={handleImportEntries}
            />
          )}
          </Suspense>
        </main>

        <footer className="site-foot">
          <span>月鉴 · LUNAR MIRROR</span>
          <button
            type="button"
            className="foot-replay"
            onClick={() => setIntroOpen(true)}
          >
            重播开场
          </button>
          <span>塔罗不预言命运，只邀请你看见自己</span>
        </footer>
        </div>
      )}

      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsModal
            open={settingsOpen}
            settings={settings}
            onClose={closeSettings}
            onSave={handleSaveSettings}
            onPersist={persistSettings}
            onThemePreview={applyTheme}
          />
        </Suspense>
      )}
      {privateOpen && (
        <PrivateCardModal
          open={privateOpen}
          entries={entries}
          privateCard={privateCard}
          onClose={() => setPrivateOpen(false)}
          onCreate={handleCreatePrivateCard}
          onDelete={handleDeletePrivateCard}
          onQueue={() => {
            if (privateCard) {
              persistPrivateCard({ ...privateCard, pending: true })
            }
          }}
        />
      )}
      {safetyGate && (
        <SafetyGate
          key={safetyGate.kind}
          querent={safetyGate.querent}
          kind={safetyGate.kind}
          onClose={() => setSafetyGate(null)}
        />
      )}
      {introOpen && <Intro onDone={finishIntro} />}
    </div>
  )
}
