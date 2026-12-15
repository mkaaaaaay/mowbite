'use client';

import {tr} from '@/lib/i18n';
import {useRecordingJob} from './RecordingWatch';

// what to say before a start while an interrupted job may follow the map from before recording mode: it's still there after
// recording mode tried to drop it (left), or the mode ended unwatched with other areas (doubt)
export default function JobNote({className}: {className: string}) {
  const {drop} = useRecordingJob();
  if (drop === 'left') return <p className={className}>{tr('The interrupted mow still follows the old map. Discard it before the next start.')}</p>;
  if (drop !== 'doubt') return null;
  return (
    <p className={className} data-job-doubt>
      {tr(
        "The areas changed in recording mode while this app wasn't watching. The interrupted mow may still follow the old map and drive through a new obstacle. Discard it before you continue.",
      )}
    </p>
  );
}
