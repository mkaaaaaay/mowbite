import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';

// the device keys of the login live in the WebView's storage (lib/auth/access): Android's backup and the move to a new
// phone leave it out
const main = (f: string) => readFileSync(fileURLToPath(new URL(`../../../android/app/src/main/${f}`, import.meta.url)), 'utf8');
const section = (xml: string, tag: string) => xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`))?.[1] ?? '';
const leftOut = /<exclude\s+domain="root"\s+path="app_webview\/"\s*\/>/;

describe("the WebView's storage on Android", () => {
  it('stays out of the cloud backup and the move to a new phone on Android 12 and later', () => {
    expect(main('AndroidManifest.xml')).toContain('android:dataExtractionRules="@xml/data_extraction_rules"');
    const rules = main('res/xml/data_extraction_rules.xml');
    expect(section(rules, 'cloud-backup')).toMatch(leftOut);
    expect(section(rules, 'device-transfer')).toMatch(leftOut);
  });
  it('stays out of the backup on Android 11 and earlier', () => {
    expect(main('AndroidManifest.xml')).toContain('android:fullBackupContent="@xml/backup_rules"');
    expect(section(main('res/xml/backup_rules.xml'), 'full-backup-content')).toMatch(leftOut);
  });
});
