/* js/config/company-access.js — 대표님(공유) 계정 로그인·권한 분리 설정
   ─────────────────────────────────────────────────────────────
   · 소유자(아영님) 계정은 기존과 100% 똑같이 모든 탭·기능·데이터를 그대로 사용합니다.
   · 대표님 계정은 아래 COMPANY_BOSS_EMAILS(또는 COMPANY_BOSS_UIDS)에 적으면 판별됩니다.
       예) COMPANY_BOSS_EMAILS = ['boss@adordable.co.kr'];
   · 이 파일을 고치지 않아도, Firebase Firestore의 companyConfig/access 문서에
       { bossEmails: ['boss@...'], bossUids: ['...'] }
     를 두면 로그인할 때 자동으로 대표님으로 판별합니다.
   · 대표님은 미수관리(ar) · 재고관리(inventory) 탭만 볼 수 있고,
     데이터는 소유자(COMPANY_OWNER_UID)의 users/{uid}/... 경로를 함께 읽고 씁니다.
     (자세한 Firebase Console 설정 순서는 docs/boss-account-setup.md 참고) */
window.COMPANY_OWNER_UID = 'OpvNyS1rXzN457lmcFE10oKqjYX2'; /* 아영님 계정 UID */
window.COMPANY_OWNER_EMAIL = 'ayyyk123@gmail.com';
window.COMPANY_BOSS_EMAILS = [];  /* ← 대표님 로그인 이메일을 여기에 추가 (예: ['boss@adordable.co.kr']) */
window.COMPANY_BOSS_UIDS = [];    /* ← 이메일 대신 대표님 Firebase UID를 적어도 됩니다 */
window.COMPANY_BOSS_TABS = ['ar', 'inventory']; /* 대표님이 볼 수 있는 탭 */
window.COMPANY_BOSS_DEFAULT_TAB = 'inventory';  /* 대표님 로그인 직후 바로 열리는 탭 */
