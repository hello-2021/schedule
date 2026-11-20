import { useRouter } from 'expo-router';
import { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import SettingsIcon from '../components/SettingsIcon';
import { useSafeBack } from '../lib/navigation';
import { useAppStore } from '../store/events';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { Course } from '../types';

/**
 * 我的习惯。
 *
 * 原来「课程与别名」摊在设置页里，又长又和别的东西混在一起；
 * 这里把它收进来，分成板块，并且有明确的编辑态：
 * 只在编辑态里才能改名/加别名/删课，改完点保存才落库，退出不保存就还原。
 */
export default function HabitsScreen() {
  const router = useRouter();
  const goBack = useSafeBack();
  const insets = useSafeAreaInsets();

  const settings = useAppStore((s) => s.settings);
  const patchSettings = useAppStore((s) => s.patchSettings);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Course[]>(settings.courses);
  const [newName, setNewName] = useState('');

  const startEdit = () => {
    setDraft(settings.courses.map((c) => ({ ...c, aliases: [...c.aliases] })));
    setNewName('');
    setEditing(true);
  };

  const save = () => {
    const cleaned = draft
      .map((c) => ({ ...c, name: c.name.trim(), aliases: c.aliases.filter(Boolean) }))
      .filter((c) => c.name.length > 0);
    patchSettings({ courses: cleaned });
    setEditing(false);
  };

  const cancel = () => {
    setEditing(false);
    setNewName('');
  };

  const list = editing ? draft : settings.courses;

  const addCourse = () => {
    const name = newName.trim();
    if (!name) return;
    if (draft.some((c) => c.name === name)) return;
    setDraft([...draft, { name, aliases: [] }]);
    setNewName('');
  };

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <Pressable onPress={goBack} style={styles.backBtn} hitSlop={12}>
          <Text style={styles.backIcon}>‹</Text>
        </Pressable>
        <Text style={styles.headerTitle}>我的习惯</Text>
        <Pressable onPress={editing ? save : startEdit} hitSlop={10}>
          <Text style={[styles.headerAction, editing && styles.headerActionStrong]}>
            {editing ? '保存' : '编辑'}
          </Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 200 }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets
      >
        <Text style={styles.section}>课程与别名</Text>
        <View style={styles.card}>
          <Text style={styles.hint}>
            别名用来把「数1」「高数上」这类说法对到正式课名。多个别名用顿号隔开。
          </Text>

          {list.length === 0 ? (
            <Text style={styles.empty}>还没有课程。导入 .ics 或在这里手动添加。</Text>
          ) : null}

          {list.map((c, i) => (
            <View key={`${c.name}-${i}`} style={styles.row}>
              <View style={styles.nameCol}>
                {editing ? (
                  <TextInput
                    style={styles.nameInput}
                    value={c.name}
                    onChangeText={(t) => {
                      const next = [...draft];
                      next[i] = { ...next[i], name: t };
                      setDraft(next);
                    }}
                    placeholder="课程名"
                    placeholderTextColor="#BEBECB"
                  />
                ) : (
                  <Text style={styles.name} numberOfLines={1}>
                    {c.name}
                  </Text>
                )}
              </View>

              {editing ? (
                <TextInput
                  style={styles.aliasInput}
                  value={c.aliases.join('、')}
                  onChangeText={(t) => {
                    const next = [...draft];
                    next[i] = { ...next[i], aliases: t.split(/[、,，\s]+/).filter(Boolean) };
                    setDraft(next);
                  }}
                  placeholder="别名"
                  placeholderTextColor="#BEBECB"
                  autoCapitalize="none"
                />
              ) : (
                <Text style={styles.aliasText} numberOfLines={1}>
                  {c.aliases.length ? c.aliases.join('、') : '—'}
                </Text>
              )}

              {editing ? (
                <Pressable
                  onPress={() => setDraft(draft.filter((_, idx) => idx !== i))}
                  style={styles.removeBtn}
                  hitSlop={8}
                >
                  <Text style={styles.removeIcon}>×</Text>
                </Pressable>
              ) : null}
            </View>
          ))}

          {editing ? (
            <View style={styles.addRow}>
              <TextInput
                style={styles.nameInput}
                value={newName}
                onChangeText={setNewName}
                placeholder="新课程名"
                placeholderTextColor="#BEBECB"
                onSubmitEditing={addCourse}
                returnKeyType="done"
              />
              <Pressable
                onPress={addCourse}
                disabled={!newName.trim()}
                style={({ pressed }) => [
                  styles.addBtn,
                  pressed && { opacity: 0.7 },
                  !newName.trim() && { opacity: 0.4 },
                ]}
              >
                <Text style={styles.addBtnText}>添加</Text>
              </Pressable>
            </View>
          ) : null}
        </View>

        <Text style={styles.section}>其它</Text>
        <View style={styles.card}>
          <Pressable
            style={styles.linkRow}
            onPress={() => router.push('/profile-setup')}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>我的情况</Text>
              <Text style={styles.hint}>作息、习惯、偏好，解析和排程时会带上它</Text>
            </View>
            <SettingsIcon size={18} />
          </Pressable>
        </View>

        {editing ? (
          <Pressable onPress={cancel} style={({ pressed }) => [styles.cancelBtn, pressed && { opacity: 0.7 }]}>
            <Text style={styles.cancelText}>放弃这次修改</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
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
  headerAction: { ...typography.caption, color: colors.primary, fontSize: 13 },
  headerActionStrong: { fontWeight: '700' },

  body: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  section: {
    ...typography.caption,
    color: colors.onSurface2,
    fontSize: 11,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
    paddingLeft: 4,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.sm,
  },
  hint: { ...typography.caption, color: colors.onSurface2, lineHeight: 17 },
  empty: { ...typography.caption, color: colors.onSurface2, fontStyle: 'italic' },

  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  nameCol: { width: 96 },
  name: { ...typography.body, fontSize: 14, color: colors.onSurface },
  nameInput: {
    flex: 1,
    height: 32,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.outline,
    backgroundColor: colors.surface2,
    paddingHorizontal: 8,
    ...typography.body,
    fontSize: 14,
    color: colors.onSurface,
  },
  aliasInput: {
    flex: 1,
    height: 32,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.outline,
    backgroundColor: colors.surface2,
    paddingHorizontal: 8,
    ...typography.caption,
    fontSize: 13,
    color: colors.onSurface2,
  },
  aliasText: { ...typography.caption, fontSize: 12, color: colors.onSurface2, flex: 1 },
  removeBtn: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  removeIcon: { fontSize: 18, color: colors.danger, lineHeight: 20 },

  addRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 2 },
  addBtn: {
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: colors.primaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addBtnText: { ...typography.caption, fontSize: 13, color: colors.onPrimaryContainer },

  linkRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 4 },
  cardTitle: { ...typography.body, fontSize: 15, color: colors.onSurface },

  cancelBtn: {
    marginTop: spacing.lg,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: { ...typography.caption, color: colors.danger },
});
