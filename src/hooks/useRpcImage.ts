'use client';

import type {ImageRef} from '@/lib/rpcImage';
import {answerError, refusalEvent} from '@/lib/rpcText';
import {useEffect, useState} from 'react';

// an image of the mower (lib/rpcImage) as a data url, null while it loads; failed: why it can't be had, reason: the
// mower's code for that. wanted: loads only then, what came before stays
export function useRpcImage<T extends ImageRef>(
  ref: T | null | undefined,
  load: (ref: T) => Promise<string>,
  wanted = true,
): {url: string | null; failed: string | null; reason: string | null} {
  const [got, setGot] = useState<{sha: string; url?: string; failed?: string; reason?: string} | null>(null);
  const sha = ref?.sha256;
  useEffect(() => {
    if (!ref || !wanted) return;
    let gone = false;
    load(ref).then(
      (url) => !gone && setGot({sha: ref.sha256, url}),
      (e) => !gone && setGot({sha: ref.sha256, failed: answerError(e), reason: refusalEvent(e)?.reason}),
    );
    return () => {
      gone = true;
    };
    // (one image per checksum)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sha, wanted]);
  const now = got && got.sha === sha ? got : null;
  return {url: now?.url ?? null, failed: now?.failed ?? null, reason: now?.reason ?? null};
}
