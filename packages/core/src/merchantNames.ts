/**
 * 해외 가맹점 이름 한글로: 카드사 알림·명세서에는 'LAWSON SHIBUYA2CHOME'처럼 영문·현지어로 온다.
 * 자주 나오는 체인은 한글 이름을 앞에 붙여 보여 준다 (원래 이름은 그대로 둔다).
 */
const CHAINS: Array<[RegExp, string]> = [
  [/LAWSON|ローソン/i, '로손'],
  [/FAMILY\s*MART|ファミリーマート|ファミマ|全家/i, '패밀리마트'],
  [/7[\s-]*ELEVEN|SEVEN[\s-]*ELEVEN|セブン[-‐]?イレブン|7-11/i, '세븐일레븐'],
  [/MINISTOP|ミニストップ/i, '미니스톱'],
  [/DON\s*QUI[JX]OTE|DONKI|ドン[・.]?キホーテ/i, '돈키호테'],
  [/UNIQLO|ユニクロ/i, '유니클로'],
  [/\bGU\b|ジーユー/i, 'GU'],
  [/MUJI|無印良品/i, '무인양품'],
  [/DAISO|ダイソー/i, '다이소'],
  [/STARBUCKS|スターバックス|星巴克/i, '스타벅스'],
  [/MC\s*DONALD|マクドナルド|麦当劳/i, '맥도날드'],
  [/MATSUMOTO\s*KIYOSHI|MATSUKIYO|マツモトキヨシ/i, '마츠모토키요시'],
  [/SUNDRUG|サンドラッグ/i, '선드럭'],
  [/ICHIRAN|一蘭/i, '이치란 라멘'],
  [/YOSHINOYA|吉野家/i, '요시노야'],
  [/SUKIYA|すき家/i, '스키야'],
  [/MATSUYA|松屋/i, '마츠야'],
  [/BIC\s*CAMERA|ビックカメラ/i, '빅카메라'],
  [/YODOBASHI|ヨドバシ/i, '요도바시카메라'],
  [/TOKYU\s*HANDS|HANDS|東急ハンズ/i, '핸즈'],
  [/LOFT|ロフト/i, '로프트'],
  [/AEON|イオン/i, '이온몰'],
  [/TOKYO\s*METRO|東京メトロ/i, '도쿄메트로'],
  [/JR[\s-]*EAST|JR東日本/i, 'JR 동일본'],
  [/JR[\s-]*WEST|JR西日本/i, 'JR 서일본'],
  [/SUICA|スイカ/i, '스이카'],
  [/ICOCA/i, '이코카'],
  [/PASMO/i, '파스모'],
  [/NARITA\s*EXPRESS|N'?EX/i, '나리타 익스프레스'],
  [/KEISEI|京成/i, '게이세이 전철'],
  [/GRAB/i, '그랩'],
  [/BIG\s*C\b/i, '빅씨 마트'],
  [/TESCO|LOTUS'?S/i, '로터스(테스코)'],
  [/CIRCLE\s*K/i, '써클케이'],
  [/WATSONS|屈臣氏/i, '왓슨스'],
  [/COSTCO/i, '코스트코'],
  [/AIRBNB/i, '에어비앤비'],
  [/AGODA/i, '아고다'],
  [/BOOKING\.COM/i, '부킹닷컴'],
  [/UBER/i, '우버'],
];

/** 아는 체인이면 한글 이름, 아니면 null. 이미 한글이면 null. */
export function koreanMerchant(name: string | null | undefined): string | null {
  if (!name || /[가-힣]/.test(name)) return null;
  for (const [re, ko] of CHAINS) if (re.test(name)) return ko;
  return null;
}

/** 화면에 보일 이름: '로손 · LAWSON SHIBUYA' (모르면 원래 이름). */
export function merchantLabel(name: string): string {
  const ko = koreanMerchant(name);
  return ko ? `${ko} · ${name}` : name;
}
