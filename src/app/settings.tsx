import dayjs from 'dayjs';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { createProvider } from '../lib/ai/provider';
import { weekNumber } from '../lib/date';
import { exportArchive, readArchive } from '../lib/archive';
import { coursesFromIcs, parseIcs, toScheduleEvents } from '../lib/ics';
import { useSafeBack } from '../lib/navigation';
import { ensurePermission, syncReminders } from '../lib/notify';
import { useRouter } from 'expo-router';
import { deriveCapability, useAppStore } from '../store/events';
import { colors, radius, spacing, typography } from '../theme/tokens';

/**
 * 已保存的 key 只露开头，其余打码。
 *
 * 界面上永远不出现完整 key：保存后输入框立刻清空，
 * 别人拿你手机翻一眼也看不到明文。
 */
function maskKey(k?: string): string {
  if (!k) return '未配置';
  const s = k.trim();
  if (s.length <= 8) return `${s.slice(0, 3)}••••`;
  return `${s.slice(0, 8)}${'•'.repeat(Math.min(12, Math.max(4, s.length - 8)))}`;
}

export default function SettingsScreen() {
  const router = useRouter();
  const goBack = useSafeBack();
  const insets = useSafeAreaInsets();
  const aiConfig = useAppStore((s) => s.aiConfig);
  const profile = useAppStore((s) => s.profile);
  const settings = useAppStore((s) => s.settings);
  const setAIConfig = useAppStore((s) => s.setAIConfig);
  const clearAI = useAppStore((s) => s.clearAI);
  const patchSettings = useAppStore((s) => s.patchSettings);
  const addCandidates = useAppStore((s) => s.addCandidates);
  const confirm = useAppStore((s) => s.confirm);
  const events = useAppStore((s) => s.events);
  const replaceEvents = useAppStore((s) => s.replaceEvents);
  const setProfile = useAppStore((s) => s.setProfile);

  /** .sched 存档 */
  const [backupMsg, setBackupMsg] = useState('');
  const [busyBackup, setBusyBackup] = useState(false);

  /** 提醒开关的一句话反馈 */
  const [notifyMsg, setNotifyMsg] = useState('');

  /** 导入课表：选 .ics → 解析 → 直接落库，结果写在 importMsg 里 */
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState('');
  /** 从链接导入 */
  const [icsUrl, setIcsUrl] = useState('');

  const cap = useMemo(() => deriveCapability(aiConfig), [aiConfig]);

  /**
   * key 的编辑态：默认不打开。
   * 打开时输入框是空的 —— 已保存的 key 不回填，
   * 这样「换一把」和「改一改」在语义上就分开了。
   */
  const [editingKey, setEditingKey] = useState(false);
  const [keyInput, setKeyInput] = useState('');
  const [saved, setSaved] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testMsg, setTestMsg] = useState<{ ok: boolean; text: string } | null>(null);

  /** 开学日期：只读展示 + 点「修改」才可写 */
  const [editingStart, setEditingStart] = useState(false);
  const [startDraft, setStartDraft] = useState(settings.semesterStart);
  const [startErr, setStartErr] = useState('');

  const currentWeek = weekNumber(settings.semesterStart, dayjs().format('YYYY-MM-DD'));

  const saveKey = () => {
    // 复制 key 时常带上空格或换行，不 trim 的话会让 Authorization 头多一个字符，直接 401
    const k = keyInput.trim();
    if (!k) return;
    setAIConfig({ mode: 'byok', provider: 'deepseek', apiKey: k });
    setKeyInput('');
    setEditingKey(false);
    setSaved(true);
    setTestMsg(null);
    setTimeout(() => setSaved(false), 1800);
  };

  /**
   * 用当前要生效的 key 打一次最小请求：
   * 编辑中测的是输入框里的，没在编辑就测已保存的。
   */
  const testKey = async () => {
    const k = (editingKey ? keyInput : aiConfig.apiKey ?? '').trim();
    if (!k) {
      setTestMsg({ ok: false, text: '先填入 key' });
      return;
    }
    setTesting(true);
    setTestMsg(null);
    try {
      const provider = createProvider({
        ...aiConfig,
        mode: 'byok',
        provider: 'deepseek',
        apiKey: k,
      });
      if (!provider) throw new Error('provider 创建失败');
      await provider.chat([{ role: 'user', content: '回复两个字：可用' }], { maxTokens: 12 });
      setTestMsg({ ok: true, text: '连接正常，可以用了' });
    } catch (e) {
      const msg = (e as Error)?.message ?? String(e);
      setTestMsg({ ok: false, text: `失败：${msg}` });
    } finally {
      setTesting(false);
    }
  };

  /** 解析一段 ICS 文本并落库；文件和链接两条路共用 */
  const importIcsText = (raw: string) => {
    const icsEvents = parseIcs(raw);
    if (icsEvents.length === 0) throw new Error('没读出课程，确认内容是课表导出吗');
    const parsed = toScheduleEvents(icsEvents, {
      deadline: settings.semesterStart
        ? dayjs(settings.semesterStart).add(20, 'week').format('YYYY-MM-DD')
        : undefined,
    });
    const courses = coursesFromIcs(icsEvents);

    // 同一份课表重复导入时不要叠出两份：按「课名 + 日期 + 开始时间」去重
    const key = (e: { title: string; date: string; startTime?: string }) =>
      `${e.title}|${e.date}|${e.startTime ?? ''}`;
    const existing = new Set(events.map(key));
    const fresh = parsed.filter((e) => !existing.has(key(e)));
    const skipped = parsed.length - fresh.length;

    if (fresh.length > 0) {
      const ids = addCandidates(fresh);
      ids.forEach((id) => confirm(id));
    }

    // 课程名并进 settings.courses，已有别名保留
    const merged = [...settings.courses];
    for (const c of courses) {
      if (!merged.some((m) => m.name === c.name)) merged.push(c);
    }
    patchSettings({ courses: merged });
    setImportMsg(
      skipped > 0
        ? `已导入 ${courses.length} 门课、${fresh.length} 场（跳过 ${skipped} 场重复）`
        : `已导入 ${courses.length} 门课、${fresh.length} 场`,
    );
  };

  const importFromUrl = async () => {
    const url = icsUrl.trim();
    if (!url) return;
    setImportMsg('');
    setImporting(true);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      importIcsText(await res.text());
    } catch (e) {
      setImportMsg(`链接导入失败：${(e as Error)?.message ?? String(e)}`);
    } finally {
      setImporting(false);
    }
  };

  const pickIcs = async () => {
    setImportMsg('');
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ['text/calendar', 'text/plain', 'application/octet-stream'],
        copyToCacheDirectory: true,
      });
      if (picked.canceled || !picked.assets?.[0]) return;

      setImporting(true);
      const raw = await new File(picked.assets[0].uri).text();
      importIcsText(raw);
    } catch (e) {
      setImportMsg(`导入失败：${(e as Error)?.message ?? String(e)}`);
    } finally {
      setImporting(false);
    }
  };

  const exportBackup = async () => {
    setBusyBackup(true);
    setBackupMsg('');
    try {
      const uri = await exportArchive({
        events,
        settings,
        profile: useAppStore.getState().profile,
      });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType: 'application/zip',
          dialogTitle: '导出 .sched 备份',
          UTI: 'public.zip-archive',
        });
        setBackupMsg(`已导出 ${events.length} 条日程`);
      } else {
        setBackupMsg(`已生成：${uri}`);
      }
    } catch (e) {
      setBackupMsg(`导出失败：${(e as Error)?.message ?? String(e)}`);
    } finally {
      setBusyBackup(false);
    }
  };

  const importBackup = async () => {
    setBackupMsg('');
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ['application/zip', 'application/octet-stream', '*/*'],
        copyToCacheDirectory: true,
      });
      if (picked.canceled || !picked.assets?.[0]) return;

      setBusyBackup(true);
      const data = await readArchive(picked.assets[0].uri);
      replaceEvents(data.events);
      if (data.settings) patchSettings(data.settings);
      if (data.profile) setProfile(data.profile);
      setBackupMsg(`已导入 ${data.events.length} 条日程`);
    } catch (e) {
      setBackupMsg(`导入失败：${(e as Error)?.message ?? String(e)}`);
    } finally {
      setBusyBackup(false);
    }
  };

  /** 开关提醒：先把系统权限要到，再回来改设置 */
  const toggleNotify = async (next: boolean) => {
    setNotifyMsg('');
    if (next) {
      const ok = await ensurePermission();
      if (!ok) {
        setNotifyMsg('系统里没给通知权限，去「设置 → 通知 → 日程翻译官」打开。');
        return;
      }
    }
    patchSettings({ notify: { enabled: next, beforeMin: settings.notify?.beforeMin ?? 10 } });
    const count = await syncReminders(
      useAppStore.getState().events,
      next,
      settings.notify?.beforeMin ?? 10,
    );
    setNotifyMsg(next ? `已为 ${count} 条日程排好提醒` : '已关闭提醒');
  };

  const beginEditStart = () => {
    setStartDraft(settings.semesterStart);
    setStartErr('');
    setEditingStart(true);
  };

  const saveStart = () => {
    const v = startDraft.trim();
    const d = dayjs(v);
    if (!d.isValid() || v.length < 8) {
      setStartErr('格式要像 2026-09-01 这样');
      return;
    }
    patchSettings({ semesterStart: d.format('YYYY-MM-DD') });
    setEditingStart(false);
  };

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.header}>
          <Pressable onPress={goBack} style={styles.backBtn} hitSlop={12}>
            <Text style={styles.backIcon}>‹</Text>
          </Pressable>
          <Text style={styles.headerTitle}>设置</Text>
          <View style={{ width: 32 }} />
        </View>

        <ScrollView
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          // iOS：键盘弹起时自动把内容顶上去，并且能继续滚到底部
          automaticallyAdjustKeyboardInsets
          contentInsetAdjustmentBehavior="automatic"
        >
          <Text style={styles.section}>个性化</Text>
          <Pressable style={styles.card} onPress={() => router.push('/profile-setup')}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>我的情况</Text>
              <Text style={styles.chev}>›</Text>
            </View>
            <Text style={styles.hint} numberOfLines={3}>
              {profile?.summary
                ? profile.summary
                : '回答几个问题，让我知道你的作息和习惯，给建议时更贴合你。'}
            </Text>
            {profile ? (
              <Text style={styles.meta}>
                {profile.generatedBy === 'ai' ? 'AI 生成' : '手动整理'} · 随时可改
              </Text>
            ) : null}
          </Pressable>

          <Pressable style={styles.card} onPress={() => router.push('/habits')}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>我的习惯</Text>
              <Text style={styles.chev}>›</Text>
            </View>
            <Text style={styles.hint} numberOfLines={2}>
              课程与别名、常用说法，都在这里管理和修改。
            </Text>
          </Pressable>

          <Text style={styles.section}>AI 能力</Text>
          <View style={styles.card}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>DeepSeek API Key</Text>
              {cap.key ? <Text style={styles.okDot}>已启用</Text> : null}
            </View>
            <Text style={styles.hint}>
              存在本机，不上传。用于语音识别、截图识别、文字解析和自动排程。
            </Text>

            {editingKey ? (
              <>
                <TextInput
                  style={styles.input}
                  value={keyInput}
                  onChangeText={(v) => {
                    setKeyInput(v);
                    setTestMsg(null);
                  }}
                  placeholder="粘贴 sk- 开头的完整 key"
                  placeholderTextColor="#BEBECB"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoFocus
                />
                <View style={styles.rowGap}>
                  <Pressable
                    onPress={saveKey}
                    style={({ pressed }) => [
                      styles.primaryBtn,
                      pressed && styles.primaryBtnPressed,
                    ]}
                  >
                    <Text style={styles.primaryBtnText}>保存</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      setEditingKey(false);
                      setKeyInput('');
                      setTestMsg(null);
                    }}
                    style={({ pressed }) => [styles.ghostBtn, pressed && { opacity: 0.7 }]}
                  >
                    <Text style={styles.ghostBtnText}>取消</Text>
                  </Pressable>
                </View>
              </>
            ) : (
              <>
                {/* 已保存的 key：只露前 8 位，剩下是圆点 */}
                <View style={[styles.input, styles.maskedRow]}>
                  <Text
                    style={[styles.maskedText, !aiConfig.apiKey && styles.maskedEmpty]}
                    numberOfLines={1}
                  >
                    {maskKey(aiConfig.apiKey)}
                  </Text>
                </View>
                <View style={styles.rowGap}>
                  <Pressable
                    onPress={() => {
                      setEditingKey(true);
                      setTestMsg(null);
                    }}
                    style={({ pressed }) => [
                      styles.primaryBtn,
                      pressed && styles.primaryBtnPressed,
                    ]}
                  >
                    <Text style={styles.primaryBtnText}>
                      {aiConfig.apiKey ? '更换 key' : '填写 key'}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={testKey}
                    disabled={testing || !cap.key}
                    style={({ pressed }) => [
                      styles.ghostBtn,
                      pressed && { opacity: 0.7 },
                      (testing || !cap.key) && { opacity: 0.45 },
                    ]}
                  >
                    <Text style={styles.ghostBtnText}>{testing ? '测试中…' : '测试连接'}</Text>
                  </Pressable>
                  {aiConfig.mode !== 'none' ? (
                    <Pressable
                      style={({ pressed }) => [styles.ghostBtn, pressed && { opacity: 0.7 }]}
                      onPress={() => {
                        clearAI();
                        setTestMsg(null);
                      }}
                    >
                      <Text style={styles.ghostBtnText}>清除</Text>
                    </Pressable>
                  ) : null}
                </View>
              </>
            )}

            {saved ? <Text style={styles.saved}>已保存（不再显示完整 key）</Text> : null}
            {testMsg ? (
              <Text style={[styles.meta, testMsg.ok ? styles.ok : styles.bad]}>{testMsg.text}</Text>
            ) : null}

            <View style={styles.divider} />

            <View style={styles.rowBetween}>
              <Text style={styles.label}>语音识别</Text>
              <Text style={styles.value}>
                {aiConfig.asrMode === 'cloud'
                  ? '云端'
                  : aiConfig.asrMode === 'local'
                    ? '本地'
                    : '自动'}
              </Text>
            </View>
            <Text style={styles.meta}>
              未配置 key 时，语音、截图、对话入口不可用；手动创建和导入课表始终可用。
            </Text>
          </View>

          <Text style={styles.section}>提醒</Text>
          <View style={styles.card}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>日程提醒</Text>
              <Switch
                value={settings.notify?.enabled ?? false}
                onValueChange={toggleNotify}
              />
            </View>
            <Text style={styles.meta}>
              本地通知，提前 {settings.notify?.beforeMin ?? 10} 分钟提醒；不联网、不上传。
            </Text>
            {notifyMsg ? <Text style={styles.meta}>{notifyMsg}</Text> : null}
          </View>

          <Text style={styles.section}>课表</Text>
          <View style={styles.card}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>开学第一周周一</Text>
              {editingStart ? null : (
                <Pressable onPress={beginEditStart} hitSlop={10}>
                  <Text style={styles.linkText}>修改</Text>
                </Pressable>
              )}
            </View>
            <Text style={styles.hint}>
              {currentWeek ? `现在是第 ${currentWeek} 周` : '填了才知道「第 N 周」从哪天起算'}
            </Text>

            {editingStart ? (
              <>
                <TextInput
                  style={styles.input}
                  value={startDraft}
                  onChangeText={(v) => {
                    setStartDraft(v);
                    setStartErr('');
                  }}
                  placeholder="2026-09-01"
                  placeholderTextColor="#BEBECB"
                  autoFocus
                  keyboardType={Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'default'}
                />
                {startErr ? <Text style={styles.bad}>{startErr}</Text> : null}
                <View style={styles.rowGap}>
                  <Pressable
                    onPress={saveStart}
                    style={({ pressed }) => [
                      styles.primaryBtn,
                      pressed && styles.primaryBtnPressed,
                    ]}
                  >
                    <Text style={styles.primaryBtnText}>保存</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setEditingStart(false)}
                    style={({ pressed }) => [styles.ghostBtn, pressed && { opacity: 0.7 }]}
                  >
                    <Text style={styles.ghostBtnText}>取消</Text>
                  </Pressable>
                </View>
              </>
            ) : (
              <View style={[styles.input, styles.maskedRow]}>
                <Text style={styles.readonlyText}>
                  {settings.semesterStart
                    ? dayjs(settings.semesterStart).format('YYYY 年 M 月 D 日')
                    : '未设置'}
                </Text>
              </View>
            )}

            <Pressable
              onPress={pickIcs}
              disabled={importing}
              style={({ pressed }) => [
                styles.importBtn,
                pressed && { opacity: 0.8 },
                importing && { opacity: 0.5 },
              ]}
            >
              <Text style={styles.importBtnText}>{importing ? '正在读取…' : '导入课表（.ics）'}</Text>
            </Pressable>
            <Text style={styles.meta}>
              矿小助导出的 .ics 可以直接导进来；重复的课会自动按周展开，超出学期 20 周的不要。
            </Text>
            <TextInput
              style={styles.input}
              value={icsUrl}
              onChangeText={setIcsUrl}
              placeholder="或粘贴课表链接（http…）"
              placeholderTextColor="#BEBECB"
              autoCapitalize="none"
              autoCorrect={false}
            />
            <View style={styles.rowGap}>
              <Pressable
                onPress={importFromUrl}
                disabled={importing || !icsUrl.trim()}
                style={({ pressed }) => [
                  styles.ghostBtn,
                  pressed && { opacity: 0.7 },
                  (importing || !icsUrl.trim()) && { opacity: 0.45 },
                ]}
              >
                <Text style={styles.ghostBtnText}>{importing ? '读取中…' : '从链接导入'}</Text>
              </Pressable>
            </View>

            {importMsg ? <Text style={styles.meta}>{importMsg}</Text> : null}
          </View>

          {settings.courses.length > 0 ? (
            <>
            </>
          ) : null}

          <Text style={styles.section}>数据</Text>
          <View style={styles.card}>
            <Text style={styles.hint}>
              导出会把日程、设置和画像打成一个 .sched 文件（zip），可以存到文件 App 里。
            </Text>
            <View style={styles.rowGap}>
              <Pressable
                onPress={exportBackup}
                disabled={busyBackup}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  pressed && styles.primaryBtnPressed,
                  busyBackup && { opacity: 0.5 },
                ]}
              >
                <Text style={styles.primaryBtnText}>导出 .sched</Text>
              </Pressable>
              <Pressable
                onPress={importBackup}
                disabled={busyBackup}
                style={({ pressed }) => [
                  styles.ghostBtn,
                  pressed && { opacity: 0.7 },
                  busyBackup && { opacity: 0.5 },
                ]}
              >
                <Text style={styles.ghostBtnText}>导入 .sched</Text>
              </Pressable>
            </View>
            {backupMsg ? <Text style={styles.meta}>{backupMsg}</Text> : null}
            <Text style={styles.meta}>导入会覆盖当前所有日程，先导出一次再导。</Text>
          </View>

          <Text style={[styles.footer, { marginBottom: insets.bottom }]}>
            数据全部保存在本机，导出备份后续版本提供。
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface2 },
  header: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
  },
  backBtn: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  backIcon: { fontSize: 28, lineHeight: 32, color: colors.onSurface2 },
  headerTitle: { ...typography.cardTitle, color: colors.onSurface },

  body: { padding: spacing.lg, paddingBottom: 48, gap: spacing.md },
  section: {
    ...typography.label,
    color: colors.onSurface3,
    marginTop: spacing.sm,
    marginLeft: spacing.xs,
  },

  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  cardTitle: { ...typography.body, fontWeight: '600', color: colors.onSurface },
  hint: { ...typography.label, color: colors.onSurface3, lineHeight: 18 },
  meta: { ...typography.meta, color: colors.onSurface3, lineHeight: 16 },
  label: { ...typography.label, color: colors.onSurface2 },
  value: { ...typography.label, color: colors.onSurface },
  okDot: { ...typography.meta, color: '#047857', fontWeight: '600' },
  ok: { color: '#047857' },
  bad: { ...typography.meta, color: '#B91C1C' },

  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rowGap: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs, flexWrap: 'wrap' },
  chev: { fontSize: 18, color: colors.onSurface3 },
  linkText: { ...typography.label, color: colors.primary, fontWeight: '600' },

  input: {
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    paddingHorizontal: spacing.md,
    color: colors.onSurface,
    fontSize: 14,
  },
  /** 只读展示：和输入框同高同底，但不可编辑 */
  maskedRow: { justifyContent: 'center' },
  maskedText: {
    fontSize: 14,
    color: colors.onSurface2,
    fontVariant: ['tabular-nums'],
    letterSpacing: 0.5,
  },
  maskedEmpty: { color: colors.onSurface3 },
  readonlyText: { fontSize: 14, color: colors.onSurface },

  primaryBtn: {
    flexGrow: 1,
    flexBasis: 96,
    height: 42,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnPressed: { backgroundColor: colors.primaryDim },
  primaryBtnText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  ghostBtn: {
    height: 42,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.outline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostBtnText: { color: colors.onSurface2, fontSize: 14 },

  saved: { ...typography.meta, color: '#047857' },
  importBtn: {
    height: 42,
    marginTop: spacing.xs,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  importBtnText: { fontSize: 14, color: colors.primary, fontWeight: '600' },
  divider: { height: 1, backgroundColor: colors.outlineSoft, marginVertical: spacing.xs },
  footer: {
    ...typography.caption,
    color: colors.onSurface3,
    textAlign: 'center',
    marginTop: spacing.lg,
    lineHeight: 18,
  },
});
