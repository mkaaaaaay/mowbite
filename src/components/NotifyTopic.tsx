'use client';

import {CopyButton} from '@/lib/clipboard';
import {tr} from '@/lib/i18n';
import {deviceOs} from '@/lib/native';
import {DEFAULT_SERVER, topicLinks, type NotifyConfig} from '@/lib/notify';
import {bareUrl} from '@/lib/text';
import local from './NotifySettings.module.css';
import Tip from './Tip';

// The way to the messages through ntfy: its app, the topic to subscribe to, a test. In MowBite's app, where the phone
// gets its own messages, only the topic for other devices

type Styles = Record<string, string>;

const PLAY_STORE = 'https://play.google.com/store/apps/details?id=io.heckel.ntfy';
const APP_STORE = 'https://apps.apple.com/us/app/ntfy/id1625396347';

const ReadAlong = () => (
  <Tip
    texts={[
      tr('On ntfy.sh anyone who knows the topic can read along: take a random one, or your own server with a token. The messages only say what the mower is doing.'),
    ]}
  />
);

// only whether there is one: until the password with the login set
export function TopicState({set, show, styles}: {set: boolean; show?: () => void; styles: Styles}) {
  return (
    <div className={local.row}>
      <span>
        {tr('Topic')} · {set ? tr('set') : tr('not set')}
      </span>
      {show && (
        <button className={styles.pillButton} onClick={show}>
          {tr('Show/Change')}
        </button>
      )}
    </div>
  );
}

function Copyable({text, ...mark}: {text: string; 'data-topic'?: true; 'data-server'?: true}) {
  return (
    <div className={local.whole}>
      <code {...mark}>{text}</code>
      <CopyButton icon text={text} className={local.copy} />
    </div>
  );
}

function Topic({config, others, show, styles}: {config: NotifyConfig; others?: boolean; show: () => void; styles: Styles}) {
  if (config.hidden?.topic) return <TopicState set show={show} styles={styles} />;
  if (!config.topic) {
    return (
      <>
        <TopicState set={false} show={config.hidden && show} styles={styles} />
        <p className={styles.dim}>{tr('To get a topic, turn "Send push messages" off and on again.')}</p>
      </>
    );
  }
  const links = topicLinks(config.server, config.topic);
  const os = others ? '' : deviceOs();
  const server = bareUrl(config.server);
  return (
    <>
      {links && os === 'Android' && (
        <a className={local.open} data-primary href={links.app}>
          {tr('Open in ntfy')}
        </a>
      )}
      {!others && (
        <p className={styles.dim}>
          {os === 'Android' || os === 'iOS' ? tr('On iPhone, enter the topic in the ntfy app:') : tr('Enter the topic in the ntfy app on your phone:')}
        </p>
      )}
      <Copyable text={config.topic} data-topic />
      {!others && server !== DEFAULT_SERVER && (
        <>
          <p className={styles.dim}>{tr('Also enter your server there:')}</p>
          <Copyable text={server} data-server />
        </>
      )}
      {links && os !== 'Android' && os !== 'iOS' && (
        <p className={[styles.dim, local.link].join(' ')}>
          <a href={links.web} target="_blank" rel="noreferrer">
            {links.web}
          </a>
        </p>
      )}
    </>
  );
}

interface Props {
  config: NotifyConfig;
  // with the login set: the password, then the topic it held back
  show: () => void;
  // the button for a test and what came of it
  test: React.ReactNode;
  styles: Styles;
}

export function NotifySteps({config, show, test, styles}: Props) {
  return (
    <ol className={local.steps}>
      <li>
        <h3>{tr('Install the ntfy app')}</h3>
        <div className={local.row}>
          <a className={styles.pillButton} href={PLAY_STORE} target="_blank" rel="noreferrer">
            Android
          </a>
          <a className={styles.pillButton} href={APP_STORE} target="_blank" rel="noreferrer">
            iPhone
          </a>
        </div>
      </li>
      <li>
        <div className={local.row}>
          <h3>{tr('Subscribe to the topic')}</h3>
          <ReadAlong />
        </div>
        <Topic config={config} show={show} styles={styles} />
      </li>
      <li>
        <h3>{tr('Test')}</h3>
        {test}
      </li>
    </ol>
  );
}

export function TopicForOthers({config, show, test, styles}: Props) {
  return (
    <>
      <p className={styles.dim}>
        {tr("An iPhone, a browser, a phone without MowBite: subscribe to the topic there in the ntfy app. This phone doesn't need it.")} <ReadAlong />
      </p>
      <Topic others config={config} show={show} styles={styles} />
      {test}
    </>
  );
}
