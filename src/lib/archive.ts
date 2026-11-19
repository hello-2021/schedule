import dayjs from 'dayjs';
import { File, Paths } from 'expo-file-system';
import JSZip from 'jszip';

import type { Profile, ScheduleEvent, Settings } from '../types';

/**
 * `.sched` 存档（zip 容器，不是裸 JSON）。
 *
 * 结构见 docs/prompt-dev.md 5.2：
 *   manifest.json    { format, version, app, exportedAt }
 *   settings.json
 *   events.json
 *   profile.json     （可选，我们多存一份画像）
 *   attachments/     （可选，这一版还没写）
 *
 * 导入时只认 format 和 version，其它字段缺就按空处理，不猜。
 */

const FORMAT = 'schedule-archive';
const ARCHIVE_VERSION = 1;
const APP_VERSION = '1.0.0';

export interface ArchivePayload {
  events: ScheduleEvent[];
  settings: Settings;
  profile?: Profile | null;
}

export async function exportArchive(data: ArchivePayload): Promise<string> {
  const zip = new JSZip();

  zip.file(
    'manifest.json',
    JSON.stringify(
      {
        format: FORMAT,
        version: ARCHIVE_VERSION,
        app: APP_VERSION,
        exportedAt: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
  zip.file('settings.json', JSON.stringify(data.settings, null, 2));
  zip.file('events.json', JSON.stringify(data.events, null, 2));
  if (data.profile) zip.file('profile.json', JSON.stringify(data.profile, null, 2));

  const bytes = await zip.generateAsync({ type: 'uint8array' });
  const name = `${dayjs().format('YYYY-MM-DD-HHmm')}-备份.sched`;
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.write(bytes);
  return file.uri;
}

export async function readArchive(uri: string): Promise<ArchivePayload> {
  const bytes = await new File(uri).bytes();
  const zip = await JSZip.loadAsync(bytes);

  const manifestFile = zip.file('manifest.json');
  if (!manifestFile) throw new Error('不是本应用的存档（缺 manifest）');

  const manifest = JSON.parse(await manifestFile.async('string')) as {
    format?: string;
    version?: number;
  };
  if (manifest.format !== FORMAT) throw new Error('不是本应用的存档');
  if (typeof manifest.version === 'number' && manifest.version > ARCHIVE_VERSION) {
    throw new Error('存档来自更新的版本，先升级 App');
  }

  const eventsFile = zip.file('events.json');
  const settingsFile = zip.file('settings.json');
  const profileFile = zip.file('profile.json');

  const events = eventsFile ? JSON.parse(await eventsFile.async('string')) : [];
  const settings = settingsFile ? JSON.parse(await settingsFile.async('string')) : undefined;
  const profile = profileFile ? JSON.parse(await profileFile.async('string')) : undefined;

  if (!Array.isArray(events)) throw new Error('存档里的事件格式不对');

  return {
    events: events as ScheduleEvent[],
    settings: settings as Settings,
    profile: (profile ?? null) as Profile | null,
  };
}
