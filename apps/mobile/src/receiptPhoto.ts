/**
 * 영수증 사진: 찍거나 골라서 이 휴대폰에만 저장한다.
 * - 원장에는 사진이 아니라 'receipt-photo:<id>' 참조만 남는다 (동행자와 공유해도 사진은 서버에 가지 않는다).
 * - 휴대폰: 앱 전용 문서 폴더 receipts/<id>.jpg. 웹 미리보기: 기기 저장소(AsyncStorage)에 작은 사진으로.
 * - 사진 속 글자 자동 읽기(OCR)는 modules/receipt-ocr (안드로이드 ML Kit, 기기 안). 없는 기기는 사진을 보며 직접 적는다.
 */
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FS from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';

const PREFIX = 'receipt-photo:';
const WEB_KEY = (id: string) => `travel-one/receipt-photo/${id}`;
const dir = () => `${FS.documentDirectory}receipts/`;

export const isReceiptPhotoRef = (ref: string | null | undefined): ref is string => !!ref && ref.startsWith(PREFIX);

export class PhotoPermissionError extends Error {}

/** 사진 찍기·고르기. 취소하면 null. 반환값은 아직 저장 전 임시 주소. */
export async function pickReceiptPhoto(from: 'camera' | 'library'): Promise<string | null> {
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.6, allowsEditing: false, exif: false, base64: Platform.OS === 'web' };
  if (from === 'camera') {
    const p = await ImagePicker.requestCameraPermissionsAsync();
    if (!p.granted) throw new PhotoPermissionError('카메라 권한이 꺼져 있어요. 설정에서 켜거나 사진 보관함에서 골라 주세요');
  } else if (Platform.OS !== 'web') {
    const p = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!p.granted) throw new PhotoPermissionError('사진 접근 권한이 꺼져 있어요. 설정에서 켜 주세요');
  }
  const r = from === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  if (r.canceled || !r.assets?.[0]) return null;
  const a = r.assets[0];
  return Platform.OS === 'web' && a.base64 ? `data:${a.mimeType ?? 'image/jpeg'};base64,${a.base64}` : a.uri;
}

/** 고른 사진을 앱 저장 공간에 두고 원장에 넣을 참조를 돌려준다. */
export async function saveReceiptPhoto(tempUri: string): Promise<string> {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  if (Platform.OS === 'web') await AsyncStorage.setItem(WEB_KEY(id), tempUri);
  else {
    await FS.makeDirectoryAsync(dir(), { intermediates: true }).catch(() => {});
    await FS.copyAsync({ from: tempUri, to: `${dir()}${id}.jpg` });
  }
  return `${PREFIX}${id}`;
}

/** 참조 → 보여줄 주소. 이 휴대폰에 없으면(동행자가 찍은 사진 등) null. */
export async function receiptPhotoUri(ref: string): Promise<string | null> {
  if (!isReceiptPhotoRef(ref)) return null;
  const id = ref.slice(PREFIX.length);
  if (!/^[a-z0-9]+$/.test(id)) return null;
  if (Platform.OS === 'web') return AsyncStorage.getItem(WEB_KEY(id));
  const uri = `${dir()}${id}.jpg`;
  return (await FS.getInfoAsync(uri)).exists ? uri : null;
}

/** 원장에서 더 이상 가리키지 않는 사진 지우기 (결제 기록 삭제·권한 철회 뒤). */
export async function pruneReceiptPhotos(keep: Set<string>): Promise<number> {
  const ids = new Set([...keep].filter(isReceiptPhotoRef).map((r) => r.slice(PREFIX.length)));
  let n = 0;
  try {
    if (Platform.OS === 'web') {
      const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(WEB_KEY('')) && !ids.has(k.slice(WEB_KEY('').length)));
      if (keys.length) await AsyncStorage.multiRemove(keys);
      return keys.length;
    }
    const files = await FS.readDirectoryAsync(dir()).catch(() => [] as string[]);
    for (const f of files)
      if (!ids.has(f.replace(/\.jpg$/, ''))) {
        await FS.deleteAsync(`${dir()}${f}`, { idempotent: true });
        n++;
      }
  } catch {
    /* 다음에 다시 */
  }
  return n;
}
