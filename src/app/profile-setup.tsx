import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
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
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { createProvider } from '../lib/ai/provider';
import { useSafeBack } from '../lib/navigation';
import { PROFILE_SUMMARY_SYSTEM } from '../lib/prompts';
import { deriveCapability, useAppStore } from '../store/events';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { Profile } from '../types';

interface Q {
  id: string;
  question: string;
  hint?: string;
  options?: string[];
  /** 多选；不写就是单选 */
  multi?: boolean;
  placeholder?: string;
}

/** 固定的问卷，不依赖模型也能跑完 */
const QUESTIONS: Q[] = [
  {
    id: 'grade',
    question: '你现在大几、学什么专业？',
    hint: '比如「大二 计算机科学与技术」',
    placeholder: '大二 计算机',
  },
  {
    id: 'sleep',
    question: '平时几点睡、几点起？',
    hint: '写个大概就行',
    placeholder: '23:30 睡，7:20 起',
  },
  {
    id: 'best',
    question: '一天里你什么时候效率最高？',
    hint: '可多选',
    options: ['早晨', '下午', '晚上', '深夜'],
    multi: true,
  },
  {
    id: 'focus',
    question: '你一次能专注多久？',
    options: ['25 分钟', '45 分钟', '60 分钟', '90 分钟以上'],
  },
  {
    id: 'fixed',
    question: '每周有哪些固定活动？',
    hint: '社团、兼职、运动、家教，没有就写「没有」',
    placeholder: '周三晚上社团，周末家教',
  },
  {
    id: 'commute',
    question: '从宿舍到教学楼大概要走多久？',
    hint: '用于算两节课之间来不来得及',
    placeholder: '12 分钟',
  },
  {
    id: 'goals',
    question: '你现在最想推进的两三件事是什么？',
    hint: '一周内要交的、月底要考的、长期在做的都行',
    placeholder: '高数期末、大作业、准备六级',
  },
  {
    id: 'avoid',
    question: '有什么事是你不想被安排的？',
    hint: '比如「晚上十点后不想学习」「周末上午要睡觉」',
    placeholder: '晚上十点后不学习',
  },
];

export default function ProfileSetupScreen() {
  const router = useRouter();
  const goBack = useSafeBack();
  const insets = useSafeAreaInsets();
  const aiConfig = useAppStore((s) => s.aiConfig);
  const setProfile = useAppStore((s) => s.setProfile);
  const existing = useAppStore((s) => s.profile);

  const cap = useMemo(() => deriveCapability(aiConfig), [aiConfig]);

  const [step, setStep] = useState(0);
  /** 所有答案都留在这里；回退时直接读，不丢 */
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  /** 生成完的结果，先预览再保存 */
  const [result, setResult] = useState<Profile | null>(null);

  const q = QUESTIONS[step];
  const total = QUESTIONS.length;
  const selected = answers[q?.id] ?? [];
  const isLast = step === total - 1;

  /** 进入某一题时把之前填的答案放回输入框 */
  useEffect(() => {
    if (!q) return;
    setDraft(answers[q.id]?.[0] ?? '');
    setErr('');
    // 只在换题时同步，不跟答案变化联动，否则输入会被自己覆盖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  const choose = (v: string) => {
    if (q.multi) {
      const next = selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v];
      setAnswers({ ...answers, [q.id]: next });
    } else {
      setAnswers({ ...answers, [q.id]: [v] });
    }
  };

  /** 把当前题的内容写回答案簿 */
  const commitCurrent = (base: Record<string, string[]> = answers) => {
    if (q.options) return base;
    const value = draft.trim();
    if (!value) return base;
    return { ...base, [q.id]: [value] };
  };

  const next = async () => {
    const merged = commitCurrent();
    setAnswers(merged);
    setErr('');

    if (!isLast) {
      setStep(step + 1);
      return;
    }
    await finish(merged);
  };

  const prev = () => {
    if (step === 0) return;
    setAnswers(commitCurrent());
    setStep(step - 1);
  };

  const finish = async (all: Record<string, string[]>) => {
    setBusy(true);
    const qaText = QUESTIONS.map((item) => {
      const a = (all[item.id] ?? []).join('、') || '（未回答）';
      return `问：${item.question}\n答：${a}`;
    }).join('\n\n');

    let summary = '';
    let structured: Partial<Profile> = {};
    let usedAI = false;

    if (cap.personalized) {
      try {
        const provider = createProvider(aiConfig);
        if (!provider) throw new Error('no provider');
        const raw = await provider.chat(
          [
            { role: 'system', content: PROFILE_SUMMARY_SYSTEM },
            { role: 'user', content: qaText },
          ],
          { json: true, temperature: 0.4 },
        );
        const parsed = JSON.parse(raw);
        summary = String(parsed.summary ?? '');
        structured = (parsed.profile ?? {}) as Partial<Profile>;
        usedAI = Boolean(summary);
      } catch {
        setErr('AI 生成失败，已改用本地整理');
      }
    }

    if (!summary) summary = fallbackSummary(all);

    setResult({
      ...structured,
      summary,
      updatedAt: new Date().toISOString(),
      generatedBy: usedAI ? 'ai' : 'user',
    });
    setBusy(false);
  };

  /* ---------------- 结果预览 ---------------- */
  if (result) {
    const lines = (result.summary ?? '')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <View style={styles.header}>
          <Pressable onPress={() => setResult(null)} style={styles.backBtn} hitSlop={12}>
            <Text style={styles.backIcon}>‹</Text>
          </Pressable>
          <Text style={styles.headerTitle}>你的画像</Text>
          <View style={{ width: 32 }} />
        </View>

        <ScrollView contentContainerStyle={styles.body}>
          <View style={styles.summaryCard}>
            <Text style={styles.summaryLabel}>
              {result.generatedBy === 'ai' ? 'AI 整理' : '按你的回答整理'}
            </Text>
            {lines.map((line, i) => (
              <Text key={i} style={styles.summaryLine}>
                {line}
              </Text>
            ))}
          </View>

          <View style={styles.tagRow}>
            {result.sleepTime ? <Text style={styles.tag}>睡 {result.sleepTime}</Text> : null}
            {result.wakeTime ? <Text style={styles.tag}>起 {result.wakeTime}</Text> : null}
            {result.focusMinutes ? (
              <Text style={styles.tag}>专注 {result.focusMinutes} 分钟</Text>
            ) : null}
            {result.commuteMinutes ? (
              <Text style={styles.tag}>步行 {result.commuteMinutes} 分钟</Text>
            ) : null}
          </View>

          <Text style={styles.note}>保存后，日程建议会按这份画像来排。随时可以回来改。</Text>
        </ScrollView>

        <View style={[styles.bottom, { paddingBottom: insets.bottom + spacing.lg }]}>
          <Pressable
            onPress={() => {
              setProfile(result);
              goBack();
            }}
            style={({ pressed }) => [styles.primaryBtn, pressed && { opacity: 0.85 }]}
          >
            <Text style={styles.primaryBtnText}>保存并返回</Text>
          </Pressable>
          <Pressable
            onPress={() => setResult(null)}
            style={({ pressed }) => [styles.ghostBtn, { marginTop: spacing.sm }, pressed && { opacity: 0.7 }]}
          >
            <Text style={styles.ghostBtnText}>回去改一改</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  if (!q) return null;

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
          <View style={styles.progressTrack}>
            <View style={[styles.progressBar, { width: `${((step + 1) / total) * 100}%` }]} />
          </View>
          <Text style={styles.counter}>
            {step + 1}/{total}
          </Text>
        </View>

        <ScrollView
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
        >
          <Text style={styles.question}>{q.question}</Text>
          {q.hint ? <Text style={styles.hint}>{q.hint}</Text> : null}

          {q.options ? (
            <View style={styles.chips}>
              {q.options.map((opt) => {
                const on = selected.includes(opt);
                return (
                  <Pressable
                    key={opt}
                    onPress={() => choose(opt)}
                    style={({ pressed }) => [
                      styles.chip,
                      on && styles.chipOn,
                      pressed && { opacity: 0.7 },
                    ]}
                  >
                    <Text style={[styles.chipText, on && styles.chipTextOn]}>{opt}</Text>
                  </Pressable>
                );
              })}
            </View>
          ) : (
            <TextInput
              style={styles.input}
              value={draft}
              onChangeText={setDraft}
              placeholder={q.placeholder ?? '写在这里'}
              placeholderTextColor="#BEBECB"
              multiline
            />
          )}

          {step === 0 && existing?.summary ? (
            <View style={styles.noteBox}>
              <Text style={styles.noteLabel}>上次的画像</Text>
              <Text style={styles.noteText}>{existing.summary}</Text>
            </View>
          ) : null}

          {err ? <Text style={styles.err}>{err}</Text> : null}
        </ScrollView>

        <View style={[styles.bottom, { paddingBottom: insets.bottom + spacing.lg }]}>
          <View style={styles.row}>
            <Pressable
              onPress={prev}
              disabled={step === 0 || busy}
              style={({ pressed }) => [
                styles.ghostBtn,
                (step === 0 || busy) && styles.disabled,
                pressed && { opacity: 0.7 },
              ]}
            >
              <Text style={styles.ghostBtnText}>上一步</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [
                styles.primaryBtn,
                busy && styles.disabled,
                pressed && { opacity: 0.85 },
              ]}
              onPress={next}
              disabled={busy}
            >
              <Text style={styles.primaryBtnText}>
                {busy ? '正在整理…' : isLast ? '生成我的画像' : '下一步'}
              </Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** 没有 AI 时的兜底：按条目拼，比一句话更好读 */
function fallbackSummary(all: Record<string, string[]>): string {
  const get = (k: string) => (all[k] ?? []).join('、');
  const lines: string[] = [];
  if (get('grade')) lines.push(`· 身份：${get('grade')}`);
  if (get('sleep')) lines.push(`· 作息：${get('sleep')}`);
  if (get('best')) lines.push(`· 高效时段：${get('best')}`);
  if (get('focus')) lines.push(`· 单次专注：${get('focus')}`);
  if (get('commute')) lines.push(`· 通勤：到教学楼 ${get('commute')}`);
  if (get('fixed')) lines.push(`· 固定活动：${get('fixed')}`);
  if (get('goals')) lines.push(`· 正在推进：${get('goals')}`);
  if (get('avoid')) lines.push(`· 不想被安排：${get('avoid')}`);
  return lines.join('\n') || '还没有填写个人情况';
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface2 },
  header: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  backBtn: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  backIcon: { fontSize: 28, lineHeight: 32, color: colors.onSurface2 },
  headerTitle: { ...typography.cardTitle, color: colors.onSurface, flex: 1 },
  progressTrack: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.surface3,
    overflow: 'hidden',
  },
  progressBar: { height: 4, borderRadius: 2, backgroundColor: colors.primary },
  counter: { ...typography.meta, color: colors.onSurface3 },

  body: { padding: spacing.xl, gap: spacing.md, paddingBottom: 40 },
  question: {
    fontSize: 22,
    fontWeight: '600',
    color: colors.onSurface,
    lineHeight: 32,
  },
  hint: { ...typography.label, color: colors.onSurface3, lineHeight: 18 },

  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  chip: {
    paddingHorizontal: spacing.lg,
    paddingVertical: 10,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.outline,
  },
  chipOn: { backgroundColor: colors.primaryContainer, borderColor: 'transparent' },
  chipText: { fontSize: 14, color: colors.onSurface2 },
  chipTextOn: { color: colors.onPrimaryContainer, fontWeight: '600' },

  input: {
    marginTop: spacing.sm,
    minHeight: 96,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    padding: spacing.lg,
    fontSize: 15,
    color: colors.onSurface,
    textAlignVertical: 'top',
  },

  noteBox: {
    marginTop: spacing.lg,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface3,
    gap: 4,
  },
  noteLabel: { ...typography.meta, color: colors.onSurface3 },
  noteText: { ...typography.caption, color: colors.onSurface2, lineHeight: 18 },

  summaryCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: spacing.xl,
    gap: spacing.sm,
  },
  summaryLabel: { ...typography.meta, color: colors.onSurface3 },
  summaryLine: { ...typography.body, color: colors.onSurface, lineHeight: 22 },

  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  tag: {
    ...typography.label,
    color: colors.onPrimaryContainer,
    backgroundColor: colors.primaryContainer,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  note: { ...typography.caption, color: colors.onSurface3, lineHeight: 18, marginTop: spacing.sm },

  err: { ...typography.caption, color: colors.danger },

  bottom: { padding: spacing.lg },
  row: { flexDirection: 'row', gap: spacing.sm },
  primaryBtn: {
    flex: 1,
    height: 48,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  ghostBtn: {
    height: 48,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.outline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostBtnText: { color: colors.onSurface2, fontSize: 15 },
  disabled: { opacity: 0.45 },
});
