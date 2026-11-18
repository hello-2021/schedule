import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { LogBox, Platform } from 'react-native';

import { useAppStore } from '../store/events';
import { colors } from '../theme/tokens';

/**
 * React Native Web 的 PanResponder 在处理鼠标拖拽时会找不到 touch 记录，
 * 抛 "Cannot find single active touch" 警告。功能不受影响（真机是触摸事件，不会触发），
 * 只是开发时刷屏，这里压掉。
 */
LogBox.ignoreLogs(['Cannot find single active touch']);

export default function RootLayout() {
  const hydrate = useAppStore((s) => s.hydrate);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // Web 上 TextInput 聚焦会有浏览器默认的黑色描边，全局去掉
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const doc = (globalThis as any).document;
    if (!doc) return;
    const style = doc.createElement('style');
    style.setAttribute('data-app', 'input-reset');
    style.textContent = `
      input:focus, textarea:focus, select:focus { outline: none !important; }
      * { -webkit-tap-highlight-color: transparent; }
    `;
    doc.head.appendChild(style);
    return () => {
      style.remove();
    };
  }, []);

  return (
    <>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.surface2 },
        }}
      />
    </>
  );
}
