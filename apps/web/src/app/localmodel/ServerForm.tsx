/** The person's own server (section 10.11): an address on this computer, the models it has, and one to use. */
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { findCommand, loopbackBase, listServerModels } from '../../localai/routes/server';
import app from '../App.module.css';
import interview from '../interview/interview.module.css';
import { useLocalModel } from './useLocalModel';
import styles from './localmodel.module.css';

const DEFAULT_ADDRESS = 'http://127.0.0.1:11434/v1';
const EXAMPLES = ['qwen3:4b', 'gemma3:4b'];
const FAQ = 'https://docs.ollama.com/faq#how-can-i-allow-additional-web-origins-to-access-ollama';

export function ServerForm() {
  const { t } = useTranslation();
  const { manager } = useLocalModel();
  const field = useId();
  const [address, setAddress] = useState(manager.server?.base ?? DEFAULT_ADDRESS);
  const [models, setModels] = useState<string[] | null>(null);
  const [chosen, setChosen] = useState(manager.server?.model ?? '');
  const [finding, setFinding] = useState(false);
  const [problem, setProblem] = useState<'address' | 'unreachable' | 'none' | null>(null);
  const [viaCommand, setViaCommand] = useState(false);

  // Served by the `aakar` command: its same-origin path reaches the person's Ollama, so the browser needs no set-up of
  // Ollama's allowed origins. A saved address, or one typed meanwhile, is left as it is.
  useEffect(() => {
    const ask = new AbortController();
    void findCommand(location.origin, ask.signal).then((found) => {
      if (!found) return;
      setViaCommand(true);
      if (!manager.server) setAddress((now) => (now === DEFAULT_ADDRESS ? found : now));
    });
    return () => ask.abort();
  }, [manager]);

  const base = loopbackBase(address, location.origin);

  async function find() {
    if (!base) return setProblem('address');
    setProblem(null);
    setFinding(true);
    try {
      const found = await listServerModels(base, new AbortController().signal);
      setModels(found);
      setChosen((now) => (found.includes(now) ? now : (found[0] ?? '')));
      if (!found.length) setProblem('none');
    } catch {
      setModels(null);
      setProblem('unreachable');
    } finally {
      setFinding(false);
    }
  }

  return (
    <div>
      <label htmlFor={field}>{t('localModel.addressLabel')}</label>
      <input
        id={field}
        className={interview.input}
        value={address}
        spellCheck={false}
        inputMode="url"
        onChange={(event) => {
          setAddress(event.target.value);
          setModels(null);
          setProblem(null);
        }}
      />
      <p className={interview.note}>
        {problem === 'address' ? t('localModel.addressBad') : t('localModel.addressHint')}
      </p>
      <button type="button" className={app.button} disabled={finding} onClick={() => void find()}>
        {finding ? t('localModel.finding') : t('localModel.find')}
      </button>
      {problem === 'unreachable' && <p role="alert">{t('localModel.failure.unreachable')}</p>}
      {problem === 'none' && <p role="alert">{t('localModel.serverNone')}</p>}
      {models && models.length > 0 && base && (
        <p>
          <label>
            {t('localModel.pick')}{' '}
            <select
              className={interview.input}
              value={chosen}
              onChange={(event) => setChosen(event.target.value)}
            >
              {models.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>{' '}
          <button type="button" className={app.primary} onClick={() => void manager.useServer(base, chosen)}>
            {t('localModel.useServer')}
          </button>
        </p>
      )}
      <p className={interview.note}>
        {t('localModel.serverInstall')} {t('localModel.serverExamples')}:
      </p>
      {EXAMPLES.map((name) => (
        <code key={name} className={styles.command}>
          ollama pull {name}
        </code>
      ))}
      {viaCommand && <p className={interview.note}>{t('localModel.viaCommand')}</p>}
      <p className={interview.note}>
        {t('localModel.serverOrigins')}{' '}
        <a href={FAQ} target="_blank" rel="noopener noreferrer">
          {t('localModel.serverOriginsLink')}
        </a>
      </p>
    </div>
  );
}
