import { useRouter } from 'expo-router';

/**
 * 安全的返回。
 *
 * 直接用 router.back() 有两个坑：
 * 1. 通过 deep link 或地址栏直接打开 /settings 时，栈里没有上一页，
 *    会抛 "The action 'GO_BACK' was not handled by any navigator"；
 * 2. 在 Web 上刷新页面后，history 栈同样可能是空的。
 *
 * 所以先问 canGoBack()，不能就回首页，而不是让导航器报错。
 */
export function useSafeBack(): () => void {
  const router = useRouter();
  return () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  };
}
