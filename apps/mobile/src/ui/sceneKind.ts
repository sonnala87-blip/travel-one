/** 여행지 그림 종류: 도시 이름으로 고르고, 모르는 곳은 도시 그림. */
export type SceneKind = 'tokyo' | 'fuji' | 'city' | 'alps' | 'oldtown' | 'temple' | 'sea' | 'beach';

const BY_CITY: Array<[SceneKind, string]> = [
  ['tokyo', '도쿄'],
  ['fuji', '하코네'],
  ['alps', '인터라켄 체르마트 루체른 베른 밴프 휘슬러 퓌센 삿포로 그랜드캐니언 장가계 정선 평창 단양 제천 남원 지리산 진주 산청 춘천 가평 양평 달랏 나이아가라'],
  ['temple', '교토 나라 경주 안동 영주 공주 부여 전주 수원 용인 순천 광양 보성 광주 담양 정읍 부안 고창 청주 베이징 시안 청두 방콕 치앙마이 하노이 호이안 족자카르타 타이난 지우펀'],
  ['beach', '제주 오키나와 괌 발리 롬복 호놀룰루 마우이 빅아일랜드 마이애미 랑카위 코타키나발루 페낭 보라카이 보홀 세부 팔라완 끄라비 코사무이 파타야 푸껫 푸꾸옥 다낭 나트랑 골드코스트 케언스'],
  ['sea', '부산 강릉 속초 동해 삼척 여수 울산 인천 목포 신안 군산 남해 하동 사천 태안 보령 통영 거제 창원 진해 포항 영덕 해남 완도 진도 울릉도 고베 후쿠오카 칭다오 가오슝 니스 마르세유 나폴리 아말피 베네치아 발렌시아 시드니 퍼스 빅토리아 리버풀 샌프란시스코 샌디에이고 몽생미셸'],
  ['oldtown', '파리 리옹 스트라스부르 런던 에든버러 옥스퍼드 로마 피렌체 밀라노 마드리드 바르셀로나 세비야 그라나다 프라하 브르노 체스키크룸로프 뮌헨 베를린 하이델베르크 취리히 제네바 퀘벡 말라카 마카오'],
];
const KIND = new Map<string, SceneKind>(BY_CITY.flatMap(([k, names]) => names.split(' ').map((n): [string, SceneKind] => [n, k])));

export function sceneKind(city?: string): SceneKind {
  // '단양·제천'처럼 묶인 이름은 앞 이름으로
  for (const n of (city ?? '').split(/[·,\s]+/)) {
    const k = KIND.get(n);
    if (k) return k;
  }
  return 'city';
}
