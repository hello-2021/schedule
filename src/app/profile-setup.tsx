import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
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
import { PROFILE_SUMMARY_SYSTEM } from '../lib/prompts';
import { deriveCapability, useAppStore } from '../store/events';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { Profile } from '../types';

interface Q {
  id: string;
  question: string;
  hint?: string;
  options?: string[];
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
    hint: '写个大概就行，比如「23:30 睡，7:20 起」',
    placeholder: '23:30 睡，7:20 起',
  },
  {
    id: 'best',
    question: '一天里你什么时候效率最高？',
    hint: '可多选',
    options: ['早晨', '下午', '晚上', '深夜'],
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
  const aiConfig = useAppStore((s) => s.aiConfig);
  const setProfile = useAppStore((s) => s.setProfile);
  const existing = useAppStore((s) => s.profile);

  const cap = useMemo(() => deriveCapability(aiConfig), [aiConfig]);

  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const q = QUESTIONS[step];
  const total = QUESTIONS.length;
  const selected = answers[q?.id] ?? [];

  const choose = (v: string) => {
    // 「效率时段」是多选，其余单选
    if (q.options && q.id === 'best') {
      const next = selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v];
      setAnswers({ ...answers, [q.id]: next });
    } else {
      setAnswers({ ...answers, [q.id]: [v] });
    }
  };

  const next = async () => {
    const value = q.options ? selected.join('、') : draft.trim();
    const merged = q.options ? answers : { ...answers, [q.id]: [value] };

    if (!q.options) setAnswers(merged);
    setDraft('');
    setErr('');

    if (step < total - 1) {
      setStep(step + 1);
      return;
    }

    await finish(merged);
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

    const profile: Profile = {
      ...structured,
      summary,
      updatedAt: new Date().toISOString(),
      generatedBy: usedAI ? 'ai' : 'user',
    };

    setProfile(profile);
    setBusy(false);
    goBack();
  };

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

        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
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
                    style={({ pressed }) => [styles.chip, on && styles.chipOn, pressed && { opacity: 0.7 }]}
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

          {existing?.summary ? (
            <View style={styles.note}>
              <Text style={styles.noteLabel}>上次的画像</Text>
              <Text style={styles.noteText}>{existing.summary}</Text>
            </View>
          ) : null}

          {err ? <Text style={styles.err}>{err}</Text> : null}
        </ScrollView>

        <View style={styles.bottom}>
          <Pressable
            style={({ pressed }) => [
              styles.primaryBtn,
              busy && styles.primaryBtnDisabled,
              pressed && { opacity: 0.85 },
            ]}
            onPress={next}
            disabled={busy}
          >
            <Text style={styles.primaryBtnText}>
              {busy ? '正在整理…' : step === total - 1 ? '生成我的画像' : '下一步'}
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** 没有 AI 时的兜底：把答案拼成一句话 */
function fallbackSummary(all: Record<string, string[]>): string {
  const get = (k: string) => (all[k] ?? []).join('、');
  const parts: string[] = [];
  if (get('grade')) parts.push(get('grade'));
  if (get('sleep')) parts.push(get('sleep'));
  if (get('best')) parts.push(`效率最高在${get('best')}`);
  if (get('focus')) parts.push(`单次专注约${get('focus')}`);
  if (get('commute')) parts.push(`到教学楼${get('commute')}`);
  if (get('fixed')) parts.push(`固定活动：${get('fixed')}`);
  if (get('avoid')) parts.push(`不希望被安排：${get('avoid')}`);
  return parts.join('；') || '还没有填写个人情况';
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

  note: {
    marginTop: spacing.lg,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface3,
    gap: 4,
  },
  noteLabel: { ...typography.meta, color: colors.onSurface3 },
  noteText: { ...typography.caption, color: colors.onSurface2, lineHeight: 18 },

  err: { ...typography.caption, color: colors.danger },

  bottom: { padding: spacing.lg, paddingBottom: spacing.xxl },
  primaryBtn: {
    height: 48,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnDisabled: { opacity: 0.6 },
  primaryBtnText: { color: '#fff', fontSize: 15, fontWeight: '600' },
});
