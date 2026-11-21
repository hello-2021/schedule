import dayjs from 'dayjs';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  PanResponder,
  Pressable,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import EventDetail from '../components/EventDetail';
import SearchHint from '../components/SearchHint';
import { AIError, createProvider } from '../lib/ai/provider';
import { useSafeBack } from '../lib/navigation';
import {
  matchKeyword,
  parseSearchQuery,
  parseTypedQuery,
  pickByModel,
  runSearch,
  type SearchQuery,
} from '../lib/search';
import { useVoice } from '../lib/voice';
import { deriveCapability, useAppStore } from '../store/events';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { ScheduleEvent } from '../types';

/**
 * 搜索。
 *
 * 两种输入：
 * - 打字：本地实时匹配标题/地点/备注，不用模型；
 * - 按住说话：ASR 出文字后，交给模型翻译成 {keywords, from, to, kinds}，再本地筛选。
 *
 * 为什么语音要经过模型：口语里带时间范围（"下周的物理实验"），
 * 本地正则做不了这种换算；但**最终筛选仍是本地纯函数**，结果可复现。
 */
export default function SearchScreen() {
  const router = useRouter();
  const back = useSafeBack();
  const insets = useSafeAreaInsets();

  const events = useAppStore((s) => s.events);
  const aiConfig = useAppStore((s) => s.aiConfig);
  const cap = useMemo(() => deriveCapability(aiConfig), [aiConfig]);

  const [text, setText] = useState('');
  const [query, setQuery] = useState<SearchQuery | null>(null);
  /** 第二步（模型挑选）产出的 id 与一句总结；为空表示没走这一步 */
  const [aiIds, setAiIds] = useState<string[] | null>(null);
  const [aiAnswer, setAiAnswer] = useState('');
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [picked, setPicked] = useState<ScheduleEvent | null>(null);

  const voice = useVoice();
  const pulse = useRef(new Animated.Value(0)).current;

  /** 打字时先用关键词即时过滤；语音解析出的条件叠加在上面 */
  /** 本地筛选结果（第一步） */
  const localResults = useMemo(() => {
    const typed = text.trim();
    if (query) {
      const byQuery = runSearch(events, query);
      if (!typed) return byQuery;
      return byQuery.filter((e) => matchKeyword(e, typed));
    }
    if (!typed) return [];
    // 打字：先把「今天/今晚/截止」这类词解析成条件，剩下的才当关键词
    return runSearch(events, parseTypedQuery(typed));
  }, [events, text, query]);

  /** 第二步产出的结果优先；否则用本地结果 */
  const results = useMemo(() => {
    if (!aiIds) return localResults;
    const set = new Set(aiIds);
    return localResults.filter((e) => set.has(e.id));
  }, [localResults, aiIds]);

  /**
   * 第二步（可选）：模型从候选里挑。
   *
   * 只在两种情况下跑：
   * 1. 用户要「总结」（summary）；
   * 2. 本地关键词零命中、但有时间范围 —— 说明这句话表达的是"看安排"，不是"找东西"。
   * 候选只取当前时间窗口内的（本地结果），所以 token 随窗口大小、不随库大小。
   */
  useEffect(() => {
    if (!query) return;
    if (!cap.key) return;
    const needsPick =
      query.mode === 'summary' || (localResults.length === 0 && !!(query.from || query.to));
    if (!needsPick) return;

    let alive = true;
    setBusy(true);
    void (async () => {
      try {
        const windowList = runSearch(events, {
          mode: 'browse',
          keywords: [],
          from: query.from,
          to: query.to,
          fromTime: query.fromTime,
          toTime: query.toTime,
          kinds: query.kinds,
        });
        const { ids, answer } = await pickByModel(text.trim() || '这段时间里有什么安排', windowList, aiConfig);
        if (!alive) return;
        setAiIds(ids);
        setAiAnswer(answer);
      } catch {
        if (alive) setAiIds(null);
      } finally {
        if (alive) setBusy(false);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, localResults.length, cap.key]);

  const sections = useMemo(() => {
    const byDate = new Map<string, ScheduleEvent[]>();
    for (const e of results) {
      const arr = byDate.get(e.date) ?? [];
      arr.push(e);
      byDate.set(e.date, arr);
    }
    return [...byDate.entries()].map(([date, data]) => ({
      date,
      title: ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][dayjs(date).day()],
      data,
    }));
  }, [results]);

  /** 按住说话 */
  const runVoiceSearch = async () => {
    setErr('');
    const rec = await voice.stop().catch(() => null);
    setListening(false);
    if (!rec || rec.durationMs < 400) return;
    if (!cap.key) {
      setErr('语音搜索需要先在设置里填 API key');
      return;
    }
    setBusy(true);
    try {
      const provider = createProvider(aiConfig);
      if (!provider?.asr) throw new AIError('当前 provider 不支持语音识别', 'unsupported');
      const input = rec.blob
        ? ({ kind: 'blob', blob: rec.blob } as const)
        : ({ kind: 'uri', uri: rec.uri! } as const);
      const said = await provider.asr(input);
      if (!said.trim()) throw new AIError('没听清，再说一次', 'bad-response');
      setText(said);
      const q = await parseSearchQuery(said, aiConfig);
      setQuery(q);
      setAiIds(null);
      setAiAnswer('');
    } catch (e) {
      setErr((e as Error)?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const micPan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          setErr('');
          setListening(true);
          void voice.start();
          Animated.loop(
            Animated.sequence([
              Animated.timing(pulse, { toValue: 1, duration: 620, useNativeDriver: true }),
              Animated.timing(pulse, { toValue: 0, duration: 620, useNativeDriver: true }),
            ]),
          ).start();
        },
        onPanResponderRelease: () => {
          pulse.stopAnimation();
          pulse.setValue(0);
          void runVoiceSearch();
        },
        onPanResponderTerminate: () => {
          pulse.stopAnimation();
          pulse.setValue(0);
          setListening(false);
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [aiConfig, cap.key],
  );

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <Pressable onPress={back} style={styles.backBtn} hitSlop={12}>
          <Text style={styles.backIcon}>‹</Text>
        </Pressable>
        <View style={styles.searchBox}>
          <TextInput
            style={styles.input}
            value={text}
            onChangeText={(t) => {
              setText(t);
              setQuery(null);
              setAiIds(null);
              setAiAnswer('');
            }}
            placeholder="搜标题、地点、课程…"
            placeholderTextColor="#BEBECB"
            returnKeyType="search"
            // 不自动唤起键盘：键盘会盖住右下角的麦克风，先说一句比先打字更常用
          />
        </View>
      </View>

      {query ? (
        <View style={styles.chips}>
          {query.keywords.map((k) => (
            <Text key={k} style={styles.chip}>{k}</Text>
          ))}
          {query.from ? <Text style={styles.chip}>{query.from} 起</Text> : null}
          {query.to ? <Text style={styles.chip}>至 {query.to}</Text> : null}
          {query.kinds.map((k) => <Text key={k} style={styles.chip}>{k}</Text>)}
          <Pressable onPress={() => setQuery(null)} hitSlop={8}>
            <Text style={styles.clearChip}>清除条件</Text>
          </Pressable>
        </View>
      ) : null}

      {aiAnswer ? <Text style={styles.aiAnswer}>{aiAnswer}</Text> : null}
      {err ? <Text style={styles.err}>{err}</Text> : null}

      {busy ? (
        <View style={styles.busyRow}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.busyText}>正在理解你说的话…</Text>
        </View>
      ) : null}

      {sections.length === 0 && !busy ? (
        <View style={styles.empty}>
          {text.trim() ? (
            <>
              <Text style={styles.emptyTitle}>没找到</Text>
              <Text style={styles.emptyHint}>换个词试试，或者按住右下角直接询问ai。</Text>
            </>
          ) : (
            <>
              <SearchHint
                onPick={(t) => {
                  setText(t);
                  setQuery(null);
                  setAiIds(null);
                  setAiAnswer('');
                }}
              />
            </>
          )}
        </View>
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(e) => e.id}
          contentContainerStyle={{ paddingBottom: insets.bottom + 96 }}
          keyboardShouldPersistTaps="handled"
          stickySectionHeadersEnabled={false}
          renderSectionHeader={({ section }) => (
            <View style={styles.dayHead}>
              <Text style={styles.dayTitle}>{section.title}</Text>
              <Text style={styles.dayDate}>{dayjs(section.date).format('MM/DD')}</Text>
            </View>
          )}
          renderItem={({ item }) => (
            <Pressable
              onPress={() => setPicked(item)}
              style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
            >
              <View style={styles.timeCol}>
                <Text style={styles.time}>{item.startTime ?? '--:--'}</Text>
                {item.endTime ? <Text style={styles.timeEnd}>{item.endTime}</Text> : null}
              </View>
              <View style={styles.body}>
                <Text style={styles.title} numberOfLines={1}>{item.title}</Text>
                {item.location ? (
                  <Text style={styles.meta} numberOfLines={1}>{item.location}</Text>
                ) : null}
              </View>
            </Pressable>
          )}
        />
      )}

      {/* 麦克风：按住说话 */}
      <Animated.View
        style={[
          styles.mic,
          { bottom: insets.bottom + 24 },
          {
            transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] }) }],
          },
        ]}
        {...micPan.panHandlers}
      >
        <Text style={[styles.micIcon, listening && { color: '#fff' }]}>{listening ? '●' : '◉'}</Text>
      </Animated.View>
      {listening ? (
        <View style={[styles.listeningHint, { bottom: insets.bottom + 78 }]} pointerEvents="none">
          <Text style={styles.listeningText}>松手开始搜</Text>
        </View>
      ) : null}

      <EventDetail
        event={picked}
        onClose={() => setPicked(null)}
        onEdit={() => {
          setPicked(null);
          router.push('/');
        }}
        onDelete={() => {
          setPicked(null);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface2 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  backBtn: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  backIcon: { fontSize: 26, lineHeight: 30, color: colors.onSurface2 },
  searchBox: {
    flex: 1,
    height: 36,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  input: { ...typography.body, fontSize: 14, color: colors.onSurface, padding: 0 },

  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
  },
  chip: {
    ...typography.caption,
    fontSize: 11,
    color: colors.primary,
    backgroundColor: colors.primaryContainer,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  clearChip: { ...typography.caption, fontSize: 11, color: colors.onSurface2, paddingVertical: 3 },

  aiAnswer: {
    ...typography.body,
    fontSize: 13,
    color: colors.onSurface,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
    lineHeight: 19,
  },
  err: { ...typography.caption, color: colors.danger, paddingHorizontal: spacing.md },
  busyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
  },
  busyText: { ...typography.caption, color: colors.onSurface2 },

  empty: { paddingTop: 96, alignItems: 'center', gap: 14, paddingHorizontal: 32 },
  emptyTitle: { ...typography.cardTitle, color: colors.onSurface },
  emptyHint: { ...typography.caption, color: colors.onSurface2, textAlign: 'center', lineHeight: 18 },

  dayHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: 4,
  },
  dayTitle: { fontSize: 17, fontWeight: '700', color: colors.onSurface },
  dayDate: { fontSize: 11, color: colors.onSurface2 },

  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: 8,
  },
  timeCol: { width: 44, alignItems: 'flex-end' },
  time: { fontSize: 12, color: colors.onSurface, fontVariant: ['tabular-nums'] },
  timeEnd: { fontSize: 10, color: colors.onSurface2, fontVariant: ['tabular-nums'] },
  body: { flex: 1, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.outline, paddingBottom: 8 },
  title: { ...typography.body, fontSize: 14, color: colors.onSurface },
  meta: { ...typography.caption, fontSize: 11, color: colors.onSurface2 },

  mic: {
    position: 'absolute',
    right: spacing.lg,
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.primaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micIcon: { fontSize: 22, color: colors.primary },
  listeningHint: { position: 'absolute', right: spacing.lg + 60, alignItems: 'flex-end' },
  listeningText: { ...typography.caption, color: colors.onSurface2 },
});
