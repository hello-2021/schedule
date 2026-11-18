import { useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { createProvider } from '../lib/ai/provider';
import { useSafeBack } from '../lib/navigation';
import { useRouter } from 'expo-router';
import { deriveCapability, useAppStore } from '../store/events';
import { colors, radius, spacing, typography } from '../theme/tokens';

/** key 只显示头尾，中间打码，方便确认「存进去的到底是哪一把」 */
function maskKey(k?: string): string {
  if (!k) return '未配置';
  const s = k.trim();
  if (s.length <= 10) return `${s.slice(0, 3)}***`;
  return `${s.slice(0, 6)}…${s.slice(-4)}`;
}

export default function SettingsScreen() {
  const router = useRouter();
  const goBack = useSafeBack();
  const aiConfig = useAppStore((s) => s.aiConfig);
  const profile = useAppStore((s) => s.profile);
  const settings = useAppStore((s) => s.settings);
  const setAIConfig = useAppStore((s) => s.setAIConfig);
  const clearAI = useAppStore((s) => s.clearAI);
  const patchSettings = useAppStore((s) => s.patchSettings);

  const cap = useMemo(() => deriveCapability(aiConfig), [aiConfig]);
  const [keyInput, setKeyInput] = useState('');
  const [saved, setSaved] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testMsg, setTestMsg] = useState<{ ok: boolean; text: string } | null>(null);

  /**
   * 页面挂载时 store 可能还没 hydrate 完，直接 useState(aiConfig.apiKey) 会拿到空值，
   * 导致输入框空着、用户以为没保存。所以等 hydrate 之后补一次，只补一次。
   */
  const inited = useRef(false);
  useEffect(() => {
    if (inited.current) return;
    if (aiConfig.apiKey) {
      setKeyInput(aiConfig.apiKey);
      inited.current = true;
    }
  }, [aiConfig.apiKey]);

  const saveKey = () => {
    // 复制 key 时常带上空格或换行，不 trim 的话会让 Authorization 头多一个字符，直接 401
    const k = keyInput.trim();
    if (!k) return;
    setAIConfig({ mode: 'byok', provider: 'deepseek', apiKey: k });
    setKeyInput(k);
    setSaved(true);
    setTestMsg(null);
    setTimeout(() => setSaved(false), 1800);
  };

  /**
   * 用输入框里的 key 直接打一次最小请求。
   * 用的是 keyInput 而不是已保存的配置 —— 这样「没保存」和「key 无效」能区分开。
   */
  const testKey = async () => {
    const k = keyInput.trim();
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

        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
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

          <Text style={styles.section}>AI 能力</Text>
          <View style={styles.card}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>DeepSeek API Key</Text>
              {cap.key ? <Text style={styles.okDot}>已启用</Text> : null}
            </View>
            <Text style={styles.hint}>
              存在本机，不上传。用于语音识别、截图识别、文字解析和自动排程。
            </Text>

            <TextInput
              style={styles.input}
              value={keyInput}
              onChangeText={(v) => {
                setKeyInput(v);
                setTestMsg(null);
              }}
              placeholder="sk-..."
              placeholderTextColor="#BEBECB"
              autoCapitalize="none"
              autoCorrect={false}
            />

            {/* 当前存进去的是哪一把，打码显示；换 key 时先看这里对不对 */}
            <Text style={styles.meta}>当前已保存：{maskKey(aiConfig.apiKey)}</Text>

            <View style={styles.rowGap}>
              <Pressable
                onPress={saveKey}
                style={({ pressed }) => [styles.primaryBtn, pressed && styles.primaryBtnPressed]}
              >
                <Text style={styles.primaryBtnText}>保存</Text>
              </Pressable>
              <Pressable
                onPress={testKey}
                disabled={testing}
                style={({ pressed }) => [
                  styles.ghostBtn,
                  pressed && { opacity: 0.7 },
                  testing && { opacity: 0.5 },
                ]}
              >
                <Text style={styles.ghostBtnText}>{testing ? '测试中…' : '测试连接'}</Text>
              </Pressable>
              {aiConfig.mode !== 'none' ? (
                <Pressable
                  style={({ pressed }) => [styles.ghostBtn, pressed && { opacity: 0.7 }]}
                  onPress={() => {
                    clearAI();
                    setKeyInput('');
                    inited.current = true;
                    setTestMsg(null);
                  }}
                >
                  <Text style={styles.ghostBtnText}>清除</Text>
                </Pressable>
              ) : null}
            </View>

            {saved ? <Text style={styles.saved}>已保存</Text> : null}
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

          <Text style={styles.section}>课表</Text>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>开学第一周周一</Text>
            <Text style={styles.hint}>用于显示「第 N 周」，格式 2026-09-01</Text>
            <TextInput
              style={styles.input}
              value={settings.semesterStart}
              onChangeText={(v) => patchSettings({ semesterStart: v })}
              placeholder="2026-09-01"
              placeholderTextColor="#BEBECB"
            />
          </View>

          <Text style={styles.footer}>数据全部保存在本机，导出备份后续版本提供。</Text>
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
  bad: { color: '#B91C1C' },

  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rowGap: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs, flexWrap: 'wrap' },
  chev: { fontSize: 18, color: colors.onSurface3 },

  input: {
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    paddingHorizontal: spacing.md,
    color: colors.onSurface,
    fontSize: 14,
  },

  primaryBtn: {
    flex: 1,
    minWidth: 96,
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
  divider: { height: 1, backgroundColor: colors.outlineSoft, marginVertical: spacing.xs },
  footer: {
    ...typography.caption,
    color: colors.onSurface3,
    textAlign: 'center',
    marginTop: spacing.lg,
    lineHeight: 18,
  },
});
