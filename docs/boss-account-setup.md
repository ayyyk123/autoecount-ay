# 대표님 전용 로그인 · 권한 설정 가이드 (PR #7)

대표님은 **자기 이메일·비밀번호**로 로그인하고, **미수관리 · 재고관리** 두 탭만 사용할 수 있습니다.
아영님(소유자) 계정은 지금과 100% 똑같이 모든 탭·기능·데이터를 그대로 씁니다.

대표님 데이터는 따로 복사하지 않고 아영님 계정의 `users/OpvNyS1rXzN457lmcFE10oKqjYX2/...` 아래
**미수관리(`ar*`) · 재고관리(`inventory*`) 컬렉션**을 함께 읽고 씁니다.
나머지(매출변환 `jobs`, `vatRules`, `itemAliases`, 세금계산서, 작업기록 등)는 화면에서도, Firestore 규칙에서도 막혀 있습니다.

---

## 한 번만 하면 되는 순서 (약 5분)

> ⚠️ 순서를 꼭 지켜 주세요. **규칙을 먼저 게시**하고, 그다음에 코드(PR #7)를 머지합니다.

### 1단계. 대표님 Firebase 계정 만들기
1. [Firebase Console](https://console.firebase.google.com/) → `autoecount-ay` 프로젝트
2. 왼쪽 메뉴 **빌드 → Authentication → Users → 사용자 추가**
3. 대표님이 쓰실 **이메일**과 **비밀번호**를 입력하고 추가합니다.
   - 비밀번호는 아영님이 대표님께 직접 알려 주세요. (프로그램에는 비밀번호를 저장하지 않습니다.)
4. 목록에서 방금 만든 계정을 눌러 **User UID**(예: `xY7kQ2...`)를 복사합니다.

### 2단계. Firestore 보안 규칙 게시
1. 왼쪽 메뉴 **빌드 → Firestore Database → 규칙(Rules)** 탭
2. 아래 규칙 전문을 그대로 붙여 넣고, `PUT_BOSS_UID_HERE` 자리에 **1단계에서 복사한 UID**를 넣습니다.
3. **게시(Publish)** 버튼을 누릅니다.

```js
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    // ─────────────────────────────────────────────────────────────
    // ① 아영님(소유자) — 이미 실제 UID 로 적혀 있으니 그대로 두세요.
    // ② 대표님 — 아래 isBoss() 의 PUT_BOSS_UID_HERE 자리에
    //    Authentication → Users 에서 복사한 UID 를 넣으세요.
    //    (이메일로 판별하고 싶으면 UID 줄 대신
    //     request.auth.token.email == 'boss@example.com'  ← 소문자 이메일
    //     한 줄을 남기고 UID 줄을 지우면 됩니다.)
    // ─────────────────────────────────────────────────────────────
    function isSignedIn() {
      return request.auth != null;
    }
    function isOwner() {
      return isSignedIn() && request.auth.uid == 'OpvNyS1rXzN457lmcFE10oKqjYX2';
    }
    function isBoss() {
      return isSignedIn() && request.auth.uid == 'PUT_BOSS_UID_HERE';
    }

    function isArCollection(name) {
      return name in ['arHistoryChunks', 'arWeeks', 'arWeekChunks', 'arWeekActions', 'arCustomerSettings'];
    }
    function isInventoryCollection(name) {
      return name.matches('inventory.*');
    }
    function isArSettingsDoc(docId) {
      return docId in ['arHistoryMeta', 'arRetentionV484', 'arTablePresets'];
    }

    // 회사 공용 설정(대표님 자동 판별용, 선택). 로그인한 사람은 읽기만, 소유자만 쓰기.
    match /companyConfig/{docId} {
      allow read: if isSignedIn();
      allow write: if isOwner();
    }

    // ── 소유자(아영님) 데이터 전체 + 기존처럼 각 계정의 자기 데이터 ──
    match /users/{userId}/{document=**} {
      // 아영님: 모든 컬렉션 읽기/쓰기
      allow read, write: if isOwner() && userId == 'OpvNyS1rXzN457lmcFE10oKqjYX2';
      // 기존 동작 유지: 로그인한 계정은 자기 UID 경로만 (대표님 계정은 제외)
      allow read, write: if isSignedIn() && request.auth.uid == userId && !isBoss();
    }

    // ── 대표님: 아영님 경로의 '미수관리' 컬렉션 + 'inventory*' 컬렉션만 읽기/쓰기 ──
    match /users/{userId}/{collectionName}/{docId} {
      allow read, write: if isBoss()
        && userId == 'OpvNyS1rXzN457lmcFE10oKqjYX2'
        && (isArCollection(collectionName) || isInventoryCollection(collectionName));
    }
    // 재고관리 판매·과거판매 원본은 문서 아래 chunks 하위 컬렉션에 나눠 저장합니다.
    match /users/{userId}/{collectionName}/{docId}/{sub=**} {
      allow read, write: if isBoss()
        && userId == 'OpvNyS1rXzN457lmcFE10oKqjYX2'
        && isInventoryCollection(collectionName);
    }

    // ── 대표님이 쓰는 'settings' 문서는 미수관리용 3개뿐 ──
    //    + 거래처 기준정보(customerMaster)는 미수관리 화면의 거래처명·남평화 구분 표시용 읽기 전용
    match /users/{userId}/settings/{docId} {
      allow read, write: if isBoss()
        && userId == 'OpvNyS1rXzN457lmcFE10oKqjYX2'
        && isArSettingsDoc(docId);
      allow read: if isBoss()
        && userId == 'OpvNyS1rXzN457lmcFE10oKqjYX2'
        && docId == 'customerMaster';
    }
    match /users/{userId}/customerMasterChunks/{chunkId} {
      allow read: if isBoss() && userId == 'OpvNyS1rXzN457lmcFE10oKqjYX2';
    }
  }
}
```

> 위 규칙에서 대표님은 아영님의 `jobs`, `vatRules`, `itemAliases`, `customerAliases`, `taxInvoiceChecks`,
> `taxMonthlyBooks`, `activityLogs`, `generalReceipt*`, `manualSnapshots` 등에는 **서버에서도 접근할 수 없습니다.**
> 거래처 기준정보(`customerMaster`, `customerMasterChunks`)만 미수관리 화면 표시용으로 읽을 수 있고, 쓸 수는 없습니다.

### 3단계. 대표님 이메일·UID를 프로그램에 알려 주기 (둘 중 하나)

**방법 A — 설정 파일 한 줄 (추천)**
`js/config/company-access.js` 에서 대표님 이메일을 추가합니다.

```js
window.COMPANY_BOSS_EMAILS = ['대표님이메일@회사주소'];  // 또는
window.COMPANY_BOSS_UIDS = ['대표님UID'];
```

**방법 B — Firestore 문서 (코드 수정 없이 나중에 바꾸고 싶을 때)**
Firestore Database → 데이터 → 컬렉션 `companyConfig` → 문서 `access` 를 만들고 필드를 추가합니다.

| 필드 | 형식 | 예 |
|---|---|---|
| `bossEmails` | 배열(문자열) | `["boss@example.com"]` |
| `bossUids` | 배열(문자열) | `["xY7kQ2..."]` |

**이메일을 알려 주시면 다람이 대신 넣어서 PR에 반영**할 수 있습니다.

---

## 4단계. 확인

1. 2단계 규칙을 게시하고, 3단계 설정을 넣은 코드(PR #7)를 `main`에 머지합니다.
2. 대표님 계정으로 https://ayyyk123.github.io/autoecount-ay/ 에 접속합니다.
   - 상단 탭이 **미수관리 · 재고관리** 두 개만 보입니다.
   - 로그인 직후 **재고관리** 탭이 열립니다.
   - 전체 백업·복원 버튼(우측 상단 데이터 안전관리 영역)은 보이지 않습니다.
   - 아영님이 그동안 저장해 둔 **재고관리·미수관리 자료가 그대로 보이고, 등록·수정·삭제·엑셀 다운로드**가 됩니다.
3. 아영님 계정으로 로그인하면 지금처럼 **7개 탭 전부 + 백업 버튼**이 그대로 보입니다.

## 문제가 생기면

| 증상 | 원인 / 확인 |
|---|---|
| 대표님 로그인 후 탭이 그대로 7개가 다 보인다 | `js/config/company-access.js`의 `COMPANY_BOSS_EMAILS`/`COMPANY_BOSS_UIDS` 또는 Firestore `companyConfig/access`에 대표님 이메일·UID가 들어갔는지 확인 |
| 대표님 화면에 자료가 비어 있다 | Firestore 규칙에 `PUT_BOSS_UID_HERE`가 그대로 남아 있는지, `isBoss()`의 UID가 실제 대표님 UID인지 확인 |
| 대표님 화면에서 "Missing or insufficient permissions" | 위 규칙을 게시했는지 확인. 규칙 게시 전에는 대표님이 아무 데이터도 읽을 수 없습니다. |
| 아영님 계정에 문제가 생겼다 | `isOwner()`의 UID가 `OpvNyS1rXzN457lmcFE10oKqjYX2` 그대로인지 확인. 이 규칙의 소유자 권한은 이전과 동일합니다. |
