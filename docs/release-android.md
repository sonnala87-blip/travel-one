# Google Play 출시 안내 (Travel One)

## Son이 직접 할 일 (가입·결제·본인 인증)
1. **Google Play 개발자 계정** 만들기: https://play.google.com/console/signup (1회 25달러, 신분증 인증). 개인 계정이면 아래 '비공개 테스트 14일'이 필수.
2. **업로드 키 만들기** (한 번만, 컴퓨터에서):
   ```
   keytool -genkeypair -v -keystore upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000
   base64 -w0 upload.jks > upload.b64   # macOS: base64 -i upload.jks -o upload.b64
   ```
   `upload.jks`와 비밀번호는 안전한 곳에 따로 보관 (잃어버리면 Play 고객센터에서 재설정해야 함).
3. 저장소 **Settings > Secrets and variables > Actions** 에 넣기
   - Secrets: `ANDROID_UPLOAD_KEYSTORE_BASE64`(upload.b64 내용), `ANDROID_UPLOAD_KEYSTORE_PASSWORD`, `ANDROID_UPLOAD_KEY_ALIAS`(upload), `ANDROID_UPLOAD_KEY_PASSWORD`
   - Secrets: `GOOGLE_MAPS_ANDROID_KEY` (지도 표시 전용 키. Maps SDK for Android만, 우리 앱 지문만 허용하도록 제한한 것. 다른 키는 앱에 넣지 않음)
   - Variables: `PROD_API_URL` (운영 서버 주소)
4. **테스터 12명** 모으기 (구글 계정 이메일). 14일 동안 설치한 상태를 유지해야 함.
5. 개인정보처리방침의 **문의 이메일** 정하기.

## Claude가 준비한 것
- 출시용 AAB 빌드: Actions > **Android release bundle** > Run workflow → 결과 파일 `travel-one-N.aab`를 Play Console에 올림
- 개인정보처리방침: `docs/site/privacy.html` (공개 주소 필요: GitHub Pages로 올릴 수 있음)
- 계정 삭제: 앱 내 메뉴 > 내 계정 > 계정 삭제, 서버 `DELETE /api/v1/me`

## 출시 순서
1. Play Console에서 앱 만들기 (이름 Travel One, 무료, 앱)
2. 앱 콘텐츠: 개인정보처리방침 주소, 광고 없음, 대상 연령 18세 이상, 데이터 보안(아래), 계정 삭제 주소
3. 비공개 테스트 트랙에 AAB 올리기 → 테스터 12명 초대 → **14일** 유지
4. 프로덕션 신청 (심사 보통 1~7일)

## 스토어 등록정보 (초안)
- 앱 이름: Travel One - 여행 경비·일정
- 짧은 설명 (80자): 카드 결제 알림으로 여행 경비를 자동 기록하고, 남은 예산에 맞춰 일정을 다시 짜 주는 여행 앱
- 자세한 설명:
  > 여행 중 쓴 돈, 이제 직접 적지 마세요.
  > Travel One은 카드 결제 알림·영수증·예약 메일을 모아 여행 경비를 저절로 기록하고, 남은 예산으로 일정을 다시 짜 줍니다.
  >
  > • 항공 → 호텔 → 코스: 날짜와 예산만 넣으면 저가·균형·고급으로 골라 볼 수 있어요. 이미 예약한 건 건너뛰기
  > • 자유롭게 쓸 수 있는 돈: 확정 결제·예정 결제·비상금을 빼고 진짜 쓸 수 있는 돈만 보여 줘요
  > • 결제 자동 인식: 카드 결제 알림을 휴대폰 안에서만 읽어 등록 (선택). 영수증은 찍으면 금액을 읽어요
  > • 실시간 환율·날씨, 해외 가맹점 한글 이름
  > • 동행자와 공동 경비 자동 정산
  > • 오늘 중심·지도 중심·AI 동행 중 원하는 화면 구조, 색·글씨 직접 꾸미기, 다크 모드
  > • 여행이 끝나면 경비 보고서(PDF·엑셀·CSV)와 여행 돌아보기
- 카테고리: 여행 및 지역정보
- 그림: 아이콘 512×512, 그래픽 이미지 1024×500, 휴대폰 스크린샷 2~8장 (ComfyUI·실제 화면으로 준비)

## 데이터 보안 양식 답안
| 항목 | 수집 | 공유 | 목적 | 선택 여부 |
|---|---|---|---|---|
| 이름, 이메일 | 예 | 아니요 | 계정 관리 | 로그인 시 필수 (로그인 없이도 사용 가능) |
| 사용자 ID | 예 | 아니요 | 계정 관리 | 위와 같음 |
| 구매 내역 (결제 기록) | 예 | 아니요 | 앱 기능 | 선택 |
| 사진 | 아니요 (기기에만) | - | - | - |
| 위치·연락처·SMS·음성 | 아니요 | - | - | - |
- 전송 중 암호화: 예 · 데이터 삭제 요청 방법 제공: 예 (앱 안 계정 삭제)

## 알림 접근 권한 신고 (NotificationListenerService)
Play는 알림 접근을 쓰는 앱에 사유를 묻는다. 답안:
> Travel One은 사용자가 고른 카드사·결제 앱의 결제 알림만 읽어 여행 경비를 자동으로 기록합니다. 이것이 앱의 핵심 기능입니다. 알림은 기기 안에서만 분석하며, 결제가 아닌 알림(메신저·인증번호·광고)은 읽자마자 버리고 저장하거나 서버로 보내지 않습니다. 사용자는 앱 안 안내 화면에서 목적을 확인한 뒤 직접 켜고, 언제든 끌 수 있습니다.
(시연 영상이 필요할 수 있음: 권한 안내 화면 → 설정에서 켜기 → 결제 알림 → 자동 등록)
