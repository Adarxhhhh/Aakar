/** Setting up the local model (section 10.11): the offer, the choice of route and size, the download and its controls. */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Capabilities } from '../../localai/manager';
import { LOCAL_MODELS, modelOf, SIZES, type Size } from '../../localai/models';
import type { RouteId } from '../../localai/route';
import app from '../App.module.css';
import interview from '../interview/interview.module.css';
import feedback from '../feedback/feedback.module.css';
import { megabytes, minutesLeft, percentOf } from './format';
import styles from './localmodel.module.css';
import { ServerForm } from './ServerForm';
import { useLocalModel } from './useLocalModel';

interface Props {
  /** Closes the screen this is in, for the buttons that mean "carry on with something else". */
  onClose: () => void;
  /** Offered when something went wrong, if the screen has a way to the copy-and-paste bridge. */
  onCopyPaste?: () => void;
  /** Set where a button of the screen's own carries on once the model is ready, so that this card has no Done. */
  embedded?: boolean;
}

/** The way to run a model that suits what this device has, when the person has not chosen one. */
function routeFor(found: Capabilities): RouteId {
  if (found.chrome !== 'unavailable') return 'chrome';
  return found.webgpu ? 'webllm' : 'server';
}

function Progress({ onClose }: Readonly<Pick<Props, 'onClose'>>) {
  const { t } = useTranslation();
  const { state, manager } = useLocalModel();
  const { phase, route, fraction, doneMB, totalMB, secondsLeft, checking } = state;
  const percent = percentOf(fraction);
  const minutes = minutesLeft(secondsLeft);
  let left = '';
  if (minutes === 'under') left = t('localModel.left.under');
  else if (minutes !== null) left = t('localModel.left.minutes', { count: minutes });
  const sizes = { done: megabytes(doneMB), total: megabytes(totalMB) };
  let progress: string;
  if (route === 'chrome') progress = t('localModel.chromeProgress', { percent });
  else if (checking) progress = t('localModel.checking', sizes);
  else if (left) progress = t('localModel.progress', { ...sizes, left });
  else progress = t('localModel.progressNoTime', sizes);
  return (
    <div>
      {phase === 'downloading' && (
        <>
          <progress
            className={styles.progress}
            value={percent}
            max={100}
            aria-label={t('localModel.chip.downloading', { percent })}
          />
          <p aria-live="off">{progress}</p>
        </>
      )}
      {phase === 'paused' && (
        <p>{percent > 0 ? t('localModel.paused', { percent }) : t('localModel.pausedAgain')}</p>
      )}
      {phase === 'testing' && (
        <p // NOSONAR: a message read out when it appears, in a paragraph's place; an <output> is inline
          role="status"
        >
          {t('localModel.testing')}
        </p>
      )}
      <div className={feedback.row}>
        {phase === 'downloading' && route === 'webllm' && (
          <button type="button" className={app.button} onClick={() => manager.pause()}>
            {t('localModel.pause')}
          </button>
        )}
        {phase === 'paused' && (
          <button type="button" className={app.primary} onClick={() => void manager.resume()}>
            {t('localModel.resume')}
          </button>
        )}
        <button type="button" className={app.button} onClick={() => manager.cancel()}>
          {t('localModel.cancel')}
        </button>
        <button type="button" className={app.button} onClick={onClose}>
          {t('localModel.keepDrawing')}
        </button>
      </div>
    </div>
  );
}

function Ready({ onClose, embedded }: Readonly<Pick<Props, 'onClose' | 'embedded'>>) {
  const { t } = useTranslation();
  const { state, manager } = useLocalModel();
  const { route, size, label, kept, tested } = state;
  const stored = route === 'webllm' && size ? modelOf(size) : null;
  return (
    <div>
      <p // NOSONAR: a message read out when it appears, in a paragraph's place; an <output> is inline
        role="status"
      >
        <strong>{t('localModel.ready', { model: label ?? '' })}</strong>
      </p>
      <p className={interview.note}>{t('localModel.readyAbout')}</p>
      {stored && (
        <p className={interview.note}>{t('localModel.space', { size: megabytes(stored.downloadMB) })}</p>
      )}
      {stored && kept === null && (
        <p>
          <span className={interview.note}>{t('localModel.keepWhy')} </span>
          <button type="button" className={app.button} onClick={() => void manager.keep()}>
            {t('localModel.keep')}
          </button>
        </p>
      )}
      {kept !== null && (
        <p className={interview.note}>{t(kept ? 'localModel.kept' : 'localModel.notKept')}</p>
      )}
      {route === 'chrome' && <p className={interview.note}>{t('localModel.chromeManaged')}</p>}
      <output className={interview.note}>
        {tested === 'ok' && t('localModel.testOk')}
        {tested === 'bad' && t('localModel.testBad')}
      </output>
      <div className={feedback.row}>
        <button type="button" className={app.button} onClick={() => void manager.test()}>
          {t('localModel.test')}
        </button>
        {route !== 'chrome' && (
          <button type="button" className={app.button} onClick={() => void manager.remove()}>
            {t(route === 'server' ? 'localModel.forget' : 'localModel.remove')}
          </button>
        )}
        {!embedded && (
          <button type="button" className={app.primary} onClick={onClose}>
            {t('localModel.done')}
          </button>
        )}
      </div>
    </div>
  );
}

function Failed({ onClose, onCopyPaste }: Readonly<Props>) {
  const { t } = useTranslation();
  const { state, manager } = useLocalModel();
  const { failure } = state;
  if (!failure) return null;
  const { kind, size, next, detail, estimated } = failure;
  // Running out of room part way through is not the browser's guess at the start, and has no "try anyway".
  const message =
    kind === 'space' && !estimated ? 'localModel.failure.spaceDuring' : `localModel.failure.${kind}`;
  const again = kind !== 'offline' && (kind !== 'space' || !estimated);
  return (
    <div>
      <p role="alert">{t(message)}</p>
      {kind === 'space' && size && (
        <p className={interview.note}>
          {t('localModel.needsRoom', { size: megabytes(modelOf(size).downloadMB) })}
        </p>
      )}
      <p className={interview.note}>{t('localModel.builtinStays')}</p>
      {detail && (
        <details className={`${interview.note} ${styles.detail}`}>
          <summary>{t('localModel.detailShow')}</summary>
          {detail}
        </details>
      )}
      <div className={feedback.row}>
        {next && (
          <button type="button" className={app.primary} onClick={() => void manager.downloadWebllm(next)}>
            {t('localModel.useSmaller', { size: t(`localModel.size.${next}`) })}
          </button>
        )}
        {estimated && size && (
          <button
            type="button"
            className={app.button}
            onClick={() => void manager.downloadWebllm(size, { anyway: true })}
          >
            {t('localModel.tryAnyway')}
          </button>
        )}
        {again && (
          <button
            type="button"
            className={next ? app.button : app.primary}
            onClick={() => void manager.resume()}
          >
            {t('localModel.tryAgain')}
          </button>
        )}
        {onCopyPaste && (
          <button type="button" className={app.button} onClick={onCopyPaste}>
            {t('localModel.copyInstead')}
          </button>
        )}
      </div>
      <div className={feedback.row}>
        <button type="button" className={app.button} onClick={() => manager.dismiss()}>
          {t('localModel.back')}
        </button>
        <button type="button" className={app.button} onClick={onClose}>
          {t('localModel.notNow')}
        </button>
      </div>
    </div>
  );
}

/** What has been chosen so far, kept while the window is open so that a cancelled download returns to it. */
interface Choice {
  route: RouteId | null;
  size: Size | null;
}

function Offer({
  onClose,
  choice,
  onChoose,
}: Readonly<Pick<Props, 'onClose'> & { choice: Choice; onChoose: (next: Partial<Choice>) => void }>) {
  const { t } = useTranslation();
  const { state, manager } = useLocalModel();
  const caps = state.capabilities;
  // What was chosen here, or in this visit before, stands from the first moment; the first look fills in the rest.
  const route = choice.route ?? manager.lastChoice.route;
  const size = choice.size ?? manager.lastChoice.size ?? manager.suggested();
  const setRoute = (next: RouteId) => onChoose({ route: next });
  const setSize = (next: Size) => onChoose({ size: next });
  useEffect(() => {
    void manager.look().then((found) => {
      onChoose({
        route: route ?? routeFor(found),
        size,
      });
    });
    // Looked at once, when the offer first appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manager]);

  if (!caps) return <p aria-busy="true">{t('localModel.looking')}</p>;
  const routes: RouteId[] = [
    ...(caps.chrome !== 'unavailable' ? (['chrome'] as const) : []),
    ...(caps.webgpu ? (['webllm'] as const) : []),
    'server',
  ];
  const chosen = route && routes.includes(route) ? route : routes[0]!;
  const model = modelOf(size);
  const suggested = manager.suggested();

  return (
    <div>
      {!caps.webgpu && caps.chrome === 'unavailable' && <p>{t('localModel.none')}</p>}
      <fieldset className={feedback.group}>
        <legend>{t('localModel.routes')}</legend>
        {routes.map((one) => (
          <label key={one} className={feedback.choice}>
            <input type="radio" name="route" checked={chosen === one} onChange={() => setRoute(one)} />
            <span>
              {t(`localModel.route.${one}.name`)}
              <span className={interview.note}> {t(`localModel.route.${one}.about`)}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {chosen === 'webllm' && (
        <fieldset className={`${feedback.group} ${styles.sizes}`}>
          <legend>{t('localModel.size.label')}</legend>
          {SIZES.map((one) => {
            const info = LOCAL_MODELS.find((m) => m.size === one)!;
            return (
              <label key={one} className={styles.size}>
                <input type="radio" name="size" checked={size === one} onChange={() => setSize(one)} />
                <span>
                  <strong>{t(`localModel.size.${one}`)}</strong> · {info.label}
                  {one === suggested && <span className={styles.tag}>{t('localModel.suggested')}</span>}
                  <br />
                  <span className={interview.note}>
                    {t(`localModel.sizeAbout.${one}`)}{' '}
                    {t('localModel.sizeLine', {
                      download: megabytes(info.downloadMB),
                      memory: megabytes(info.memoryMB),
                    })}
                  </span>
                </span>
              </label>
            );
          })}
        </fieldset>
      )}
      {chosen === 'server' && <ServerForm />}
      {chosen === 'webllm' && (
        <p className={interview.note}>
          {t('localModel.licence', { model: model.label })}{' '}
          <a href={model.licence.url} target="_blank" rel="noopener noreferrer">
            {model.licence.name}
          </a>
        </p>
      )}
      {chosen === 'chrome' && <p className={interview.note}>{t('localModel.chromeNote')}</p>}
      <p className={interview.note}>{t(`localModel.privacy.${chosen}`)}</p>
      <div className={feedback.row}>
        {chosen === 'webllm' && (
          <button type="button" className={app.primary} onClick={() => void manager.downloadWebllm(size)}>
            {t('localModel.download')} ({megabytes(model.downloadMB)})
          </button>
        )}
        {chosen === 'chrome' && (
          <button type="button" className={app.primary} onClick={() => void manager.useChrome()}>
            {t('localModel.useChrome')}
          </button>
        )}
        <button type="button" className={app.button} onClick={onClose}>
          {t('localModel.notNow')}
        </button>
      </div>
    </div>
  );
}

export function LocalModelCard({ onClose, onCopyPaste, embedded }: Readonly<Props>) {
  const { t } = useTranslation();
  const { state } = useLocalModel();
  const { phase } = state;
  const [choice, setChoice] = useState<Choice>({ route: null, size: null });
  return (
    <section aria-label={t('localModel.title')}>
      <p>{t('localModel.offer')}</p>
      {phase === 'none' && (
        <Offer
          onClose={onClose}
          choice={choice}
          onChoose={(next) => setChoice((now) => ({ ...now, ...next }))}
        />
      )}
      {(phase === 'downloading' || phase === 'paused' || phase === 'testing') && (
        <Progress onClose={onClose} />
      )}
      {(phase === 'ready' || phase === 'waking') && <Ready onClose={onClose} embedded={embedded} />}
      {phase === 'waking' && (
        <p // NOSONAR: a message read out when it appears, in a paragraph's place; an <output> is inline
          role="status"
        >
          {t('localModel.waking')}
        </p>
      )}
      {phase === 'failed' && <Failed onClose={onClose} onCopyPaste={onCopyPaste} />}
    </section>
  );
}
