# 이메일로 온 계정 삭제 요청 처리

앱을 이미 지운 사람이 이메일로 삭제를 요청하면 운영자가 서버에서 지운다. 앱의 `계정 삭제`(`DELETE /api/v1/me`)와 같은 범위를 지운다.

키는 서버 환경 변수 `ADMIN_KEY`(Render가 자동으로 만듦)에만 둔다. 채팅·파일·저장소에 적지 않는다. 값이 없으면 이 기능은 닫혀 있다(404).
Claude 클라우드 환경에서 부를 때는 그 환경의 Network secrets에 서버 주소와 `Authorization: Bearer <키>`로 넣는다.

## 순서
1. **본인 확인**: 보낸 주소가 가입 이메일과 같고, 메일의 SPF·DKIM·DMARC 검사가 통과했는지 본다. 보낸 사람 이름만 보고 지우지 않는다. 의심스러우면 가입 주소로 답장을 보내 확인받는다.
2. **미리보기** (아무것도 지우지 않음)
   ```
   curl -X POST https://<서버>/api/v1/admin/accounts/preview \
     -H 'content-type: application/json' -d '{"email":"가입 이메일"}'
   ```
   건수와 `userId`가 나온다. 여행 이름이나 결제 내용은 보여 주지 않는다.
3. **삭제** (되돌릴 수 없음). 미리보기의 `userId`를 함께 보내야 한다.
   ```
   curl -X POST https://<서버>/api/v1/admin/accounts/delete \
     -H 'content-type: application/json' \
     -d '{"email":"가입 이메일","userId":"u_...","confirm":"DELETE","parts":["account"]}'
   ```
   `parts`에 `account`를 넣으면 계정 전체, 아래 이름을 넣으면 그 데이터만 지우고 계정은 남긴다.
   - `trips`: 혼자 쓰던 여행 (동행자와 같이 쓰던 여행은 남음)
   - `payments`: 내 결제 기록 (모든 여행)
   - `inbox`: 예약 메일 전용 주소와 받은 예약
   - `recaps`: 여행 돌아보기와 계획 설정
   - `connections`: 연결한 서비스 계정
4. **기록 확인**: `GET /api/v1/admin/actions`. 언제 무엇을 몇 건 지웠는지만 남고 이메일·이름·사용자 id는 없다. `started`로 남은 기록은 중간에 실패한 것이니 2번부터 다시 한다.
