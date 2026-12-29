# 운영 서버 배포

구성: Render 무료 웹 서버 + Neon 무료 PostgreSQL + Brevo 메일 API. 비밀값은 Render 환경 변수에만 둔다.

1. **Neon**: 프로젝트를 AWS Singapore에 만들고 Connect 화면의 연결 문자열을 복사한다 (`sslmode=require` 포함).
2. **Brevo**: 보내는 사람 주소를 확인받고 API 키를 만든다. 자체 도메인이 없으면 Brevo가 보내는 주소를 바꿔 스팸함에 들어갈 수 있다.
3. **Render**: New > Blueprint > 이 저장소, 브랜치 `main`, Blueprint Path `render.production.yaml`.
   물어보는 값: `DATABASE_URL`(1번), `BREVO_API_KEY`(2번), `MAIL_FROM`(2번의 주소).
4. 확인: `https://<서버>/healthz`가 `{"ok":true}`.
5. 앱 연결: 출시용 빌드는 `https://travel-one-api.onrender.com/api/v1`을 쓴다. 주소가 바뀌면 GitHub 저장소 변수 `PROD_API_URL`을 넣거나 `android-release.yml`의 기본값을 고친다.

알아 둘 점
- 무료 서버는 15분 쉬면 잠들고 깨는 데 1분쯤 걸린다. 지도·항공권·호텔 API 연결이 끝나면 유료로 바꾸기로 했다.
- `AUTH_SECRET`은 Render가 만든다. 바꾸면 액세스 토큰만 무효가 되고 앱이 다시 받는다.
- `ADMIN_KEY`도 Render가 만든다. 이메일로 온 계정 삭제 요청을 처리할 때만 쓴다: [admin-account-delete.md](admin-account-delete.md)
- Neon 무료는 되돌리기가 6시간 전까지다.
