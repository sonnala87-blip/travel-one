/** 화면을 덮는 창의 안전 여백. 안드로이드는 창이 상태 표시줄 밑까지 올라가서 제목과 닫기 버튼이 시계·배터리와 겹친다. */
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** sheet: iOS에서는 위가 떨어진 카드 모양이라 위 여백이 필요 없다. */
export function useModalInsets(sheet = false): { top: number; bottom: number } {
  const i = useSafeAreaInsets();
  return { top: sheet && Platform.OS === 'ios' ? 0 : i.top, bottom: i.bottom };
}
