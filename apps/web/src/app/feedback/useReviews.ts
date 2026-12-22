/** The open board's reviews, and making one. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { check } from '../../check/run';
import { judge, judgedEvents, type Judged } from '../../localai/judge';
import { localModel } from '../../localai/browser';
import { classify, isCancel } from '../../localai/route';
import { untilVisible } from '../../localai/visible';
import type { Editor } from '../../editor/editor';
import { browserEnvironment } from '../../engine';
import { loadChecks, loadVectors } from '../../interview/library';
import type { BoardData } from '../../files/board';
import { recordOf } from '../../review/build';
import type { ReviewEvent } from '../../review/events';
import { manualEvents } from '../../review/manual';
import { pinsOf, noteWords } from '../../review/pinned';
import { previousOf } from '../../review/previous';
import { reviewHtml, reviewMarkdown } from '../../review/report';
import type { PreviousReview } from '../../serialize/digest';
import { slug } from '../../files/archive';
import { sha256 } from '../../files/images';
import i18n from '../i18n';
import { download } from '../download';
import { makeRecord, type ReviewOptions, type ReviewRecord } from '../../review/record';
import { selfEvents, type Ratings } from '../../review/self';
import { buildReview, type Review } from '../../serialize/reviewInput';
import { logError } from '../../shared/logger';
import { saveAsZip, saveToFolder } from './packet';
import type { Session, SessionState } from '../../storage/session';

/** `empty`: nothing to check yet. `unsaved`: shown, but the board cannot be written to. */
export type ReviewStatus =
  | 'idle'
  | 'preparing'
  | 'writing'
  | 'complete'
  | 'empty'
  | 'failed'
  | 'cancelled'
  | 'unsaved'
  | 'localFailed'
  | 'localNone';

/** Where written feedback has got to: the step being written, of how many, and by which model. */
export interface Writing {
  n: number;
  total: number;
  model: string | null;
}

export interface SelfReviewing {
  review: Review;
  /** What the built-in check saw, to show beside each rating. */
  seen: ReviewRecord;
}

/** The board as it was when Submit was pressed: later edits do not change what is reviewed. */
export interface Preflighting {
  board: BoardData;
  now: number;
  /** Of the whole board, for what the dialog shows before anything is chosen. */
  review: Review;
  /** The last review of this board, so that a re-review is told what has changed. */
  previous?: PreviousReview;
}

interface Kept {
  boardId: string | null;
  list: readonly ReviewRecord[];
}

export function useReviews(
  editor: Editor,
  session: Session,
  state: SessionState,
  /** Brings the feedback tab forward, for a click on a pin. */
  onPinned: () => void = () => undefined,
) {
  const [kept, setKept] = useState<Kept>({ boardId: null, list: [] });
  const [status, setStatus] = useState<ReviewStatus>('idle');
  const [chosen, setChosen] = useState<string | null>(null);
  const [rating, setRating] = useState<SelfReviewing | null>(null);
  /** A review of a board that could not keep it. */
  const [passing, setPassing] = useState<{ boardId: string; record: ReviewRecord } | null>(null);
  const [preflight, setPreflight] = useState<Preflighting | null>(null);
  /** The review being written by a local model, with the steps done so far, shown in place of the saved one. */
  const [live, setLive] = useState<ReviewRecord | null>(null);
  const [writing, setWriting] = useState<Writing | null>(null);
  const running = useRef<AbortController | null>(null);
  const [pinsOn, setPinsOn] = useState(false);
  /** The suggestion a pin was clicked for; `n` makes the same pin clicked twice count twice. */
  const [focus, setFocus] = useState<{ suggestion: string; n: number } | null>(null);
  const opened = useRef(onPinned);
  useEffect(() => {
    opened.current = onPinned;
  });
  const { boardId, reviewed } = state;

  useEffect(() => {
    let stale = false;
    session.reviews().then(
      (list) => !stale && setKept({ boardId, list }),
      (error: unknown) => logError('reviews not read', error),
    );
    return () => {
      stale = true;
    };
  }, [session, boardId, reviewed]);

  // Another board starts with nothing said about it, and nothing still running.
  const [shownFor, setShownFor] = useState(boardId);
  if (shownFor !== boardId) {
    setShownFor(boardId);
    setStatus('idle');
    setChosen(null);
    setRating(null);
    setPreflight(null);
    setLive(null);
    setWriting(null);
    setPinsOn(false);
    setFocus(null);
  }
  useEffect(() => () => running.current?.abort(), [boardId]);

  const stored = kept.boardId === boardId ? kept.list : [];
  const list =
    passing?.boardId === boardId && !stored.some((one) => one.id === passing.record.id)
      ? [...stored, passing.record]
      : stored;
  const current = list.find((one) => one.id === chosen) ?? list.at(-1) ?? null;

  const pins = useMemo(() => (current ? pinsOf(current) : []), [current]);
  useEffect(() => {
    if (!pinsOn || !pins.length) return;
    editor.showPins(pins, (suggestion) => {
      setFocus((before) => ({ suggestion, n: (before?.n ?? 0) + 1 }));
      opened.current();
    });
    return () => editor.showPins(null);
  }, [editor, pins, pinsOn]);

  const keep = async (board: string, record: ReviewRecord) => {
    const saved = await session.saveReview(board, record);
    if (!saved) setPassing({ boardId: board, record });
    setChosen(record.id);
    setStatus(saved ? 'complete' : 'unsaved');
  };

  /** Takes the board as it is now, and runs the built-in check on it, or on the review it is given. */
  const prepare = async (signal: AbortSignal, given?: Review) => {
    const board = session.reviewBoard();
    const now = Date.now();
    const review = given ?? buildReview(board, { now });
    if (review.input.lints.some((lint) => lint.severity === 'error')) return null;
    const [checks, vectors] = await Promise.all([
      loadChecks(board.meta.problem.id),
      loadVectors(board.meta.problem.id),
    ]);
    const events = await check({ input: review.input, checks, vectors }, signal);
    const id = browserEnvironment.id();
    return { review, seen: await recordOf(review, events, { id, now, engine: 'builtin' }) };
  };

  const run = async (then: (made: SelfReviewing, board: string) => Promise<void> | void, given?: Review) => {
    if (!boardId || running.current) return;
    const abort = new AbortController();
    running.current = abort;
    setStatus('preparing');
    try {
      const made = await prepare(abort.signal, given);
      if (abort.signal.aborted) return;
      if (made) await then(made, boardId);
      else setStatus('empty');
    } catch (error) {
      if (!abort.signal.aborted) {
        logError('check failed', error);
        setStatus('failed');
      }
    } finally {
      if (running.current === abort) running.current = null;
    }
  };

  /**
   * Asks the local model to judge the design, one step at a time, showing each step as it is judged. The built-in
   * check is not run: every score and finding is the model's, and the app only adds the scores up.
   */
  const write = async ({ input, ids }: Review, board: string, abort: AbortController) => {
    const id = browserEnvironment.id();
    const now = Date.now();
    const inputHash = await sha256(new TextEncoder().encode(JSON.stringify(input)));
    let latest: Judged | undefined;
    let model: string | null = null;
    const made = (judged: Judged) =>
      makeRecord({
        id,
        createdAt: now,
        engine: 'local',
        model: model ?? undefined,
        inputHash,
        ids,
        input,
        events: judgedEvents(judged, input, model ?? ''),
      });
    setStatus('writing');
    setWriting({ n: 0, total: 0, model: null });
    try {
      let generator = await localModel.model();
      model = generator.label;
      const hooks = {
        signal: abort.signal,
        visible: () => untilVisible(abort.signal),
        onStart: (_: string, at: number, total: number) => setWriting({ n: at + 1, total, model }),
        onStep: (judged: Judged) => {
          latest = judged;
          if (judged.written.length) setLive(made(judged));
        },
      };
      let result: Judged;
      try {
        result = await judge(input, ids, generator, hooks);
      } catch (error) {
        if (abort.signal.aborted || isCancel(error) || classify(error) !== 'gpu') throw error;
        // The graphics card was lost: the model is loaded again, once, and carries on from the step it was at.
        generator = await localModel.reload();
        model = generator.label;
        result = await judge(input, ids, generator, hooks, latest);
      }
      if (!result.written.length) {
        setLive(null);
        return setStatus('localNone');
      }
      await keep(board, made(result));
    } catch (error) {
      const stopped = abort.signal.aborted || isCancel(error);
      // What was judged before a stop is kept; the steps not reached stay out of the total, and the review says so.
      if (latest?.written.length) await keep(board, made(latest));
      else {
        setLive(null);
        if (!stopped) {
          logError('local judgement failed', error);
          setStatus('localFailed');
        }
      }
    } finally {
      setWriting(null);
    }
  };

  return {
    list,
    current,
    /** What the tab shows: a review being written, or else the one chosen. */
    shown: live && !list.some((one) => one.id === live.id) ? live : current,
    writing,
    /** Has the local model judge the design a built-in review was of, without the check's findings. */
    explainLocally: async (record: ReviewRecord) => {
      if (!boardId || running.current) return;
      const abort = new AbortController();
      running.current = abort;
      try {
        await write({ input: record.input, ids: record.ids }, boardId, abort);
      } finally {
        if (running.current === abort) running.current = null;
      }
    },
    /** The local model's own judgement of the board; the built-in check is not run. */
    runLocal: async (review: Review) => {
      setPreflight(null);
      if (!boardId || running.current) return;
      if (review.input.lints.some((lint) => lint.severity === 'error')) return setStatus('empty');
      const abort = new AbortController();
      running.current = abort;
      try {
        await write(review, boardId, abort);
      } finally {
        if (running.current === abort) running.current = null;
      }
    },
    status,
    rating,
    choose: setChosen,
    preflight,
    /** Opens the dialog that asks how to get feedback, unless there is nothing on the board to review. */
    submit: () => {
      if (!boardId || running.current) return;
      const board = session.reviewBoard();
      const now = Date.now();
      const last = list.at(-1);
      const previous = last ? previousOf(last) : undefined;
      const review = buildReview(board, { now, previous });
      if (review.input.lints.some((lint) => lint.severity === 'error')) return setStatus('empty');
      setStatus('idle');
      setPreflight({ board, now, review, previous });
    },
    closePreflight: () => setPreflight(null),
    /** The built-in check, on what was chosen in the dialog. */
    runBuiltin: (review: Review) => {
      setPreflight(null);
      return run(({ seen }, board) => keep(board, seen), review);
    },
    /** A reply pasted in from a chat of the person's own. */
    saveManual: async (review: Review, events: readonly ReviewEvent[], options?: ReviewOptions) => {
      if (!boardId) return;
      setPreflight(null);
      const made = { id: browserEnvironment.id(), now: Date.now(), engine: 'manual' as const, options };
      await keep(boardId, await recordOf(review, manualEvents(events, review.input), made));
    },
    startSelfReview: () =>
      run((made) => {
        setStatus('idle');
        setRating(made);
      }),
    closeSelfReview: () => setRating(null),
    saveSelfReview: async (ratings: Ratings) => {
      if (!rating || !boardId) return;
      const { review } = rating;
      setRating(null);
      const made = { id: browserEnvironment.id(), now: Date.now(), engine: 'self' as const };
      await keep(boardId, await recordOf(review, selfEvents(review.input, ratings), made));
    },
    cancel: () => {
      running.current?.abort();
      running.current = null;
      setStatus('cancelled');
    },
    setAddressed: async (record: ReviewRecord, suggestion: string, done: boolean) => {
      if (!boardId) return;
      const others = record.addressed.filter((id) => id !== suggestion);
      const changed = { ...record, addressed: done ? [...others, suggestion] : others };
      // Shown at once; the tick must not wait for the database.
      setKept((now) => ({ ...now, list: now.list.map((one) => (one.id === changed.id ? changed : one)) }));
      if (!(await session.saveReview(boardId, changed))) setPassing({ boardId, record: changed });
    },
    /** Writes a prompt and pictures of the board for a chat window of the person's own. */
    saveForChat: async (how: 'folder' | 'zip') => {
      try {
        const board = session.reviewBoard();
        const now = Date.now();
        const last = list.at(-1);
        const previous = last ? previousOf(last) : undefined;
        const name = await (how === 'folder'
          ? saveToFolder(board, now, previous)
          : saveAsZip(board, now, previous));
        if (name)
          session.notify({
            key: how === 'folder' ? 'packet.savedFolder' : 'packet.savedZip',
            values: { name },
          });
        else if (!board.elements.some((element) => !element.isDeleted))
          session.notify({ key: 'packet.empty' });
      } catch (error) {
        logError('packet not saved', error);
        session.notify({ key: 'packet.failed' });
      }
    },
    pins,
    pinsOn,
    setPinsOn,
    focus,
    clearFocus: () => setFocus(null),
    /** A sticky note beside what a suggestion is about, with its title and how to do it. */
    addNote: (
      record: ReviewRecord,
      suggestion: { id: string; title: string; how: string; targets?: string[] },
    ) => {
      const near = (suggestion.targets ?? []).flatMap((target) => record.ids[target] ?? []);
      const from = `From feedback ${suggestion.id}`;
      if (!editor.addNote(noteWords(suggestion), near, from)) session.notify({ key: 'feedback.noteFailed' });
    },
    /** Saves a review as Markdown or as a page to print. */
    exportReview: (record: ReviewRecord, form: 'md' | 'html') => {
      const say = (key: string, values?: Record<string, string | number>) =>
        values ? i18n.t(key, values) : i18n.t(key);
      const name = `${slug(record.input.problem.title || 'review')}-feedback`;
      const text = form === 'md' ? reviewMarkdown(record, say) : reviewHtml(record, say);
      const type = form === 'md' ? 'text/markdown' : 'text/html';
      download({ name: `${name}.${form}`, blob: new Blob([text], { type: `${type};charset=utf-8` }) });
    },
    /** Shows the elements the ids of a review stand for. */
    locate: (record: ReviewRecord, targets: readonly string[]) =>
      editor.locate(targets.flatMap((target) => record.ids[target] ?? [])),
    highlight: (record: ReviewRecord, targets: readonly string[]) =>
      editor.highlight(targets.flatMap((target) => record.ids[target] ?? [])),
  };
}

export type Reviews = ReturnType<typeof useReviews>;
