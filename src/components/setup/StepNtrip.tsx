'use client';

// (its fields and buttons look like on the settings page)
import settings from '@/app/settings/page.module.css';
import {NtripSettings, type StoredNtrip} from '@/components/NtripSettings';
import {useState} from 'react';

// the access to the correction service, entered in the step itself
export function StepNtrip() {
  const [access, setAccess] = useState<StoredNtrip>();
  return <NtripSettings access={access} setAccess={setAccess} styles={settings} direct />;
}
