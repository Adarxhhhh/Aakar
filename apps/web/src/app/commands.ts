/** Everything the command palette can do (section 13.6). */
import type { TFunction } from 'i18next';
import type { Editor, UiState } from '../editor/editor';
import { TOOLS } from '../editor/tools';
import type { SavedTemplate } from '../files/template';
import type { Framework } from '../interview/frameworks';
import type { Problem } from '../interview/problems';
import { COMPONENTS } from '../palette/catalogue';
import { TEMPLATES } from '../palette/templates';
import type { BoardSummary } from '../storage/boards';
import { insertSaved } from './palette/insert';
import { THEME_CHOICES, type ThemeChoice } from './theme';

export interface Command {
  id: string;
  label: string;
  words?: readonly string[];
  /** A shortcut or a kind, shown on the right. */
  hint?: string;
  run: () => void;
}

/** What only the app can do. */
export interface AppActions {
  toggleSidebar: () => void;
  openCalculator: () => void;
  openHome: () => void;
  openExport: () => void;
  openLocalModel: () => void;
  openSettings: () => void;
  startTour: () => void;
  openBoard: (id: string) => void;
  /** Opens the New board dialog, with a problem already chosen if one is given. */
  newBoard: (problem?: Problem) => void;
  togglePanel: () => void;
  toggleOutline: () => void;
  submit: () => void;
  selfReview: () => void;
  setStep: (stepId: string) => void;
  toggleTimer: () => void;
  setTheme: (theme: ThemeChoice) => void;
}

export interface CommandSources {
  t: TFunction;
  editor: Editor;
  ui: UiState;
  app: AppActions;
  boards: readonly BoardSummary[];
  templates: readonly SavedTemplate[];
  /** The open board is on screen and may be changed. */
  editing: boolean;
  boardId: string | null;
  framework: Framework;
  problems: readonly Problem[];
  timing: boolean;
}

/** `mod` is Cmd on a Mac and Ctrl elsewhere. */
const mod = () => (/Mac|iP(hone|ad)/.test(navigator.userAgent) ? '⌘' : 'Ctrl+');

function addCommands({ t, editor }: CommandSources): Command[] {
  return COMPONENTS.flatMap((def) => [
    {
      id: `add:${def.kind}`,
      label: t('commands.add', { name: def.name }),
      words: [...def.tech, ...def.also],
      run: () => editor.placeComponent(def.kind),
    },
    ...def.tech.map((tech) => ({
      id: `tech:${def.kind}:${tech}`,
      label: t('commands.add', { name: tech }),
      words: [def.name],
      hint: def.name,
      run: () => editor.placeComponent(def.kind, { tech }),
    })),
  ]);
}

function templateCommands({ t, editor, templates }: CommandSources): Command[] {
  const insert = (id: string, name: string, run: () => void) => ({
    id: `template:${id}`,
    label: t('commands.insert', { name }),
    hint: t('commands.template'),
    run,
  });
  return [
    ...TEMPLATES.map((one) => insert(one.id, one.name, () => editor.insertTemplate(one))),
    ...templates.map((one) => insert(one.id, one.name, () => void insertSaved(editor, one))),
  ];
}

function selectionCommands({ t, editor, ui }: CommandSources): Command[] {
  if (!ui.selected) return [];
  return [
    { id: 'duplicate', label: t('menu.duplicate'), hint: `${mod()}D`, run: () => editor.duplicate() },
    { id: 'delete', label: t('menu.delete'), hint: 'Del', run: () => editor.deleteSelection() },
    ...(ui.canGroup
      ? [{ id: 'group', label: t('menu.group'), hint: `${mod()}G`, run: () => editor.group() }]
      : []),
    ...(ui.canUngroup ? [{ id: 'ungroup', label: t('menu.ungroup'), run: () => editor.ungroup() }] : []),
    { id: 'lock', label: t('commands.lock'), run: () => editor.toggleLock() },
    ...(['front', 'back', 'forward', 'backward'] as const).map((to) => ({
      id: `order:${to}`,
      label: t(`menu.${to}`),
      run: () => editor.reorder(to),
    })),
  ];
}

function editCommands(sources: CommandSources): Command[] {
  const { t, editor, app } = sources;
  return [
    ...TOOLS.map(({ id, keys }) => ({
      id: `tool:${id}`,
      label: t('commands.tool', { name: t(`tool.${id}`) }),
      hint: keys[0].toUpperCase(),
      run: () => editor.setTool(id),
    })),
    { id: 'undo', label: t('bar.undo'), hint: `${mod()}Z`, run: () => editor.undo() },
    { id: 'redo', label: t('bar.redo'), run: () => editor.redo() },
    { id: 'selectAll', label: t('menu.selectAll'), hint: `${mod()}A`, run: () => editor.selectAll() },
    ...selectionCommands(sources),
    { id: 'numberFlows', label: t('inspector.numberAll'), run: () => editor.numberFlows() },
    { id: 'calculator', label: t('calculator.title'), run: app.openCalculator },
    { id: 'sidebar', label: t('commands.sidebar'), hint: `${mod()}B`, run: app.toggleSidebar },
    ...addCommands(sources),
    ...templateCommands(sources),
  ];
}

function interviewCommands({ t, editor, app, framework, timing, ui }: CommandSources): Command[] {
  return [
    ...framework.steps.map((step, index) => ({
      id: `step:${step.id}`,
      label: t('commands.step', { name: step.title }),
      hint: `Alt+${index + 1}`,
      run: () => app.setStep(step.id),
    })),
    ...(ui.readOnly
      ? []
      : [
          { id: 'submit', label: t('commands.submit'), hint: `${mod()}Shift+Enter`, run: app.submit },
          { id: 'selfReview', label: t('commands.selfReview'), run: app.selfReview },
          {
            id: 'timer',
            label: t(timing ? 'commands.timerPause' : 'commands.timerStart'),
            run: app.toggleTimer,
          },
        ]),
    { id: 'panel', label: t('commands.panel'), hint: `${mod()}\\`, run: app.togglePanel },
    { id: 'colours', label: t('commands.colours'), run: () => editor.toggleStepColours() },
  ];
}

function viewCommands({ t, editor, app }: CommandSources): Command[] {
  return [
    { id: 'fit', label: t('commands.fit'), hint: 'Shift+1', run: () => editor.zoomToFit() },
    { id: 'zoom', label: t('commands.zoom'), run: () => editor.resetZoom() },
    { id: 'grid', label: t('commands.grid'), run: () => editor.toggleGrid() },
    { id: 'snap', label: t('commands.snap'), run: () => editor.toggleSnap() },
    { id: 'outline', label: t('commands.outline'), run: app.toggleOutline },
    { id: 'export', label: t('export.open'), run: app.openExport },
  ];
}

export function commandsFor(sources: CommandSources): Command[] {
  const { t, app, boards, boardId, editing, ui } = sources;
  const onBoard = editing ? [...viewCommands(sources), ...interviewCommands(sources)] : [];
  const changes = editing && !ui.readOnly ? editCommands(sources) : [];
  return [
    ...changes,
    ...onBoard,
    { id: 'newBoard', label: t('boards.new'), run: () => app.newBoard() },
    { id: 'home', label: t('boards.home'), run: app.openHome },
    {
      id: 'localModel',
      label: t('commands.localModel'),
      words: ['ollama', 'ai', 'download'],
      run: app.openLocalModel,
    },
    {
      id: 'settings',
      label: t('commands.settings'),
      words: ['preferences', 'delete', 'data'],
      run: app.openSettings,
    },
    { id: 'tour', label: t('commands.tour'), words: ['welcome', 'sample', 'help'], run: app.startTour },
    ...THEME_CHOICES.map((choice) => ({
      id: `theme:${choice}`,
      label: t('theme.label', { choice: t(`theme.${choice}`) }),
      run: () => app.setTheme(choice),
    })),
    ...boards
      .filter((board) => board.id !== boardId)
      .map((board) => ({
        id: `board:${board.id}`,
        label: t('commands.open', { name: board.title }),
        run: () => app.openBoard(board.id),
      })),
    // Last, so that fifty of them do not stand between an empty search and everything else.
    ...sources.problems.map((problem) => ({
      id: `problem:${problem.id}`,
      label: t('commands.problem', { name: problem.title }),
      words: problem.aliases,
      run: () => app.newBoard(problem),
    })),
  ];
}
