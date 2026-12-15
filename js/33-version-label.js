/* js/33-version-label.js — 화면 우측 버전 표기 동기화 (구 index.html L16269) */
/* 화면 우측 버전은 페이지 제목을 기준으로 표시해 두 곳의 버전이 어긋나지 않게 한다. */
(() => {
  const label = document.getElementById('appVersionLabel');
  const match = document.title.match(/v\d+(?:\.\d+)*/i);
  if (label && match) label.textContent = match[0];
})();
