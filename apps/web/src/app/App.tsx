import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Editor } from '../editor/editor';
import { browserEnvironment, Engine } from '../engine';
import { canvasMeasure } from '../render/fonts';
import { frameworkOf } from '../interview/frameworks';
import { PROBLEMS } from '../interview/library';
import type { Problem } from '../interview/problems';
import { isRunning } from '../interview/timer';
import { logError } from '../shared/logger';
import { APP_NAME } from '../shared/appName';
import styles from './App.module.css';
import { Board } from './board/Board';
import type { ShareAction } from './board/ContextMenu';
import { useUi } from './board/useUi';
import { BoardName } from './BoardName';
import { CommandPalette } from './CommandPalette';
import { ExportDialog } from './ExportDialog';
import { FeedbackPanel } from './feedback/FeedbackPanel';
import { loadSettings, saveSettings } from './feedback/preflight';
import { PreflightDialog } from './feedback/PreflightDialog';
import { SelfReview } from './feedback/SelfReview';
import { useReviews } from './feedback/useReviews';
import { useSubmitted } from './feedback/useSubmitted';
import { Home } from './Home';
import { LocalModelDialog } from './localmodel/LocalModelDialog';
import { ModelChip } from './localmodel/ModelChip';
import { isReady, useLocalModel } from './localmodel/useLocalModel';
import { InterviewPanel } from './interview/InterviewPanel';
import { NewBoardDialog } from './interview/NewBoardDialog';
import { StepBar } from './interview/StepBar';
import { usePanel } from './interview/useInterview';
import { Outline } from './outline/Outline';
import { Calculator } from './palette/Calculator';
import { Dial } from './palette/Dial';
import type { ReviewRecord } from '../review/record';
import { SaveStatus } from './SaveStatus';
import { registerServiceWorker, type ApplyUpdate } from './serviceWorker';
import { SessionNotices } from './SessionNotices';
import { copyPicture, PLAIN, savePicture } from './share';
import { applyTheme, loadTheme, nextTheme, type ThemeChoice } from './theme';
import { Button, IconButton } from './ui/Button';
import { Logo } from './ui/Logo';
import { Slide } from './ui/Slide';
import { SettingsDialog } from './settings/SettingsDialog';
import { Tour } from './tour/Tour';
import { loadTourDone, saveTourDone, type TourShow } from './tour/tourState';
import { UpgradeDialog } from './UpgradeDialog';
import { useMedia } from './ui/useMedia';
import { usePresence } from './ui/usePresence';
import type { IconName } from './ui/icons';
import { useHome } from './useHome';
import { useSession } from './useSession';
import { useSidebar } from './useSidebar';

const THEME_ICON: Record<ThemeChoice, IconName> = { system: 'auto', light: 'sun', dark: 'moon' };

function createEditor(): Editor {
  const editor = new Editor(new Engine(browserEnvironment, canvasMeasure()), browserEnvironment);
  // Only the benchmark build exposes the editor; `pnpm check:bundle` fails if a release does.
  if (import.meta.env.MODE === 'bench') {
    // Nothing in the app sends a board anywhere yet, so the benchmark asks for its pictures itself.
    Object.assign(window, { aakarBench: editor, aakarBenchReview: () => import('./benchReview') });
  }
  return editor;
}

export function App() {
  const { t } = useTranslation();
  const [editor] = useState(createEditor);
  const [theme, setTheme] = useState(loadTheme);
  const [session, state] = useSession(editor, setTheme);
  const [update, setUpdate] = useState<ApplyUpdate | null>(null);
  const [home, setHome] = useHome();
  const [exporting, setExporting] = useState(false);
  const [calculating, setCalculating] = useState(false);
  const calculator = usePresence(calculating);
  const [commanding, setCommanding] = useState(false);
  /** The local model's window, with the review it was opened to write feedback for, if any. */
  const [modelWindow, setModelWindow] = useState<{ record?: ReviewRecord } | null>(null);
  const local = useLocalModel();
  const [outlining, setOutlining] = useState(false);
  const [settings, setSettings] = useState(false);
  /** The first-run tour: its offer, or the number of the stop it is at. */
  const [tour, setTour] = useState<'offer' | number | null>(null);
  /** Set while the New board dialog is open, with the problem it was opened for. */
  const [starting, setStarting] = useState<{ problem?: Problem } | null>(null);
  const sidebar = useSidebar(editor);
  // The wheel is put together the first time it is asked for, and kept after that, so that it can turn away.
  const [wheelWanted, setWheelWanted] = useState(false);
  if (sidebar.open && !wheelWanted) setWheelWanted(true);
  const panel = usePanel();
  // Beside the board the interview panel is a column, and it holds the style of the selection; on a phone or a
  // tablet held upright it is a sheet over the foot of the board (see interview.module.css), and the card stays up.
  const wide = useMedia('(min-width: 1024px)');
  const ui = useUi(editor);
  const framework = frameworkOf(state.meta.frameworkId);
  const reviews = useReviews(editor, session, state, () => panel.show('feedback'));
  const submitted = useSubmitted(session, state);

  useEffect(() => applyTheme(theme), [theme]);

  // A first visit is offered the tour once. Someone who already has boards is not interrupted.
  const asked = useRef(false);
  const ready = state.status === 'ready';
  useEffect(() => {
    if (!ready || asked.current) return;
    asked.current = true;
    if (loadTourDone()) return;
    void session.boards().then((list) => list.length <= 1 && setTour('offer'));
  }, [ready, session]);

  useEffect(() => {
    void registerServiceWorker((apply) => setUpdate(() => apply));
  }, []);

  const toggleSidebar = sidebar.toggle;
  const onBoard = !home && Boolean(state.boardId);
  const canSubmit = onBoard && !ui.readOnly;

  /** Which review has been looked at, so that the tab can mark a new one. */
  const newest = reviews.list.at(-1)?.id ?? null;
  const watching = panel.open && panel.tab === 'feedback';
  const [seen, setSeen] = useState<string | null>(null);
  const unseen = reviews.status === 'complete' && newest !== null && seen !== newest;
  if (watching && newest !== null && seen !== newest) setSeen(newest);
  const submit = () => {
    if (!canSubmit) return;
    panel.show('feedback');
    void reviews.submit();
  };
  /** Written feedback for a built-in review: at once if a model is ready, and otherwise after setting one up. */
  const writeLocally = (record: ReviewRecord) => {
    if (isReady(local.state)) void reviews.explainLocally(record);
    else setModelWindow({ record });
  };
  const copyPasteInstead = () => {
    setModelWindow(null);
    saveSettings({ ...loadSettings(), engine: 'manual' });
    submit();
  };
  const selfReview = () => {
    if (!canSubmit) return;
    panel.show('feedback');
    void reviews.startSelfReview();
  };
  useEffect(() => {
    // Alt and a number goes to that step. In a text field it may be typing a character, so is left.
    const goToStep = (event: KeyboardEvent) => {
      const number = /^Digit([1-9])$/.exec(event.code)?.[1];
      const step = number && framework.steps[Number(number) - 1];
      const typing = event.target instanceof Element && event.target.closest('input, textarea, select');
      if (!step || !onBoard || typing || document.querySelector('dialog:modal')) return;
      event.preventDefault();
      event.stopPropagation();
      editor.finish();
      void session.setStep(step.id);
    };
    // Read before the board's own shortcuts, and from inside a text field too.
    const onCommand = (event: KeyboardEvent) => {
      if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) return goToStep(event);
      // Submits from anywhere, a text field included.
      if (event.key === 'Enter' && event.shiftKey && (event.ctrlKey || event.metaKey) && !event.altKey) {
        if (!canSubmit || document.querySelector('dialog:modal')) return;
        event.preventDefault();
        event.stopPropagation();
        return submit();
      }
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
      const key = event.code === 'Backslash' ? '\\' : event.key.toLowerCase();
      // A dialog already open keeps the keys to itself.
      if (!['k', 'b', '\\'].includes(key) || document.querySelector('dialog:modal')) return;
      event.preventDefault();
      if (key === 'b') return toggleSidebar();
      if (key === '\\') return panel.toggle();
      editor.finish();
      setCommanding(true);
    };
    window.addEventListener('keydown', onCommand, true);
    return () => window.removeEventListener('keydown', onCommand, true);
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.shiftKey && event.altKey && event.code === 'KeyD') {
        event.preventDefault();
        setTheme(nextTheme);
      }
      // The list of shortcuts is in Settings. A question mark typed into a field is only a character.
      const typing = event.target instanceof Element && event.target.closest('input, textarea, select');
      if (
        event.key === '?' &&
        !typing &&
        !event.ctrlKey &&
        !event.metaKey &&
        !document.querySelector('dialog:modal')
      ) {
        event.preventDefault();
        setSettings(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const startTour = async () => {
    const { sampleFile } = await import('../data/sample/sample');
    await session.importFile(await sampleFile(t('sample.title'), browserEnvironment.id(), Date.now()));
    setHome(false);
    panel.show('problem');
    setTour(0);
  };
  const endTour = (how: 'done' | 'skipped') => {
    saveTourDone(how);
    setTour(null);
  };
  const showStop = (what: TourShow) => {
    if (what === 'palette') {
      if (!sidebar.open) toggleSidebar();
    } else panel.show(what);
  };

  /** From the right-click menu: the selection, or everything when nothing is selected. */
  const share = (action: ShareAction) => {
    const ids = [...editor.engine.selection];
    const drawing = session.drawing(ids.length ? ids : null);
    const work = async () => {
      if (action === 'exportFrame') {
        const frame = editor.selectedElements()[0];
        const title = frame?.type === 'frame' && frame.name ? frame.name : drawing.title;
        await savePicture({ ...drawing, title }, PLAIN);
      } else {
        const format = action === 'copyPng' ? 'png' : 'svg';
        session.notify({ key: `export.${await copyPicture(drawing, { ...PLAIN, format })}` });
      }
    };
    void work().catch((error: unknown) => {
      logError('export failed', error);
      session.notify({ key: 'export.failed' });
    });
  };

  const notices = <SessionNotices session={session} state={state} />;
  const exportable = state.status === 'ready' || state.status === 'readonly';

  const actions = {
    toggleSidebar,
    openCalculator: () => setCalculating(true),
    openHome: () => setHome(true),
    openExport: () => setExporting(true),
    openLocalModel: () => setModelWindow({}),
    openSettings: () => setSettings(true),
    startTour: () => void startTour(),
    openBoard: (id: string) => {
      setHome(false);
      void session.open(id);
    },
    newBoard: (problem?: Problem) => {
      editor.finish();
      setStarting({ problem });
    },
    togglePanel: panel.toggle,
    submit,
    selfReview,
    toggleOutline: () => setOutlining((open) => !open),
    setStep: (stepId: string) => void session.setStep(stepId),
    toggleTimer: () => void (isRunning(state.meta.timer) ? session.pauseTimer() : session.startTimer()),
    setTheme,
  };

  // Not a component: the board calls it with what it would show of the style of the selection.
  const renderPanel = (style: ReactNode) => (
    <Slide show={panel.open} width={panel.width}>
      <InterviewPanel
        editor={editor}
        session={session}
        state={state}
        panel={panel}
        unseen={unseen}
        style={style}
        feedback={
          <FeedbackPanel
            editor={editor}
            reviews={reviews}
            problemId={state.meta.problem.id}
            onLocal={writeLocally}
          />
        }
      />
    </Slide>
  );

  return (
    <div className={styles.shell}>
      <header className={styles.topBar}>
        <span className={styles.mark}>
          <Logo size={24} />
        </span>
        <h1 className={styles.name}>{APP_NAME}</h1>
        <Button
          icon="boards"
          collapse
          aria-pressed={home}
          disabled={!state.boardId}
          onClick={() => setHome(!home)}
        >
          {t('boards.open')}
        </Button>
        {onBoard && <BoardName session={session} state={state} />}
        <div className={styles.end}>
          {onBoard && !ui.readOnly && (
            <>
              <Button
                variant="ghost"
                icon="components"
                collapse
                aria-pressed={sidebar.open}
                onClick={toggleSidebar}
              >
                {t('palette.open')}
              </Button>
              <Button
                variant="ghost"
                icon="calculator"
                collapse
                aria-pressed={calculating}
                onClick={() => setCalculating(!calculating)}
              >
                {t('calculator.open')}
              </Button>
            </>
          )}
          <Button variant="ghost" icon="search" collapse onClick={() => setCommanding(true)}>
            {t('commands.button')}
          </Button>
          {!home && (
            <Button icon="export" collapse disabled={!exportable} onClick={() => setExporting(true)}>
              {t('export.open')}
            </Button>
          )}
          <ModelChip onOpen={() => setModelWindow({})} />
          <Button variant="ghost" icon="settings" collapse onClick={() => setSettings(true)}>
            {t('settings.open')}
          </Button>
          <span className={styles.sep} aria-hidden="true" />
          {onBoard && (
            <Button
              variant="primary"
              icon="send"
              disabled={ui.readOnly}
              aria-label={t('feedback.submit')}
              aria-keyshortcuts="Control+Shift+Enter Meta+Shift+Enter"
              onClick={submit}
            >
              <span className={styles.long}>{t('feedback.submit')}</span>
              <span className={styles.short}>{t('feedback.submitShort')}</span>
            </Button>
          )}
          <IconButton
            className={styles.themeButton}
            label={t('theme.label', { choice: t(`theme.${theme}`) })}
            icon={THEME_ICON[theme]}
            onClick={() => setTheme(nextTheme)}
          />
        </div>
      </header>
      {update && (
        <output className={styles.banner}>
          <span>{t('update.ready')}</span>
          <button type="button" className={styles.button} onClick={update}>
            {t('update.reload')}
          </button>
        </output>
      )}
      {onBoard && (
        <StepBar editor={editor} session={session} state={state} panel={panel} stepColours={ui.stepColours} />
      )}
      {home && (
        <Home session={session} state={state} onClose={() => setHome(false)} onNewBoard={actions.newBoard}>
          {notices}
        </Home>
      )}
      {!home && !state.boardId && <main className={styles.opening} aria-busy="true" />}
      {!home && state.boardId && (
        <Board
          // A different board starts with fresh canvases and no menus left open.
          key={state.boardId}
          editor={editor}
          status={<SaveStatus state={state} />}
          onBoardFile={(file) => void session.importFile(file)}
          onShare={share}
          steps={framework.steps}
          outline={{
            open: outlining,
            toggle: actions.toggleOutline,
            view: (
              <Outline
                editor={editor}
                framework={framework}
                notes={state.notes}
                readOnly={ui.readOnly}
                onClose={() => setOutlining(false)}
              />
            ),
          }}
          styleInPanel={panel.open && wide}
          panel={renderPanel}
          sidebar={
            wheelWanted && (
              <Dial
                editor={editor}
                find={sidebar.find}
                open={sidebar.open}
                onClose={sidebar.close}
                onPlaced={sidebar.placed}
              />
            )
          }
          tools={
            calculator.mounted && (
              <Calculator
                shown={calculator.shown}
                editor={editor}
                session={session}
                readOnly={ui.readOnly}
                onClose={() => setCalculating(false)}
              />
            )
          }
        >
          {notices}
        </Board>
      )}
      {commanding && (
        <CommandPalette
          session={session}
          sources={{
            editor,
            ui,
            app: actions,
            editing: onBoard,
            boardId: state.boardId,
            framework,
            problems: PROBLEMS,
            timing: isRunning(state.meta.timer),
          }}
          onClose={() => setCommanding(false)}
        />
      )}
      {starting && (
        <NewBoardDialog
          problem={starting.problem}
          done={submitted}
          onClose={() => setStarting(null)}
          onStart={(setup) => {
            setStarting(null);
            // Gone to once it is there, so that the old board is not shown for a moment.
            void session.newBoard(setup).then(() => {
              setHome(false);
              if (setup.problem.title || setup.problem.summary) panel.show('problem');
            });
          }}
        />
      )}
      {reviews.preflight && (
        <PreflightDialog
          flight={reviews.preflight}
          onCancel={reviews.closePreflight}
          onBuiltin={(review) => void reviews.runBuiltin(review)}
          onLocal={(review) => void reviews.runLocal(review)}
          onSaveManual={(review, events, options) => void reviews.saveManual(review, events, options)}
        />
      )}
      {reviews.rating && (
        <SelfReview
          rating={reviews.rating}
          onSave={(ratings) => void reviews.saveSelfReview(ratings)}
          onClose={reviews.closeSelfReview}
        />
      )}
      {modelWindow && (
        <LocalModelDialog
          onClose={() => setModelWindow(null)}
          onCopyPaste={copyPasteInstead}
          onReady={
            modelWindow.record
              ? () => {
                  const { record } = modelWindow;
                  setModelWindow(null);
                  if (record) void reviews.explainLocally(record);
                }
              : undefined
          }
        />
      )}
      {settings && (
        <SettingsDialog
          session={session}
          state={state}
          theme={theme}
          onTheme={setTheme}
          onTour={() => void startTour()}
          onBoards={() => setHome(true)}
          onClose={() => setSettings(false)}
        />
      )}
      {tour !== null && (
        <Tour
          at={tour}
          onStart={() => void startTour()}
          onSkip={() => endTour('skipped')}
          onGo={setTour}
          onShow={showStop}
          onFinish={() => endTour('done')}
        />
      )}
      <UpgradeDialog />
      {exporting && <ExportDialog editor={editor} session={session} onClose={() => setExporting(false)} />}
    </div>
  );
}
