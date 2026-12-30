'use client';

import {tr} from '@/lib/i18n';
import {paramField} from '@/lib/mowerParams';
import {SETTING_CHANGES} from '@/lib/reasonTexts';
import {rpcErrorText} from '@/lib/rpcText';
import {confirmNotice, type SettingNotice, useSettingNotices} from '@/lib/settingNotices';
import Link from 'next/link';
import {useState} from 'react';
import {UpdateIcon} from './icons';
import styles from './DataRollbackCard.module.css';

// what an update of MowBite OS changed in the settings, each until it's confirmed
export function SettingNoticeCards() {
  return useSettingNotices()?.map((n) => <NoticeCard key={`${n.setting} ${n.reason}`} notice={n} />);
}

function NoticeCard({notice}: {notice: SettingNotice}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  // none for a reason of a newer OS
  const change = Object.hasOwn(SETTING_CHANGES, notice.reason) ? SETTING_CHANGES[notice.reason] : undefined;
  // the group of the settings has its key as id
  const group = paramField(notice.setting)?.group;
  const confirm = () => {
    setBusy(true);
    setFailed('');
    confirmNotice(notice)
      .catch((e) => setFailed(rpcErrorText(e)))
      .finally(() => setBusy(false));
  };
  return (
    <section className={styles.card} data-card="setting-notice">
      <div className={styles.head}>
        <span className={styles.sign}>
          <UpdateIcon size={22} />
        </span>
        <h2>{tr(change?.name ?? 'Setting changed by an update')}</h2>
      </div>
      {change && <p>{tr(change.help)}</p>}
      {failed && <p className={styles.failed}>{failed}</p>}
      <div className={styles.row}>
        <Link href={group ? `/settings#${group}` : '/settings'} className={styles.linkButton}>
          {tr('Settings')}
        </Link>
        <button className={styles.pillButton} disabled={busy} onClick={confirm}>
          {tr('Got it')}
        </button>
      </div>
    </section>
  );
}
